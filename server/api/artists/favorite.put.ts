import { createError, defineEventHandler, readBody, setResponseHeader } from "h3";
import { and, eq, sql } from "drizzle-orm";
import { requireAccountSession } from "~~/server/utils/account-session";
import { offlineOwnerHeader } from "~~/shared/offline-library";
import type { ArtistFavoriteResult } from "~~/shared/types/library";
import { favoriteArtists, songs } from "../../database/library-schema";
import { libraryDatabase } from "../../utils/library";

const ARTIST_MAX_LENGTH = 250;

export default defineEventHandler(async (event): Promise<ArtistFavoriteResult> => {
  const { user } = await requireAccountSession(event, { user: { emailVerified: true } });
  const body = await readBody<{ name?: unknown; favorite?: unknown } | null>(event);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const favorite = body?.favorite;
  if (!name || name.length > ARTIST_MAX_LENGTH || typeof favorite !== "boolean") {
    throw createError({ statusCode: 400, statusMessage: "INVALID_METADATA" });
  }
  setResponseHeader(event, offlineOwnerHeader, user.id);
  const db = libraryDatabase(event);

  if (!favorite) {
    await db
      .delete(favoriteArtists)
      .where(and(eq(favoriteArtists.ownerId, user.id), eq(favoriteArtists.artist, name)))
      .run();
    return { name, favoritedAt: null };
  }

  const [existingRows, latestRows] = await db.batch([
    db
      .select({ id: songs.id })
      .from(songs)
      .where(and(eq(songs.ownerId, user.id), eq(songs.artist, name)))
      .limit(1),
    db
      .select({ maxFavoritedAt: sql<number | null>`max(${favoriteArtists.favoritedAt})` })
      .from(favoriteArtists)
      .where(eq(favoriteArtists.ownerId, user.id)),
  ]);
  if (!existingRows.length) {
    throw createError({ statusCode: 404, statusMessage: "ARTIST_NOT_FOUND" });
  }
  const latest = Number(latestRows[0]?.maxFavoritedAt ?? 0);
  const favoritedAt = Math.max(Date.now(), latest + 1);
  await db
    .insert(favoriteArtists)
    .values({ ownerId: user.id, artist: name, favoritedAt })
    .onConflictDoUpdate({
      target: [favoriteArtists.ownerId, favoriteArtists.artist],
      set: { favoritedAt },
    })
    .run();
  return { name, favoritedAt };
});
