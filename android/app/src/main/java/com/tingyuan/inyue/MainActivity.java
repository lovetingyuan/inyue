package com.tingyuan.inyue;

import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "inyue_appearance";
    private static final String KEY_THEME = "theme";

    private Boolean appliedDark;
    private boolean rendererProcessGone;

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
        applyTheme(true);
    }

    @Override
    public void onResume() {
        super.onResume();
        if (rendererProcessGone) {
            rendererProcessGone = false;
            recreate();
            return;
        }
        applyTheme(false);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyTheme(true);
    }

    void setThemePreference(String theme) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (!theme.equals(prefs.getString(KEY_THEME, "system"))) {
            prefs.edit().putString(KEY_THEME, theme).apply();
        }
        applyTheme(false);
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
        WebSettings settings = webView.getSettings();
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        bridge.addWebViewListener(
            new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    if (isFinishing() || isDestroyed()) {
                        return true;
                    }
                    if (getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                        runOnUiThread(() -> {
                            if (!isFinishing() && !isDestroyed()) {
                                recreate();
                            }
                        });
                    } else {
                        rendererProcessGone = true;
                    }
                    return true;
                }
            }
        );
    }

    private void applyTheme(boolean force) {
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

        if (!force && appliedDark != null && appliedDark == isDark) {
            return;
        }
        appliedDark = isDark;

        Window window = getWindow();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(!isDark);
        controller.setAppearanceLightNavigationBars(!isDark);

        int background = ContextCompat.getColor(
            this,
            isDark ? R.color.app_background_dark : R.color.app_background_light
        );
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
