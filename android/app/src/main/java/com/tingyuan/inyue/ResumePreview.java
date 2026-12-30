package com.tingyuan.inyue;

import android.app.ActivityManager;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Build;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.AccelerateInterpolator;
import android.webkit.WebView;
import android.widget.ImageView;

/** A single in-memory preview belonging to one visible music page in this Activity. */
final class ResumePreview {
    private static final int MAX_EDGE = 1_200;
    private static final int MAX_VISIBLE_MS = 450;
    private static final int MAX_DRAW_WAIT_MS = 200;
    private static final int FADE_MS = 160;

    private final Window window;
    private final WebView view;
    private final Runnable timeout = this::clear;
    private final ViewTreeObserver.OnPreDrawListener holdDraw = () -> false;
    private boolean holdingDraw;
    private boolean enabled;
    private long generation;
    private Bitmap bitmap;
    private int width;
    private int height;
    private ImageView overlay;

    ResumePreview(Window window, WebView view) {
        this.window = window;
        this.view = view;
    }

    void setEnabled(boolean enabled) {
        // A new page or account invalidates the previous capture even when both allow previews.
        clear();
        this.enabled = enabled;
    }

    void capture() {
        boolean wasShowing = overlay != null || holdingDraw;
        clear();
        if (!enabled || wasShowing || !view.isShown() || view.getWindowVisibility() != View.VISIBLE
            || (window.getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0) {
            return;
        }
        width = view.getWidth();
        height = view.getHeight();
        if (width == 0 || height == 0) {
            return;
        }
        ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
        view.getContext().getSystemService(ActivityManager.class).getMemoryInfo(memory);
        if (memory.lowMemory) {
            return;
        }

        int[] origin = new int[2];
        view.getLocationInWindow(origin);
        Rect area = new Rect(origin[0], origin[1], origin[0] + width, origin[1] + height);
        float scale = Math.min(0.5f, (float) MAX_EDGE / Math.max(width, height));
        long request = generation;
        try {
            Bitmap image = Bitmap.createBitmap(
                Math.max(1, Math.round(width * scale)),
                Math.max(1, Math.round(height * scale)),
                Bitmap.Config.ARGB_8888
            );
            PixelCopy.request(window, area, image, result -> {
                if (generation == request && result == PixelCopy.SUCCESS) {
                    bitmap = image;
                }
            }, view.getHandler());
        } catch (IllegalArgumentException | OutOfMemoryError ignored) {
            // The surface can disappear during onPause. The normal resume path still works.
        }
    }

    void show() {
        if (!view.isAttachedToWindow() || view.getVisibility() != View.VISIBLE) {
            return;
        }
        // Invalidate late copies before this resume starts.
        generation++;
        if (bitmap != null && width == view.getWidth() && height == view.getHeight()
            && view.getParent() instanceof ViewGroup parent) {
            overlay = new ImageView(view.getContext());
            overlay.setScaleType(ImageView.ScaleType.FIT_XY);
            // Keep the underlying WebView participating in composition while it warms up.
            overlay.setAlpha(0.98f);
            overlay.setImageBitmap(bitmap);
            overlay.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            overlay.setClickable(true);
            parent.addView(overlay, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            view.postDelayed(timeout, MAX_VISIBLE_MS);
        } else {
            // Without a safe preview, briefly keep Android's own transition on screen.
            holdingDraw = true;
            view.getViewTreeObserver().addOnPreDrawListener(holdDraw);
            view.postDelayed(timeout, MAX_DRAW_WAIT_MS);
        }
        bitmap = null;
        view.postVisualStateCallback(generation, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long request) {
                if (request != generation) {
                    return;
                }
                if (holdingDraw) {
                    clear();
                    return;
                }
                // Ready means the *next* draw contains the page. Keep the preview through that draw.
                Runnable reveal = () -> {
                    if (request == generation && overlay != null) {
                        overlay.animate().alpha(0f).setDuration(FADE_MS)
                            .setInterpolator(new AccelerateInterpolator(1.5f))
                            .withEndAction(ResumePreview.this::clear).start();
                    }
                };
                if (Build.VERSION.SDK_INT >= 29 && view.isHardwareAccelerated()) {
                    view.getViewTreeObserver().registerFrameCommitCallback(reveal);
                } else {
                    view.postOnAnimation(() -> view.postOnAnimation(reveal));
                }
                view.invalidate();
            }
        });
    }

    void discardUnused() {
        if (overlay == null && !holdingDraw) {
            clear();
        }
    }

    void clear() {
        generation++;
        bitmap = null;
        view.removeCallbacks(timeout);
        if (holdingDraw) {
            holdingDraw = false;
            view.getViewTreeObserver().removeOnPreDrawListener(holdDraw);
            view.invalidate();
        }
        if (overlay != null) {
            overlay.animate().cancel();
            if (overlay.getParent() instanceof ViewGroup parent) {
                parent.removeView(overlay);
            }
            overlay = null;
        }
    }
}
