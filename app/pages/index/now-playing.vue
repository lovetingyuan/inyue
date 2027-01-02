<script setup lang="ts">
import AsyncButton from "~/components/AsyncButton.vue";
import MusicArtwork from "~/components/MusicArtwork.vue";
import PlaybackModeMenu from "~/components/PlaybackModeMenu.vue";
import PlaybackProgress from "~/components/PlaybackProgress.vue";
import PlaybackSlider from "~/components/PlaybackSlider.vue";
import PlayPauseButton from "~/components/PlayPauseButton.vue";
import SleepTimerMenu from "~/components/SleepTimerMenu.vue";
import { useCoverQuery } from "~/composables/useLibraryQueries";
import { useSongDownload } from "~/composables/useSongDownload";
import { useSongShare } from "~/composables/useSongShare";
import { useAppStore } from "~/stores/app";
import { usePlayerStore } from "~/stores/player";
import { openSongDetailsDialogKey } from "~/utils/music-dialog";
import { getNowPlayingTransitionStyle } from "~/utils/now-playing-transition";
import { useHead, useRouter } from "#app";
import { definePageMeta } from "#imports";
import { ChevronDown, Share2, SkipBack, SkipForward, Volume2, VolumeX } from "@lucide/vue";
import { useAsyncState, useTimeoutFn } from "@vueuse/core";
import { storeToRefs } from "pinia";
import { computed, defineAsyncComponent, inject, nextTick, ref, useTemplateRef, watch } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { appName } from "~~/shared/app-brand";
import { parseLrc } from "~~/shared/lrc";
import type { PlaybackMode } from "~~/shared/types/library";

defineOptions({ name: "NowPlayingPage" });
definePageMeta({ name: "now-playing" });

const MusicLyrics = defineAsyncComponent(() => import("~/components/MusicLyrics.vue"));

const router = useRouter();
const app = useAppStore();
const player = usePlayerStore();
const { nowPlayingTransition: transitionState } = storeToRefs(app);
const {
  current: track,
  queue,
  mode,
  position,
  volume,
  ready,
  playing,
  loading,
  error,
} = storeToRefs(player);
const openSongDetails = inject(openSongDetailsDialogKey);

useHead({
  title: () => {
    const title = track.value?.title.trim();
    return title ? `${title} · ${appName}` : `正在播放 · ${appName}`;
  },
});

const currentCover = useCoverQuery(() => (track.value?.coverId ? [track.value.coverId] : []));
const coverUrl = computed(() => {
  const currentTrack = track.value;
  if (!currentTrack) {
    return undefined;
  }
  if (!currentTrack.coverId) {
    return currentTrack.coverUrl ?? undefined;
  }
  return currentCover.urls.value[currentTrack.coverId] ?? currentTrack.coverUrl ?? undefined;
});
const shortcutsEnabled = !app.native;
const muteLabel = computed(() => (volume.value === 0 ? "取消静音" : "静音"));
const changingMode = ref(false);
const { isLoading: refreshingQueue, executeImmediate: refreshQueue } = useAsyncState(
  player.refresh,
  undefined,
  { immediate: false },
);
const { download: downloadSong } = useSongDownload();
const { share: shareSong, sharingId } = useSongShare({ fallbackDownload: downloadSong });
const sharing = computed(() => Boolean(sharingId.value));

const progressBar = useTemplateRef("progressBar");
const modeMenu = useTemplateRef("modeMenu");
const sleepTimerMenu = useTemplateRef("sleepTimerMenu");
const coverToggle = useTemplateRef<HTMLElement>("coverToggle");
const lyricsToggle = useTemplateRef<HTMLButtonElement>("lyricsToggle");

const vtActive = computed(() => transitionState.value.target !== "none");
const hasLyrics = computed(() =>
  Boolean(track.value?.lyrics && parseLrc(track.value.lyrics).length),
);
const showLyrics = ref(false);
const animateFlip = ref(false);
const flipping = ref(false);
const useFlipStage = computed(() => hasLyrics.value && (showLyrics.value || flipping.value));
const showCoverAura = computed(
  () =>
    !vtActive.value && playing.value && (!(hasLyrics.value && showLyrics.value) || flipping.value),
);
const lyricPosition = computed(() => progressBar.value?.displayedPosition ?? position.value);
const scrubbing = computed(() => progressBar.value?.scrubbing ?? false);

const { start: scheduleLyrics, stop: cancelLyrics } = useTimeoutFn(
  () => void flipLyrics(document.activeElement === coverToggle.value),
  600,
  { immediate: false },
);

function resetLyricsView() {
  animateFlip.value = false;
  flipping.value = false;
  showLyrics.value = false;
}

function toggleLyrics(event: MouseEvent) {
  cancelLyrics();
  void flipLyrics(
    event.currentTarget instanceof HTMLElement && event.currentTarget.matches(":focus-visible"),
  );
}

async function flipLyrics(restoreFocus: boolean) {
  if (!hasLyrics.value || vtActive.value) {
    return;
  }
  animateFlip.value = true;
  flipping.value = true;
  showLyrics.value = !showLyrics.value;
  if (!restoreFocus) {
    return;
  }
  await nextTick();
  const nextTarget = showLyrics.value ? lyricsToggle.value : coverToggle.value;
  nextTarget?.focus({ preventScroll: true });
}

function handleFlipTransitionEnd(event: TransitionEvent) {
  if (event.target === event.currentTarget && event.propertyName === "transform") {
    flipping.value = false;
  }
}

watch([() => track.value?.id, hasLyrics], resetLyricsView);
watch(
  [vtActive, () => track.value?.id, hasLyrics],
  ([transitioning, trackId, lyricsAvailable]) => {
    cancelLyrics();
    if (trackId && !transitioning && lyricsAvailable) {
      scheduleLyrics();
    }
  },
  { immediate: true },
);
watch(
  [ready, () => track.value?.id],
  ([isReady, trackId]) => {
    if (import.meta.client && isReady && !trackId) {
      void router.replace("/");
    }
  },
  { immediate: true },
);

function leave() {
  modeMenu.value?.closeMenu();
  sleepTimerMenu.value?.closeMenu();
  if (window.history.state?.back) {
    router.back();
  } else {
    void router.replace("/");
  }
}

async function selectMode(nextMode: PlaybackMode) {
  if (changingMode.value || nextMode === mode.value) {
    return;
  }
  changingMode.value = true;
  try {
    await player.setMode(nextMode);
  } finally {
    changingMode.value = false;
  }
}

function shareCurrentTrack() {
  if (!track.value) {
    return Promise.resolve();
  }
  return shareSong(track.value);
}

function openDetails() {
  if (track.value) {
    openSongDetails?.(track.value, coverUrl.value);
  }
}

onBeforeRouteLeave(() => {
  modeMenu.value?.closeMenu();
  sleepTimerMenu.value?.closeMenu();
  progressBar.value?.resetPreview();
});
</script>

<template>
  <section
    data-vt-now-playing-page
    :data-vt-now-playing-cover-hidden="showLyrics || flipping ? '' : undefined"
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden max-md:fixed max-md:inset-0 max-md:z-30"
    aria-labelledby="now-playing-title"
  >
    <div
      aria-hidden="true"
      data-vt-now-playing-frame
      class="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div
        class="player-background relative size-full overflow-hidden bg-base-100"
        :style="getNowPlayingTransitionStyle(transitionState, 'page', 'panel')"
      />
    </div>
    <div
      class="relative flex min-h-0 flex-1 flex-col overflow-hidden max-md:pr-[var(--safe-area-inset-right,env(safe-area-inset-right,0px))] max-md:pb-[calc(1.5rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] max-md:pl-[var(--safe-area-inset-left,env(safe-area-inset-left,0px))] md:pb-6"
      :style="getNowPlayingTransitionStyle(transitionState, 'page', 'pageContent')"
    >
      <header
        class="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-2 pb-1 max-md:pt-[calc(0.5rem+var(--safe-area-inset-top,env(safe-area-inset-top,0px)))] sm:px-5 md:pt-3"
      >
        <button
          type="button"
          class="btn btn-ghost btn-circle min-h-11 min-w-11 justify-self-start"
          aria-label="收起正在播放"
          @click="leave"
        >
          <ChevronDown class="size-6 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        </button>
        <h1 id="now-playing-title" class="text-sm font-semibold text-base-content/70">正在播放</h1>
        <div v-if="track" class="flex items-center justify-end gap-1 justify-self-end">
          <SleepTimerMenu ref="sleepTimerMenu" />
          <AsyncButton
            class="btn btn-ghost btn-circle min-h-11 min-w-11"
            aria-label="分享歌曲"
            title="分享歌曲"
            :loading="sharing"
            :disabled="sharing"
            :action="shareCurrentTrack"
          >
            <template #icon>
              <Share2 class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
            </template>
          </AsyncButton>
        </div>
      </header>
      <div
        v-if="track"
        class="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain [container-type:size] px-6 py-2 sm:px-8"
      >
        <div class="player-layout m-auto grid w-full shrink-0 items-center">
          <div
            class="relative grid min-w-0 place-items-center"
            :class="useFlipStage && 'perspective-[1000px]'"
          >
            <div
              class="relative grid w-full place-items-center"
              :class="[
                useFlipStage && 'transform-3d',
                flipping && 'will-change-transform',
                animateFlip
                  ? 'transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]'
                  : 'transition-none',
                useFlipStage && showLyrics ? 'rotate-y-180' : useFlipStage && 'rotate-y-0',
              ]"
              @transitionend="handleFlipTransitionEnd"
            >
              <div
                class="col-start-1 row-start-1 grid w-full place-items-center"
                :class="[
                  useFlipStage && 'rotate-y-0 backface-hidden',
                  hasLyrics && showLyrics && 'pointer-events-none',
                ]"
                :inert="hasLyrics && showLyrics"
              >
                <component
                  :is="hasLyrics ? 'button' : 'div'"
                  ref="coverToggle"
                  :type="hasLyrics ? 'button' : undefined"
                  class="grid w-full max-w-(--cover-width) place-items-center rounded-[1.5rem]"
                  :class="
                    hasLyrics &&
                    'cursor-pointer select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary'
                  "
                  :aria-pressed="hasLyrics ? showLyrics : undefined"
                  :aria-label="hasLyrics ? '显示歌词' : undefined"
                  @click="hasLyrics && toggleLyrics($event)"
                >
                  <span
                    class="isolate block w-full [--aura-radius:1.5rem]"
                    :class="showCoverAura ? 'aura aura-dual text-primary' : 'p-0.5'"
                  >
                    <span class="inline-grid w-full align-top [@media(hover:hover)]:hover-3d">
                      <MusicArtwork
                        eager
                        data-vt-now-playing-cover
                        :src="coverUrl"
                        :style="getNowPlayingTransitionStyle(transitionState, 'page', 'cover')"
                        class="w-full rounded-[1.5rem]! cover-shadow"
                      />
                      <span v-for="zone in 8" :key="zone" aria-hidden="true" />
                    </span>
                  </span>
                </component>
              </div>
              <div
                v-if="hasLyrics && (useFlipStage || !vtActive)"
                v-show="useFlipStage"
                class="absolute inset-0 col-start-1 row-start-1 rotate-y-180 backface-hidden"
                :class="!showLyrics && 'pointer-events-none'"
                :inert="!showLyrics"
              >
                <button
                  ref="lyricsToggle"
                  type="button"
                  class="absolute inset-0 z-10 size-full cursor-pointer rounded-xl select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  :aria-pressed="showLyrics"
                  aria-label="显示封面"
                  @click="toggleLyrics($event)"
                />
                <MusicLyrics
                  :lyrics="track.lyrics"
                  :position="lyricPosition"
                  :scrubbing="scrubbing"
                  class="size-full"
                />
              </div>
            </div>
          </div>
          <div class="player-controls grid min-w-0 grid-cols-1">
            <div class="min-w-0">
              <button
                type="button"
                class="block w-fit max-w-full cursor-pointer rounded-field text-left select-none transition-opacity active:opacity-70 [@media(hover:hover)]:hover:opacity-75"
                :aria-label="`查看 ${track.title} 歌曲详情`"
                aria-haspopup="dialog"
                :title="track.title"
                :style="getNowPlayingTransitionStyle(transitionState, 'page', 'title')"
                @click="openDetails"
              >
                <span
                  class="block truncate text-(length:--title-size) leading-tight font-bold tracking-tight"
                >
                  {{ track.title }}
                </span>
              </button>
              <p class="mt-2 flex items-baseline gap-2 text-sm text-base-content/75 lg:text-base">
                <span
                  class="truncate"
                  :style="getNowPlayingTransitionStyle(transitionState, 'page', 'artist')"
                >
                  {{ track.artist }}<template v-if="track.album"> · 《{{ track.album }}》</template>
                </span>
                <span v-if="track.year != null" class="shrink-0 tabular-nums">
                  <span class="mr-1" aria-hidden="true">·</span>
                  {{ track.year }}年
                </span>
              </p>
            </div>
            <PlaybackProgress
              ref="progressBar"
              layout="stacked"
              :transition-state="transitionState"
              transition-owner="page"
            />
            <div class="flex items-center justify-center gap-6 sm:gap-8 lg:gap-11">
              <AsyncButton
                class="btn btn-ghost btn-circle btn-lg text-primary"
                aria-label="上一首"
                :aria-keyshortcuts="shortcutsEnabled ? 'Shift+ArrowLeft' : undefined"
                :title="shortcutsEnabled ? '上一首（Shift + ←）' : undefined"
                :style="getNowPlayingTransitionStyle(transitionState, 'page', 'prev')"
                :action="() => player.step(-1)"
              >
                <template #icon>
                  <SkipBack
                    class="size-6 shrink-0"
                    :stroke-width="1.8"
                    aria-hidden="true"
                    fill="currentColor"
                  />
                </template>
              </AsyncButton>
              <PlayPauseButton
                data-now-playing-play-pause
                class="btn btn-primary btn-circle relative size-16 border-0 shadow-lg shadow-primary/15 lg:size-[4.5rem]"
                icon-class="size-7"
                :playing="playing"
                :loading="loading"
                :shortcuts-enabled="shortcutsEnabled"
                :style="getNowPlayingTransitionStyle(transitionState, 'page', 'play')"
                :action="player.toggle"
              />
              <AsyncButton
                class="btn btn-ghost btn-circle btn-lg text-primary"
                aria-label="下一首"
                :aria-keyshortcuts="shortcutsEnabled ? 'Shift+ArrowRight' : undefined"
                :title="shortcutsEnabled ? '下一首（Shift + →）' : undefined"
                :style="getNowPlayingTransitionStyle(transitionState, 'page', 'next')"
                :action="() => player.step(1)"
              >
                <template #icon>
                  <SkipForward
                    class="size-6 shrink-0"
                    :stroke-width="1.8"
                    aria-hidden="true"
                    fill="currentColor"
                  />
                </template>
              </AsyncButton>
            </div>
            <div class="-ml-3 flex items-center justify-between gap-2">
              <PlaybackModeMenu
                ref="modeMenu"
                variant="labeled"
                :mode="mode"
                :can-loop="queue.length > 1"
                :changing="changingMode"
                @select="selectMode"
              />
              <div class="flex min-w-0 max-w-32 flex-1 items-center gap-1 text-primary">
                <AsyncButton
                  class="btn btn-ghost btn-circle size-11 shrink-0 text-primary"
                  :aria-label="muteLabel"
                  :title="muteLabel"
                  :style="getNowPlayingTransitionStyle(transitionState, 'page', 'mute')"
                  :action="player.toggleMute"
                >
                  <template #icon>
                    <component
                      :is="volume === 0 ? VolumeX : Volume2"
                      class="size-5"
                      aria-hidden="true"
                    />
                  </template>
                </AsyncButton>
                <PlaybackSlider
                  aria-label="音量"
                  data-playback-volume
                  class="min-w-0 flex-1"
                  :style="getNowPlayingTransitionStyle(transitionState, 'page', 'volume')"
                  :fill="volume"
                  max="1"
                  step="0.05"
                  :value="volume"
                  @input="player.setVolume"
                />
              </div>
            </div>
            <div
              v-if="error || refreshingQueue"
              class="flex items-center justify-between gap-2 text-sm text-error"
              role="alert"
            >
              {{ error }}
              <button
                class="btn btn-xs"
                :disabled="refreshingQueue"
                :aria-busy="refreshingQueue"
                @click="refreshQueue()"
              >
                <span
                  v-if="refreshingQueue"
                  class="loading loading-spinner loading-xs"
                  aria-hidden="true"
                />
                刷新队列
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.player-background {
  background-image:
    radial-gradient(
      ellipse at 10% 0%,
      color-mix(in oklab, var(--color-primary) 14%, transparent),
      transparent 58%
    ),
    radial-gradient(
      ellipse at 25% 90%,
      color-mix(in oklab, var(--color-primary) 18%, transparent),
      transparent 54%
    ),
    radial-gradient(
      ellipse at 100% 55%,
      color-mix(in oklab, var(--color-primary) 10%, transparent),
      transparent 65%
    );
}

.player-background::before,
.player-background::after {
  content: "";
  position: absolute;
  inset: 0;
  background:
    radial-gradient(
      ellipse 47% 24% at 48% 28%,
      color-mix(in oklab, var(--color-primary) 48%, transparent),
      transparent
    ),
    radial-gradient(
      ellipse 32% 30% at 66% 64%,
      color-mix(in oklab, var(--color-primary) 36%, transparent),
      transparent
    );
  animation: smoke-drift 11s ease-in-out -2s infinite alternate;
}

.player-background::after {
  rotate: 180deg;
  animation-duration: 15s;
  animation-delay: -10s;
}

@keyframes smoke-drift {
  from {
    transform: translate(-34%, -17%) rotate(-18deg);
    opacity: 0.8;
  }
  45% {
    transform: translate(29%, -6%) rotate(28deg) scale(1.2, 0.9);
    opacity: 0.85;
  }
  to {
    transform: translate(-24%, 30%) rotate(-34deg) scale(0.9, 1.15);
    opacity: 1;
  }
}

.cover-shadow {
  box-shadow:
    0 1.25rem 2.5rem -1rem color-mix(in oklab, var(--color-primary) 32%, transparent),
    0 0.5rem 1rem -0.5rem color-mix(in oklab, var(--color-primary) 24%, transparent);
}

.player-layout {
  --cover-width: clamp(8rem, min(22rem, 43dvh, 100cqh - 18rem), 94%);
  --title-size: clamp(1.375rem, 6vw, 1.875rem);
  max-width: 25rem;
  grid-template-columns: minmax(0, 1fr);
  row-gap: clamp(1.5rem, 4dvh, 3rem);
}

.player-controls {
  gap: clamp(0.75rem, 2.5dvh, 1.75rem);
}

@container (min-width: 52rem) or ((min-width: 30rem) and (orientation: landscape)) {
  .player-layout {
    --cover-width: min(100%, 94cqh);
    --title-size: clamp(1.5rem, 3.8cqw, 3rem);
    grid-template-columns: minmax(0, 0.93fr) minmax(0, 1fr);
    max-width: min(max(34rem, 84cqw), 72rem, 140dvh);
    column-gap: min(5cqw, 5rem);
  }

  .player-controls {
    gap: clamp(1rem, 3.8dvh, 2.5rem);
  }
}

@container (max-height: 26rem) and (orientation: landscape) {
  .player-layout {
    max-width: min(100%, 44rem);
    grid-template-columns: minmax(0, 0.93fr) minmax(16rem, 1fr);
    --title-size: 1.375rem;
  }
  .player-controls {
    gap: 0.5rem;
  }
}
@container (max-height: 14.5rem) and (orientation: landscape) {
  .player-controls {
    gap: 0.125rem;
  }
  [data-now-playing-play-pause] {
    width: 3.25rem;
    height: 3.25rem;
  }
}
</style>
