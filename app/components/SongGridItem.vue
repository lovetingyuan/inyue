<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";
import { Check, Play } from "@lucide/vue";
import { onLongPress, useTimeoutFn } from "@vueuse/core";
import MusicArtwork from "~/components/MusicArtwork.vue";
import PlayingBars from "~/components/PlayingBars.vue";
import SongActionMenu from "~/components/SongActionMenu.vue";
import type { SongLayoutPreference } from "~/types/song-layout";
import type { SongListItem } from "~~/shared/types/library";

defineOptions({ name: "SongGridItem" });

const props = defineProps<{
  layout: Exclude<SongLayoutPreference, "list">;
  song: SongListItem;
  coverUrl?: string;
  active: boolean;
  playing: boolean;
  playbackLoading: boolean;
  offline: boolean;
  cached: boolean;
  downloading: boolean;
  sharing: boolean;
}>();

const sizesByLayout = {
  grid: { contentGap: "gap-2", title: "text-xs", playback: "size-7" },
  "grid-medium": { contentGap: "gap-2.5", title: "text-sm", playback: "size-9" },
  "grid-large": { contentGap: "gap-3", title: "text-base", playback: "size-11" },
};

const emit = defineEmits<{
  play: [song: SongListItem, sourceCover?: HTMLElement];
  details: [SongListItem];
  edit: [SongListItem];
  playlists: [SongListItem];
  share: [SongListItem];
  download: [SongListItem];
  delete: [SongListItem];
}>();

const item = useTemplateRef<HTMLLIElement>("item");
const actionMenu = useTemplateRef("actionMenu");
const touchPressing = ref(false);
const suppressClick = ref(false);
const disabled = computed(() => props.offline && !props.cached);
const ariaDescription = computed(() =>
  disabled.value
    ? "音频未缓存"
    : [
        props.cached && "音频已缓存",
        props.active && (props.playbackLoading ? "正在加载" : props.playing && "正在播放"),
      ]
        .filter(Boolean)
        .join("，") || undefined,
);

const { start: scheduleClearSuppressClick, stop: cancelClearSuppressClick } = useTimeoutFn(
  () => {
    suppressClick.value = false;
  },
  150,
  { immediate: false },
);

function isMenuEvent(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("[data-song-action-menu]"));
}

function clearSuppressClick() {
  cancelClearSuppressClick();
  suppressClick.value = false;
}

onLongPress(
  item,
  (event) => {
    if (event.pointerType !== "touch" || isMenuEvent(event.target)) {
      return;
    }
    cancelClearSuppressClick();
    suppressClick.value = true;
    actionMenu.value?.openMenu({ fromLongPress: true });
  },
  {
    delay: 450,
    distanceThreshold: 10,
    onMouseUp(_duration, _distance, isLongPress, event) {
      if (isLongPress && event.pointerType === "touch") {
        scheduleClearSuppressClick();
      }
    },
  },
);

function handlePointerDown(event: PointerEvent) {
  if (event.pointerType === "touch" && !isMenuEvent(event.target)) {
    touchPressing.value = true;
  }
}

function handlePointerEnd(event: PointerEvent) {
  if (event.pointerType === "touch") {
    touchPressing.value = false;
  }
}

function handleClickCapture(event: MouseEvent) {
  if (!suppressClick.value || isMenuEvent(event.target)) {
    return;
  }
  clearSuppressClick();
  event.preventDefault();
  event.stopPropagation();
}

function handleContextMenu(event: MouseEvent) {
  if (isMenuEvent(event.target)) {
    return;
  }
  if (touchPressing.value || suppressClick.value) {
    event.preventDefault();
  }
}

function handlePlay(event: MouseEvent) {
  const cover =
    event.currentTarget instanceof Element
      ? event.currentTarget.querySelector<HTMLElement>("[data-song-cover]")
      : null;
  emit("play", props.song, cover ?? undefined);
}
</script>

<template>
  <li
    ref="item"
    class="group/song relative flex flex-col rounded-field p-1 select-none [-webkit-touch-callout:none] transition-colors duration-150"
    :class="
      active
        ? 'bg-primary/8'
        : 'hover:bg-base-200/70 has-[>:first-child:active]:bg-base-200/80 has-[>:first-child:active]:duration-0'
    "
    @pointerdown="handlePointerDown"
    @pointerup="handlePointerEnd"
    @pointercancel="handlePointerEnd"
    @click.capture="handleClickCapture"
    @contextmenu="handleContextMenu"
  >
    <button
      type="button"
      class="group flex w-full cursor-pointer flex-col rounded-lg text-center disabled:cursor-default"
      :class="sizesByLayout[layout].contentGap"
      :aria-label="`播放 ${song.title}`"
      :aria-busy="playbackLoading && active"
      :aria-current="active ? 'true' : undefined"
      :disabled="disabled"
      :aria-description="ariaDescription"
      @click="handlePlay"
    >
      <span class="relative block w-full overflow-hidden rounded-lg group-disabled:opacity-60">
        <MusicArtwork data-song-cover :src="coverUrl" class="w-full" />
        <span
          class="pointer-events-none absolute inset-0 grid place-items-center transition-opacity duration-150"
          :class="
            active && (playbackLoading || playing)
              ? 'bg-neutral/45 opacity-100'
              : disabled
                ? 'opacity-0'
                : 'bg-neutral/35 opacity-0 group-hover/song:opacity-100 pointer-coarse:hidden'
          "
          aria-hidden="true"
        >
          <span
            class="grid place-items-center rounded-full bg-neutral/75 text-neutral-content shadow-sm *:size-3/5"
            :class="sizesByLayout[layout].playback"
          >
            <span v-if="playbackLoading && active" class="loading loading-spinner" />
            <PlayingBars v-else-if="playing && active" />
            <Play v-else class="translate-x-px shrink-0" :stroke-width="1.8" fill="currentColor" />
          </span>
        </span>
        <span
          v-if="cached"
          class="absolute top-1 left-1 text-neutral-content drop-shadow-[0_1px_1px_var(--color-neutral)]"
          title="已缓存"
          aria-hidden="true"
        >
          <Check class="size-3.5" />
        </span>
      </span>
      <span
        class="line-clamp-2 w-full wrap-anywhere leading-tight font-medium group-disabled:opacity-65"
        :class="[sizesByLayout[layout].title, { 'text-primary': active }]"
        :title="song.title"
      >
        {{ song.title }}
      </span>
    </button>
    <SongActionMenu
      ref="actionMenu"
      variant="grid"
      :song="song"
      :offline="offline"
      :cached="cached"
      :downloading="downloading"
      :sharing="sharing"
      @details="emit('details', $event)"
      @edit="emit('edit', $event)"
      @playlists="emit('playlists', $event)"
      @share="emit('share', $event)"
      @download="emit('download', $event)"
      @delete="emit('delete', $event)"
    />
  </li>
</template>
