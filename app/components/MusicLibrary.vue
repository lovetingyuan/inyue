<script setup lang="ts">
import AsyncButton from "~/components/AsyncButton.vue";
import { formatMusicTime } from "~/utils/format-music-time";
import { libraryError } from "~/utils/library-error";
import { resolveSkeletonCount } from "~/utils/song-count-cache";
import { openSongDetailsDialogKey } from "~/utils/music-dialog";
import { startSongPlayTransition } from "~/utils/song-play-transition";
import { usePlayerStore } from "~/stores/player";
import { useLibraryStore } from "~/stores/library";
import { useAppStore } from "~/stores/app";
import {
  useCoverQuery,
  useLibraryQueries,
  useOfflineAudio,
  usePlaylistState,
} from "~/composables/useLibraryQueries";
import PlayingBars from "~/components/PlayingBars.vue";
import MusicArtwork from "~/components/MusicArtwork.vue";
import LibraryPlayer from "~/components/LibraryPlayer.vue";
import LibrarySearchInput from "~/components/LibrarySearchInput.vue";
import PullToRefresh from "~/components/PullToRefresh.vue";
import {
  computed,
  nextTick,
  onScopeDispose,
  provide,
  ref,
  useTemplateRef,
  watch,
  watchEffect,
} from "vue";
import { useAsyncState } from "@vueuse/core";
import { useRouter } from "#app";
import { Check, CircleAlert, Music, Play, Search } from "@lucide/vue";
import { storeToRefs } from "pinia";
import type { SongSummary } from "~~/shared/types/library";
import type { SongLayoutPreference } from "~/types/song-layout";
import { useSongDownload } from "~/composables/useSongDownload";
import { useSongShare } from "~/composables/useSongShare";
import SongActionMenu from "~/components/SongActionMenu.vue";
import SongGridItem from "~/components/SongGridItem.vue";
import SongManagementDialog from "~/components/SongManagementDialog.vue";

const gridStylesByLayout = {
  grid: {
    container:
      "grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-x-1.5 gap-y-2.5 sm:gap-x-2 sm:gap-y-3 [--song-enter-y:0.875rem] [--song-enter-duration:390ms]",
    skeletonCard: "gap-2",
    skeletonLine: "h-2.5",
  },
  "grid-medium": {
    container:
      "grid-cols-[repeat(auto-fill,minmax(min(100%,5.5rem),1fr))] gap-x-2 gap-y-3 sm:gap-x-2.5 sm:gap-y-3.5 [--song-enter-y:1rem] [--song-enter-duration:400ms]",
    skeletonCard: "gap-2.5",
    skeletonLine: "h-3",
  },
  "grid-large": {
    container:
      "grid-cols-[repeat(auto-fill,minmax(min(100%,8rem),1fr))] gap-x-2.5 gap-y-3.5 sm:gap-x-3 sm:gap-y-4 [--song-enter-y:1.125rem] [--song-enter-scale:0.95] [--song-enter-duration:410ms]",
    skeletonCard: "gap-3",
    skeletonLine: "h-3.5",
  },
};

const songEnterByLayout: Record<SongLayoutPreference, { step: number; taper: number }> = {
  list: { step: 36, taper: 0.038 },
  grid: { step: 20, taper: 0.03 },
  "grid-medium": { step: 26, taper: 0.034 },
  "grid-large": { step: 34, taper: 0.038 },
};

const library = useLibraryStore();
const app = useAppStore();
const player = usePlayerStore();
const { playlist, artist, term } = storeToRefs(library);
const { current, playing, loading: playbackLoading } = storeToRefs(player);
const router = useRouter();
const showLibrary = computed(() => router.currentRoute.value.path === "/");
const {
  songs: songQuery,
  items: songs,
  hasNextPage,
  hasMore,
  searchTotal,
  checkingCache,
  syncing: songsSyncing,
  loadNextPage,
  play: playFromLibrary,
} = useLibraryQueries();
const { playlists, error: playlistError, retry: retryPlaylists } = usePlaylistState();
const offlineAudio = useOfflineAudio();
const firstPlayable = computed(() =>
  songs.value.find((song) => !app.offline || offlineAudio.value?.has(song.id)),
);
const gridLayout = computed(() => (app.songLayout === "list" ? undefined : app.songLayout));
const songListKey = computed(() =>
  JSON.stringify([playlist.value, artist.value, term.value, app.offline, app.songLayout]),
);
const songStaggerIndices = computed(() => {
  const pages = songQuery.data.value?.pages;
  if (!pages || pages.length <= 1) {
    return undefined;
  }
  return pages.flatMap((page) => page.items.map((_, index) => index));
});
const songEnterDelays = computed(() => {
  const { step, taper } = songEnterByLayout[app.songLayout];
  const staggerIndices = songStaggerIndices.value;
  return songs.value.map((_, index) => {
    const i = staggerIndices?.[index] ?? index;
    return `${Math.round((step * i) / (1 + i * taper))}ms`;
  });
});
const skeletonCount = computed(() =>
  resolveSkeletonCount(
    gridLayout.value ? "grid" : "list",
    term.value ? undefined : library.getSongCount(playlist.value, artist.value),
  ),
);
const { isLoading: loading } = songQuery;
const playlistCoverId = computed(() =>
  term.value || artist.value
    ? undefined
    : playlists.value.find((item) => item.id === playlist.value)?.coverId,
);
const playlistCovers = useCoverQuery(
  () => (playlistCoverId.value ? [playlistCoverId.value] : []),
  "thumb",
);
const songCovers = useCoverQuery(
  () => songs.value.flatMap(({ coverId }) => (coverId ? [coverId] : [])),
  "thumb",
);
const coverUrls = songCovers.urls;
const error = computed(() => {
  const cause =
    songQuery.error.value ??
    playlistError.value ??
    songCovers.error.value ??
    playlistCovers.error.value;
  return cause ? libraryError(cause) : "";
});
const songManagement = useTemplateRef("songManagement");
provide(openSongDetailsDialogKey, (song, coverUrl) => songManagement.value?.open(song, coverUrl));
const pullToRefresh = useTemplateRef("pullToRefresh");
const refreshing = ref(false);
const { download: downloadSong, isDownloading } = useSongDownload();
const { share: shareSong, isSharing } = useSongShare({ fallbackDownload: downloadSong });
const title = computed(() =>
  term.value
    ? "搜索结果"
    : artist.value
      ? artist.value
      : playlist.value === "default"
        ? "默认歌单"
        : (playlists.value.find((item) => item.id === playlist.value)?.name ?? "所有歌曲"),
);
const playlistCoverUrl = computed(() =>
  playlistCoverId.value ? playlistCovers.urls.value[playlistCoverId.value] : undefined,
);

async function reloadLibrary() {
  const [songsResult] = await Promise.all([songQuery.refetch(), retryPlaylists()]);
  if (!songsResult.error) {
    player.invalidateQueue();
    await player.reconcileLibrary();
  }
  await Promise.all([
    songCovers.error.value && songCovers.refetch(),
    playlistCovers.error.value && playlistCovers.refetch(),
  ]);
}

const { isLoading: retrying, executeImmediate: retryLibrary } = useAsyncState(
  reloadLibrary,
  undefined,
  { immediate: false },
);
const pullRefreshDisabled = computed(
  () =>
    !showLibrary.value ||
    app.drawerOpen ||
    retrying.value ||
    ((loading.value || checkingCache.value) && !songs.value.length && !refreshing.value),
);

watch([playlist, artist, term, () => app.offline], () => {
  pullToRefresh.value?.reset();
});
watch(showLibrary, (visible) => {
  if (!visible) {
    pullToRefresh.value?.reset();
  }
});
watch(
  () => app.drawerOpen,
  (open) => {
    if (open) {
      pullToRefresh.value?.reset();
    }
  },
);
watchEffect(() => {
  library.searching = Boolean(term.value) && loading.value;
});
onScopeDispose(() => {
  library.searching = false;
});

async function play(song: SongSummary, sourceCover?: HTMLElement) {
  const coverUrl = song.coverId ? (coverUrls.value[song.coverId] ?? null) : null;
  let playPromise: Promise<void> | undefined;
  await startSongPlayTransition(sourceCover, async () => {
    playPromise = playFromLibrary(song, coverUrl);
    await nextTick();
  });
  return playPromise;
}

function playFromList(song: SongSummary, event: MouseEvent) {
  const cover =
    event.currentTarget instanceof Element
      ? event.currentTarget.querySelector<HTMLElement>("[data-song-cover]")
      : null;
  return play(song, cover ?? undefined);
}

async function playFirst() {
  const song = firstPlayable.value;
  if (song) {
    await play(song);
  }
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <section
      v-show="showLibrary"
      class="isolate flex min-h-0 min-w-0 flex-1 flex-col bg-base-100"
      aria-label="歌曲列表"
    >
      <div class="hidden items-center gap-3 px-6 pt-4 pb-3 md:flex">
        <LibrarySearchInput />
      </div>
      <div
        class="mx-4 mt-1 mb-2 flex shrink-0 items-center gap-3 rounded-box bg-linear-to-br from-primary/17 to-base-200/55 p-2 sm:mx-6 sm:gap-4 sm:p-3 md:mt-0"
      >
        <img
          v-if="!term && !playlist && !artist"
          src="/assets/icon/inyue.svg"
          width="56"
          height="56"
          alt=""
          class="size-12 shrink-0 rounded-xl shadow-md sm:size-14"
        />
        <MusicArtwork v-else :src="playlistCoverUrl" class="w-12 rounded-xl shadow-md sm:w-14" />
        <div class="min-w-0 flex-1">
          <h2
            class="line-clamp-2 wrap-anywhere text-lg leading-tight font-bold tracking-tight sm:text-xl"
            :title="title"
          >
            {{ title }}
          </h2>
          <p v-if="term" class="mt-1 flex items-baseline gap-2 text-sm text-base-content/70">
            <span class="truncate">“{{ term }}”</span>
            <span v-if="searchTotal !== undefined" class="shrink-0"
              >共 {{ searchTotal }} 首歌曲</span
            >
          </p>
          <p v-else-if="songs.length" class="mt-1 text-sm text-base-content/70">
            {{ songs.length }}{{ hasMore ? "+" : "" }} 首歌曲
          </p>
        </div>
        <AsyncButton
          v-if="firstPlayable || songsSyncing"
          type="button"
          class="btn btn-primary btn-circle shrink-0 sm:btn-lg"
          :aria-label="songsSyncing && !firstPlayable ? '正在加载歌曲列表' : '播放歌单'"
          :loading="songsSyncing"
          :action="playFirst"
        >
          <template #icon>
            <Play
              class="size-4 shrink-0"
              :stroke-width="1.8"
              aria-hidden="true"
              fill="currentColor"
            />
          </template>
        </AsyncButton>
      </div>
      <PullToRefresh
        ref="pullToRefresh"
        v-model:refreshing="refreshing"
        :refresh="reloadLibrary"
        :disabled="pullRefreshDisabled"
        content-class="gap-4 px-4 pt-2 pb-5 sm:px-6"
        announcement-label="正在刷新歌曲列表"
      >
        <div v-if="loading && !songs.length && !retrying && !refreshing" role="status">
          <span class="sr-only">加载歌曲…</span>
          <template v-if="!checkingCache">
            <div
              v-if="skeletonCount && gridLayout"
              aria-hidden="true"
              class="grid"
              :class="gridStylesByLayout[gridLayout].container"
            >
              <div
                v-for="card in skeletonCount"
                :key="card"
                class="flex flex-col p-1"
                :class="gridStylesByLayout[gridLayout].skeletonCard"
              >
                <span class="skeleton aspect-square w-full rounded-lg" />
                <div class="space-y-1">
                  <span
                    class="skeleton mx-auto block w-4/5"
                    :class="gridStylesByLayout[gridLayout].skeletonLine"
                  />
                  <span
                    class="skeleton mx-auto block w-3/5"
                    :class="gridStylesByLayout[gridLayout].skeletonLine"
                  />
                </div>
              </div>
            </div>
            <div v-else-if="skeletonCount" aria-hidden="true" class="grid grid-cols-1 gap-1">
              <div
                v-for="row in skeletonCount"
                :key="row"
                class="flex items-center gap-3 py-2 pr-4 pl-2 lg:pl-3"
              >
                <span class="skeleton hidden h-3 w-6 shrink-0 sm:block" />
                <span class="skeleton size-10 shrink-0 rounded-[18%]" />
                <div class="min-w-0 flex-1 space-y-2">
                  <span class="skeleton block h-3 w-3/4 max-w-40" />
                  <span class="skeleton block h-2.5 w-1/2 max-w-24" />
                </div>
                <div class="hidden w-1/4 lg:block">
                  <span class="skeleton block h-3 w-2/3 max-w-28" />
                </div>
                <span class="skeleton mr-2 hidden h-3 w-8 shrink-0 sm:block" />
                <span class="skeleton size-4 shrink-0 rounded-full" />
              </div>
            </div>
            <div
              v-else
              aria-hidden="true"
              class="grid justify-items-center py-12 text-base-content/65"
            >
              <span class="loading loading-spinner loading-md" />
            </div>
          </template>
        </div>
        <div
          v-else-if="error || retrying"
          class="alert alert-error alert-soft gap-2.5 border-error/25 bg-error/15"
          role="alert"
        >
          <CircleAlert class="size-4 shrink-0" :stroke-width="1.8" aria-hidden="true" />
          <span class="min-w-0">{{ error }}</span>
          <button
            type="button"
            class="btn btn-sm shrink-0"
            :disabled="retrying"
            :aria-busy="retrying"
            @click="retryLibrary()"
          >
            <span v-if="retrying" class="loading loading-spinner loading-xs" aria-hidden="true" />
            重试
          </button>
        </div>
        <div
          v-else-if="!songs.length && !checkingCache"
          class="grid justify-items-center gap-3 py-12 text-center text-sm text-base-content/70"
        >
          <component
            :is="term ? Search : Music"
            class="size-8 text-primary shrink-0"
            :stroke-width="1.8"
            aria-hidden="true"
          />
          <p v-if="app.offline">没有符合条件的已缓存歌曲</p>
          <p v-else-if="term">没有匹配的歌曲</p>
          <p v-else>
            {{ artist ? "这位歌手还没有歌曲" : playlist ? "这个歌单还没有歌曲" : "暂无歌曲" }}
          </p>
          <!-- <NuxtLink v-if="!term" to="/songs/new" class="btn btn-ghost btn-sm text-primary"
            >新增歌曲</NuxtLink
          > -->
        </div>
        <div v-if="songs.length" :aria-busy="songsSyncing || undefined">
          <ul
            v-if="gridLayout"
            :key="songListKey"
            class="grid"
            :class="gridStylesByLayout[gridLayout].container"
          >
            <SongGridItem
              v-for="(song, index) in songs"
              :key="song.id"
              class="song-grid-enter"
              :style="{ '--song-enter-delay': songEnterDelays[index] }"
              :layout="gridLayout"
              :song="song"
              :cover-url="song.coverId ? coverUrls[song.coverId] : undefined"
              :active="current?.id === song.id"
              :playing="playing"
              :playback-loading="playbackLoading"
              :offline="app.offline"
              :cached="Boolean(offlineAudio?.has(song.id))"
              :downloading="isDownloading(song.id)"
              :sharing="isSharing(song.id)"
              @play="(song, cover) => play(song, cover)"
              @details="songManagement?.open($event)"
              @edit="songManagement?.openEdit($event)"
              @playlists="songManagement?.openPlaylists($event)"
              @share="shareSong($event)"
              @download="downloadSong($event)"
              @delete="songManagement?.openDelete($event)"
            />
          </ul>
          <ul
            v-else
            :key="songListKey"
            class="grid grid-cols-1 gap-1 [--song-enter-duration:380ms] [--song-enter-x:1.25rem]"
          >
            <li
              v-for="(song, index) in songs"
              :key="song.id"
              class="song-list-enter flex items-center gap-1 rounded-field"
              :style="{ '--song-enter-delay': songEnterDelays[index] }"
              :class="current?.id === song.id ? 'bg-primary/8' : 'hover:bg-base-200/70'"
            >
              <button
                class="group relative flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-field py-2 pr-1 pl-2 text-left lg:pr-3 lg:pl-3"
                :aria-label="`播放 ${song.title}`"
                :aria-busy="playbackLoading && current?.id === song.id"
                :aria-current="current?.id === song.id ? 'true' : undefined"
                :disabled="app.offline && !offlineAudio?.has(song.id)"
                :aria-description="
                  app.offline && !offlineAudio?.has(song.id)
                    ? '音频未缓存'
                    : [
                        offlineAudio?.has(song.id) && '音频已缓存',
                        current?.id === song.id &&
                          (playbackLoading ? '正在加载' : playing && '正在播放'),
                      ]
                        .filter(Boolean)
                        .join('，') || undefined
                "
                @click="playFromList(song, $event)"
              >
                <span
                  class="pointer-events-none absolute left-2 z-10 grid size-10 shrink-0 place-items-center rounded-[18%] text-center text-xs tabular-nums sm:relative sm:left-auto sm:size-auto sm:w-6"
                  :class="
                    current?.id === song.id && (playbackLoading || playing)
                      ? 'max-sm:bg-neutral/70'
                      : 'max-sm:opacity-0 max-sm:group-hover:bg-neutral/70 max-sm:group-hover:opacity-100'
                  "
                  aria-hidden="true"
                >
                  <span
                    v-if="playbackLoading && current?.id === song.id"
                    class="loading loading-spinner loading-xs text-neutral-content sm:text-primary"
                  />
                  <PlayingBars
                    v-else-if="playing && current?.id === song.id"
                    class="size-4 text-neutral-content sm:text-primary"
                  />
                  <template v-else
                    ><span class="hidden text-base-content/55 group-hover:opacity-0 sm:block">{{
                      index + 1
                    }}</span
                    ><Play
                      class="absolute size-4 shrink-0 text-neutral-content sm:text-base-content sm:opacity-0 sm:group-hover:opacity-100"
                      :stroke-width="1.8"
                      aria-hidden="true"
                      fill="currentColor"
                  /></template>
                </span>
                <MusicArtwork
                  data-song-cover
                  :src="song.coverId ? coverUrls[song.coverId] : undefined"
                  class="w-10"
                />
                <span class="min-w-0 flex-1">
                  <span
                    class="flex items-center gap-1.5 text-sm font-semibold group-disabled:opacity-65"
                    :class="{ 'text-primary': current?.id === song.id }"
                  >
                    <span class="truncate">{{ song.title }}</span>
                    <span
                      v-if="offlineAudio?.has(song.id)"
                      class="tooltip inline-flex shrink-0"
                      data-tip="已缓存"
                      aria-hidden="true"
                    >
                      <Check class="size-3 text-base-content/45" />
                    </span>
                  </span>
                  <span class="block truncate text-xs text-base-content/65"
                    >{{ song.artist
                    }}<span v-if="song.album" class="lg:hidden"> · {{ song.album }}</span></span
                  >
                </span>
                <span class="hidden w-[26%] truncate text-xs text-base-content/65 lg:block">{{
                  song.album || "—"
                }}</span>
                <span
                  class="hidden min-w-8 shrink-0 justify-items-end text-xs text-base-content/65 tabular-nums sm:grid"
                >
                  <span v-if="song.duration != null">{{ formatMusicTime(song.duration) }}</span>
                </span>
              </button>
              <SongActionMenu
                :song="song"
                :offline="app.offline"
                :cached="Boolean(offlineAudio?.has(song.id))"
                :downloading="isDownloading(song.id)"
                :sharing="isSharing(song.id)"
                @details="songManagement?.open($event)"
                @edit="songManagement?.openEdit($event)"
                @playlists="songManagement?.openPlaylists($event)"
                @share="shareSong($event)"
                @download="downloadSong($event)"
                @delete="songManagement?.openDelete($event)"
              />
            </li>
          </ul>
          <AsyncButton
            v-if="hasNextPage"
            class="btn btn-ghost btn-sm mt-3"
            :disabled="loading"
            :action="() => loadNextPage()"
          >
            加载更多
          </AsyncButton>
        </div>
      </PullToRefresh>
    </section>
    <slot />
    <LibraryPlayer />
    <SongManagementDialog ref="songManagement" :cover-urls="coverUrls" />
  </div>
</template>
