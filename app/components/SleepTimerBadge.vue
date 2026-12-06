<script setup lang="ts">
import { computed } from "vue";
import { Timer } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { usePlayerStore } from "~/stores/player";
import { formatSleepTimerRemaining } from "~/utils/sleep-timer";

defineOptions({ name: "SleepTimerBadge" });
const emit = defineEmits<{ click: [] }>();

const player = usePlayerStore();
const { sleepTimerActive, sleepTimerRemainingSeconds } = storeToRefs(player);
const remainingLabel = computed(() => formatSleepTimerRemaining(sleepTimerRemainingSeconds.value));
const triggerLabel = computed(() => `定时停止，剩余 ${remainingLabel.value}，点击取消`);
</script>

<template>
  <button
    v-if="sleepTimerActive"
    type="button"
    class="badge badge-primary badge-soft badge-sm shrink-0 cursor-pointer gap-1 border border-primary/25 px-1.5 font-medium whitespace-nowrap hover:bg-primary/20 active:bg-primary/25"
    :aria-label="triggerLabel"
    :title="triggerLabel"
    aria-haspopup="dialog"
    @click="emit('click')"
  >
    <Timer class="size-3 shrink-0" :stroke-width="2" aria-hidden="true" />
    <span class="tabular-nums">{{ remainingLabel }}</span>
  </button>
</template>
