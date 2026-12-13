<script setup lang="ts">
import { useLibraryStore } from "~/stores/library";
import { useAppStore } from "~/stores/app";
import { usePlaylistState } from "~/composables/useLibraryQueries";
import MusicArtwork from "~/components/MusicArtwork.vue";
import { computed, ref, useId, useTemplateRef } from "vue";
import { useRouter } from "#app";
import { Ellipsis, ListMusic, Music, Plus } from "@lucide/vue";
import type { Playlist } from "~~/shared/types/library";

type NavigationTab = "playlists" | "artists";

const { playlists, artists, allCount, defaultCount, covers } = usePlaylistState();
const app = useAppStore();
const library = useLibraryStore();
const router = useRouter();
const activeTab = ref<NavigationTab>("playlists");
const playlistsTabId = useId();
const artistsTabId = useId();
const playlistsPanelId = useId();
const artistsPanelId = useId();
const playlistsTabButton = useTemplateRef<HTMLButtonElement>("playlistsTabButton");
const artistsTabButton = useTemplateRef<HTMLButtonElement>("artistsTabButton");
const isLibraryView = computed(() => router.currentRoute.value.path === "/" && !library.term);
const selectedPlaylist = computed(() =>
  isLibraryView.value && !library.artist ? library.playlist : null,
);
const selectedArtist = computed(() =>
  isLibraryView.value && library.artist ? library.artist : null,
);
const emit = defineEmits<{ edit: [Playlist?] }>();

function switchTab(tab: NavigationTab, focus = false) {
  activeTab.value = tab;
  if (focus) {
    (tab === "playlists" ? playlistsTabButton : artistsTabButton).value?.focus();
  }
}

function handleTabKeydown(event: KeyboardEvent) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
    return;
  }
  event.preventDefault();
  switchTab(activeTab.value === "playlists" ? "artists" : "playlists", true);
}

async function selectPlaylist(id: string) {
  if (router.currentRoute.value.path !== "/" && (await router.push("/"))) {
    return;
  }
  library.selectPlaylist(id);
  app.drawerOpen = false;
}

async function selectArtist(name: string) {
  if (router.currentRoute.value.path !== "/" && (await router.push("/"))) {
    return;
  }
  library.selectArtist(name);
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
        selectedPlaylist === ''
          ? 'bg-primary/10 text-primary'
          : 'hover:bg-base-content/5 active:bg-base-content/10'
      "
      :aria-current="selectedPlaylist === '' ? 'true' : undefined"
      @click="selectPlaylist('')"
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
    <div class="mx-3 mt-2 flex min-h-8 shrink-0 items-center justify-between gap-2 pl-1">
      <div
        role="tablist"
        aria-label="曲库分类"
        class="tabs tabs-border tabs-sm"
        @keydown="handleTabKeydown"
      >
        <button
          :id="playlistsTabId"
          ref="playlistsTabButton"
          type="button"
          role="tab"
          class="tab font-semibold"
          :class="
            activeTab === 'playlists' ? 'tab-active text-base-content' : 'text-base-content/65'
          "
          :aria-selected="activeTab === 'playlists'"
          :aria-controls="playlistsPanelId"
          :tabindex="activeTab === 'playlists' ? 0 : -1"
          @click="switchTab('playlists')"
        >
          歌单
        </button>
        <button
          :id="artistsTabId"
          ref="artistsTabButton"
          type="button"
          role="tab"
          class="tab font-semibold"
          :class="activeTab === 'artists' ? 'tab-active text-base-content' : 'text-base-content/65'"
          :aria-selected="activeTab === 'artists'"
          :aria-controls="artistsPanelId"
          :tabindex="activeTab === 'artists' ? 0 : -1"
          @click="switchTab('artists')"
        >
          歌手
        </button>
      </div>
      <button
        v-if="activeTab === 'playlists' && !app.offline"
        type="button"
        class="btn btn-ghost btn-circle btn-sm mr-1"
        aria-label="新建歌单"
        title="新建歌单"
        @click="emit('edit')"
      >
        <Plus class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
      </button>
    </div>
    <div
      v-if="activeTab === 'playlists'"
      :id="playlistsPanelId"
      role="tabpanel"
      :aria-labelledby="playlistsTabId"
      class="grid min-h-0 flex-1 grid-cols-1 content-start gap-1 overflow-y-auto overscroll-contain px-3 pb-3"
    >
      <button
        type="button"
        class="btn btn-ghost justify-start gap-3 border-transparent px-3 font-medium"
        :class="
          selectedPlaylist === 'default'
            ? 'bg-primary/10 text-primary'
            : 'hover:bg-base-content/5 active:bg-base-content/10'
        "
        :aria-current="selectedPlaylist === 'default' ? 'true' : undefined"
        @click="selectPlaylist('default')"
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
          selectedPlaylist === item.id
            ? 'bg-primary/10 text-primary'
            : 'hover:bg-base-content/5 has-[>:first-child:active]:bg-base-content/10 has-[>:first-child:active]:duration-0'
        "
      >
        <button
          type="button"
          class="btn btn-ghost h-auto min-w-0 flex-1 justify-start gap-3 border-transparent bg-transparent py-1.5 pr-1 pl-3 font-medium text-current"
          :aria-current="selectedPlaylist === item.id ? 'true' : undefined"
          @click="selectPlaylist(item.id)"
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
          v-if="!app.offline"
          type="button"
          class="btn btn-ghost btn-circle btn-sm mr-1 border-transparent bg-transparent text-current hover:text-primary active:bg-base-content/10"
          :aria-label="`编辑${item.name}`"
          @click="emit('edit', item)"
        >
          <Ellipsis class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
        </button>
      </div>
    </div>
    <div
      v-else
      :id="artistsPanelId"
      role="tabpanel"
      :aria-labelledby="artistsTabId"
      class="grid min-h-0 flex-1 grid-cols-1 content-start gap-1 overflow-y-auto overscroll-contain px-3 pb-3"
    >
      <button
        v-for="item in artists"
        :key="item.name"
        type="button"
        class="btn btn-ghost justify-start border-transparent px-3 font-medium"
        :class="
          selectedArtist === item.name
            ? 'bg-primary/10 text-primary'
            : 'hover:bg-base-content/5 active:bg-base-content/10'
        "
        :title="item.name"
        :aria-current="selectedArtist === item.name ? 'true' : undefined"
        @click="selectArtist(item.name)"
      >
        <span class="min-w-0 truncate">{{ item.name }}</span>
      </button>
      <p v-if="!artists.length" class="px-3 py-6 text-center text-xs text-base-content/60">
        暂无歌手
      </p>
    </div>
  </div>
</template>
