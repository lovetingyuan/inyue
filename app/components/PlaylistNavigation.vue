<script setup lang="ts">
import { useLibraryStore } from "~/stores/library";
import { useAppStore } from "~/stores/app";
import { usePlaylistState } from "~/composables/useLibraryQueries";
import MusicArtwork from "~/components/MusicArtwork.vue";
import { computed } from "vue";
import { useRouter } from "#app";
import { Ellipsis, ListMusic, Music, Plus } from "@lucide/vue";
import type { Playlist } from "~~/shared/types/library";

const { playlists, allCount, defaultCount, covers } = usePlaylistState();
const app = useAppStore();
const library = useLibraryStore();
const router = useRouter();
const selected = computed(() =>
  router.currentRoute.value.path !== "/" || library.term ? null : library.playlist,
);
const emit = defineEmits<{ edit: [Playlist?] }>();

async function select(id: string) {
  if (router.currentRoute.value.path !== "/" && (await router.push("/"))) {
    return;
  }
  library.selectPlaylist(id);
  app.drawerOpen = false;
}
</script>

<template>
  <div
    class="flex min-h-0 flex-1 flex-col gap-1 [&_button:active]:translate-none [&_button:focus-visible]:[--focus-outline-offset:-2px]"
  >
    <button
      type="button"
      class="btn btn-ghost mx-3 shrink-0 justify-start gap-3 border-transparent px-3 font-medium"
      :class="
        selected === ''
          ? 'bg-primary/10 text-primary'
          : 'hover:bg-base-content/5 active:bg-base-content/10'
      "
      :aria-current="selected === '' ? 'true' : undefined"
      @click="select('')"
    >
      <Music class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
      <span class="flex min-w-0 items-baseline gap-1.5">
        <span class="min-w-0 truncate">所有歌曲</span>
        <span
          v-if="allCount !== undefined"
          class="shrink-0 text-xs font-normal tabular-nums opacity-65"
        >
          {{ allCount }}<span class="sr-only"> 首歌曲</span>
        </span>
      </span>
    </button>
    <div class="mx-3 mt-2 flex shrink-0 items-center justify-between gap-2 pl-3">
      <span class="text-xs font-semibold text-base-content/65">我的歌单</span>
      <button
        type="button"
        class="btn btn-ghost btn-circle btn-sm mr-1"
        v-if="!app.offline"
        aria-label="新建歌单"
        title="新建歌单"
        @click="emit('edit')"
      >
        <Plus class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
      </button>
    </div>
    <div
      class="grid min-h-0 flex-1 grid-cols-1 content-start gap-1 overflow-y-auto overscroll-contain px-3 pb-3"
    >
      <button
        type="button"
        class="btn btn-ghost justify-start gap-3 border-transparent px-3 font-medium"
        :class="
          selected === 'default'
            ? 'bg-primary/10 text-primary'
            : 'hover:bg-base-content/5 active:bg-base-content/10'
        "
        :aria-current="selected === 'default' ? 'true' : undefined"
        @click="select('default')"
      >
        <ListMusic class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        <span class="flex min-w-0 items-baseline gap-1.5">
          <span class="min-w-0 truncate">默认歌单</span>
          <span
            v-if="defaultCount !== undefined"
            class="shrink-0 text-xs font-normal tabular-nums opacity-65"
          >
            {{ defaultCount }}<span class="sr-only"> 首歌曲</span>
          </span>
        </span>
      </button>
      <div
        v-for="item in playlists"
        :key="item.id"
        class="flex items-center rounded-field transition-colors duration-200 pointer-coarse:duration-100"
        :class="
          selected === item.id
            ? 'bg-primary/10 text-primary'
            : 'hover:bg-base-content/5 has-[>:first-child:active]:bg-base-content/10 has-[>:first-child:active]:duration-0'
        "
      >
        <button
          type="button"
          class="btn btn-ghost h-auto min-w-0 flex-1 justify-start gap-3 border-transparent bg-transparent py-1.5 pr-1 pl-3 font-medium text-current"
          :aria-current="selected === item.id ? 'true' : undefined"
          @click="select(item.id)"
        >
          <MusicArtwork
            :src="item.coverId ? covers[item.coverId] : undefined"
            class="w-9 shrink-0"
          />
          <span class="flex min-w-0 items-baseline gap-1.5">
            <span class="min-w-0 truncate">{{ item.name }}</span>
            <span
              v-if="item.songCount !== undefined"
              class="shrink-0 text-xs font-normal tabular-nums opacity-65"
            >
              {{ item.songCount }}<span class="sr-only"> 首歌曲</span>
            </span>
          </span>
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-circle btn-sm mr-1 border-transparent bg-transparent text-current hover:text-primary active:bg-base-content/10"
          v-if="!app.offline"
          :aria-label="`编辑${item.name}`"
          @click="emit('edit', item)"
        >
          <Ellipsis class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</template>
