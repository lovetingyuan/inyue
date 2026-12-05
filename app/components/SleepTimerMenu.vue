<script setup lang="ts">
import { computed, ref, useId, useTemplateRef } from "vue";
import { Clock, Plus, Timer, TimerOff } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { usePlayerStore } from "~/stores/player";
import {
  formatSleepTimerRemaining,
  SLEEP_TIMER_EXTEND_MINUTES,
  SLEEP_TIMER_PRESETS,
} from "~/utils/sleep-timer";
import type { SleepTimerDurationMinutes } from "~/types/sleep-timer";

defineOptions({ name: "SleepTimerMenu" });

const player = usePlayerStore();
const { sleepTimerRemainingSeconds, sleepTimerActive } = storeToRefs(player);

const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
const menuId = `sleep-timer-menu-${rawId}`;
const anchorName = `--${menuId}`;
const menu = useTemplateRef<HTMLElement>("menu");
const open = ref(false);

const remainingLabel = computed(() => formatSleepTimerRemaining(sleepTimerRemainingSeconds.value));
const triggerLabel = computed(() =>
  sleepTimerActive.value ? `定时停止，剩余 ${remainingLabel.value}` : "定时停止",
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

function selectPreset(minutes: SleepTimerDurationMinutes) {
  closeMenu();
  void player.setSleepTimerDuration(minutes);
}

function extend() {
  closeMenu();
  void player.extendSleepTimer(SLEEP_TIMER_EXTEND_MINUTES);
}

function cancel() {
  closeMenu();
  void player.cancelSleepTimer();
}

defineExpose({ closeMenu });
</script>

<template>
  <button
    type="button"
    :class="
      sleepTimerActive
        ? 'btn btn-soft btn-primary h-9 min-h-0 gap-1 rounded-full px-2.5 text-xs font-medium tabular-nums'
        : 'btn btn-ghost btn-circle min-h-11 min-w-11'
    "
    :aria-label="triggerLabel"
    :title="triggerLabel"
    aria-haspopup="menu"
    :aria-expanded="open"
    :aria-controls="menuId"
    :popovertarget="menuId"
    :style="`anchor-name: ${anchorName}`"
  >
    <Timer
      :class="sleepTimerActive ? 'size-4 shrink-0' : 'size-5 shrink-0'"
      :stroke-width="1.8"
      aria-hidden="true"
    />
    <span v-if="sleepTimerActive">{{ remainingLabel }}</span>
  </button>
  <ul
    :id="menuId"
    ref="menu"
    popover
    role="menu"
    aria-label="定时停止"
    class="dropdown dropdown-bottom dropdown-end menu my-1 w-44 rounded-box border border-base-300/80 bg-base-100 p-1.5 text-base-content shadow-lg [position-try-fallbacks:flip-block,flip-inline,flip-block_flip-inline]"
    :style="`position-anchor: ${anchorName}`"
    @toggle="syncOpenState"
  >
    <li
      class="menu-title px-2.5 py-1 text-xs font-medium tabular-nums"
      :class="sleepTimerActive ? 'text-primary' : 'text-base-content/60'"
      role="presentation"
    >
      {{ sleepTimerActive ? `${remainingLabel} 后停止播放` : "多久后停止播放" }}
    </li>
    <template v-if="sleepTimerActive">
      <li role="none">
        <button type="button" role="menuitem" @click="extend">
          <Plus class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
          延长 {{ SLEEP_TIMER_EXTEND_MINUTES }} 分钟
        </button>
      </li>
      <li role="none">
        <button
          type="button"
          role="menuitem"
          class="text-error hover:bg-error/10 active:bg-error active:text-error-content"
          @click="cancel"
        >
          <TimerOff class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
          关闭定时
        </button>
      </li>
      <li role="separator" class="my-1 border-t border-base-300/70" />
    </template>
    <li v-for="preset in SLEEP_TIMER_PRESETS" :key="preset.minutes" role="none">
      <button type="button" role="menuitem" @click="selectPreset(preset.minutes)">
        <Clock class="size-4 shrink-0 opacity-70" :stroke-width="1.8" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate text-left">{{ preset.label }}</span>
      </button>
    </li>
  </ul>
</template>
