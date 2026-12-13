import { computed, ref, shallowRef, watch } from "vue";
import { useTimeoutFn } from "@vueuse/core";
import { defineStore } from "pinia";
import type { PlaylistSummary, SongListItem } from "~~/shared/types/library";
import {
  buildAllSongCounts,
  readCachedSongCounts,
  songCountBucket,
  writeCachedSongCounts,
} from "~/utils/song-count-cache";

function countsEqual(a: Record<string, number>, b: Record<string, number>) {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  return (
    keysA.length === keysB.length &&
    keysA.every((key) => Object.hasOwn(b, key) && a[key] === b[key])
  );
}

export const useLibraryStore = defineStore("library", () => {
  const playlist = ref("");
  const artist = ref("");
  const search = ref("");
  const term = ref("");
  const searchOpen = ref(false);
  const searching = ref(false);
  const composing = ref(false);
  const songId = ref<string>();
  const songCounts = ref<Record<string, number>>({});
  const cachedPlaylists = shallowRef<{ scope: string; summary: PlaylistSummary }>();
  let loadedCountsUserId = "";
  const filters = computed(() => ({
    playlist: term.value ? "" : playlist.value,
    artist: term.value ? "" : artist.value,
    q: term.value,
  }));

  const { start: scheduleSearch, stop: cancelSearch } = useTimeoutFn(submitSearch, 300, {
    immediate: false,
  });

  watch([() => search.value.trim(), composing], ([keyword, isComposing]) => {
    cancelSearch();
    if (isComposing || keyword === term.value) {
      return;
    }
    if (keyword) {
      scheduleSearch();
    } else {
      submitSearch();
    }
  });

  function loadSongCounts(userId: string) {
    if (!import.meta.client) {
      return;
    }
    if (!userId) {
      loadedCountsUserId = "";
      if (Object.keys(songCounts.value).length) {
        songCounts.value = {};
      }
      return;
    }
    if (loadedCountsUserId === userId) {
      return;
    }
    loadedCountsUserId = userId;
    songCounts.value = readCachedSongCounts(userId);
  }

  function updateSongCounts(userId: string, next: Record<string, number>) {
    if (countsEqual(songCounts.value, next)) {
      return;
    }
    songCounts.value = next;
    writeCachedSongCounts(userId, next);
  }

  function getSongCount(playlistId: string, artistName = "") {
    const bucket = songCountBucket(playlistId, artistName);
    return Object.hasOwn(songCounts.value, bucket) ? songCounts.value[bucket] : undefined;
  }

  function setSongCount(userId: string, playlistId: string, count: number, artistName = "") {
    if (!import.meta.client || !userId || !Number.isSafeInteger(count) || count < 0) {
      return;
    }
    loadSongCounts(userId);
    const bucket = songCountBucket(playlistId, artistName);
    if (Object.hasOwn(songCounts.value, bucket) && songCounts.value[bucket] === count) {
      return;
    }
    updateSongCounts(userId, { ...songCounts.value, [bucket]: count });
  }

  function syncAllSongCounts(
    userId: string,
    songs: readonly SongListItem[],
    knownPlaylistIds?: readonly string[],
  ) {
    if (!import.meta.client || !userId) {
      return;
    }
    loadSongCounts(userId);
    const next = buildAllSongCounts(songs, knownPlaylistIds);
    if (!knownPlaylistIds) {
      for (const key of Object.keys(songCounts.value)) {
        if (
          key !== "all" &&
          key !== "default" &&
          !key.startsWith("artist:") &&
          !Object.hasOwn(next, key)
        ) {
          next[key] = 0;
        }
      }
    }
    updateSongCounts(userId, next);
  }

  function adjustSongCounts(userId: string, deltas: Record<string, number>) {
    if (!import.meta.client || !userId) {
      return;
    }
    loadSongCounts(userId);
    let changed = false;
    const next = { ...songCounts.value };
    for (const [key, delta] of Object.entries(deltas)) {
      if (!delta || !Object.hasOwn(next, key)) {
        continue;
      }
      const value = Math.max(0, (next[key] ?? 0) + delta);
      if (value !== next[key]) {
        next[key] = value;
        changed = true;
      }
    }
    if (changed) {
      updateSongCounts(userId, next);
    }
  }

  function removeSongCount(userId: string, playlistId: string) {
    if (!import.meta.client || !userId || !playlistId || playlistId === "default") {
      return;
    }
    loadSongCounts(userId);
    if (!Object.hasOwn(songCounts.value, playlistId)) {
      return;
    }
    const { [playlistId]: _removed, ...rest } = songCounts.value;
    updateSongCounts(userId, rest);
  }

  function replaceSongCounts(userId: string, counts: Record<string, number>) {
    if (!import.meta.client || !userId) {
      return;
    }
    loadSongCounts(userId);
    const next: Record<string, number> = {};
    for (const [key, value] of Object.entries(counts)) {
      if (Number.isSafeInteger(value) && value >= 0) {
        next[key] = value;
      }
    }
    updateSongCounts(userId, next);
  }

  function selectPlaylist(id: string) {
    cancelSearch();
    playlist.value = id;
    artist.value = "";
    search.value = "";
    term.value = "";
    searchOpen.value = false;
    composing.value = false;
  }

  function selectArtist(name: string) {
    cancelSearch();
    playlist.value = "";
    artist.value = name;
    search.value = "";
    term.value = "";
    searchOpen.value = false;
    composing.value = false;
  }

  function submitSearch() {
    cancelSearch();
    term.value = search.value.trim();
  }

  function clearSearch() {
    cancelSearch();
    search.value = "";
    term.value = "";
    composing.value = false;
  }

  function closeSearch() {
    clearSearch();
    searchOpen.value = false;
  }

  function reset() {
    selectPlaylist("");
    songId.value = undefined;
    loadedCountsUserId = "";
    songCounts.value = {};
    cachedPlaylists.value = undefined;
  }

  return {
    playlist,
    artist,
    search,
    term,
    searchOpen,
    searching,
    composing,
    songId,
    songCounts,
    cachedPlaylists,
    filters,
    loadSongCounts,
    getSongCount,
    setSongCount,
    syncAllSongCounts,
    adjustSongCounts,
    removeSongCount,
    replaceSongCounts,
    selectPlaylist,
    selectArtist,
    submitSearch,
    clearSearch,
    closeSearch,
    reset,
  };
});
