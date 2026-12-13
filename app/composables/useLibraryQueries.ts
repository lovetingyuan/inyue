import { useSessionStore } from "~/stores/session";
import { usePlayerStore } from "~/stores/player";
import { useLibraryStore } from "~/stores/library";
import { useAppStore } from "~/stores/app";
import { useMusicApi } from "~/composables/useMusicApi";
import {
  computed,
  onMounted,
  onScopeDispose,
  ref,
  shallowRef,
  watch,
  watchEffect,
  type Ref,
} from "vue";
import { useDebounceFn, useEventBus } from "@vueuse/core";
import { useNuxtApp } from "#app";
import { useInfiniteQuery, useQuery, useQueryCache, useQueryState } from "@pinia/colada";
import type {
  LibrarySongFilters,
  PlaylistSummary,
  SongSummary,
  SongDetails,
  SongPage,
} from "~~/shared/types/library";
import { releaseCoverObjectUrl, retainCoverObjectUrl } from "~/utils/cover-object-urls";
import { responseStatus } from "~/utils/library-error";
import { libraryKeys, offlineAudioChanged } from "~/utils/music-query-keys";
import { songCountBucket } from "~/utils/song-count-cache";

function connectionKey<T extends readonly unknown[]>(key: T, offline: boolean) {
  return offline ? ([...key, "offline"] as const) : key;
}

export function useLibraryQueries() {
  const session = useSessionStore();
  const library = useLibraryStore();
  const app = useAppStore();
  const queryCache = useQueryCache();
  const nuxtApp = useNuxtApp();
  const { request } = useMusicApi();
  const enabled = () => Boolean(session.userId) && (!app.offline || Boolean(session.offlineScope));

  function syncSongPageCounts(
    userId: string,
    filters: LibrarySongFilters,
    page: SongPage,
  ) {
    if (!import.meta.client || !userId || filters.q) {
      return;
    }
    if (!filters.playlist && !filters.artist && page.nextCursor === null) {
      const knownPlaylists = queryCache.getQueryData<PlaylistSummary>(
        libraryKeys.playlists(userId),
      );
      library.syncAllSongCounts(
        userId,
        page.items,
        knownPlaylists?.items.map(({ id }) => id),
      );
      return;
    }
    const current = library.getSongCount(filters.playlist, filters.artist);
    if (page.nextCursor === null || current === undefined || current < page.items.length) {
      library.setSongCount(userId, filters.playlist, page.items.length, filters.artist);
    }
  }

  const songs = useInfiniteQuery<SongPage, Error, string>(() => {
    const userId = session.userId;
    const filters = library.filters;
    const scope = session.offlineScope;
    const offline = app.offline;
    return {
      key: connectionKey(libraryKeys.songPages(userId, filters), offline),
      enabled: enabled(),
      // The HTTP request already retries once.
      retry: 0,
      ssrCatchError: true,
      initialPageParam: "",
      query: async ({ pageParam, signal }) => {
        if (offline && scope) {
          const { readOfflineSongPage } = await import("~/utils/offline-library");
          return readOfflineSongPage(scope, filters, pageParam);
        }
        try {
          const { _data } = await request<SongPage>("/api/songs", {
            query: {
              playlist: filters.playlist || undefined,
              artist: filters.artist || undefined,
              q: filters.q || undefined,
              summary: true,
              cursor: pageParam || undefined,
            },
            retry: 1,
            signal,
          });
          if (_data && !signal.aborted) {
            if (!pageParam) {
              syncSongPageCounts(userId, filters, _data);
            }
            if (scope) {
              const { saveOfflineSongs } = await import("~/utils/offline-library");
              await saveOfflineSongs(scope, _data.items).catch(() => undefined);
            }
          }
          return _data ?? { items: [], nextCursor: null };
        } catch (cause) {
          if (
            import.meta.client &&
            !signal.aborted &&
            responseStatus(cause) === 404 &&
            filters.playlist &&
            filters.playlist !== "default"
          ) {
            library.removeSongCount(userId, filters.playlist);
          }
          throw cause;
        }
      },
      getNextPageParam: (page) => page.nextCursor,
    };
  });
  const cachedPage = shallowRef<SongPage>();
  const checkingCache = ref(false);
  const loadingMore = ref(false);
  let cacheReadRevision = 0;
  let loadMoreRevision = 0;

  if (import.meta.client) {
    watch(
      [
        () => session.userId,
        () => session.offlineScope,
        () => library.filters.playlist,
        () => library.filters.artist,
        () => library.filters.q,
        () => app.offline,
        () => Boolean(songs.data.value),
      ],
      ([userId, scope, playlist, artist, q, offline, hasLiveData]) => {
        const revision = ++cacheReadRevision;
        cachedPage.value = undefined;
        if (offline || !userId || !scope || hasLiveData) {
          checkingCache.value = false;
          return;
        }
        checkingCache.value = true;
        void import("~/utils/offline-library")
          .then(({ readOfflineSongPage }) => readOfflineSongPage(scope, { playlist, artist, q }))
          .then((page) => {
            if (revision !== cacheReadRevision) {
              return;
            }
            if (!songs.data.value && page.items.length) {
              cachedPage.value = page;
            }
            checkingCache.value = false;
          })
          .catch(() => {
            if (revision === cacheReadRevision) {
              checkingCache.value = false;
            }
          });
      },
      { immediate: true },
    );
    watch(
      [
        () => session.userId,
        () => library.filters.playlist,
        () => library.filters.artist,
        () => library.filters.q,
        () => app.offline,
      ],
      () => {
        loadMoreRevision++;
        loadingMore.value = false;
      },
    );
    if (!nuxtApp.isHydrating) {
      library.loadSongCounts(session.userId);
    }
    onMounted(() => {
      library.loadSongCounts(session.userId);
      const firstPage = songs.data.value?.pages[0];
      if (!app.offline && !library.filters.q && firstPage) {
        syncSongPageCounts(session.userId, library.filters, firstPage);
      }
    });
    watch(
      () => session.userId,
      (userId) => {
        if (!nuxtApp.isHydrating) {
          library.loadSongCounts(userId);
        }
      },
    );
  }
  if (import.meta.client && nuxtApp.isHydrating && nuxtApp.payload.serverRendered) {
    // The SSR queries finish before the browser verifies its offline cache scope.
    watch(
      () => session.offlineScope,
      async (scope) => {
        if (!scope || app.offline) {
          return;
        }
        const { saveOfflineSongs } = await import("~/utils/offline-library");
        if (scope !== session.offlineScope || app.offline) {
          return;
        }
        const items = songs.data.value?.pages.flatMap(({ items }) => items);
        if (items) {
          await saveOfflineSongs(scope, items).catch(() => undefined);
        }
      },
      { once: true },
    );
  }
  useQuery(() => {
    const id = library.songId;
    const scope = session.offlineScope;
    const offline = app.offline;
    return {
      key: connectionKey(libraryKeys.song(session.userId, id ?? ""), offline),
      enabled: Boolean(id) && enabled(),
      query: async ({ signal }) => {
        if (!id) {
          return;
        }
        if (offline && scope) {
          const { readOfflineSong } = await import("~/utils/offline-library");
          const song = await readOfflineSong(scope, id);
          if (!song) {
            throw new Error("歌曲详情尚未缓存。");
          }
          return { ...song, lyrics: song.lyrics ?? null };
        }
        try {
          const { _data } = await request<SongDetails>(`/api/songs/${id}`, { signal });
          if (scope && _data && !signal.aborted) {
            const { saveOfflineSongs } = await import("~/utils/offline-library");
            await saveOfflineSongs(scope, [_data]).catch(() => undefined);
          }
          return _data;
        } catch (cause) {
          if (scope && responseStatus(cause) === 404) {
            const { removeOfflineSong } = await import("~/utils/offline-library");
            await removeOfflineSong(scope, id).catch(() => undefined);
          }
          throw cause;
        }
      },
    };
  });
  const player = usePlayerStore();
  const items = computed(
    () =>
      songs.data.value?.pages.flatMap(({ items: pageItems }) => pageItems) ??
      cachedPage.value?.items ??
      [],
  );
  const hasNextPage = computed(() => Boolean(songs.data.value && songs.hasNextPage.value));
  const hasMore = computed(() =>
    songs.data.value ? songs.hasNextPage.value : cachedPage.value?.nextCursor != null,
  );
  const searchTotal = computed(() => songs.data.value?.pages[0]?.total ?? cachedPage.value?.total);
  const syncing = computed(() => !app.offline && songs.isLoading.value && !loadingMore.value);

  async function loadNextPage() {
    const revision = ++loadMoreRevision;
    loadingMore.value = true;
    try {
      return await songs.loadNextPage();
    } finally {
      if (revision === loadMoreRevision) {
        loadingMore.value = false;
      }
    }
  }

  function play(song: SongSummary, coverUrl: string | null) {
    const { filters } = library;
    const scope = session.offlineScope;
    const loaded = items.value;
    const live = Boolean(songs.data.value);
    const hasMoreLive = Boolean(songs.hasNextPage.value);
    const seedSongs = loaded.some((item) => item.id === song.id) ? loaded : [song];
    const queueKey = JSON.stringify([
      "songs",
      app.offline ? "offline" : "online",
      filters.playlist,
      filters.artist,
      filters.q,
    ]);
    return player.play(
      { ...song, coverUrl },
      async (signal) => {
        if (app.offline && scope) {
          const { readOfflineSongs } = await import("~/utils/offline-library");
          return (await readOfflineSongs(scope, filters)).map(({ id }) => id);
        }
        if (live && !hasMoreLive && loaded.some((item) => item.id === song.id)) {
          return loaded.map(({ id }) => id);
        }
        const { _data } = await request<{ ids: string[] }>("/api/songs", {
          query: {
            playlist: filters.playlist || undefined,
            artist: filters.artist || undefined,
            q: filters.q || undefined,
            ids: true,
          },
          retry: 0,
          timeout: 5000,
          signal,
        });
        return _data?.ids ?? [];
      },
      {
        queueKey,
        seedSongs,
        needsFullQueue: !app.offline && (!live || hasMoreLive),
      },
    );
  }

  return {
    songs,
    items,
    hasNextPage,
    hasMore,
    searchTotal,
    checkingCache,
    syncing,
    loadNextPage,
    play,
  };
}

export function usePlaylistQuery() {
  const session = useSessionStore();
  const library = useLibraryStore();
  const app = useAppStore();
  const nuxtApp = useNuxtApp();
  const { request } = useMusicApi();

  function syncPlaylistsCounts(userId: string, summary: PlaylistSummary) {
    if (!import.meta.client || !userId) {
      return;
    }
    const counts: Record<string, number> = {
      all: summary.allCount,
      default: summary.defaultCount,
    };
    for (const item of summary.items) {
      if (item.songCount !== undefined) {
        counts[item.id] = item.songCount;
      }
    }
    for (const artist of summary.artists) {
      counts[songCountBucket("", artist.name)] = artist.songCount;
    }
    library.replaceSongCounts(userId, counts);
  }

  const playlists = useQuery(() => {
    const userId = session.userId;
    const scope = session.offlineScope;
    const offline = app.offline;
    return {
      key: connectionKey(libraryKeys.playlists(userId), offline),
      enabled: Boolean(userId) && (!offline || Boolean(scope)),
      ssrCatchError: true,
      query: async ({ signal }) => {
        if (offline && scope) {
          const { readOfflinePlaylists } = await import("~/utils/offline-library");
          return readOfflinePlaylists(scope);
        }
        const { _data } = await request<PlaylistSummary>("/api/playlists", {
          query: { summary: "true" },
          signal,
        });
        if (_data && !signal.aborted) {
          syncPlaylistsCounts(userId, _data);
          if (scope) {
            const { saveOfflinePlaylists } = await import("~/utils/offline-library");
            await saveOfflinePlaylists(scope, _data.items, _data.artists).catch(() => undefined);
          }
        }
        return _data ?? { items: [], artists: [], allCount: 0, defaultCount: 0 };
      },
    };
  });
  if (import.meta.client) {
    let playlistCacheRevision = 0;
    watch(
      [
        () => session.userId,
        () => session.offlineScope,
        () => app.offline,
        () => Boolean(playlists.data.value),
      ],
      ([userId, scope, offline, hasLiveData]) => {
        const revision = ++playlistCacheRevision;
        if (offline || !userId || !scope || hasLiveData) {
          library.cachedPlaylists = undefined;
          return;
        }
        if (library.cachedPlaylists?.scope === scope) {
          return;
        }
        library.cachedPlaylists = undefined;
        void import("~/utils/offline-library")
          .then(({ readCachedOfflinePlaylists }) => readCachedOfflinePlaylists(scope))
          .then((summary) => {
            if (revision !== playlistCacheRevision || playlists.data.value) {
              return;
            }
            library.cachedPlaylists = summary ? { scope, summary } : undefined;
          })
          .catch(() => undefined);
      },
      { immediate: true },
    );
  }
  if (import.meta.client && nuxtApp.isHydrating && nuxtApp.payload.serverRendered) {
    onMounted(() => {
      if (!app.offline && playlists.data.value) {
        syncPlaylistsCounts(session.userId, playlists.data.value);
      }
    });
    watch(
      () => session.offlineScope,
      async (scope) => {
        if (!scope || app.offline) {
          return;
        }
        const { saveOfflinePlaylists } = await import("~/utils/offline-library");
        if (scope !== session.offlineScope || app.offline) {
          return;
        }
        const summary = playlists.data.value;
        if (summary) {
          await saveOfflinePlaylists(scope, summary.items, summary.artists).catch(() => undefined);
        }
      },
      { once: true },
    );
  }
}

export function usePlaylistState() {
  const session = useSessionStore();
  const library = useLibraryStore();
  const app = useAppStore();
  const cache = useQueryCache();
  const key = () => connectionKey(libraryKeys.playlists(session.userId), app.offline);
  const { data, error } = useQueryState<PlaylistSummary>(key);
  const summary = computed(
    () =>
      data.value ??
      (!app.offline &&
      session.offlineScope &&
      library.cachedPlaylists?.scope === session.offlineScope
        ? library.cachedPlaylists.summary
        : undefined),
  );
  const playlists = computed(() => summary.value?.items ?? []);
  const artists = computed(() => summary.value?.artists ?? []);
  const allCount = computed(() => summary.value?.allCount);
  const defaultCount = computed(() => summary.value?.defaultCount);
  const covers = useCoverState(() =>
    playlists.value.flatMap(({ coverId }) => (coverId ? [coverId] : [])),
  );
  return {
    playlists,
    artists,
    allCount,
    defaultCount,
    covers,
    error,
    retry: () => cache.invalidateQueries({ key: key(), exact: true }),
  };
}

export function useSongDetailsState() {
  const session = useSessionStore();
  const app = useAppStore();
  const library = useLibraryStore();
  return useQueryState<SongDetails>(() =>
    connectionKey(libraryKeys.song(session.userId, library.songId ?? ""), app.offline),
  );
}

export function useOfflineAudio() {
  const app = useAppStore();
  const session = useSessionStore();
  const queryCache = useQueryCache();
  const key = () =>
    [...libraryKeys.user(session.userId), "offline-audio", session.offlineScope ?? ""] as const;

  if (import.meta.client) {
    const refresh = useDebounceFn((scope: string) => {
      if (scope === session.offlineScope) {
        return queryCache.invalidateQueries({ key: key(), exact: true });
      }
    }, 150);
    useEventBus<string>(offlineAudioChanged).on((scope) => {
      if (scope === session.offlineScope) {
        void refresh(scope);
      }
    });
    watch(
      () => app.offline,
      () => {
        if (session.offlineScope) {
          void refresh(session.offlineScope);
        }
      },
    );
  }

  return useQuery(() => {
    const scope = session.offlineScope;
    return {
      key: key(),
      enabled: import.meta.client && !!scope,
      staleTime: 0,
      query: async () =>
        scope
          ? (await import("~/utils/offline-media")).readOfflineAudioIds(scope)
          : new Set<string>(),
    };
  }).data;
}

function coverIds(ids: readonly string[]) {
  return [...new Set(ids)].sort();
}

function coverKey(userId: string, ids: string[], mediaAuthState: string) {
  return mediaAuthState
    ? ([...libraryKeys.user(userId), "covers", ids, mediaAuthState] as const)
    : ([...libraryKeys.user(userId), "covers", ids] as const);
}

function useCoverUrls(
  data: Readonly<Ref<Record<string, Blob | string> | undefined>>,
  getScope: () => string | undefined,
) {
  const urls = shallowRef<Record<string, string>>({});
  let retained: { scope: string; id: string }[] = [];
  let unshared: string[] = [];

  function release(previousRetained: { scope: string; id: string }[], previousUnshared: string[]) {
    for (const { scope, id } of previousRetained) {
      releaseCoverObjectUrl(scope, id);
    }
    for (const url of previousUnshared) {
      URL.revokeObjectURL(url);
    }
  }

  watchEffect(() => {
    const scope = getScope();
    const nextRetained: { scope: string; id: string }[] = [];
    const nextUnshared: string[] = [];
    const nextUrls: Record<string, string> = {};
    for (const [id, cover] of Object.entries(data.value ?? {})) {
      if (typeof cover === "string") {
        nextUrls[id] = cover;
        continue;
      }
      if (scope) {
        const url = retainCoverObjectUrl(scope, id, cover);
        if (url) {
          nextRetained.push({ scope, id });
          nextUrls[id] = url;
        }
      } else {
        const url = URL.createObjectURL(cover);
        nextUnshared.push(url);
        nextUrls[id] = url;
      }
    }
    const previousRetained = retained;
    const previousUnshared = unshared;
    retained = nextRetained;
    unshared = nextUnshared;
    urls.value = nextUrls;
    release(previousRetained, previousUnshared);
  });

  onScopeDispose(() => {
    release(retained, unshared);
    retained = [];
    unshared = [];
  });

  return urls;
}

function useCoverState(ids: () => readonly string[]) {
  const session = useSessionStore();
  const app = useAppStore();
  const { data } = useQueryState<Record<string, Blob | string>>(() =>
    connectionKey(
      coverKey(
        session.userId,
        coverIds(ids()),
        app.native && !app.offline ? (session.mediaAuth ? "authed" : "pending") : "",
      ),
      app.offline,
    ),
  );
  return useCoverUrls(data, () => session.offlineScope);
}

export function useCoverQuery(ids: () => readonly string[]) {
  const session = useSessionStore();
  const app = useAppStore();
  const { apiOrigin, mediaUrl } = useMusicApi();
  const query = useQuery(() => {
    const list = coverIds(ids());
    const scope = session.offlineScope;
    const offline = app.offline;
    const authState = app.native && !offline ? (session.mediaAuth ? "authed" : "pending") : "";
    return {
      key: connectionKey(coverKey(session.userId, list, authState), offline),
      enabled:
        import.meta.client &&
        Boolean(session.userId && list.length) &&
        (!offline || Boolean(scope)),
      retry: 0,
      staleTime: 60 * 60 * 1000,
      query: async ({ signal }) => {
        const media = scope ? await import("~/utils/offline-media") : undefined;
        signal.throwIfAborted();
        const covers: Record<string, Blob | string> =
          scope && media ? await media.readOfflineCovers(scope, list) : {};
        signal.throwIfAborted();
        if (offline) {
          return covers;
        }
        const addressed: [string, string][] = [];
        for (const id of list) {
          if (id in covers) {
            continue;
          }
          const url = mediaUrl(id);
          if (url) {
            covers[id] = url;
            addressed.push([id, url]);
          }
        }
        if (scope && media && addressed.length) {
          const origin = apiOrigin();
          void (async () => {
            for (const [id, url] of addressed) {
              if (signal.aborted) {
                break;
              }
              await media.cacheOfflineMedia(scope, "cover", id, url, signal, origin);
            }
          })();
        }
        return covers;
      },
    };
  });
  return { ...query, urls: useCoverUrls(query.data, () => session.offlineScope) };
}
