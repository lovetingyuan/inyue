interface SongPlayTransitionOptions {
  revealPlayer?: boolean;
  onFinished?: () => void;
}

const IMAGE_DECODE_TIMEOUT_MS = 120;

let activeTransition: ViewTransition | undefined;
let activeSource: HTMLElement | undefined;
let activeCleanup: (() => void) | undefined;
let transitionSequence = 0;

function isElementVisible(element: HTMLElement) {
  if (!element.isConnected) {
    return false;
  }
  const rect = element.getBoundingClientRect();
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  );
}

function waitForTargetCoverReady(target: HTMLElement) {
  const image = target.querySelector("img");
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

function cleanupSongPlayTransition(expectedSequence?: number) {
  if (expectedSequence !== undefined && expectedSequence !== transitionSequence) {
    return;
  }
  if (activeSource) {
    delete activeSource.dataset.vtSongPlaySource;
    activeSource = undefined;
  }
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.vtSongPlay;
    delete document.documentElement.dataset.vtSongPlayRevealPlayer;
  }
  const onFinished = activeCleanup;
  activeCleanup = undefined;
  activeTransition = undefined;
  onFinished?.();
}

export function canStartSongPlayTransition() {
  return (
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !document.documentElement.hasAttribute("data-vt-now-playing") &&
    !document.documentElement.hasAttribute("data-vt-route")
  );
}

export function cancelSongPlayTransition() {
  if (!activeTransition && !activeSource && !activeCleanup) {
    if (typeof document !== "undefined") {
      delete document.documentElement.dataset.vtSongPlay;
      delete document.documentElement.dataset.vtSongPlayRevealPlayer;
    }
    return;
  }
  transitionSequence += 1;
  const current = activeTransition;
  cleanupSongPlayTransition();
  current?.skipTransition();
}

export async function startSongPlayTransition(
  source: HTMLElement | null | undefined,
  update: () => void | Promise<void>,
  options?: SongPlayTransitionOptions,
) {
  if (!source || !canStartSongPlayTransition() || !isElementVisible(source)) {
    await update();
    options?.onFinished?.();
    return;
  }

  cancelSongPlayTransition();
  const sequence = ++transitionSequence;
  const root = document.documentElement;
  const shouldRevealPlayer =
    options?.revealPlayer !== false && !document.querySelector("[data-vt-song-play-player]");

  activeSource = source;
  activeCleanup = options?.onFinished;
  source.dataset.vtSongPlaySource = "";
  root.dataset.vtSongPlay = "capturing";
  if (shouldRevealPlayer) {
    root.dataset.vtSongPlayRevealPlayer = "";
  }

  let transition: ViewTransition | undefined;
  let updateRan = false;
  try {
    transition = document.startViewTransition(async () => {
      updateRan = true;
      await update();
      if (sequence !== transitionSequence) {
        return;
      }
      delete source.dataset.vtSongPlaySource;
      if (activeSource === source) {
        activeSource = undefined;
      }
      root.dataset.vtSongPlay = "animating";
      const target = document.querySelector<HTMLElement>("[data-vt-song-play-target]");
      if (!target || !isElementVisible(target)) {
        transition?.skipTransition();
        return;
      }
      await waitForTargetCoverReady(target);
    });
  } catch {
    cleanupSongPlayTransition(sequence);
    if (!updateRan) {
      await update();
    }
    return;
  }

  activeTransition = transition;
  transition.ready.catch(() => {});
  transition.finished
    .catch(() => {})
    .finally(() => {
      cleanupSongPlayTransition(sequence);
    });

  try {
    await transition.updateCallbackDone;
  } catch {
    if (!updateRan) {
      await update();
    }
  }
}
