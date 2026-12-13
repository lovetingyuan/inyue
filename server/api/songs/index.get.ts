import { createError, defineEventHandler, getQuery, setResponseHeader } from "h3";
import { requireAccountSession } from "~~/server/utils/account-session";
import { and, desc, eq, exists, inArray, lt, notExists, or } from "drizzle-orm";
import {
  isAfterSongCursor,
  matchesLibrarySearch,
  normalizeLibrarySearch,
  parseSongCursor,
  songCursor,
} from "~~/shared/library-search";
import { offlineOwnerHeader } from "~~/shared/offline-library";
import type { SongListItem } from "~~/shared/types/library";
import { memberships, playlists, songs } from "../../database/library-schema";
import { libraryDatabase } from "../../utils/library";
import { songFields, songSummaryFields } from "../../utils/library-songs";

const pageSize = 50;

export default defineEventHandler(async (event) => {
  const { user } = await requireAccountSession(event, { user: { emailVerified: true } });
  setResponseHeader(event, offlineOwnerHeader, user.id);
  const db = libraryDatabase(event);
  const query = getQuery(event);
  const term = typeof query.q === "string" ? normalizeLibrarySearch(query.q) : "";
  const filter = typeof query.playlist === "string" ? query.playlist : "";
  const artistFilter = typeof query.artist === "string" ? query.artist : "";
  const offset = Number(query.offset ?? 0);
  const cursor = typeof query.cursor === "string" ? parseSongCursor(query.cursor) : null;
  if (query.cursor !== undefined && (!cursor || query.offset !== undefined)) {
    throw createError({ statusCode: 400, statusMessage: "INVALID_CURSOR" });
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw createError({ statusCode: 400, statusMessage: "INVALID_OFFSET" });
  }
  if (filter && filter !== "default") {
    const playlist = await db
      .select({ id: playlists.id })
      .from(playlists)
      .where(and(eq(playlists.id, filter), eq(playlists.ownerId, user.id)))
      .get();
    if (!playlist) {
      throw createError({ statusCode: 404, statusMessage: "PLAYLIST_NOT_FOUND" });
    }
  }

  const membership = db
    .select({ id: memberships.songId })
    .from(memberships)
    .where(
      and(
        eq(memberships.songId, songs.id),
        eq(memberships.ownerId, user.id),
        filter && filter !== "default" ? eq(memberships.playlistId, filter) : undefined,
      ),
    );
  const where = and(
    eq(songs.ownerId, user.id),
    filter === "default" ? notExists(membership) : filter ? exists(membership) : undefined,
    artistFilter ? eq(songs.artist, artistFilter) : undefined,
  );
  const order = [desc(songs.createdAt), desc(songs.id)];
  const fields = query.summary === "true" ? songSummaryFields : songFields;

  // D1's built-in lower() only folds ASCII. Keep search semantics identical to the offline client.
  const matches = term
    ? (
        await db
          .select({
            id: songs.id,
            createdAt: songs.createdAt,
            title: songs.title,
            artist: songs.artist,
            album: songs.album,
          })
          .from(songs)
          .where(where)
          .orderBy(...order)
          .all()
      ).filter((song) => matchesLibrarySearch(song, term))
    : undefined;
  if (query.ids === "true") {
    const rows =
      matches ??
      (await db
        .select({ id: songs.id })
        .from(songs)
        .where(where)
        .orderBy(...order)
        .all());
    return { ids: rows.map(({ id }) => id), items: [], nextOffset: null, nextCursor: null };
  }

  const matchingIds = matches
    ?.filter((song) => !cursor || isAfterSongCursor(song, cursor))
    .slice(offset, offset + pageSize + 1)
    .map(({ id }) => id);
  const page = await db
    .select(fields)
    .from(songs)
    .where(
      and(
        where,
        matchingIds
          ? inArray(songs.id, matchingIds)
          : cursor
            ? or(
                lt(songs.createdAt, cursor.createdAt),
                and(eq(songs.createdAt, cursor.createdAt), lt(songs.id, cursor.id)),
              )
            : undefined,
      ),
    )
    .orderBy(...order)
    .limit(pageSize + 1)
    .offset(matchingIds ? 0 : offset)
    .all();
  const items = page.slice(0, pageSize);
  const last = items.at(-1);
  const hasMore = (matchingIds?.length ?? page.length) > pageSize;
  const bySong = new Map<string, SongListItem>(
    items.map((song) => [song.id, { ...song, playlistIds: [] }]),
  );
  if (items.length) {
    const rows = await db
      .select({ songId: memberships.songId, playlistId: memberships.playlistId })
      .from(memberships)
      .where(and(eq(memberships.ownerId, user.id), inArray(memberships.songId, [...bySong.keys()])))
      .all();
    for (const row of rows) {
      bySong.get(row.songId)?.playlistIds.push(row.playlistId);
    }
  }
  return {
    items: [...bySong.values()],
    nextCursor: hasMore && last ? songCursor(last) : null,
    nextOffset: hasMore ? offset + pageSize : null,
    total: !cursor && offset === 0 ? matches?.length : undefined,
  };
});
