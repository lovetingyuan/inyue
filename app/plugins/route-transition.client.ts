import { nextTick } from "vue";
import { defineNuxtPlugin, useRouter } from "#app";
import {
  canStartRouteTransition,
  resolveRouteTransitionPlan,
  supportsViewTransitionTypes,
} from "~/utils/route-transition";
import { cancelSongPlayTransition } from "~/utils/song-play-transition";

const desktopMediaQuery = "(min-width: 48rem)";

export default defineNuxtPlugin((nuxtApp) => {
  if (typeof document === "undefined" || typeof document.startViewTransition !== "function") {
    return;
  }

  const router = useRouter();
  const root = document.documentElement;
  let activeTransition: ViewTransition | undefined;
  let activeDrawer: HTMLElement | undefined;
  let finishUpdate: (() => void) | undefined;
  let abortUpdate: ((reason?: unknown) => void) | undefined;
  let pendingSuspense = false;
  let hasUAVisualTransition = false;

  const cleanupTransitionMarkers = () => {
    delete root.dataset.vtRoute;
    delete root.dataset.vtRouteHideDrawer;
    if (activeDrawer) {
      delete activeDrawer.dataset.vtRouteDrawer;
      activeDrawer = undefined;
    }
  };

  const resetPendingUpdate = () => {
    finishUpdate = undefined;
    abortUpdate = undefined;
    pendingSuspense = false;
  };

  const finishPendingUpdate = () => {
    const resolve = finishUpdate;
    resetPendingUpdate();
    resolve?.();
  };

  const abortPendingUpdate = () => {
    const reject = abortUpdate;
    resetPendingUpdate();
    reject?.(new Error("Route transition aborted"));
    activeTransition?.skipTransition();
    activeTransition = undefined;
    cleanupTransitionMarkers();
  };

  const handlePopState = (event: PopStateEvent) => {
    hasUAVisualTransition = Boolean(event.hasUAVisualTransition);
    if (hasUAVisualTransition) {
      activeTransition?.skipTransition();
    }
  };

  window.addEventListener("popstate", handlePopState);

  const findVisibleMobileDrawer = () => {
    if (window.matchMedia(desktopMediaQuery).matches) {
      return undefined;
    }
    const drawer = document.querySelector<HTMLElement>("[data-vt-route-drawer-target]");
    if (!drawer) {
      return undefined;
    }
    const style = window.getComputedStyle(drawer);
    return style.visibility === "visible" && Number.parseFloat(style.opacity) > 0.01
      ? drawer
      : undefined;
  };

  const removeBeforeResolve = router.beforeResolve((to, from) => {
    const skipForUA = hasUAVisualTransition;
    hasUAVisualTransition = false;
    if (skipForUA || !canStartRouteTransition()) {
      return;
    }

    const plan = resolveRouteTransitionPlan(to, from);
    if (!plan) {
      return;
    }

    finishPendingUpdate();
    cancelSongPlayTransition();
    activeTransition?.skipTransition();
    activeTransition = undefined;
    cleanupTransitionMarkers();

    root.dataset.vtRoute = plan.scope;
    const visibleDrawer = plan.scope === "scoped" ? findVisibleMobileDrawer() : undefined;
    if (visibleDrawer) {
      visibleDrawer.dataset.vtRouteDrawer = "";
      activeDrawer = visibleDrawer;
    }

    const updateDone = new Promise<void>((resolve, reject) => {
      finishUpdate = resolve;
      abortUpdate = reject;
    });

    let allowRouteChange: (() => void) | undefined;
    const readyForNavigation = new Promise<void>((resolve) => {
      allowRouteChange = resolve;
    });

    const update = () => {
      if (visibleDrawer) {
        root.dataset.vtRouteHideDrawer = "";
      }
      allowRouteChange?.();
      return updateDone;
    };

    let currentTransition: ViewTransition;
    try {
      currentTransition = supportsViewTransitionTypes()
        ? document.startViewTransition({
            update,
            types: [plan.type],
          })
        : document.startViewTransition(update);
    } catch {
      resetPendingUpdate();
      cleanupTransitionMarkers();
      return;
    }

    activeTransition = currentTransition;
    currentTransition.ready.catch(() => {});
    currentTransition.updateCallbackDone.catch(() => {});
    currentTransition.finished
      .catch(() => {})
      .finally(() => {
        if (activeTransition === currentTransition) {
          activeTransition = undefined;
          cleanupTransitionMarkers();
        }
      });

    return readyForNavigation;
  });

  const removeAfterEach = router.afterEach((_to, _from, failure) => {
    if (!finishUpdate) {
      return;
    }
    if (failure) {
      abortPendingUpdate();
      return;
    }
    void nextTick().then(() => {
      if (!pendingSuspense) {
        finishPendingUpdate();
      }
    });
  });

  const removeOnError = router.onError(() => {
    if (abortUpdate) {
      abortPendingUpdate();
    }
  });

  const removePageStart = nuxtApp.hook("page:start", () => {
    if (finishUpdate) {
      pendingSuspense = true;
    }
  });

  const removePageFinish = nuxtApp.hook("page:finish", () => {
    pendingSuspense = false;
    finishPendingUpdate();
  });

  const removePageLoadingEnd = nuxtApp.hook("page:loading:end", () => {
    if (!pendingSuspense) {
      finishPendingUpdate();
    }
  });

  const removeAppError = nuxtApp.hook("app:error", () => {
    if (abortUpdate) {
      abortPendingUpdate();
    }
  });

  const removeVueError = nuxtApp.hook("vue:error", () => {
    if (abortUpdate) {
      abortPendingUpdate();
    }
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      window.removeEventListener("popstate", handlePopState);
      removeBeforeResolve();
      removeAfterEach();
      removeOnError();
      removePageStart();
      removePageFinish();
      removePageLoadingEnd();
      removeAppError();
      removeVueError();
      abortPendingUpdate();
    });
  }
});
