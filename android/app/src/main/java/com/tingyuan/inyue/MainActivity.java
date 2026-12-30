package com.tingyuan.inyue;

import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "inyue_appearance";
    private static final String KEY_THEME = "theme";
    private static final long MIN_BACKGROUND_MS = 5_000;

    private int appliedBackground;
    private long stoppedAt;
    private boolean stopped;
    private boolean trimmedInBackground;
    private ResumePreview preview;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PlaybackProgressPlugin.class);
        registerPlugin(SleepTimerPlugin.class);
        registerPlugin(OfflineMediaPlugin.class);
        registerPlugin(NativeThemePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        configureWebView();
        applyTheme();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (preview == null || isFinishing() || isChangingConfigurations()) {
            return;
        }
        if (hasFocus) {
            preview.discardUnused();
        } else {
            preview.capture();
        }
    }

    @Override
    protected void onUserLeaveHint() {
        if (preview != null && !isFinishing() && !isChangingConfigurations()) {
            preview.capture();
        }
        super.onUserLeaveHint();
    }

    @Override
    public boolean moveTaskToBack(boolean nonRoot) {
        if (preview != null && !isFinishing() && !isChangingConfigurations()) {
            preview.capture();
        }
        return super.moveTaskToBack(nonRoot);
    }

    @Override
    public void onPause() {
        if (preview != null && !isFinishing() && !isChangingConfigurations()) {
            preview.capture();
        }
        super.onPause();
    }

    @Override
    public void onStop() {
        stopped = true;
        stoppedAt = SystemClock.elapsedRealtime();
        boolean interruptedResume = preview != null && preview.onActivityStopped();
        if (interruptedResume) {
            trimmedInBackground = true;
        }
        super.onStop();
    }

    @Override
    public void onRestart() {
        super.onRestart();
        applyTheme();
        boolean shouldShow = stopped
            && (trimmedInBackground
                || (stoppedAt > 0 && SystemClock.elapsedRealtime() - stoppedAt >= MIN_BACKGROUND_MS));
        stopped = false;
        trimmedInBackground = false;
        // Quick switches without memory trim usually still have a warm frame.
        if (preview != null && shouldShow) {
            preview.show();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        applyTheme();
        if (preview != null) {
            preview.onActivityResumed();
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyTheme();
        if (preview != null) {
            preview.onOrientationChanged(newConfig.orientation);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        // Chromium trims WebView tile memory at these levels while hidden, which is precisely
        // when the compact in-memory snapshot is needed on the next foreground resume.
        if (stopped && level >= TRIM_MEMORY_RUNNING_LOW && level != TRIM_MEMORY_UI_HIDDEN) {
            trimmedInBackground = true;
        }
    }

    @Override
    public void onDestroy() {
        if (preview != null) {
            preview.clear();
        }
        super.onDestroy();
    }

    void setResumePreviewEnabled(boolean enabled, boolean reset) {
        if (preview != null) {
            preview.setEnabled(enabled, reset);
        }
    }

    void onResumePaintConfirmed(int token) {
        if (preview != null) {
            preview.onPaintConfirmed(token);
        }
    }

    void setThemePreference(String theme) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (!theme.equals(prefs.getString(KEY_THEME, "system"))) {
            prefs.edit().putString(KEY_THEME, theme).apply();
        }
        applyTheme();
    }

    private boolean requestResumePaint(int token) {
        Bridge bridge = getBridge();
        if (bridge == null) {
            return false;
        }
        PluginHandle handle = bridge.getPlugin("NativeTheme");
        if (handle != null && handle.getInstance() instanceof NativeThemePlugin plugin) {
            return plugin.requestResumePaint(token);
        }
        return false;
    }

    private void configureWebView() {
        Bridge bridge = getBridge();
        if (bridge == null) {
            return;
        }
        WebView webView = bridge.getWebView();
        if (webView == null) {
            return;
        }
        preview = new ResumePreview(getWindow(), webView, this::requestResumePaint);
        WebSettings settings = webView.getSettings();
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
    }

    private void applyTheme() {
        String preference = getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getString(KEY_THEME, "system");
        boolean isDark;
        if ("dark".equals(preference)) {
            isDark = true;
        } else if ("light".equals(preference)) {
            isDark = false;
        } else {
            isDark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        }

        Window window = getWindow();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(!isDark);
        controller.setAppearanceLightNavigationBars(!isDark);

        int background = ContextCompat.getColor(
            this,
            isDark ? R.color.app_background_dark : R.color.app_background_light
        );
        if (appliedBackground == background) {
            return;
        }
        if (preview != null) {
            preview.clear();
        }
        appliedBackground = background;
        window.setBackgroundDrawable(new ColorDrawable(background));
        window.getDecorView().setBackgroundColor(background);

        Bridge bridge = getBridge();
        if (bridge != null && bridge.getWebView() != null) {
            WebView webView = bridge.getWebView();
            webView.setBackgroundColor(background);
            if (webView.getParent() instanceof View parentView) {
                parentView.setBackgroundColor(background);
            }
        }
    }
}
