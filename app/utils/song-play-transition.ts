interface SongPlayTransitionOptions {
  revealPlayer?: boolean;
  onFinished?: () => void;
}

interface Point2D {
  x: number;
  y: number;
}

const IMAGE_DECODE_TIMEOUT_MS = 120;
const ARC_LUT_SAMPLES = 240;
const ARC_KEYFRAME_STEPS = 48;
const COVER_GROUP_PSEUDO = "::view-transition-group(song-play-cover)";
const COVER_PAIR_PSEUDO = "::view-transition-image-pair(song-play-cover)";
const SONG_PLAY_COVER_EASE = "cubic-bezier(0.32, 0.08, 0.48, 1)";

let activeTransition: ViewTransition | undefined;
let activeArcAnimation: Animation | undefined;
let activeSource: HTMLElement | undefined;
let activeCleanup: (() => void) | undefined;
let transitionSequence = 0;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function getVisibleRect(element: HTMLElement) {
  if (!element.isConnected) {
    return undefined;
  }
  const rect = element.getBoundingClientRect();
  if (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  ) {
    return rect;
  }
  return undefined;
}

function evaluateCubicBezier(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, u: number) {
  const m = 1 - u;
  const m2 = m * m;
  const u2 = u * u;
  return {
    x: m2 * m * p0.x + 3 * m2 * u * p1.x + 3 * m * u2 * p2.x + u2 * u * p3.x,
    y: m2 * m * p0.y + 3 * m2 * u * p1.y + 3 * m * u2 * p2.y + u2 * u * p3.y,
  };
}

function buildSongPlayArcKeyframes(
  sourceRect: DOMRect,
  targetRect: DOMRect,
): Keyframe[] | undefined {
  const x0 = sourceRect.left + sourceRect.width / 2;
  const y0 = sourceRect.top + sourceRect.height / 2;
  const x1 = targetRect.left + targetRect.width / 2;
  const y1 = targetRect.top + targetRect.height / 2;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const distance = Math.hypot(dx, dy);

  if (distance < 4) {
    return undefined;
  }

  const topY = Math.min(y0, y1);
  const apexHeight = sourceRect.height * 0.7 + targetRect.height * 0.3;
  const maxRise = Math.max(18, topY - apexHeight * 0.5 - 8);
  const targetRise = Math.min(clamp(30 + distance * 0.055, 34, 62), maxRise);

  // Give nearly vertical paths (e.g. list view) a wide outward bow into the roomier side of the viewport.
  const verticality = clamp(1 - Math.abs(dx) / 300, 0, 1);
  const midX = (x0 + x1) / 2;
  const bowDirection = window.innerWidth - midX >= midX ? 1 : -1;
  const desiredOutX = clamp(56 + distance * 0.09, 60, 120) * verticality;
  const marginX = Math.max(sourceRect.width, targetRect.width) * 0.5 + 16;
  const maxOutX =
    bowDirection > 0
      ? Math.max(0, window.innerWidth - marginX - Math.max(x0, x1))
      : Math.max(0, Math.min(x0, x1) - marginX);
  const outX = bowDirection * Math.min(desiredOutX, maxOutX);

  const liftY = targetRise * 1.95 + Math.max(0, dy) * 0.13;
  const p0: Point2D = { x: x0, y: y0 };
  const p1: Point2D = {
    x: x0 + dx * 0.3 + outX * 1.05,
    y: topY - liftY,
  };
  const p2: Point2D = {
    x: x0 + dx * 0.66 + outX * 1.15,
    y: topY + Math.max(0, dy) * 0.34 - targetRise * 0.15,
  };
  const p3: Point2D = { x: x1, y: y1 };

  // Reparameterize the cubic Bezier by arc length so velocity stays smooth and even across the entire arc.
  const points: Point2D[] = [p0];
  const lengths: number[] = [0];
  let previous = p0;
  let totalLength = 0;
  for (let i = 1; i <= ARC_LUT_SAMPLES; i += 1) {
    const point = evaluateCubicBezier(p0, p1, p2, p3, i / ARC_LUT_SAMPLES);
    totalLength += Math.hypot(point.x - previous.x, point.y - previous.y);
    lengths.push(totalLength);
    points.push(point);
    previous = point;
  }

  if (totalLength <= 0) {
    return undefined;
  }

  const keyframes: Keyframe[] = [];
  let cursor = 1;
  for (let step = 0; step <= ARC_KEYFRAME_STEPS; step += 1) {
    const s = step / ARC_KEYFRAME_STEPS;
    let offsetX = 0;
    let offsetY = 0;

    if (step > 0 && step < ARC_KEYFRAME_STEPS) {
      const targetLength = s * totalLength;
      while (cursor < ARC_LUT_SAMPLES && (lengths[cursor] ?? totalLength) < targetLength) {
        cursor += 1;
      }
      const prevLength = lengths[cursor - 1] ?? 0;
      const nextLength = lengths[cursor] ?? totalLength;
      const segLength = nextLength - prevLength;
      const ratio = segLength > 0 ? (targetLength - prevLength) / segLength : 0;
      const prevPoint = points[cursor - 1] ?? p0;
      const nextPoint = points[cursor] ?? p3;
      const curveX = prevPoint.x + (nextPoint.x - prevPoint.x) * ratio;
      const curveY = prevPoint.y + (nextPoint.y - prevPoint.y) * ratio;

      // Subtract the group's linear chord at progress s so the combined motion traces the exact arc.
      offsetX = Math.round((curveX - (x0 + dx * s)) * 100) / 100;
      offsetY = Math.round((curveY - (y0 + dy * s)) * 100) / 100;
    }

    keyframes.push({
      offset: s,
      transform: `translate3d(${offsetX}px, ${offsetY}px, 0)`,
    });
  }

  return keyframes;
}

function findCoverGroupAnimation() {
  return document
    .getAnimations()
    .find(
      (animation) =>
        animation.effect instanceof KeyframeEffect &&
        animation.effect.pseudoElement === COVER_GROUP_PSEUDO,
    );
}

function resolveSongPlayDuration(groupAnimation: Animation | undefined) {
  const timingDuration = groupAnimation?.effect?.getComputedTiming().duration;
  if (typeof timingDuration === "number" && Number.isFinite(timingDuration) && timingDuration > 0) {
    return timingDuration;
  }
  const cssValue = getComputedStyle(document.documentElement)
    .getPropertyValue("--vt-song-play-duration")
    .trim();
  const parsed = Number.parseFloat(cssValue);
  if (Number.isFinite(parsed) && parsed > 0) {
    return cssValue.endsWith("ms") ? parsed : parsed * 1000;
  }
  return window.matchMedia("(pointer: coarse)").matches ? 560 : 620;
}

function startSongPlayArcAnimation(keyframes: Keyframe[]) {
  try {
    const groupAnimation = findCoverGroupAnimation();
    const duration = resolveSongPlayDuration(groupAnimation);
    const arcAnimation = document.documentElement.animate(keyframes, {
      pseudoElement: COVER_PAIR_PSEUDO,
      duration,
      easing: SONG_PLAY_COVER_EASE,
      fill: "both",
    });
    if (groupAnimation?.startTime != null) {
      arcAnimation.startTime = groupAnimation.startTime;
    }
    activeArcAnimation = arcAnimation;
  } catch {
    // Fall back gracefully to the default linear view transition if pseudo-element WAAPI is unavailable.
  }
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
  activeArcAnimation?.cancel();
  activeArcAnimation = undefined;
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
  if (!activeTransition && !activeArcAnimation && !activeSource && !activeCleanup) {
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
  const sourceRect = source && canStartSongPlayTransition() ? getVisibleRect(source) : undefined;
  if (!source || !sourceRect) {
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
  let arcKeyframes: Keyframe[] | undefined;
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
      const targetRect = target ? getVisibleRect(target) : undefined;
      if (!target || !targetRect) {
        transition?.skipTransition();
        return;
      }
      arcKeyframes = buildSongPlayArcKeyframes(sourceRect, targetRect);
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
  transition.ready
    .then(() => {
      if (sequence !== transitionSequence || !arcKeyframes?.length) {
        return;
      }
      startSongPlayArcAnimation(arcKeyframes);
    })
    .catch(() => {});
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
