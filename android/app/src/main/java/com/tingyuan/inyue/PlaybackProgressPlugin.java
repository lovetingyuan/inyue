package com.tingyuan.inyue;

import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.dwbn.plugins.playlist.PlaylistRuntime;
import org.dwbn.plugins.playlist.data.AudioTrack;
import org.dwbn.plugins.playlist.manager.PlaybackProgress;
import org.dwbn.plugins.playlist.manager.PlaylistManager;
import org.dwbn.plugins.playlist.manager.RmxPlaybackState;

@CapacitorPlugin(name = "PlaybackProgress")
public class PlaybackProgressPlugin extends Plugin {
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void getProgress(PluginCall call) {
        mainHandler.post(() -> {
            PlaylistManager manager = PlaylistRuntime.getPlaylistManager(getContext());
            AudioTrack track = manager.getCurrentItem();
            PlaybackProgress progress = manager.getCurrentProgress();
            JSObject sample = new JSObject();
            if (track != null && progress != null) {
                RmxPlaybackState state = manager.getCurrentPlaybackState();
                boolean isPlaying = state == RmxPlaybackState.PLAYING
                    || ((state == RmxPlaybackState.RETRIEVING || state == RmxPlaybackState.PREPARING)
                        && manager.isPlaying());
                boolean isLoading = state == RmxPlaybackState.SEEKING
                    || ((state == RmxPlaybackState.RETRIEVING || state == RmxPlaybackState.PREPARING)
                        && !manager.isPlaying());
                sample.put("trackId", track.getTrackId());
                sample.put("position", progress.getPosition() / 1000.0);
                sample.put("playing", isPlaying);
                sample.put("loading", isLoading);
            }
            call.resolve(sample);
        });
    }
}
