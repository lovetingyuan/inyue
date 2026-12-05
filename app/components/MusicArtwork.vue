<script setup lang="ts">
import { showMusicDialog } from "~/utils/music-dialog";
import { computed, ref, useTemplateRef, watch } from "vue";
import { X } from "@lucide/vue";
import { Capacitor } from "@capacitor/core";
const props = defineProps<{
  src?: string | null;
  zoomable?: boolean;
  eager?: boolean;
  shimmer?: boolean;
}>();
const artwork = computed(() =>
  props.src &&
  (props.src.startsWith("file://") || props.src.startsWith("content://")) &&
  Capacitor.isNativePlatform()
    ? Capacitor.convertFileSrc(props.src)
    : (props.src ?? undefined),
);
const broken = ref(false);
const preview = useTemplateRef("preview");
watch(
  () => props.src,
  () => {
    broken.value = false;
  },
);
</script>

<template>
  <span
    class="relative grid aspect-square shrink-0 place-items-center overflow-hidden rounded-lg bg-artwork-background"
  >
    <img
      v-if="src && !broken"
      :src="artwork"
      alt=""
      :loading="eager ? 'eager' : 'lazy'"
      :decoding="eager ? 'sync' : 'async'"
      class="absolute inset-0 size-full object-cover"
      @error="broken = true"
    />
    <span
      v-else
      class="grid size-[76%] place-items-center rounded-full bg-[repeating-radial-gradient(circle,var(--color-artwork-disc)_0%_6%,var(--color-artwork-groove)_7%_8%)] shadow-sm"
    >
      <span class="grid size-[33%] place-items-center rounded-full bg-artwork-label">
        <span class="size-[18%] rounded-full bg-artwork-spindle" />
      </span>
    </span>
    <span
      v-if="shimmer"
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 overflow-hidden bg-neutral/12 animate-artwork-shimmer-veil"
    >
      <span
        class="artwork-shimmer-streak absolute -inset-y-1/4 inset-x-0 animate-artwork-shimmer"
      />
    </span>
    <button
      v-if="zoomable && src && !broken"
      type="button"
      class="pointer-events-auto absolute inset-0 cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      aria-label="查看封面大图"
      aria-haspopup="dialog"
      @click="showMusicDialog(preview)"
    />
    <Teleport v-if="zoomable && src && !broken" to="body">
      <dialog ref="preview" class="modal" aria-label="封面大图">
        <div class="modal-box relative w-fit max-w-[90vw] p-0">
          <img :src="artwork" alt="封面大图" class="max-h-[85dvh] max-w-full object-contain" />
          <form method="dialog" class="absolute top-2 right-2">
            <button class="btn btn-circle btn-sm" aria-label="关闭封面大图">
              <X class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
            </button>
          </form>
        </div>
        <form method="dialog" class="modal-backdrop">
          <button tabindex="-1" aria-label="关闭封面大图" />
        </form>
      </dialog>
    </Teleport>
  </span>
</template>
