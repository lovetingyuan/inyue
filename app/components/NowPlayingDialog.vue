<script setup lang="ts">
import { showMusicDialog } from "~/utils/music-dialog";
import AsyncButton from "~/components/AsyncButton.vue";
import { usePlayerStore } from "~/stores/player";
import PlaybackSlider from "~/components/PlaybackSlider.vue";
import PlaybackProgress from "~/components/PlaybackProgress.vue";
import PlaybackModeMenu from "~/components/PlaybackModeMenu.vue";
import PlayPauseButton from "~/components/PlayPauseButton.vue";
import SleepTimerMenu from "~/components/SleepTimerMenu.vue";
import MusicArtwork from "~/components/MusicArtwork.vue";
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import { ChevronDown, Share2, SkipBack, SkipForward, Volume2, VolumeX } from "@lucide/vue";
import { useTimeoutFn } from "@vueuse/core";
import { storeToRefs } from "pinia";
import { useSongDownload } from "~/composables/useSongDownload";
import { useSongShare } from "~/composables/useSongShare";
import {
  canStartNowPlayingTransition,
  getNowPlayingTransitionStyle,
  waitForNowPlayingCoverReady,
} from "~/utils/now-playing-transition";
import { cancelSongPlayTransition } from "~/utils/song-play-transition";
import type { NowPlayingTransitionState } from "~/types/now-playing-transition";
import type { PlaybackMode } from "~~/shared/types/library";
import { parseLrc } from "~~/shared/lrc";

defineOptions({ name: "NowPlayingDialog" });
const MusicLyrics = defineAsyncComponent(() => import("~/components/MusicLyrics.vue"));
defineProps<{
  coverUrl?: string;
  shortcutsEnabled: boolean;
  refreshingQueue: boolean;
  changingMode: boolean;
  muteLabel: string;
  toggleMute: () => Promise<void>;
}>();
const emit = defineEmits<{
  selectMode: [mode: PlaybackMode];
  refreshQueue: [];
  details: [];
}>();

const dialogOpen = defineModel<boolean>("open", { default: false });
const transitionState = defineModel<NowPlayingTransitionState>("transitionState", {
  required: true,
});
const player = usePlayerStore();
const {
  current: track,
  queue,
  mode,
  position,
  volume,
  playing,
  loading,
  error,
} = storeToRefs(player);
const { download: downloadSong } = useSongDownload();
const { share: shareSong, sharingId } = useSongShare({ fallbackDownload: downloadSong });
const sharing = computed(() => Boolean(sharingId.value));
const dialog = useTemplateRef("dialog");
const modalBox = useTemplateRef("modalBox");
const progressBar = useTemplateRef("progressBar");
const playPauseButton = useTemplateRef("playPauseButton");
const modeMenu = useTemplateRef("modeMenu");
const sleepTimerMenu = useTemplateRef("sleepTimerMenu");
const coverToggle = useTemplateRef<HTMLElement>("coverToggle");
const lyricsToggle = useTemplateRef<HTMLButtonElement>("lyricsToggle");
const contentMounted = ref(false);
const vtActive = ref(false);
const hasLyrics = computed(() =>
  Boolean(track.value?.lyrics && parseLrc(track.value.lyrics).length),
);
const showLyrics = ref(false);
const animateFlip = ref(false);
const flipping = ref(false);
const useFlipStage = computed(() => hasLyrics.value && (showLyrics.value || flipping.value));
const showCoverAura = computed(
  () =>
    contentMounted.value &&
    !vtActive.value &&
    playing.value &&
    (!(hasLyrics.value && showLyrics.value) || flipping.value),
);
const lyricPosition = computed(() => progressBar.value?.displayedPosition ?? position.value);
const scrubbing = computed(() => progressBar.value?.scrubbing ?? false);
const { start: scheduleUnmount, stop: cancelUnmount } = useTimeoutFn(finishClose, 350, {
  immediate: false,
});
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
  if (!dialog.value?.open || !hasLyrics.value || vtActive.value) {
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
  [dialogOpen, vtActive, () => track.value?.id, hasLyrics],
  ([open, transitioning, , lyricsAvailable]) => {
    cancelLyrics();
    if (open && !transitioning && lyricsAvailable) {
      scheduleLyrics();
    }
  },
);

function resetTransition() {
  vtActive.value = false;
  transitionState.value = { target: "none", includeCover: false };
  delete document.documentElement.dataset.vtNowPlaying;
}

function finishClose() {
  cancelUnmount();
  modeMenu.value?.closeMenu();
  sleepTimerMenu.value?.closeMenu();
  if (dialogOpen.value) {
    return;
  }
  contentMounted.value = false;
  resetLyricsView();
}

function handleBoxTransitionEnd(event: TransitionEvent) {
  if (
    event.target === event.currentTarget &&
    event.propertyName === "translate" &&
    !dialogOpen.value &&
    !vtActive.value
  ) {
    finishClose();
  }
}

async function open() {
  if (dialog.value?.open || vtActive.value) {
    return;
  }
  cancelUnmount();
  resetLyricsView();
  if (!track.value || !canStartNowPlayingTransition()) {
    contentMounted.value = true;
    dialogOpen.value = true;
    showMusicDialog(dialog.value);
    return;
  }

  cancelSongPlayTransition();
  vtActive.value = true;
  contentMounted.value = true;
  await nextTick();
  await waitForNowPlayingCoverReady(dialog.value);

  if (!dialog.value || !track.value || dialog.value.open) {
    finishClose();
    resetTransition();
    return;
  }

  if (!canStartNowPlayingTransition()) {
    resetTransition();
    dialogOpen.value = true;
    showMusicDialog(dialog.value);
    return;
  }

  document.documentElement.dataset.vtNowPlaying = "open";
  transitionState.value = { target: "player", includeCover: true };
  await nextTick();

  if (!dialog.value || !track.value || dialog.value.open) {
    finishClose();
    resetTransition();
    return;
  }

  try {
    const transition = document.startViewTransition(async () => {
      transitionState.value = { target: "dialog", includeCover: true };
      dialogOpen.value = true;
      await nextTick();
      showMusicDialog(dialog.value);
    });
    transition.ready.catch(() => {});
    await transition.finished;
  } catch {
    dialogOpen.value = true;
    showMusicDialog(dialog.value);
  } finally {
    resetTransition();
  }
}

async function requestClose() {
  if (!dialog.value?.open || vtActive.value) {
    return;
  }
  modeMenu.value?.closeMenu();
  sleepTimerMenu.value?.closeMenu();
  if (!track.value || !canStartNowPlayingTransition()) {
    dialog.value.close();
    return;
  }

  const includeCover = !showLyrics.value && !flipping.value;
  cancelSongPlayTransition();
  cancelUnmount();
  vtActive.value = true;
  document.documentElement.dataset.vtNowPlaying = "close";
  transitionState.value = { target: "dialog", includeCover };
  await nextTick();

  if (!dialog.value?.open) {
    resetTransition();
    return;
  }

  try {
    const transition = document.startViewTransition(async () => {
      transitionState.value = { target: "player", includeCover };
      progressBar.value?.resetPreview();
      dialogOpen.value = false;
      contentMounted.value = false;
      resetLyricsView();
      await nextTick();
      dialog.value?.close();
    });
    transition.ready.catch(() => {});
    await transition.finished;
  } catch {
    if (dialog.value?.open) {
      dialog.value.close();
    }
    dialogOpen.value = false;
    contentMounted.value = false;
    resetLyricsView();
  } finally {
    resetTransition();
  }
}

function handleCancel(event: Event) {
  if (vtActive.value) {
    event.preventDefault();
    return;
  }
  if (!track.value || !canStartNowPlayingTransition()) {
    return;
  }
  event.preventDefault();
  void requestClose();
}

function handleClose() {
  progressBar.value?.resetPreview();
  dialogOpen.value = false;
  if (vtActive.value) {
    return;
  }
  const duration = modalBox.value
    ? Number.parseFloat(getComputedStyle(modalBox.value).transitionDuration)
    : 0;
  if (!duration) {
    finishClose();
    return;
  }
  scheduleUnmount();
}

onBeforeUnmount(() => {
  if (vtActive.value) {
    resetTransition();
  }
});

function shareCurrentTrack() {
  if (!track.value) {
    return Promise.resolve();
  }
  return shareSong(track.value);
}

function focusPlayPause() {
  if (!dialogOpen.value || !dialog.value?.open || !contentMounted.value || !playPauseButton.value) {
    return false;
  }
  playPauseButton.value.focus();
  return true;
}

defineExpose({
  open,
  close: () => {
    sleepTimerMenu.value?.closeMenu();
    dialog.value?.close();
  },
  focusPlayPause,
});
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom sm:place-items-center"
    aria-labelledby="now-playing-title"
    data-playback-shortcuts
    :data-vt-active="vtActive ? '' : undefined"
    @cancel="handleCancel"
    @close="handleClose"
  >
    <div
      ref="modalBox"
      class="modal-box relative flex h-dvh max-h-dvh w-screen max-w-none flex-col overflow-visible rounded-none bg-transparent p-0 shadow-none sm:h-auto sm:max-h-[90dvh] sm:w-md sm:rounded-box"
      @transitionend="handleBoxTransitionEnd"
    >
      <div
        aria-hidden="true"
        data-vt-now-playing-frame
        class="pointer-events-none absolute inset-0 overflow-hidden rounded-none shadow-none sm:rounded-box sm:shadow-2xl"
      >
        <div
          class="size-full bg-base-100 bg-linear-to-b from-primary/35 via-primary/15 via-45% to-transparent to-85%"
          :style="getNowPlayingTransitionStyle(transitionState, 'dialog', 'panel')"
        />
      </div>
      <div
        class="safe-panel relative flex min-h-0 flex-auto flex-col overflow-hidden rounded-none sm:rounded-box"
        :style="getNowPlayingTransitionStyle(transitionState, 'dialog', 'dialogContent')"
      >
        <header
          class="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-[calc(0.5rem+var(--safe-area-inset-top,env(safe-area-inset-top,0px)))] pb-1 sm:px-5 sm:pt-3"
        >
          <button
            type="button"
            class="btn btn-ghost btn-circle min-h-11 min-w-11 justify-self-start"
            aria-label="收起正在播放"
            @click="requestClose"
          >
            <ChevronDown class="size-6 shrink-0" :stroke-width="1.8" aria-hidden="true" />
          </button>
          <h2
            id="now-playing-title"
            class="text-sm font-semibold text-base-content/70"
            :tabindex="shortcutsEnabled ? -1 : undefined"
            :autofocus="shortcutsEnabled"
          >
            正在播放
          </h2>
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
          v-if="contentMounted && track"
          class="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-6 pt-5 pb-2.5 sm:px-8"
        >
          <div class="m-auto grid w-full max-w-sm shrink-0 gap-[clamp(0.875rem,2.2dvh,1.375rem)]">
            <div
              class="relative grid place-items-center [--cover-width:min(18rem,42dvh)] sm:[--cover-width:min(16.5rem,36dvh)]"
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
                          :style="getNowPlayingTransitionStyle(transitionState, 'dialog', 'cover')"
                          class="w-full rounded-[1.5rem]! shadow-xl shadow-base-content/15 ring-1 ring-base-content/8"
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
            <div class="mt-4 min-w-0">
              <button
                type="button"
                class="block w-fit max-w-full cursor-pointer rounded-field text-left select-none transition-opacity active:opacity-70 [@media(hover:hover)]:hover:opacity-75"
                :aria-label="`查看 ${track.title} 歌曲详情`"
                aria-haspopup="dialog"
                :title="track.title"
                :style="getNowPlayingTransitionStyle(transitionState, 'dialog', 'title')"
                @click="emit('details')"
              >
                <span
                  class="block truncate text-[clamp(1.375rem,5vw,1.625rem)] leading-tight font-bold tracking-tight"
                >
                  {{ track.title }}
                </span>
              </button>
              <p class="mt-2 flex items-baseline gap-2 text-sm text-base-content/70">
                <span
                  class="truncate"
                  :style="getNowPlayingTransitionStyle(transitionState, 'dialog', 'artist')"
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
              transition-owner="dialog"
            />
            <div class="flex items-center justify-center gap-6 sm:gap-8">
              <AsyncButton
                class="btn btn-ghost btn-circle btn-lg"
                aria-label="上一首"
                :aria-keyshortcuts="shortcutsEnabled ? 'Shift+ArrowLeft' : undefined"
                :title="shortcutsEnabled ? '上一首（Shift + ←）' : undefined"
                :style="getNowPlayingTransitionStyle(transitionState, 'dialog', 'prev')"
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
                ref="playPauseButton"
                class="btn btn-primary btn-circle relative size-16 shadow-lg shadow-primary/20"
                icon-class="size-7"
                :playing="playing"
                :loading="loading"
                :shortcuts-enabled="shortcutsEnabled"
                :style="getNowPlayingTransitionStyle(transitionState, 'dialog', 'play')"
                :action="player.toggle"
              />
              <AsyncButton
                class="btn btn-ghost btn-circle btn-lg"
                aria-label="下一首"
                :aria-keyshortcuts="shortcutsEnabled ? 'Shift+ArrowRight' : undefined"
                :title="shortcutsEnabled ? '下一首（Shift + →）' : undefined"
                :style="getNowPlayingTransitionStyle(transitionState, 'dialog', 'next')"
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
            <div class="flex items-center justify-between gap-3 rounded-2xl bg-base-200/75 p-1">
              <PlaybackModeMenu
                ref="modeMenu"
                variant="labeled"
                :mode="mode"
                :can-loop="queue.length > 1"
                :changing="changingMode"
                @select="emit('selectMode', $event)"
              />
              <div
                class="flex min-w-0 max-w-32 flex-1 items-center gap-1 pr-3 text-base-content/70"
              >
                <AsyncButton
                  class="btn btn-ghost btn-circle btn-sm shrink-0"
                  :aria-label="muteLabel"
                  :title="muteLabel"
                  :action="toggleMute"
                >
                  <template #icon>
                    <component
                      :is="volume === 0 ? VolumeX : Volume2"
                      class="size-4"
                      aria-hidden="true"
                    />
                  </template>
                </AsyncButton>
                <PlaybackSlider
                  aria-label="音量"
                  data-playback-volume
                  class="min-w-0 flex-1"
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
                @click="emit('refreshQueue')"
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
    <div class="modal-backdrop">
      <button type="button" tabindex="-1" aria-label="收起正在播放" @click="requestClose">
        关闭
      </button>
    </div>
  </dialog>
</template>
