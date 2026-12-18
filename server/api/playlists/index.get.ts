import { defineEventHandler, getQuery, setResponseHeader } from "h3";
import { requireAccountSession } from "~~/server/utils/account-session";
import { and, eq, notExists, sql } from "drizzle-orm";
import { sortArtistSummaries } from "~~/shared/library-search";
import { offlineOwnerHeader } from "~~/shared/offline-library";
import { favoriteArtists, memberships, playlists, songs } from "../../database/library-schema";
import { libraryDatabase } from "../../utils/library";
import { playlistFields, playlistOrderBy } from "../../utils/library-playlists";

export default defineEventHandler(async (event) => {
  const { user } = await requireAccountSession(event, { user: { emailVerified: true } });
  setResponseHeader(event, offlineOwnerHeader, user.id);
  const db = libraryDatabase(event);
  const playlistRowsQuery = db
    .select({
      ...playlistFields,
      songCount: sql<number>`count(${memberships.songId})`,
    })
    .from(playlists)
    .leftJoin(
      memberships,
      and(eq(memberships.playlistId, playlists.id), eq(memberships.ownerId, user.id)),
    )
    .where(eq(playlists.ownerId, user.id))
    .groupBy(playlists.id)
    .orderBy(...playlistOrderBy);

  if (getQuery(event).summary === "true") {
    const hasMembership = db
      .select({ id: memberships.songId })
      .from(memberships)
      .where(and(eq(memberships.songId, songs.id), eq(memberships.ownerId, user.id)));
    const songCountsQuery = db
      .select({
        allCount: sql<number>`count(*)`,
        defaultCount: sql<number>`coalesce(sum(case when ${notExists(hasMembership)} then 1 else 0 end), 0)`,
      })
      .from(songs)
      .where(eq(songs.ownerId, user.id));
    const artistRowsQuery = db
      .select({
        name: songs.artist,
        songCount: sql<number>`count(*)`,
        favoritedAt: sql<number | null>`max(${favoriteArtists.favoritedAt})`,
      })
      .from(songs)
      .leftJoin(
        favoriteArtists,
        and(eq(favoriteArtists.ownerId, user.id), eq(favoriteArtists.artist, songs.artist)),
      )
      .where(eq(songs.ownerId, user.id))
      .groupBy(songs.artist);
    const [rows, [counts], artistRows] = await db.batch([
      playlistRowsQuery,
      songCountsQuery,
      artistRowsQuery,
    ]);
    return {
      items: rows.map((row) => ({ ...row, songCount: Number(row.songCount ?? 0) })),
      artists: sortArtistSummaries(
        artistRows.map((row) => ({
          name: row.name,
          songCount: Number(row.songCount ?? 0),
          favoritedAt:
            row.favoritedAt === null || row.favoritedAt === undefined
              ? null
              : Number(row.favoritedAt),
        })),
      ),
      allCount: Number(counts?.allCount ?? 0),
      defaultCount: Number(counts?.defaultCount ?? 0),
    };
  }

  const rows = await playlistRowsQuery.all();
  return rows.map((row) => ({ ...row, songCount: Number(row.songCount ?? 0) }));
});
