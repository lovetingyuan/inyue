<script setup lang="ts">
import SongEditor from "~/components/SongEditor.vue";
import { onBeforeRouteLeave } from "vue-router";
import { useTemplateRef } from "vue";
import { useHead, useRouter } from "#app";
import { ArrowLeft } from "@lucide/vue";
import { Capacitor } from "@capacitor/core";
import { useEventListener } from "@vueuse/core";
defineOptions({ name: "NewSong" });

const router = useRouter();
const editor = useTemplateRef("editor");
useHead({ title: "新增歌曲 · inYue" });

function leave() {
  if (window.history.state?.back) {
    router.back();
  } else {
    void router.replace("/");
  }
}

onBeforeRouteLeave(() => !editor.value?.busy);
useEventListener(
  () => (import.meta.client && editor.value?.busy && !Capacitor.isNativePlatform() ? window : null),
  "beforeunload",
  (event) => event.preventDefault(),
);
</script>

<template>
  <section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-labelledby="new-song-title">
    <header class="shrink-0 px-4 pt-4 pb-2 sm:px-8 sm:pt-6 sm:pb-3">
      <div class="mx-auto flex max-w-2xl items-center justify-between gap-3">
        <button
          type="button"
          class="btn btn-ghost -ml-3 text-base"
          :disabled="editor?.busy"
          @click="leave"
        >
          <ArrowLeft class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
          返回曲库
        </button>
        <h1 id="new-song-title" class="text-base font-semibold">新增歌曲</h1>
      </div>
    </header>
    <div
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-4 sm:px-8 sm:pt-1 sm:pb-6"
    >
      <div class="mx-auto max-w-2xl">
        <SongEditor ref="editor" @cancel="leave" @saved="leave" />
      </div>
    </div>
  </section>
</template>
