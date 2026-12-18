import { Capacitor } from "@capacitor/core";
import type {
  ArtistSummary,
  LibrarySongFilters,
  Playlist,
  PlaylistSummary,
  Song,
  SongDetails,
  SongListItem,
  SongPage,
} from "~~/shared/types/library";
import {
  isAfterSongCursor,
  matchesLibrarySearch,
  normalizeLibrarySearch,
  parseSongCursor,
  songCursor,
  sortArtistSummaries,
} from "~~/shared/library-search";
import { offlineSessionKey } from "~~/shared/offline-library";
import type { OfflineAccount, OfflineState } from "~/types/offline-library";
import { buildAllSongCounts } from "~/utils/song-count-cache";

export const offlineMaxAge = 30 * 86_400_000;

const stateKey = "session";
const storeName = "library";
let database: Promise<IDBDatabase> | undefined;

export function idbResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => Promise<T>,
) {
  if (!database) {
    const request = indexedDB.open("inyue-offline", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    database = idbResult(request).catch((error: unknown) => {
      database = undefined;
      throw error;
    });
  }
  const db = await database;
  const tx = db.transaction(storeName, mode);
  const complete = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  const [value] = await Promise.all([work(tx.objectStore(storeName)), complete]);
  return value;
}

export function scopedKeys(prefix: string) {
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

function getState(store: IDBObjectStore) {
  return idbResult<OfflineState | undefined>(store.get(stateKey));
}

export function readOfflineState() {
  return transaction("readonly", getState);
}

export async function changeOfflineAccount(expected: string | undefined, profile?: OfflineAccount) {
  const change = await transaction("readwrite", async (store) => {
    const current = await getState(store);
    if (current?.revision !== expected) {
      return { state: current };
    }
    const sameAccount =
      current?.profile && profile && current.profile.account.id === profile.account.id;
    if (!profile && !current?.profile) {
      return { state: current };
    }
    const state = { revision: sameAccount ? current.revision : crypto.randomUUID(), profile };
    store.put(state, stateKey);
    const removed = sameAccount ? undefined : current?.revision;
    if (removed) {
      store.delete(scopedKeys(`${removed}/`));
    }
    return { state, removed, switched: !sameAccount };
  });
  if (change.switched && change.state) {
    try {
      localStorage.setItem(offlineSessionKey, change.state.revision);
    } catch {
      // IndexedDB remains the source of truth if storage events are unavailable.
    }
  }
  if (change.removed) {
    const { removeMediaScope } = await import("./offline-media");
    void removeMediaScope(change.removed).catch(() => undefined);
  }
  return change.state;
}

export function withOfflineStore<T>(
  scope: string,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => T | Promise<T>,
) {
  return transaction(mode, async (store) => {
    const state = await getState(store);
    if (
      state?.revision !== scope ||
      !state.profile ||
      (!Capacitor.isNativePlatform() && state.profile.expiresAt <= Date.now())
    ) {
      return;
    }
    return work(store);
  });
}

export function readOfflineOwner(scope: string) {
  return transaction("readonly", async (store) => {
    const state = await getState(store);
    if (
      state?.revision !== scope ||
      !state.profile ||
      (!Capacitor.isNativePlatform() && state.profile.expiresAt <= Date.now())
    ) {
      return;
    }
    return state.profile.account.id;
  });
}

function songKey(scope: string, id: string) {
  return `${scope}/song/${id}`;
}

interface StoredSong {
  song: SongListItem & Partial<Pick<SongDetails, "lyrics">>;
  expires: number;
}

interface StoredPlaylists {
  items: Playlist[];
  artists?: ArtistSummary[];
  expires: number;
}

export function saveOfflineSongs(scope: string, songs: StoredSong["song"][]) {
  const expires = Date.now() + offlineMaxAge;
  return withOfflineStore(scope, "readwrite", async (store) => {
    await Promise.all(
      songs.map(async (song) => {
        const key = songKey(scope, song.id);
        const previous =
          "lyrics" in song ? undefined : await idbResult<StoredSong | undefined>(store.get(key));
        const lyrics = song.lyrics ?? previous?.song.lyrics;
        store.put({ song: lyrics === undefined ? song : { ...song, lyrics }, expires }, key);
      }),
    );
  });
}

export function saveOfflinePlaylists(scope: string, items: Playlist[], artists?: ArtistSummary[]) {
  return withOfflineStore(scope, "readwrite", (store) => {
    store.put({ items, artists, expires: Date.now() + offlineMaxAge }, `${scope}/playlists`);
  });
}

async function readStoredOfflinePlaylists(scope: string) {
  const result = await withOfflineStore(scope, "readonly", async (store) => {
    const [storedPlaylists, storedSongs] = await Promise.all([
      idbResult<StoredPlaylists | undefined>(store.get(`${scope}/playlists`)),
      idbResult<StoredSong[]>(store.getAll(scopedKeys(songKey(scope, "")))),
    ]);
    return { storedPlaylists, storedSongs };
  });
  const now = Date.now();
  const hasStoredPlaylists = Boolean(
    result?.storedPlaylists && result.storedPlaylists.expires > now,
  );
  const playlists = hasStoredPlaylists ? (result?.storedPlaylists?.items ?? []) : [];
  const storedArtists = hasStoredPlaylists ? result?.storedPlaylists?.artists : undefined;
  const songs = (result?.storedSongs ?? []).flatMap(({ song, expires }) =>
    expires > now ? [song] : [],
  );
  const counts = buildAllSongCounts(
    songs,
    playlists.map(({ id }) => id),
  );
  const favoriteByName = new Map(
    (storedArtists ?? []).flatMap((artist) =>
      artist.favoritedAt ? [[artist.name, artist.favoritedAt] as const] : [],
    ),
  );
  const artistCounts = new Map<string, number>();
  for (const song of songs) {
    if (song.artist) {
      artistCounts.set(song.artist, (artistCounts.get(song.artist) ?? 0) + 1);
    }
  }
  const offlineArtists = sortArtistSummaries(
    [...artistCounts.entries()].map(([name, songCount]) => ({
      name,
      songCount,
      favoritedAt: favoriteByName.get(name) ?? null,
    })),
  );
  return {
    hasData: hasStoredPlaylists || songs.length > 0,
    cachedArtists: storedArtists ? sortArtistSummaries(storedArtists) : offlineArtists,
    summary: {
      items: playlists.map((item) => ({ ...item, songCount: counts[item.id] ?? 0 })),
      artists: offlineArtists,
      allCount: counts.all ?? 0,
      defaultCount: counts.default ?? 0,
    },
  };
}

export async function readOfflinePlaylists(scope: string): Promise<PlaylistSummary> {
  return (await readStoredOfflinePlaylists(scope)).summary;
}

export async function readCachedOfflinePlaylists(
  scope: string,
): Promise<PlaylistSummary | undefined> {
  const { hasData, cachedArtists, summary } = await readStoredOfflinePlaylists(scope);
  return hasData ? { ...summary, artists: cachedArtists } : undefined;
}

export async function readOfflineSong(scope: string, id: string) {
  const entry = await withOfflineStore(scope, "readonly", (store) =>
    idbResult<StoredSong | undefined>(store.get(songKey(scope, id))),
  );
  return entry && entry.expires > Date.now() ? entry.song : undefined;
}

export async function readOfflineSongIds(scope: string) {
  const prefix = songKey(scope, "");
  const keys = await withOfflineStore(scope, "readonly", (store) =>
    idbResult(store.getAllKeys(scopedKeys(prefix))),
  );
  return (keys ?? []).flatMap((key) => (typeof key === "string" ? [key.slice(prefix.length)] : []));
}

export async function readOfflineSongs(scope: string, filters: Partial<LibrarySongFilters> = {}) {
  const entries = await withOfflineStore(scope, "readonly", (store) =>
    idbResult<StoredSong[]>(store.getAll(scopedKeys(songKey(scope, "")))),
  );
  const now = Date.now();
  const term = normalizeLibrarySearch(filters.q ?? "");
  return (entries ?? [])
    .flatMap(({ song, expires }) => (expires > now ? [song] : []))
    .filter(
      (song) =>
        (!filters.playlist ||
          (filters.playlist === "default"
            ? !song.playlistIds.length
            : song.playlistIds.includes(filters.playlist))) &&
        (!filters.artist || song.artist === filters.artist) &&
        (!term || matchesLibrarySearch(song, term)),
    )
    .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
}

export async function readOfflineSongPage(
  scope: string,
  filters: LibrarySongFilters,
  cursor?: string,
): Promise<SongPage> {
  const songs = await readOfflineSongs(scope, filters);
  const boundary = cursor && parseSongCursor(cursor);
  const remaining = boundary ? songs.filter((song) => isAfterSongCursor(song, boundary)) : songs;
  const items = remaining.slice(0, 50);
  const last = items.at(-1);
  return {
    items,
    nextCursor: remaining.length > items.length && last ? songCursor(last) : null,
    total: filters.q ? songs.length : undefined,
  };
}

export function removeOfflineSong(scope: string, id: string) {
  return removeOfflineSongs(scope, [id]);
}

export function removeOfflineSongs(scope: string, ids: readonly string[]) {
  return withOfflineStore(scope, "readwrite", (store) => {
    for (const id of ids) {
      store.delete(songKey(scope, id));
    }
  });
}

export function updateOfflineSong(scope: string, song: Song) {
  return withOfflineStore(scope, "readwrite", async (store) => {
    const key = songKey(scope, song.id);
    const entry = await idbResult<StoredSong | undefined>(store.get(key));
    store.put(
      {
        song: { ...song, playlistIds: entry?.song.playlistIds ?? [] },
        expires: Date.now() + offlineMaxAge,
      },
      key,
    );
  });
}

export function updateOfflineMembership(
  scope: string,
  id: string,
  changes: { id: string; included: boolean }[],
) {
  return withOfflineStore(scope, "readwrite", async (store) => {
    const key = songKey(scope, id);
    const entry = await idbResult<StoredSong | undefined>(store.get(key));
    if (!entry) {
      return;
    }
    const ids = new Set(entry.song.playlistIds);
    for (const change of changes) {
      if (change.included) {
        ids.add(change.id);
      } else {
        ids.delete(change.id);
      }
    }
    entry.song.playlistIds = [...ids];
    store.put(entry, key);
  });
}

export function removeOfflinePlaylist(scope: string, id: string) {
  return withOfflineStore(scope, "readwrite", async (store) => {
    const key = `${scope}/playlists`;
    const [songs, playlists] = await Promise.all([
      idbResult<StoredSong[]>(store.getAll(scopedKeys(songKey(scope, "")))),
      idbResult<StoredPlaylists | undefined>(store.get(key)),
    ]);
    if (playlists) {
      store.put({ ...playlists, items: playlists.items.filter((item) => item.id !== id) }, key);
    }
    for (const entry of songs) {
      if (!entry.song.playlistIds.includes(id)) {
        continue;
      }
      entry.song.playlistIds = entry.song.playlistIds.filter((item) => item !== id);
      store.put(entry, songKey(scope, entry.song.id));
    }
  });
}

export function pruneOfflineMetadata(scope: string) {
  return withOfflineStore(scope, "readwrite", async (store) => {
    const [songs, playlists] = await Promise.all([
      idbResult<StoredSong[]>(store.getAll(scopedKeys(songKey(scope, "")))),
      idbResult<StoredPlaylists | undefined>(store.get(`${scope}/playlists`)),
    ]);
    const now = Date.now();
    for (const { song, expires } of songs) {
      if (expires <= now) {
        store.delete(songKey(scope, song.id));
      }
    }
    if (playlists && playlists.expires <= now) {
      store.delete(`${scope}/playlists`);
    }
  });
}
