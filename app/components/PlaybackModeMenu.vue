<script setup lang="ts">
import { createMenuTriggerHandler } from "~/utils/menu-trigger";
import { computed, ref, useId, useTemplateRef, watch } from "vue";
import {
  ArrowRightToLine,
  Check,
  ChevronDown,
  ListOrdered,
  Repeat,
  Repeat1,
  Shuffle,
} from "@lucide/vue";
import type { Component } from "vue";
import type { PlaybackMode } from "~~/shared/types/library";

defineOptions({ name: "PlaybackModeMenu" });

const props = withDefaults(
  defineProps<{
    mode: PlaybackMode;
    canLoop: boolean;
    changing?: boolean;
    variant?: "icon" | "labeled";
  }>(),
  {
    changing: false,
    variant: "icon",
  },
);

const emit = defineEmits<{ select: [mode: PlaybackMode] }>();

interface PlaybackModeOption {
  value: PlaybackMode;
  label: string;
  icon: Component;
}

const modeMap: Record<PlaybackMode, PlaybackModeOption> = {
  sequential: { value: "sequential", label: "顺序播放", icon: ListOrdered },
  loop: { value: "loop", label: "列表循环", icon: Repeat },
  single: { value: "single", label: "单曲循环", icon: Repeat1 },
  "single-stop": { value: "single-stop", label: "单曲停止", icon: ArrowRightToLine },
  shuffle: { value: "shuffle", label: "随机播放", icon: Shuffle },
};

const allOptions: readonly PlaybackModeOption[] = [
  modeMap.sequential,
  modeMap.loop,
  modeMap.single,
  modeMap["single-stop"],
  modeMap.shuffle,
];

const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
const menuId = `playback-mode-menu-${rawId}`;
const anchorName = `--${menuId}`;
const menu = useTemplateRef<HTMLElement>("menu");
const renderMenu = ref(false);
const handleTriggerClick = createMenuTriggerHandler(renderMenu);
const open = ref(false);

const options = computed(() =>
  props.canLoop ? allOptions : allOptions.filter((option) => option.value !== "loop"),
);
const current = computed(() => modeMap[props.mode]);
const triggerLabel = computed(() => `选择播放模式，当前为${current.value.label}`);
const triggerClass = computed(() =>
  props.variant === "labeled"
    ? "btn btn-ghost h-11 shrink-0 gap-2 rounded-xl px-3 font-normal disabled:opacity-60"
    : "btn btn-ghost btn-circle text-neutral-content hover:bg-neutral-content/14 disabled:opacity-60",
);
const menuPlacementClass = computed(() =>
  props.variant === "labeled" ? "dropdown-top dropdown-start" : "dropdown-top dropdown-center",
);

function closeMenu() {
  const element = menu.value;
  if (element?.matches(":popover-open")) {
    element.hidePopover();
  }
}

function syncOpenState() {
  open.value = Boolean(menu.value?.matches(":popover-open"));
}

function selectMode(value: PlaybackMode) {
  closeMenu();
  if (value !== props.mode) {
    emit("select", value);
  }
}

watch(
  () => props.changing,
  (isChanging) => {
    if (isChanging) {
      closeMenu();
    }
  },
);

defineExpose({ closeMenu });
</script>

<template>
  <button
    type="button"
    :class="triggerClass"
    :aria-label="triggerLabel"
    :title="variant === 'icon' ? triggerLabel : undefined"
    aria-haspopup="menu"
    :aria-expanded="open"
    :aria-controls="renderMenu ? menuId : undefined"
    :popovertarget="renderMenu ? menuId : undefined"
    :disabled="changing"
    :aria-busy="changing"
    :style="renderMenu ? `anchor-name: ${anchorName}` : undefined"
    @click="handleTriggerClick"
  >
    <span v-if="changing" class="loading loading-spinner loading-xs" aria-hidden="true" />
    <component
      v-else
      :is="current.icon"
      :class="variant === 'labeled' ? 'size-4 shrink-0' : 'size-5 shrink-0'"
      :stroke-width="1.8"
      aria-hidden="true"
    />
    <template v-if="variant === 'labeled'">
      <span aria-live="polite">{{ current.label }}</span>
      <ChevronDown
        class="size-3.5 shrink-0 opacity-60 transition-transform duration-150"
        :class="open && 'rotate-180'"
        :stroke-width="1.8"
        aria-hidden="true"
      />
    </template>
  </button>
  <ul
    v-if="renderMenu"
    :id="menuId"
    ref="menu"
    popover
    role="menu"
    aria-label="播放模式"
    :class="[
      'dropdown menu my-1 w-40 rounded-box border border-base-300/80 bg-base-100 p-1.5 text-base-content shadow-lg [position-try-fallbacks:flip-block,flip-inline,flip-block_flip-inline]',
      menuPlacementClass,
    ]"
    :style="`position-anchor: ${anchorName}`"
    @toggle="syncOpenState"
  >
    <li v-for="option in options" :key="option.value" role="none">
      <button
        type="button"
        role="menuitemradio"
        :aria-checked="option.value === mode"
        :class="option.value === mode && 'bg-primary/10 font-medium text-primary'"
        @click="selectMode(option.value)"
      >
        <component
          :is="option.icon"
          class="size-4 shrink-0"
          :stroke-width="1.8"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1 truncate text-left">{{ option.label }}</span>
        <Check
          v-if="option.value === mode"
          class="size-4 shrink-0"
          :stroke-width="2"
          aria-hidden="true"
        />
      </button>
    </li>
  </ul>
</template>
