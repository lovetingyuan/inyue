package com.tingyuan.inyue;

import android.app.Activity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeTheme")
public class NativeThemePlugin extends Plugin {
    private static final String EVENT_RESUME_PAINT = "resumePaint";

    boolean requestResumePaint(int token) {
        if (!hasListeners(EVENT_RESUME_PAINT)) {
            return false;
        }
        JSObject data = new JSObject();
        data.put("token", token);
        notifyListeners(EVENT_RESUME_PAINT, data, false);
        return true;
    }

    @PluginMethod
    public void confirmResumePaint(PluginCall call) {
        Integer token = call.getInt("token");
        if (token != null && getActivity() instanceof MainActivity activity) {
            activity.runOnUiThread(() -> activity.onResumePaintConfirmed(token));
        }
        call.resolve();
    }

    @PluginMethod
    public void setResumePreview(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled"));
        boolean reset = Boolean.TRUE.equals(call.getBoolean("reset"));
        if (getActivity() instanceof MainActivity activity) {
            activity.runOnUiThread(() -> activity.setResumePreviewEnabled(enabled, reset));
        }
        call.resolve();
    }

    @PluginMethod
    public void setTheme(PluginCall call) {
        String theme = call.getString("theme", "system");
        if (!"system".equals(theme) && !"light".equals(theme) && !"dark".equals(theme)) {
            call.reject("Invalid theme");
            return;
        }
        Activity activity = getActivity();
        if (activity instanceof MainActivity mainActivity) {
            activity.runOnUiThread(() -> {
                mainActivity.setThemePreference(theme);
                call.resolve();
            });
            return;
        }
        call.resolve();
    }
}
