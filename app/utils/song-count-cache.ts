import type { SongListItem } from "~~/shared/types/library";
import type { SongLayout } from "~/types/song-layout";

const storagePrefix = "music-song-counts:";

const defaultSkeletonCount: Record<SongLayout, number> = {
  list: 6,
  grid: 24,
};

const maxSkeletonCount: Record<SongLayout, number> = {
  list: 20,
  grid: 50,
};

export function songCountStorageKey(userId: string) {
  return `${storagePrefix}${userId}`;
}

export function songCountBucket(playlist: string, artist = "") {
  return artist ? `artist:${artist}` : playlist || "all";
}

function normalizeCount(count: number) {
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

export function readCachedSongCounts(userId: string): Record<string, number> {
  if (!import.meta.client || !userId) {
    return {};
  }
  try {
    const raw = localStorage.getItem(songCountStorageKey(userId));
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const counts: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        key !== "__proto__" &&
        key !== "constructor" &&
        key !== "prototype" &&
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value >= 0
      ) {
        counts[key] = value;
      }
    }
    return counts;
  } catch {
    return {};
  }
}

export function writeCachedSongCounts(userId: string, counts: Record<string, number>) {
  if (!import.meta.client || !userId) {
    return;
  }
  try {
    localStorage.setItem(songCountStorageKey(userId), JSON.stringify(counts));
  } catch {
    /* Storage may be unavailable. */
  }
}

export function removeCachedSongCounts(userId: string) {
  if (!import.meta.client || !userId) {
    return;
  }
  try {
    localStorage.removeItem(songCountStorageKey(userId));
  } catch {
    /* Storage may be unavailable. */
  }
}

export function buildAllSongCounts(
  songs: readonly SongListItem[],
  knownPlaylistIds?: readonly string[],
): Record<string, number> {
  const counts: Record<string, number> = {
    all: songs.length,
    default: 0,
  };
  if (knownPlaylistIds) {
    for (const id of knownPlaylistIds) {
      if (id) {
        counts[id] = 0;
      }
    }
  }
  for (const song of songs) {
    if (song.artist) {
      const artistKey = songCountBucket("", song.artist);
      counts[artistKey] = (counts[artistKey] ?? 0) + 1;
    }
    if (!song.playlistIds.length) {
      counts.default = (counts.default ?? 0) + 1;
      continue;
    }
    for (const id of song.playlistIds) {
      counts[id] = (counts[id] ?? 0) + 1;
    }
  }
  return counts;
}

export function resolveSkeletonCount(layout: SongLayout, cachedCount: number | undefined): number {
  if (cachedCount === undefined) {
    return defaultSkeletonCount[layout];
  }
  return Math.min(normalizeCount(cachedCount), maxSkeletonCount[layout]);
}
