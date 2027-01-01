<script setup lang="ts">
import { useAppStore } from "~/stores/app";
import AsyncButton from "~/components/AsyncButton.vue";
import { useCoverQuery } from "~/composables/useLibraryQueries";
import { usePlayerStore } from "~/stores/player";
import PlaybackSlider from "~/components/PlaybackSlider.vue";
import PlaybackQueueDialog from "~/components/PlaybackQueueDialog.vue";
import PlaybackProgress from "~/components/PlaybackProgress.vue";
import PlaybackModeMenu from "~/components/PlaybackModeMenu.vue";
import PlayPauseButton from "~/components/PlayPauseButton.vue";
import MusicArtwork from "~/components/MusicArtwork.vue";
import { computed, ref, useTemplateRef, watch } from "vue";
import { ListMusic, SkipBack, SkipForward, Volume2, VolumeX } from "@lucide/vue";
import {
  useAsyncState,
  useDocumentVisibility,
  useEventListener,
  useWindowFocus,
} from "@vueuse/core";
import { NuxtLink } from "#components";
import { useHead, useRoute } from "#app";
import { storeToRefs } from "pinia";
import { appName } from "~~/shared/app-brand";
import { getNowPlayingTransitionStyle } from "~/utils/now-playing-transition";
import type { PlaybackMode } from "~~/shared/types/library";

defineOptions({ name: "LibraryPlayer" });

const app = useAppStore();
const player = usePlayerStore();
const route = useRoute();
const { nowPlayingTransition } = storeToRefs(app);
const { current: track, queue, volume, playing, loading, mode, error } = storeToRefs(player);
const isNowPlayingRoute = computed(() => route.name === "now-playing");
useHead(
  {
    title: () => {
      const title = playing.value ? track.value?.title.trim() : "";
      return title ? `${title} · ${appName}` : undefined;
    },
  },
  { tagPriority: "high" },
);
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
const { isLoading: refreshingQueue, executeImmediate: refreshQueue } = useAsyncState(
  player.refresh,
  undefined,
  { immediate: false },
);
const playPauseButton = useTemplateRef("playPauseButton");
const modeMenu = useTemplateRef("modeMenu");
const queueDialog = useTemplateRef("queueDialog");
const muteLabel = computed(() => (volume.value === 0 ? "取消静音" : "静音"));
let pendingPlayFocus = false;
const changingMode = ref(false);

watch(
  () => track.value?.id,
  (trackId) => {
    if (trackId) {
      return;
    }
    pendingPlayFocus = false;
    modeMenu.value?.closeMenu();
    queueDialog.value?.close();
  },
  { flush: "sync" },
);

function shouldSkipAutoFocus(allowSlider = false) {
  if (
    !import.meta.client ||
    app.native ||
    !track.value ||
    app.drawerOpen ||
    document.visibilityState !== "visible" ||
    !document.hasFocus() ||
    document.querySelector("dialog[open]:not([data-playback-shortcuts])")
  ) {
    return true;
  }
  const active = document.activeElement;
  const skipSelector = allowSlider
    ? 'input:not([type="range"]), textarea, select, [role="textbox"], [role="combobox"], [popover]:popover-open'
    : 'input, textarea, select, [role="textbox"], [role="combobox"], [role="slider"], [popover]:popover-open';
  return Boolean(
    active &&
    ((active instanceof HTMLElement && active.isContentEditable) || active.closest(skipSelector)),
  );
}

function focusPlayPauseButton(options?: { allowSlider?: boolean; deferIfQueueOpen?: boolean }) {
  const { allowSlider = false, deferIfQueueOpen = false } = options ?? {};
  if (shouldSkipAutoFocus(allowSlider)) {
    return;
  }
  if (queueDialog.value?.isOpen()) {
    if (deferIfQueueOpen) {
      pendingPlayFocus = true;
    }
    return;
  }
  if (isNowPlayingRoute.value) {
    document
      .querySelector<HTMLButtonElement>("[data-now-playing-play-pause]")
      ?.focus({ preventScroll: true });
    return;
  }
  playPauseButton.value?.focus();
}

function handleQueueDialogClose() {
  if (!pendingPlayFocus) {
    return;
  }
  pendingPlayFocus = false;
  if (playing.value) {
    focusPlayPauseButton();
  }
}

watch(
  [playing, () => track.value?.id],
  ([isPlaying, trackId], [wasPlaying, previousTrackId]) => {
    if (!isPlaying) {
      pendingPlayFocus = false;
      return;
    }
    if (wasPlaying && trackId === previousTrackId) {
      return;
    }
    focusPlayPauseButton({ deferIfQueueOpen: true });
  },
  { flush: "post" },
);

if (shortcutsEnabled) {
  const visibility = useDocumentVisibility();
  const windowFocused = useWindowFocus();

  watch(
    [visibility, windowFocused],
    ([docVisibility, focused], [prevVisibility, prevFocused]) => {
      if (docVisibility !== "visible") {
        return;
      }
      if (prevVisibility === "visible" && prevFocused) {
        return;
      }
      if (focused || document.hasFocus()) {
        focusPlayPauseButton({ allowSlider: true });
      }
    },
    { flush: "sync" },
  );

  useEventListener("pageshow", (event) => {
    if (event.persisted) {
      focusPlayPauseButton({ allowSlider: true });
    }
  });

  useEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }

    const toggle = !event.shiftKey && event.key === " ";
    const step = event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight");
    if (
      !(toggle || step) ||
      !track.value ||
      app.drawerOpen ||
      document.visibilityState !== "visible"
    ) {
      return;
    }

    const active = document.activeElement;
    if (
      (active instanceof HTMLElement && active.isContentEditable) ||
      active?.closest(
        'input, textarea, select, [role="textbox"], [role="combobox"], [role="slider"]',
      ) ||
      (toggle && active?.closest('button, a[href], summary, [role="button"]')) ||
      (step && document.getSelection()?.isCollapsed === false) ||
      document.querySelector("dialog[open]:not([data-playback-shortcuts])")
    ) {
      return;
    }

    event.preventDefault();
    if (event.repeat) {
      return;
    }
    if (toggle) {
      void player.toggle();
    } else {
      void player.step(event.key === "ArrowLeft" ? -1 : 1);
    }
  });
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
</script>

<template>
  <footer
    v-if="!isNowPlayingRoute && (track || error || refreshingQueue)"
    data-vt-route-player
    data-vt-song-play-player
    class="@container/player relative shrink-0 bg-base-100"
  >
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-x-0 bottom-full h-8 bg-linear-to-t from-base-100 via-base-100/60 to-transparent"
    />
    <div class="px-3 py-2 @min-[40rem]/player:px-4 @min-[40rem]/player:pb-3">
      <div
        v-if="error || refreshingQueue"
        role="alert"
        class="alert alert-error alert-soft mb-2 text-sm"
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
      <div v-if="track" data-drawer-gesture-ignore data-vt-now-playing-player class="relative">
        <div
          aria-hidden="true"
          data-vt-now-playing-frame
          class="pointer-events-none absolute inset-0 overflow-hidden rounded-box shadow-md"
        >
          <div
            class="size-full bg-player-background"
            :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'panel')"
          />
        </div>
        <div
          class="relative grid grid-cols-[minmax(0,1fr)_auto_6rem] items-center gap-x-2 gap-y-1 px-2.5 pt-3 pb-1.5 text-neutral-content @min-[40rem]/player:px-4 @min-[48rem]/player:grid-cols-[minmax(0,1fr)_minmax(14rem,1.4fr)_minmax(0,1fr)] @min-[48rem]/player:pb-3"
          :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'playerContent')"
        >
          <NuxtLink
            :to="{ name: 'now-playing' }"
            class="flex min-w-0 cursor-pointer items-center gap-3 rounded-field text-left"
            aria-label="打开正在播放"
          >
            <MusicArtwork
              eager
              data-vt-now-playing-cover
              data-vt-song-play-target
              :src="coverUrl"
              class="w-11"
              :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'cover')"
            />
            <span class="min-w-0 flex-1">
              <span
                class="block w-fit max-w-full truncate text-base font-semibold"
                :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'title')"
              >
                {{ track.title }}
              </span>
              <span
                class="block w-fit max-w-full truncate text-xs text-neutral-content/75"
                :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'artist')"
              >
                {{ track.artist }}
              </span>
            </span>
          </NuxtLink>
          <div
            class="contents @min-[48rem]/player:flex @min-[48rem]/player:flex-col @min-[48rem]/player:items-center"
          >
            <div
              class="flex items-center gap-0.5 @max-[48rem]/player:col-span-2 @min-[48rem]/player:gap-2"
            >
              <AsyncButton
                class="btn btn-ghost btn-circle text-neutral-content hover:bg-neutral-content/14"
                aria-label="上一首"
                :aria-keyshortcuts="shortcutsEnabled ? 'Shift+ArrowLeft' : undefined"
                :title="shortcutsEnabled ? '上一首（Shift + ←）' : undefined"
                :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'prev')"
                :action="() => player.step(-1)"
              >
                <template #icon>
                  <SkipBack
                    class="size-4 shrink-0"
                    :stroke-width="1.8"
                    aria-hidden="true"
                    fill="currentColor"
                  />
                </template>
              </AsyncButton>
              <PlayPauseButton
                ref="playPauseButton"
                class="btn btn-circle relative size-10 border-0 bg-neutral-content text-player-background hover:bg-neutral-content/90"
                icon-class="size-5"
                :playing="playing"
                :loading="loading"
                :shortcuts-enabled="shortcutsEnabled"
                :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'play')"
                :action="player.toggle"
              />
              <AsyncButton
                class="btn btn-ghost btn-circle text-neutral-content hover:bg-neutral-content/14"
                aria-label="下一首"
                :aria-keyshortcuts="shortcutsEnabled ? 'Shift+ArrowRight' : undefined"
                :title="shortcutsEnabled ? '下一首（Shift + →）' : undefined"
                :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'next')"
                :action="() => player.step(1)"
              >
                <template #icon>
                  <SkipForward
                    class="size-4 shrink-0"
                    :stroke-width="1.8"
                    aria-hidden="true"
                    fill="currentColor"
                  />
                </template>
              </AsyncButton>
              <PlaybackModeMenu
                ref="modeMenu"
                :mode="mode"
                :can-loop="queue.length > 1"
                :changing="changingMode"
                @select="selectMode"
              />
              <button
                type="button"
                class="btn btn-ghost btn-circle text-neutral-content hover:bg-neutral-content/14 @min-[48rem]/player:hidden"
                aria-label="播放队列"
                aria-haspopup="dialog"
                @click="queueDialog?.open()"
              >
                <ListMusic class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
              </button>
            </div>
            <PlaybackProgress
              layout="inline"
              :transition-state="nowPlayingTransition"
              transition-owner="player"
              class="@max-[48rem]/player:col-span-2 @min-[48rem]/player:-mb-1.5"
            />
          </div>
          <div class="flex min-w-0 items-center justify-end @min-[48rem]/player:gap-2">
            <div class="flex min-w-0 items-center gap-1">
              <AsyncButton
                class="btn btn-ghost btn-circle btn-sm shrink-0 text-neutral-content hover:bg-neutral-content/14 @max-[48rem]/player:-my-1"
                :aria-label="muteLabel"
                :title="muteLabel"
                :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'mute')"
                :action="player.toggleMute"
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
                class="w-18 min-w-0 text-neutral-content"
                :style="getNowPlayingTransitionStyle(nowPlayingTransition, 'player', 'volume')"
                :fill="volume"
                max="1"
                step="0.05"
                :value="volume"
                @input="player.setVolume"
              />
            </div>
            <button
              type="button"
              class="btn btn-ghost btn-circle hidden text-neutral-content hover:bg-neutral-content/14 @min-[48rem]/player:inline-flex"
              aria-label="播放队列"
              aria-haspopup="dialog"
              @click="queueDialog?.open()"
            >
              <ListMusic class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </footer>

  <PlaybackQueueDialog
    ref="queueDialog"
    :shortcuts-enabled="shortcutsEnabled"
    :queue="queue"
    :current-track-id="track?.id"
    :playing="playing"
    @close="handleQueueDialogClose"
  />
</template>
