<script setup lang="ts">
import AsyncButton from "~/components/AsyncButton.vue";
import { usePlayerStore } from "~/stores/player";
import { showMusicDialog } from "~/utils/music-dialog";
import { useCoverQuery } from "~/composables/useLibraryQueries";
import PlayingBars from "~/components/PlayingBars.vue";
import MusicArtwork from "~/components/MusicArtwork.vue";
import { ref, useTemplateRef, watch } from "vue";
import { X } from "@lucide/vue";
import type { Track } from "~~/shared/types/library";

defineOptions({ name: "PlaybackQueueDialog" });
const props = defineProps<{
  shortcutsEnabled: boolean;
  queue: Track[];
  currentTrackId?: string;
  playing: boolean;
}>();
const player = usePlayerStore();
const selecting = ref(false);

const dialog = useTemplateRef("dialog");
const list = useTemplateRef("list");
const open = ref(false);
const { urls: covers } = useCoverQuery(() =>
  open.value ? props.queue.flatMap(({ coverId }) => (coverId ? [coverId] : [])) : [],
);

function scrollToCurrentTrack() {
  const container = list.value;
  if (!container) {
    return;
  }
  const activeItem = container.querySelector("[data-current-track]");
  if (!(activeItem instanceof HTMLElement)) {
    return;
  }
  container.scrollTop = Math.max(
    0,
    Math.round(activeItem.offsetTop - (container.clientHeight - activeItem.offsetHeight) / 2),
  );
}

watch(
  open,
  (isOpen) => {
    if (isOpen) {
      scrollToCurrentTrack();
    }
  },
  { flush: "post" },
);

async function play(trackId: string) {
  if (selecting.value) {
    return;
  }
  selecting.value = true;
  try {
    await player.playQueuedTrack(trackId);
    dialog.value?.close();
  } finally {
    selecting.value = false;
  }
}

defineExpose({
  open: () => {
    showMusicDialog(dialog.value);
    open.value = Boolean(dialog.value?.open);
  },
  close: () => dialog.value?.close(),
});
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom sm:modal-middle"
    aria-labelledby="queue-title"
    data-playback-shortcuts
    @cancel="selecting && $event.preventDefault()"
    @close="open = false"
  >
    <div
      class="modal-box safe-panel grid max-h-[75dvh] grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden"
    >
      <div class="flex items-center justify-between gap-2">
        <h2
          id="queue-title"
          class="text-lg font-bold"
          :tabindex="shortcutsEnabled ? -1 : undefined"
          :autofocus="shortcutsEnabled"
        >
          播放队列
          <span class="text-sm font-medium text-base-content/65">{{ queue.length }} 首</span>
        </h2>
        <form method="dialog">
          <button
            class="btn btn-ghost btn-circle btn-sm"
            aria-label="关闭播放队列"
            :disabled="selecting"
          >
            <X class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
          </button>
        </form>
      </div>
      <ol v-if="open" ref="list" class="relative grid content-start overflow-y-auto">
        <li
          v-for="item in queue"
          :key="item.id"
          :data-current-track="item.id === currentTrackId ? '' : undefined"
          class="min-w-0"
        >
          <AsyncButton
            class="btn btn-ghost flex h-auto w-full gap-3 p-2 text-left focus-visible:-outline-offset-2"
            :disabled="selecting"
            :aria-current="item.id === currentTrackId ? 'true' : undefined"
            :class="{ 'bg-primary/10': item.id === currentTrackId }"
            :action="() => play(item.id)"
          >
            <MusicArtwork :src="item.coverId ? covers[item.coverId] : item.coverUrl" class="w-9" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-semibold">{{ item.title }}</span>
              <span class="block truncate text-xs font-normal text-base-content/65">{{
                item.artist
              }}</span>
            </span>
            <PlayingBars
              v-if="playing && item.id === currentTrackId"
              class="size-4 shrink-0 text-primary mr-1"
            />
          </AsyncButton>
        </li>
      </ol>
    </div>
    <form method="dialog" class="modal-backdrop">
      <button aria-label="关闭播放队列" :disabled="selecting">关闭</button>
    </form>
  </dialog>
</template>
