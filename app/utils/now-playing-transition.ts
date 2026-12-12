import type { CSSProperties } from "vue";
import type {
  NowPlayingTransitionSlot,
  NowPlayingTransitionState,
  NowPlayingTransitionTarget,
} from "~/types/now-playing-transition";

const transitionNames: Record<NowPlayingTransitionSlot, string> = {
  panel: "now-playing-panel",
  playerContent: "now-playing-player-content",
  dialogContent: "now-playing-dialog-content",
  cover: "now-playing-cover",
  title: "now-playing-title",
  artist: "now-playing-artist",
  progress: "now-playing-progress",
  elapsed: "now-playing-elapsed",
  duration: "now-playing-duration",
  prev: "now-playing-prev",
  play: "now-playing-play",
  next: "now-playing-next",
};

export function getNowPlayingTransitionStyle(
  state: NowPlayingTransitionState,
  owner: Exclude<NowPlayingTransitionTarget, "none">,
  slot: NowPlayingTransitionSlot,
): CSSProperties | undefined {
  if (state.target !== owner || (slot === "cover" && !state.includeCover)) {
    return undefined;
  }
  return { viewTransitionName: transitionNames[slot] };
}

const IMAGE_DECODE_TIMEOUT_MS = 120;

export function waitForNowPlayingCoverReady(container: HTMLElement | null | undefined) {
  const image = container?.querySelector("[data-vt-now-playing-cover] img");
  if (!(image instanceof HTMLImageElement) || !image.getAttribute("src")) {
    return Promise.resolve();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    image.decode().catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, IMAGE_DECODE_TIMEOUT_MS);
    }),
  ]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
}

export function canStartNowPlayingTransition() {
  return (
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !document.documentElement.hasAttribute("data-vt-route")
  );
}
