<script setup lang="ts">
import { nextTick, ref, useId, useTemplateRef, watch } from "vue";
import { storeToRefs } from "pinia";
import { usePlayerStore } from "~/stores/player";
import { showMusicDialog } from "~/utils/music-dialog";

defineOptions({ name: "SleepTimerCancelDialog" });

const player = usePlayerStore();
const { sleepTimerActive } = storeToRefs(player);
const renderDialog = ref(false);
const dialog = useTemplateRef<HTMLDialogElement>("dialog");
const titleId = useId();

async function open() {
  if (!sleepTimerActive.value) {
    return;
  }
  renderDialog.value = true;
  await nextTick();
  showMusicDialog(dialog.value);
}

function confirmCancel() {
  dialog.value?.close();
  void player.cancelSleepTimer();
}

watch(sleepTimerActive, (active) => {
  if (!active && dialog.value?.open) {
    dialog.value.close();
  }
});

defineExpose({ open });
</script>

<template>
  <dialog
    v-if="renderDialog"
    ref="dialog"
    class="modal modal-bottom sm:modal-middle"
    :aria-labelledby="titleId"
    data-resume-preview
  >
    <div class="modal-box safe-panel sm:max-w-sm">
      <h2 :id="titleId" class="text-lg font-semibold">确定取消播放倒计时？</h2>
      <div class="modal-action">
        <form method="dialog">
          <button class="btn">继续倒计时</button>
        </form>
        <button type="button" class="btn btn-error" @click="confirmCancel">取消倒计时</button>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop">
      <button tabindex="-1">关闭取消倒计时确认框</button>
    </form>
  </dialog>
</template>
