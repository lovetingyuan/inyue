package com.tingyuan.inyue;

import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.AccelerateInterpolator;
import android.webkit.WebView;
import android.widget.ImageView;

/**
 * Keeps a compact in-memory snapshot of the active music view across background transitions
 * and holds it over the WebView until the renderer and hardware pipeline commit real frames.
 */
final class ResumePreview {
    interface PaintRequester {
        boolean requestResumePaint(int token);
    }

    private static final int MAX_EDGE = 960;
    private static final int MAX_VISIBLE_MS = 2_500;
    private static final int MAX_DRAW_WAIT_MS = 250;
    private static final int FADE_MS = 120;
    private static final int COMMIT_FRAMES_AFTER_READY = 3;
    private static final float OVERLAY_ALPHA = 0.995f;

    private final Window window;
    private final WebView view;
    private final PaintRequester paintRequester;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> finishResume(true);
    private final ViewTreeObserver.OnPreDrawListener holdDraw = () -> false;
    private final ViewTreeObserver.OnDrawListener firstVisibleDrawListener = new ViewTreeObserver.OnDrawListener() {
        @Override
        public void onDraw() {
            if (!awaitingFirstDraw || view.getWindowVisibility() != View.VISIBLE) {
                return;
            }
            awaitingFirstDraw = false;
            int token = showToken;
            mainHandler.post(() -> {
                removeFirstDrawListener();
                if (token != showToken || overlay == null) {
                    return;
                }
                startReadinessBarrier(token);
            });
        }
    };

    private boolean enabled;
    private long captureGeneration;
    private boolean capturing;
    private Bitmap bitmap;
    private int width;
    private int height;
    private int capturedOrientation;

    private int showToken;
    private boolean holdingDraw;
    private boolean awaitingFirstDraw;
    private boolean awaitingPaintConfirm;
    private boolean revealing;
    private boolean offscreenPreRasterForced;
    private ImageView overlay;

    ResumePreview(Window window, WebView view, PaintRequester paintRequester) {
        this.window = window;
        this.view = view;
        this.paintRequester = paintRequester;
    }

    boolean isShowing() {
        return overlay != null || holdingDraw;
    }

    void setEnabled(boolean enabled, boolean reset) {
        this.enabled = enabled;
        if (!enabled || reset) {
            clear();
        } else if (!isShowing()) {
            discardCapture();
        }
    }

    void capture() {
        if (!enabled || isShowing() || capturing || bitmap != null) {
            return;
        }
        if (!view.isAttachedToWindow() || !view.isShown() || view.getWindowVisibility() != View.VISIBLE
            || (window.getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0) {
            return;
        }
        int currentWidth = view.getWidth();
        int currentHeight = view.getHeight();
        if (currentWidth <= 0 || currentHeight <= 0) {
            return;
        }

        int[] origin = new int[2];
        view.getLocationInWindow(origin);
        Rect area = new Rect(origin[0], origin[1], origin[0] + currentWidth, origin[1] + currentHeight);
        float scale = Math.min(0.5f, (float) MAX_EDGE / Math.max(currentWidth, currentHeight));
        int targetWidth = Math.max(1, Math.round(currentWidth * scale));
        int targetHeight = Math.max(1, Math.round(currentHeight * scale));
        int orientation = view.getResources().getConfiguration().orientation;

        long request = ++captureGeneration;
        capturing = true;
        try {
            Bitmap raw = Bitmap.createBitmap(targetWidth, targetHeight, Bitmap.Config.ARGB_8888);
            PixelCopy.request(window, area, raw, result -> {
                if (captureGeneration != request) {
                    raw.recycle();
                    return;
                }
                capturing = false;
                if (result != PixelCopy.SUCCESS || !enabled || isShowing()) {
                    raw.recycle();
                    return;
                }
                Bitmap compact = null;
                try {
                    compact = raw.copy(Bitmap.Config.RGB_565, false);
                } catch (OutOfMemoryError ignored) {
                    // Fall back to the ARGB_8888 copy when RAM is too tight for a second buffer.
                }
                if (compact != null) {
                    raw.recycle();
                    bitmap = compact;
                } else {
                    bitmap = raw;
                }
                width = currentWidth;
                height = currentHeight;
                capturedOrientation = orientation;
            }, mainHandler);
        } catch (IllegalArgumentException | OutOfMemoryError ignored) {
            // The window surface can already be tearing down during background transitions.
            capturing = false;
        }
    }

    void show() {
        if (!view.isAttachedToWindow() || view.getVisibility() != View.VISIBLE) {
            return;
        }
        dismissOverlay(false);
        int token = ++showToken;
        setOffscreenPreRaster(true);

        if (enabled && bitmap != null && !bitmap.isRecycled()
            && width == view.getWidth() && height == view.getHeight()
            && view.getParent() instanceof ViewGroup parent) {
            overlay = new ImageView(view.getContext());
            overlay.setScaleType(ImageView.ScaleType.FIT_XY);
            // Slightly below 1.0f prevents HWUI occlusion culling from skipping WebView.onDraw().
            overlay.setAlpha(OVERLAY_ALPHA);
            overlay.setImageBitmap(bitmap);
            overlay.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            overlay.setClickable(true);
            parent.addView(overlay, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);

            // Wait until the Window is visible and WebView has executed its first visible draw
            // (recreating the reclaimed draw functor and restoring tile memory) before syncing.
            awaitingFirstDraw = true;
            view.getViewTreeObserver().addOnDrawListener(firstVisibleDrawListener);
            mainHandler.postDelayed(timeout, MAX_VISIBLE_MS);
            return;
        }

        // Without a matching snapshot, briefly hold the first draw while waking the renderer.
        holdingDraw = true;
        view.getViewTreeObserver().addOnPreDrawListener(holdDraw);
        mainHandler.postDelayed(timeout, MAX_DRAW_WAIT_MS);
        view.postVisualStateCallback(token, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                if (requestId != showToken || !holdingDraw) {
                    return;
                }
                finishResume(false);
            }
        });
    }

    void onActivityResumed() {
        if (isShowing()) {
            // Ensure a visible draw pass is scheduled so firstVisibleDrawListener always runs.
            view.invalidate();
        } else {
            discardCapture();
        }
    }

    /**
     * Detaches any in-progress overlay when the Activity stops again before reveal finishes
     * (e.g. a brief lock-screen wake), preserving the snapshot bitmap for the real resume.
     */
    boolean onActivityStopped() {
        if (!isShowing()) {
            return false;
        }
        dismissOverlay(false);
        return true;
    }

    void onOrientationChanged(int orientation) {
        if (isShowing() && orientation != capturedOrientation) {
            clear();
        }
    }

    void onPaintConfirmed(int token) {
        if (token != showToken || !awaitingPaintConfirm || overlay == null) {
            return;
        }
        awaitingPaintConfirm = false;
        waitForVisualState(token);
    }

    void discardUnused() {
        if (!isShowing()) {
            discardCapture();
        }
    }

    void clear() {
        dismissOverlay(true);
    }

    private void startReadinessBarrier(int token) {
        if (token != showToken || overlay == null) {
            return;
        }
        view.invalidate();
        if (paintRequester != null && paintRequester.requestResumePaint(token)) {
            awaitingPaintConfirm = true;
            return;
        }
        waitForVisualState(token);
    }

    private void waitForVisualState(int token) {
        if (token != showToken || overlay == null) {
            return;
        }
        view.invalidate();
        view.postVisualStateCallback(token, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                if (requestId != showToken || overlay == null) {
                    return;
                }
                waitForFrameCommits(token, COMMIT_FRAMES_AFTER_READY);
            }
        });
    }

    private void waitForFrameCommits(int token, int remaining) {
        if (token != showToken || overlay == null) {
            return;
        }
        if (remaining <= 0) {
            reveal(token);
            return;
        }
        Runnable next = () -> waitForFrameCommits(token, remaining - 1);
        if (Build.VERSION.SDK_INT >= 29 && view.isHardwareAccelerated()) {
            view.getViewTreeObserver().registerFrameCommitCallback(next);
        } else {
            view.postOnAnimation(next);
        }
        view.invalidate();
    }

    private void reveal(int token) {
        if (token != showToken || overlay == null || revealing) {
            return;
        }
        revealing = true;
        // Let taps reach the live WebView immediately as the preview fades away.
        overlay.setClickable(false);
        overlay.animate()
            .alpha(0f)
            .setDuration(FADE_MS)
            .setInterpolator(new AccelerateInterpolator(1.5f))
            .withEndAction(() -> {
                if (token == showToken) {
                    finishResume(true);
                }
            })
            .start();
    }

    private void finishResume(boolean clearBitmap) {
        dismissOverlay(clearBitmap);
        view.invalidate();
    }

    private void dismissOverlay(boolean clearBitmap) {
        showToken++;
        mainHandler.removeCallbacks(timeout);
        removeFirstDrawListener();
        awaitingPaintConfirm = false;
        revealing = false;
        setOffscreenPreRaster(false);
        if (holdingDraw) {
            holdingDraw = false;
            ViewTreeObserver observer = view.getViewTreeObserver();
            if (observer.isAlive()) {
                observer.removeOnPreDrawListener(holdDraw);
            }
        }
        if (overlay != null) {
            overlay.animate().cancel();
            overlay.setImageDrawable(null);
            if (overlay.getParent() instanceof ViewGroup parent) {
                parent.removeView(overlay);
            }
            overlay = null;
        }
        if (clearBitmap) {
            discardCapture();
        }
    }

    private void removeFirstDrawListener() {
        awaitingFirstDraw = false;
        ViewTreeObserver observer = view.getViewTreeObserver();
        if (observer.isAlive()) {
            observer.removeOnDrawListener(firstVisibleDrawListener);
        }
    }

    private void discardCapture() {
        captureGeneration++;
        capturing = false;
        bitmap = null;
        width = 0;
        height = 0;
        capturedOrientation = 0;
    }

    private void setOffscreenPreRaster(boolean enabled) {
        if (offscreenPreRasterForced == enabled) {
            return;
        }
        offscreenPreRasterForced = enabled;
        view.getSettings().setOffscreenPreRaster(enabled);
    }
}
