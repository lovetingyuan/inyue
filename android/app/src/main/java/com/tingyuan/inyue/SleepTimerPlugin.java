package com.tingyuan.inyue;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.annotation.Nullable;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;
import org.dwbn.plugins.playlist.PlaylistRuntime;
import org.dwbn.plugins.playlist.manager.PlaylistManager;

@CapacitorPlugin(name = "SleepTimer")
public class SleepTimerPlugin extends Plugin {
    private static final long DEFAULT_FADE_MS = 5000L;
    private static final long IDLE_TICK_MAX_MS = 5000L;
    private static final long FADE_TICK_MS = 100L;
    private static final long POST_PAUSE_RESTORE_DELAY_MS = 150L;

    private static final SleepTimerController CONTROLLER = new SleepTimerController();

    @Override
    public void load() {
        super.load();
        CONTROLLER.attachPlugin(getContext().getApplicationContext(), this);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        CONTROLLER.reconcile();
    }

    @Override
    protected void handleOnDestroy() {
        CONTROLLER.detachPlugin(this);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void setDuration(PluginCall call) {
        Long durationMs = readLongArg(call, "durationMs", null);
        if (durationMs == null || durationMs <= 0L) {
            call.reject("Invalid sleep timer duration", "invalidArgument");
            return;
        }
        Float baseVolume = readFloatArg(call, "baseVolume", 1.0f);
        Long fadeDurationMs = readLongArg(call, "fadeDurationMs", DEFAULT_FADE_MS);
        float safeVolume = clampVolume(baseVolume != null ? baseVolume : 1.0f);
        long safeFade = fadeDurationMs != null ? Math.max(0L, fadeDurationMs) : DEFAULT_FADE_MS;
        CONTROLLER.setDuration(
            getContext().getApplicationContext(),
            durationMs,
            safeVolume,
            safeFade,
            call::resolve
        );
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        CONTROLLER.cancel(getContext().getApplicationContext(), call::resolve);
    }

    @PluginMethod
    public void updateBaseVolume(PluginCall call) {
        Float volume = readFloatArg(call, "volume", null);
        if (volume == null) {
            call.resolve();
            return;
        }
        CONTROLLER.updateBaseVolume(clampVolume(volume));
        call.resolve();
    }

    @PluginMethod
    public void getState(PluginCall call) {
        CONTROLLER.getState(getContext().getApplicationContext(), call::resolve);
    }

    void emitStateChange(JSObject state) {
        notifyListeners("stateChange", state, false);
    }

    @Nullable
    private static Long readLongArg(PluginCall call, String name, @Nullable Long defaultValue) {
        Object value = call.getData().opt(name);
        if (value instanceof Number number) {
            double numeric = number.doubleValue();
            if (Double.isFinite(numeric)) {
                return Math.round(numeric);
            }
        }
        return defaultValue;
    }

    @Nullable
    private static Float readFloatArg(PluginCall call, String name, @Nullable Float defaultValue) {
        Object value = call.getData().opt(name);
        if (value instanceof Number number) {
            float numeric = number.floatValue();
            if (Float.isFinite(numeric)) {
                return numeric;
            }
        }
        return defaultValue;
    }

    private static float clampVolume(float value) {
        if (Float.isNaN(value) || Float.isInfinite(value)) {
            return 1.0f;
        }
        return Math.max(0f, Math.min(1f, value));
    }

    private interface StateCallback {
        void onState(JSObject state);
    }

    private static final class SleepTimerController {
        private final Handler mainHandler = new Handler(Looper.getMainLooper());
        @Nullable private Context appContext;
        @Nullable private WeakReference<SleepTimerPlugin> pluginRef;

        private boolean active = false;
        private long endAtRealtimeMs = 0L;
        private long fadeDurationMs = DEFAULT_FADE_MS;
        private float baseVolume = 1.0f;
        private boolean fading = false;

        @Nullable private WeakReference<ExoPlayer> pendingRestorePlayerRef;
        @Nullable private Runnable pendingVolumeRestoreRunnable;

        private final Runnable tickRunnable = this::onTick;

        private final Player.Listener restoreOnPlayListener = new Player.Listener() {
            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                if (playWhenReady) {
                    flushPendingVolumeRestore();
                }
            }
        };

        void attachPlugin(Context context, SleepTimerPlugin plugin) {
            mainHandler.post(() -> {
                appContext = context.getApplicationContext();
                pluginRef = new WeakReference<>(plugin);
            });
        }

        void detachPlugin(SleepTimerPlugin plugin) {
            mainHandler.post(() -> {
                if (pluginRef != null && pluginRef.get() == plugin) {
                    pluginRef = null;
                }
            });
        }

        void setDuration(
            Context context,
            long durationMs,
            float volume,
            long fadeMs,
            StateCallback callback
        ) {
            mainHandler.post(() -> {
                appContext = context.getApplicationContext();
                clearScheduledWork(true);
                active = true;
                endAtRealtimeMs = SystemClock.elapsedRealtime() + durationMs;
                fadeDurationMs = fadeMs;
                baseVolume = volume;
                fading = false;
                scheduleNextTick();
                callback.onState(buildState(false, false));
            });
        }

        void cancel(Context context, StateCallback callback) {
            mainHandler.post(() -> {
                appContext = context.getApplicationContext();
                clearScheduledWork(true);
                active = false;
                endAtRealtimeMs = 0L;
                fading = false;
                callback.onState(buildState(false, false));
            });
        }

        void updateBaseVolume(float volume) {
            mainHandler.post(() -> {
                baseVolume = volume;
                if (pendingVolumeRestoreRunnable != null) {
                    mainHandler.removeCallbacks(pendingVolumeRestoreRunnable);
                    pendingVolumeRestoreRunnable = null;
                    detachPendingRestorePlayer();
                }
                if (active && fading) {
                    applyCurrentFadeVolume();
                }
            });
        }

        void reconcile() {
            mainHandler.post(() -> {
                if (active) {
                    onTick();
                }
            });
        }

        void getState(Context context, StateCallback callback) {
            mainHandler.post(() -> {
                appContext = context.getApplicationContext();
                if (active && endAtRealtimeMs - SystemClock.elapsedRealtime() <= 0L) {
                    onTick();
                }
                callback.onState(buildState(false, false));
            });
        }

        private void onTick() {
            mainHandler.removeCallbacks(tickRunnable);
            if (!active) {
                return;
            }
            long remainingMs = endAtRealtimeMs - SystemClock.elapsedRealtime();
            ExoPlayer player = getExoPlayer();
            if (remainingMs <= 0L) {
                boolean wasPlaying = player != null && (player.isPlaying() || player.getPlayWhenReady());
                boolean hadFade = fading;
                active = false;
                endAtRealtimeMs = 0L;
                fading = false;
                if (player != null) {
                    if (wasPlaying) {
                        if (hadFade) {
                            player.setVolume(0f);
                        }
                        player.pause();
                        if (hadFade) {
                            scheduleVolumeRestoreAfterPause(player, baseVolume);
                        }
                    } else if (hadFade) {
                        player.setVolume(baseVolume);
                    }
                }
                emitState(buildState(true, wasPlaying));
                return;
            }

            if (fadeDurationMs > 0L && remainingMs <= fadeDurationMs) {
                if (player != null && player.isPlaying()) {
                    fading = true;
                    applyFadeVolume(player, remainingMs);
                } else if (fading && player != null) {
                    player.setVolume(baseVolume);
                    fading = false;
                }
                mainHandler.postDelayed(tickRunnable, Math.min(FADE_TICK_MS, remainingMs));
                return;
            }

            if (fading) {
                if (player != null) {
                    player.setVolume(baseVolume);
                }
                fading = false;
            }
            long delay = Math.min(remainingMs - fadeDurationMs, IDLE_TICK_MAX_MS);
            mainHandler.postDelayed(tickRunnable, Math.max(FADE_TICK_MS, delay));
        }

        private void scheduleNextTick() {
            mainHandler.removeCallbacks(tickRunnable);
            onTick();
        }

        private void applyCurrentFadeVolume() {
            ExoPlayer player = getExoPlayer();
            if (player == null || !player.isPlaying()) {
                return;
            }
            long remainingMs = Math.max(0L, endAtRealtimeMs - SystemClock.elapsedRealtime());
            applyFadeVolume(player, remainingMs);
        }

        private void applyFadeVolume(ExoPlayer player, long remainingMs) {
            if (fadeDurationMs <= 0L) {
                return;
            }
            float progress = Math.max(0f, Math.min(1f, (float) remainingMs / (float) fadeDurationMs));
            float factor = (float) Math.pow(progress, 1.5);
            player.setVolume(baseVolume * factor);
        }

        private void scheduleVolumeRestoreAfterPause(ExoPlayer player, float targetVolume) {
            flushPendingVolumeRestore();
            pendingRestorePlayerRef = new WeakReference<>(player);
            player.addListener(restoreOnPlayListener);
            Runnable restore = () -> {
                pendingVolumeRestoreRunnable = null;
                detachPendingRestorePlayer();
                player.setVolume(targetVolume);
            };
            pendingVolumeRestoreRunnable = restore;
            mainHandler.postDelayed(restore, POST_PAUSE_RESTORE_DELAY_MS);
        }

        private void flushPendingVolumeRestore() {
            if (pendingVolumeRestoreRunnable != null) {
                mainHandler.removeCallbacks(pendingVolumeRestoreRunnable);
                pendingVolumeRestoreRunnable = null;
            }
            ExoPlayer player = pendingRestorePlayerRef != null ? pendingRestorePlayerRef.get() : null;
            detachPendingRestorePlayer();
            if (player != null) {
                player.setVolume(baseVolume);
            }
        }

        private void detachPendingRestorePlayer() {
            if (pendingRestorePlayerRef != null) {
                ExoPlayer player = pendingRestorePlayerRef.get();
                if (player != null) {
                    player.removeListener(restoreOnPlayListener);
                }
                pendingRestorePlayerRef = null;
            }
        }

        private void clearScheduledWork(boolean restoreFadeVolume) {
            mainHandler.removeCallbacks(tickRunnable);
            flushPendingVolumeRestore();
            if (restoreFadeVolume && fading) {
                ExoPlayer player = getExoPlayer();
                if (player != null) {
                    player.setVolume(baseVolume);
                }
                fading = false;
            }
        }

        @Nullable
        private ExoPlayer getExoPlayer() {
            PlaylistManager manager = appContext != null ? PlaylistRuntime.getPlaylistManager(appContext) : null;
            return manager != null ? manager.getPlayer() : null;
        }

        private JSObject buildState(boolean expired, boolean didPause) {
            JSObject state = new JSObject();
            state.put("active", active);
            long remainingMs = active
                ? Math.max(0L, endAtRealtimeMs - SystemClock.elapsedRealtime())
                : 0L;
            state.put("remainingMs", remainingMs);
            state.put("expired", expired);
            state.put("didPause", didPause);
            return state;
        }

        private void emitState(JSObject state) {
            SleepTimerPlugin plugin = pluginRef != null ? pluginRef.get() : null;
            if (plugin != null) {
                plugin.emitStateChange(state);
            }
        }
    }
}
