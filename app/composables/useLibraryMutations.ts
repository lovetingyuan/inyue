import { libraryError, libraryErrorCode } from "~/utils/library-error";
import { useAppStore } from "~/stores/app";
import { useSessionStore } from "~/stores/session";
import { usePlayerStore } from "~/stores/player";
import { useLibraryStore } from "~/stores/library";
import { useMusicApi } from "~/composables/useMusicApi";
import { useMutation, useQueryCache } from "@pinia/colada";
import type {
  ArtistFavoriteResult,
  Playlist,
  PlaylistSummary,
  Song,
  SongDetails,
  SongListItem,
  SongPage,
} from "~~/shared/types/library";
import { sortArtistSummaries } from "~~/shared/library-search";
import { accountQueryKey, libraryKeys } from "~/utils/music-query-keys";
import { songCountBucket } from "~/utils/song-count-cache";

function adjustPlaylistSummaryCounts(
  queryCache: ReturnType<typeof useQueryCache>,
  userId: string,
  deltas: Record<string, number>,
  artistDelta?: { name: string; delta: number },
) {
  const key = libraryKeys.playlists(userId);
  const current = queryCache.getQueryData<PlaylistSummary>(key);
  if (!current) {
    return;
  }
  const allDelta = deltas.all ?? 0;
  const defaultDelta = deltas.default ?? 0;
  const nextItems = current.items.map((item) => {
    const delta = deltas[item.id] ?? 0;
    if (!delta || item.songCount === undefined) {
      return item;
    }
    return { ...item, songCount: Math.max(0, item.songCount + delta) };
  });
  let nextArtists = current.artists;
  if (artistDelta?.name && artistDelta.delta) {
    const byName = new Map(current.artists.map((item) => [item.name, item]));
    const existing = byName.get(artistDelta.name);
    const count = Math.max(0, (existing?.songCount ?? 0) + artistDelta.delta);
    if (count > 0) {
      byName.set(artistDelta.name, {
        name: artistDelta.name,
        songCount: count,
        favoritedAt: existing?.favoritedAt ?? null,
      });
    } else {
      byName.delete(artistDelta.name);
    }
    nextArtists = sortArtistSummaries([...byName.values()]);
  }
  queryCache.setQueryData<PlaylistSummary>(key, {
    items: nextItems,
    artists: nextArtists,
    allCount: Math.max(0, current.allCount + allDelta),
    defaultCount: Math.max(0, current.defaultCount + defaultDelta),
  });
}

export function useSongSave() {
  const { request } = useMusicApi();
  const queryCache = useQueryCache();
  const session = useSessionStore();
  const library = useLibraryStore();
  const player = usePlayerStore();

  return useMutation({
    key: () => [...libraryKeys.user(session.userId), "save-song"],
    mutation: async ({ songId, body }: { songId?: string; body: FormData }) => {
      const { _data } = await request<Song>(songId ? `/api/songs/${songId}` : "/api/songs", {
        method: songId ? "PATCH" : "POST",
        body,
      });
      return _data;
    },
    onSuccess: async (song, { songId }, { userId, generation }) => {
      if (session.generation !== generation) {
        return;
      }
      if (songId && song) {
        player.updateTrackMetadata(song);
      } else if (!songId && song) {
        const deltas: Record<string, number> = { all: 1, default: 1 };
        if (song.artist) {
          deltas[songCountBucket("", song.artist)] = 1;
        }
        library.adjustSongCounts(userId, deltas);
        adjustPlaylistSummaryCounts(
          queryCache,
          userId,
          { all: 1, default: 1 },
          song.artist ? { name: song.artist, delta: 1 } : undefined,
        );
      }
      player.invalidateQueue();
      const scope = session.offlineScope;
      if (scope && song) {
        const { updateOfflineSong } = await import("~/utils/offline-library");
        await updateOfflineSong(scope, song).catch(() => undefined);
      }
      return Promise.allSettled([
        queryCache.invalidateQueries({ key: libraryKeys.songs(userId) }),
        queryCache.invalidateQueries({ key: libraryKeys.playlists(userId) }),
        ...(songId
          ? [queryCache.invalidateQueries({ key: libraryKeys.song(userId, songId) })]
          : []),
        queryCache.invalidateQueries({ key: accountQueryKey }),
      ]);
    },
    onMutate: () => ({ userId: session.userId, generation: session.generation }),
  });
}

export function usePlaylistSave() {
  const { request } = useMusicApi();
  const queryCache = useQueryCache();
  const session = useSessionStore();
  const library = useLibraryStore();

  return useMutation({
    key: () => [...libraryKeys.user(session.userId), "save-playlist"],
    mutation: async ({ playlistId, body }: { playlistId?: string; body: FormData }) => {
      const { _data } = await request<Playlist>(
        playlistId ? `/api/playlists/${playlistId}` : "/api/playlists",
        {
          method: playlistId ? "PATCH" : "POST",
          body,
        },
      );
      return _data;
    },
    onMutate: () => ({ userId: session.userId, generation: session.generation }),
    onSuccess: (playlist, { playlistId }, { userId, generation }) => {
      if (session.generation !== generation) {
        return;
      }
      if (!playlistId && playlist) {
        library.setSongCount(userId, playlist.id, 0);
      }
      return Promise.allSettled([
        queryCache.invalidateQueries({ key: libraryKeys.playlists(userId) }),
        queryCache.invalidateQueries({ key: accountQueryKey }),
      ]);
    },
  });
}

export function useLibraryDelete() {
  const { request } = useMusicApi();
  const queryCache = useQueryCache();
  const session = useSessionStore();
  const library = useLibraryStore();
  const player = usePlayerStore();

  return useMutation({
    key: () => [...libraryKeys.user(session.userId), "delete"],
    mutation: async ({ kind, id }: { kind: "song" | "playlist"; id: string }) => {
      await request(kind === "song" ? `/api/songs/${id}` : `/api/playlists/${id}`, {
        method: "DELETE",
      });
    },
    onMutate: () => ({ userId: session.userId, generation: session.generation }),
    async onSuccess(_, { kind, id }, { userId, generation }) {
      if (session.generation !== generation) {
        return;
      }
      if (kind === "song") {
        const listed: SongListItem | undefined =
          queryCache.getQueryData<SongDetails>(libraryKeys.song(userId, id)) ??
          queryCache
            .getQueryData<{ pages: SongPage[] }>(libraryKeys.songPages(userId, library.filters))
            ?.pages.flatMap(({ items }) => items)
            .find((item) => item.id === id);
        if (listed) {
          const deltas: Record<string, number> = { all: -1 };
          if (listed.artist) {
            deltas[songCountBucket("", listed.artist)] = -1;
          }
          if (!listed.playlistIds.length) {
            deltas.default = -1;
          } else {
            for (const playlistId of listed.playlistIds) {
              deltas[playlistId] = -1;
            }
          }
          library.adjustSongCounts(userId, deltas);
          adjustPlaylistSummaryCounts(
            queryCache,
            userId,
            deltas,
            listed.artist ? { name: listed.artist, delta: -1 } : undefined,
          );
        } else {
          library.adjustSongCounts(userId, { all: -1 });
          adjustPlaylistSummaryCounts(queryCache, userId, { all: -1 });
        }
        library.songId = undefined;
      } else {
        library.removeSongCount(userId, id);
        if (library.playlist === id) {
          library.selectPlaylist("default");
        }
      }
      const scope = session.offlineScope;
      if (scope) {
        const { removeOfflineSong, removeOfflinePlaylist } =
          await import("~/utils/offline-library");
        if (kind === "song") {
          await removeOfflineSong(scope, id).catch(() => undefined);
          const { removeOfflineAudio } = await import("~/utils/offline-media");
          void removeOfflineAudio(scope, id).catch(() => undefined);
        } else {
          await removeOfflinePlaylist(scope, id).catch(() => undefined);
        }
      }
      if (kind === "song") {
        player.invalidateQueue();
      }
      await Promise.allSettled([
        queryCache.invalidateQueries({ key: libraryKeys.songs(userId) }),
        queryCache.invalidateQueries({ key: libraryKeys.details(userId) }),
        queryCache.invalidateQueries({ key: libraryKeys.playlists(userId) }),
        queryCache.invalidateQueries({ key: accountQueryKey }),
        ...(kind === "song" ? [player.remove(id)] : []),
      ]);
    },
  });
}

export function useSongMembershipSave() {
  const { request } = useMusicApi();
  const queryCache = useQueryCache();
  const session = useSessionStore();
  const library = useLibraryStore();
  const player = usePlayerStore();

  return useMutation({
    key: () => [...libraryKeys.user(session.userId), "save-memberships"],
    async mutation(
      { songId, changes }: { songId: string; changes: { id: string; included: boolean }[] },
      { generation },
    ) {
      const succeeded: typeof changes = [];
      const failed: { id: string; message: string }[] = [];
      let error = "";
      for (const change of changes) {
        if (session.generation !== generation) {
          break;
        }
        try {
          await request(`/api/playlists/${change.id}/songs/${songId}`, {
            method: change.included ? "PUT" : "DELETE",
          });
          succeeded.push(change);
        } catch (cause) {
          const message = libraryError(cause);
          if (libraryErrorCode(cause) === "PLAYLIST_NOT_FOUND") {
            failed.push({ id: change.id, message });
          } else {
            error ||= message;
          }
        }
      }
      return { succeeded, failed, error };
    },
    onMutate: () => ({ userId: session.userId, generation: session.generation }),
    async onSuccess({ succeeded }, { songId }, { userId, generation }) {
      if (!succeeded.length || session.generation !== generation) {
        return;
      }
      const scope = session.offlineScope;
      if (scope) {
        const { updateOfflineMembership } = await import("~/utils/offline-library");
        await updateOfflineMembership(scope, songId, succeeded).catch(() => undefined);
      }
      player.invalidateQueue();
      const key = libraryKeys.song(userId, songId);
      queryCache.cancelQueries({ key, exact: true });
      const song = queryCache.getQueryData<SongDetails>(key);
      const deltas: Record<string, number> = {};
      for (const { id, included } of succeeded) {
        deltas[id] = included ? 1 : -1;
      }
      if (song) {
        const wasDefault = !song.playlistIds.length;
        const ids = new Set(song.playlistIds);
        for (const { id, included } of succeeded) {
          if (included) {
            ids.add(id);
          } else {
            ids.delete(id);
          }
        }
        const isDefault = !ids.size;
        if (wasDefault && !isDefault) {
          deltas.default = -1;
        } else if (!wasDefault && isDefault) {
          deltas.default = 1;
        }
        queryCache.setQueryData(key, { ...song, playlistIds: [...ids] });
      }
      library.adjustSongCounts(userId, deltas);
      adjustPlaylistSummaryCounts(queryCache, userId, deltas);
      await Promise.allSettled([
        queryCache.invalidateQueries({ key, exact: true }),
        queryCache.invalidateQueries({ key: libraryKeys.songs(userId) }),
        queryCache.invalidateQueries({ key: libraryKeys.playlists(userId) }),
      ]);
    },
  });
}

function updateArtistFavoritedAt(
  summary: PlaylistSummary,
  name: string,
  favoritedAt: number | null,
): PlaylistSummary {
  let matched = false;
  const artists = summary.artists.map((artist) => {
    if (artist.name !== name) {
      return artist;
    }
    matched = true;
    return { ...artist, favoritedAt };
  });
  return matched ? { ...summary, artists: sortArtistSummaries(artists) } : summary;
}

export function useArtistFavoriteToggle() {
  const { request } = useMusicApi();
  const queryCache = useQueryCache();
  const app = useAppStore();
  const session = useSessionStore();
  const library = useLibraryStore();
  const desired = new Map<string, boolean>();
  const rollback = new Map<string, number | null>();
  const running = new Set<string>();

  function currentSummary(userId: string) {
    return (
      queryCache.getQueryData<PlaylistSummary>(libraryKeys.playlists(userId)) ??
      (session.offlineScope && library.cachedPlaylists?.scope === session.offlineScope
        ? library.cachedPlaylists.summary
        : undefined)
    );
  }

  function applyFavoritedAt(userId: string, name: string, favoritedAt: number | null) {
    const key = libraryKeys.playlists(userId);
    const live = queryCache.getQueryData<PlaylistSummary>(key);
    let updated: PlaylistSummary | undefined;
    if (live) {
      updated = updateArtistFavoritedAt(live, name, favoritedAt);
      queryCache.setQueryData(key, updated);
    }
    if (session.offlineScope && library.cachedPlaylists?.scope === session.offlineScope) {
      const nextCached = updateArtistFavoritedAt(
        library.cachedPlaylists.summary,
        name,
        favoritedAt,
      );
      library.cachedPlaylists = { scope: session.offlineScope, summary: nextCached };
      updated ??= nextCached;
    }
    return updated;
  }

  async function syncArtist(syncKey: string, userId: string, generation: number, name: string) {
    running.add(syncKey);
    try {
      while (desired.has(syncKey)) {
        const nextFavorite = desired.get(syncKey);
        desired.delete(syncKey);
        if (nextFavorite === undefined || session.generation !== generation) {
          break;
        }
        try {
          const { _data } = await request<ArtistFavoriteResult>("/api/artists/favorite", {
            method: "PUT",
            body: { name, favorite: nextFavorite },
          });
          if (session.generation !== generation) {
            break;
          }
          const committed = _data ? _data.favoritedAt : nextFavorite ? Date.now() : null;
          rollback.set(syncKey, committed);
          if (!desired.has(syncKey)) {
            const updated = applyFavoritedAt(userId, name, committed);
            const scope = session.offlineScope;
            if (scope && updated) {
              const { saveOfflinePlaylists } = await import("~/utils/offline-library");
              await saveOfflinePlaylists(scope, updated.items, updated.artists).catch(
                () => undefined,
              );
            }
          }
        } catch (cause) {
          if (session.generation !== generation) {
            break;
          }
          if (!desired.has(syncKey)) {
            const previous = rollback.get(syncKey) ?? null;
            applyFavoritedAt(userId, name, previous);
            app.showToast(libraryError(cause), { tone: "error" });
            if (libraryErrorCode(cause) === "ARTIST_NOT_FOUND") {
              void queryCache.invalidateQueries({
                key: libraryKeys.playlists(userId),
                exact: true,
              });
            }
          }
        }
      }
    } finally {
      running.delete(syncKey);
      if (!desired.has(syncKey)) {
        rollback.delete(syncKey);
      }
    }
  }

  function toggle(name: string, favorite: boolean) {
    if (app.offline || !session.userId || !name) {
      return;
    }
    const userId = session.userId;
    const generation = session.generation;
    const syncKey = `${generation}:${name}`;
    const summary = currentSummary(userId);
    const artists = summary?.artists ?? [];
    const existing = artists.find((artist) => artist.name === name);
    if (!rollback.has(syncKey)) {
      rollback.set(syncKey, existing?.favoritedAt ?? null);
    }
    const latestFavoritedAt = artists.reduce(
      (max, artist) => Math.max(max, artist.favoritedAt ?? 0),
      0,
    );
    const optimisticFavoritedAt = favorite ? Math.max(Date.now(), latestFavoritedAt + 1) : null;
    queryCache.cancelQueries({ key: libraryKeys.playlists(userId), exact: true });
    applyFavoritedAt(userId, name, optimisticFavoritedAt);
    desired.set(syncKey, favorite);
    if (!running.has(syncKey)) {
      void syncArtist(syncKey, userId, generation, name);
    }
  }

  return { toggle };
}
