import { nextTick } from "vue";
import { defineNuxtPlugin, useRouter } from "#app";
import { useAppStore } from "~/stores/app";
import { usePlayerStore } from "~/stores/player";
import { waitForNowPlayingCoverReady } from "~/utils/now-playing-transition";
import {
  canStartRouteTransition,
  resolveRouteTransitionPlan,
  supportsViewTransitionTypes,
} from "~/utils/route-transition";
import { cancelSongPlayTransition } from "~/utils/song-play-transition";

const desktopMediaQuery = "(min-width: 48rem)";

export default defineNuxtPlugin({
  dependsOn: ["pinia"],
  setup(nuxtApp) {
    if (typeof document === "undefined" || typeof document.startViewTransition !== "function") {
      return;
    }

    const router = useRouter();
    const pinia = nuxtApp.$pinia;
    const app = useAppStore(pinia);
    const player = usePlayerStore(pinia);
    const root = document.documentElement;
    let activeTransition: ViewTransition | undefined;
    let activeDrawer: HTMLElement | undefined;
    let activeNowPlayingDirection: "open" | "close" | undefined;
    let finishUpdate: (() => void) | undefined;
    let abortUpdate: ((reason?: unknown) => void) | undefined;
    let pendingSuspense = false;
    let hasUAVisualTransition = false;
    let transitionSequence = 0;

    const cleanupTransitionMarkers = () => {
      delete root.dataset.vtRoute;
      delete root.dataset.vtRouteHideDrawer;
      delete root.dataset.vtNowPlaying;
      activeNowPlayingDirection = undefined;
      if (app.nowPlayingTransition.target !== "none") {
        app.nowPlayingTransition = { target: "none", includeCover: false };
      }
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

    const completePendingUpdate = async () => {
      const resolve = finishUpdate;
      if (!resolve) {
        return;
      }
      if (activeNowPlayingDirection) {
        const targetSelector =
          activeNowPlayingDirection === "open"
            ? "[data-vt-now-playing-page]"
            : "[data-vt-now-playing-player]";
        await waitForNowPlayingCoverReady(document.querySelector<HTMLElement>(targetSelector));
        if (finishUpdate !== resolve) {
          return;
        }
      }
      finishPendingUpdate();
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

    const closeOpenPopovers = () => {
      for (const popover of document.querySelectorAll<HTMLElement>(
        '[popover]:not([popover="manual"]):popover-open',
      )) {
        popover.hidePopover();
      }
    };

    const removeBeforeResolve = router.beforeResolve(async (to, from) => {
      const skipForUA = hasUAVisualTransition;
      hasUAVisualTransition = false;
      if (skipForUA || !canStartRouteTransition()) {
        return;
      }

      const hasTrack = Boolean(player.current);
      const canNowPlayingOpen =
        hasTrack && Boolean(document.querySelector("[data-vt-now-playing-player]"));
      const canNowPlayingClose =
        hasTrack && Boolean(document.querySelector("[data-vt-now-playing-page]"));
      const plan = resolveRouteTransitionPlan(to, from, {
        canNowPlayingOpen,
        canNowPlayingClose,
      });
      if (!plan) {
        return;
      }

      const sequence = ++transitionSequence;
      finishPendingUpdate();
      cancelSongPlayTransition();
      activeTransition?.skipTransition();
      activeTransition = undefined;
      cleanupTransitionMarkers();

      if (plan.scope === "now-playing") {
        const direction = plan.type === "now-playing-open" ? "open" : "close";
        const pageElement = document.querySelector<HTMLElement>("[data-vt-now-playing-page]");
        const includeCover =
          direction === "open"
            ? true
            : !pageElement?.hasAttribute("data-vt-now-playing-cover-hidden");

        closeOpenPopovers();
        root.dataset.vtNowPlaying = direction;
        activeNowPlayingDirection = direction;
        app.nowPlayingTransition = {
          target: direction === "open" ? "player" : "page",
          includeCover,
        };
        await nextTick();

        if (sequence !== transitionSequence) {
          return;
        }

        const expectedSource =
          direction === "open" ? "[data-vt-now-playing-player]" : "[data-vt-now-playing-page]";
        if (!player.current || !document.querySelector(expectedSource)) {
          cleanupTransitionMarkers();
          return;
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
          app.nowPlayingTransition = {
            target: direction === "open" ? "page" : "player",
            includeCover,
          };
          allowRouteChange?.();
          return updateDone;
        };

        let currentTransition: ViewTransition;
        try {
          currentTransition = document.startViewTransition(update);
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
      }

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
          void completePendingUpdate();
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
      void nextTick().then(() => {
        void completePendingUpdate();
      });
    });

    const removePageLoadingEnd = nuxtApp.hook("page:loading:end", () => {
      if (!pendingSuspense) {
        void completePendingUpdate();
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
  },
});
