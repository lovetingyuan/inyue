<script setup lang="ts">
import { computed, onScopeDispose, ref, useId, useTemplateRef } from "vue";
import { Download, Ellipsis, Info, ListPlus, Pencil, Share2, Trash2 } from "@lucide/vue";
import type { SongLayout } from "~/types/song-layout";
import type { SongListItem } from "~~/shared/types/library";

defineOptions({ name: "SongActionMenu" });

const props = withDefaults(
  defineProps<{
    song: SongListItem;
    offline: boolean;
    cached: boolean;
    downloading: boolean;
    sharing: boolean;
    variant?: SongLayout;
  }>(),
  { variant: "list" },
);

const emit = defineEmits<{
  details: [SongListItem];
  edit: [SongListItem];
  playlists: [SongListItem];
  share: [SongListItem];
  download: [SongListItem];
  delete: [SongListItem];
}>();

const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
const menuId = `song-menu-${rawId}`;
const anchorName = `--${menuId}`;
const menu = useTemplateRef<HTMLElement>("menu");
const open = ref(false);
const downloadDisabled = computed(() => props.downloading || (props.offline && !props.cached));
const shareDisabled = computed(() => props.sharing || (props.offline && !props.cached));
const triggerClass = computed(() => {
  if (props.variant !== "grid") {
    return "btn btn-ghost btn-circle btn-sm mr-1 shrink-0";
  }
  const active = open.value || props.downloading || props.sharing;
  return [
    "btn btn-circle btn-xs absolute top-1 right-1 z-10 size-6 min-h-0 border-0 bg-neutral/70 text-neutral-content backdrop-blur-xs transition-opacity duration-150 hover:bg-neutral/85",
    active
      ? "pointer-events-auto opacity-100"
      : "pointer-events-none opacity-0 group-hover/song:pointer-events-auto group-hover/song:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100",
  ];
});

let reopenOnLightDismiss = false;
let releaseListenerController: AbortController | undefined;

function clearReleasePreservation() {
  reopenOnLightDismiss = false;
  releaseListenerController?.abort();
  releaseListenerController = undefined;
}

function openMenu(options: { fromLongPress?: boolean } = {}) {
  const element = menu.value;
  if (!element) {
    return;
  }
  clearReleasePreservation();
  if (options.fromLongPress) {
    const controller = new AbortController();
    releaseListenerController = controller;
    const armReopenOnRelease = () => {
      releaseListenerController = undefined;
      controller.abort();
      if (!menu.value?.matches(":popover-open")) {
        return;
      }
      reopenOnLightDismiss = true;
      queueMicrotask(() => {
        reopenOnLightDismiss = false;
      });
    };
    window.addEventListener("pointerup", armReopenOnRelease, {
      once: true,
      capture: true,
      signal: controller.signal,
    });
    window.addEventListener("pointercancel", clearReleasePreservation, {
      once: true,
      capture: true,
      signal: controller.signal,
    });
  }
  if (!element.matches(":popover-open")) {
    element.showPopover();
  }
}

function closeMenu() {
  clearReleasePreservation();
  const element = menu.value;
  if (element?.matches(":popover-open")) {
    element.hidePopover();
  }
}

function handleBeforeToggle(event: ToggleEvent) {
  if (!reopenOnLightDismiss || event.newState !== "closed") {
    return;
  }
  reopenOnLightDismiss = false;
  queueMicrotask(() => {
    const element = menu.value;
    if (element && !element.matches(":popover-open")) {
      element.showPopover();
    }
  });
}

function syncOpenState() {
  open.value = Boolean(menu.value?.matches(":popover-open"));
}

onScopeDispose(clearReleasePreservation);

defineExpose({ openMenu, closeMenu });

function select(action: "details" | "edit" | "playlists" | "share" | "download" | "delete") {
  closeMenu();
  switch (action) {
    case "details":
      emit("details", props.song);
      break;
    case "edit":
      emit("edit", props.song);
      break;
    case "playlists":
      emit("playlists", props.song);
      break;
    case "share":
      emit("share", props.song);
      break;
    case "download":
      emit("download", props.song);
      break;
    case "delete":
      emit("delete", props.song);
      break;
  }
}
</script>

<template>
  <button
    type="button"
    data-song-action-menu
    :class="triggerClass"
    :aria-label="`${song.title} 更多操作`"
    aria-haspopup="menu"
    :aria-expanded="open"
    :aria-controls="menuId"
    :popovertarget="menuId"
    :style="`anchor-name: ${anchorName}`"
  >
    <span
      v-if="downloading || sharing"
      class="loading loading-spinner loading-xs"
      aria-hidden="true"
    />
    <Ellipsis
      v-else
      :class="variant === 'grid' ? 'size-3.5 shrink-0' : 'size-5 shrink-0'"
      :stroke-width="1.8"
      aria-hidden="true"
    />
  </button>
  <ul
    :id="menuId"
    ref="menu"
    popover
    data-song-action-menu
    role="menu"
    :aria-label="`${song.title} 操作菜单`"
    class="dropdown dropdown-end menu my-1 w-40 rounded-box border border-base-300/80 bg-base-100 p-1.5 shadow-lg [position-try-fallbacks:flip-block,flip-inline,flip-block_flip-inline]"
    :style="`position-anchor: ${anchorName}`"
    @beforetoggle="handleBeforeToggle"
    @toggle="syncOpenState"
  >
    <li role="none">
      <button type="button" role="menuitem" @click="select('details')">
        <Info class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        查看详情
      </button>
    </li>
    <li role="none">
      <button type="button" role="menuitem" :disabled="offline" @click="select('edit')">
        <Pencil class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        编辑
      </button>
    </li>
    <li role="none">
      <button type="button" role="menuitem" :disabled="offline" @click="select('playlists')">
        <ListPlus class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        加入歌单
      </button>
    </li>
    <li role="none">
      <button
        type="button"
        role="menuitem"
        :disabled="shareDisabled"
        :aria-busy="sharing"
        @click="select('share')"
      >
        <span v-if="sharing" class="loading loading-spinner loading-xs" aria-hidden="true" />
        <Share2 v-else class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        {{ sharing ? "分享中…" : "分享" }}
      </button>
    </li>
    <li role="none">
      <button
        type="button"
        role="menuitem"
        :disabled="downloadDisabled"
        :aria-busy="downloading"
        @click="select('download')"
      >
        <span v-if="downloading" class="loading loading-spinner loading-xs" aria-hidden="true" />
        <Download v-else class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        {{ downloading ? "下载中…" : "下载" }}
      </button>
    </li>
    <li role="none">
      <button
        type="button"
        role="menuitem"
        class="text-error hover:bg-error/10 active:bg-error active:text-error-content"
        :disabled="offline"
        @click="select('delete')"
      >
        <Trash2 class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        删除
      </button>
    </li>
  </ul>
</template>
