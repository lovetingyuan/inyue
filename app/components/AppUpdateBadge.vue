<script setup lang="ts">
import { computed } from "vue";
import { ArrowUpCircle, Download } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { useAppStore } from "~/stores/app";
import { useUpdateStore } from "~/stores/update";

defineOptions({ name: "AppUpdateBadge" });
const emit = defineEmits<{ click: [] }>();

const { native } = storeToRefs(useAppStore());
const update = useUpdateStore();
const { hasUpdate, downloading, downloadState, latestRelease } = storeToRefs(update);

const badgeLabel = computed(() => {
  if (downloading.value) {
    return downloadState.value.percent >= 0 ? `${downloadState.value.percent}%` : "下载中";
  }
  return "新版本";
});
</script>

<template>
  <span v-if="native && hasUpdate" class="aura aura-dual text-primary text-[0px]">
    <button
      type="button"
      class="badge badge-primary badge-soft badge-sm shrink-0 cursor-pointer gap-1 border border-primary/25 font-medium hover:bg-primary/20"
      :aria-label="`发现新版本 v${latestRelease?.version}，查看更新详情`"
      aria-haspopup="dialog"
      @click="emit('click')"
    >
      <Download
        v-if="downloading"
        class="size-3 shrink-0 animate-pulse"
        :stroke-width="2"
        aria-hidden="true"
      />
      <span v-else class="text-rotate shrink-0 leading-4 duration-12000" aria-hidden="true">
        <span>
          <span v-for="item in 6" :key="item" class="flex items-center">
            <ArrowUpCircle class="size-3 shrink-0" :stroke-width="2" />
          </span>
        </span>
      </span>
      <span class="tabular-nums">{{ badgeLabel }}</span>
    </button>
  </span>
</template>
