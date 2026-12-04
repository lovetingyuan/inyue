import { createError } from "h3";
import { and, asc, desc, eq, getTableColumns } from "drizzle-orm";
import { playlists } from "../database/library-schema";
import { libraryDatabase } from "./library";

const { ownerId: _ownerId, sortOrder: _sortOrder, ...fields } = getTableColumns(playlists);
export { fields as playlistFields };

export const playlistOrderBy = [
  asc(playlists.sortOrder),
  desc(playlists.createdAt),
  desc(playlists.id),
] as const;

const PLAYLIST_ORDER_STEP = 1024;
const PLAYLIST_ORDER_LIMIT = 1_000_000_000_000_000;

interface PlaylistOrderEntry {
  id: string;
  sortOrder: number;
}

interface PlaylistOrderPlan {
  sortOrder: number;
  rebalance: PlaylistOrderEntry[];
}

export function handlePlaylistWriteError(cause: unknown): never {
  if (cause instanceof Error && /PLAYLIST_NAME_TAKEN/.test(`${cause.message} ${cause.cause}`)) {
    throw createError({ statusCode: 409, statusMessage: "PLAYLIST_NAME_TAKEN" });
  }
  throw cause;
}

export function playlistOwner(userId: string, id: string) {
  return and(eq(playlists.ownerId, userId), eq(playlists.id, id));
}

export async function ownedPlaylist(
  db: ReturnType<typeof libraryDatabase>,
  owner: string,
  id: string,
) {
  const playlist = await db.select(fields).from(playlists).where(playlistOwner(owner, id)).get();
  if (!playlist) {
    throw createError({ statusCode: 404, statusMessage: "PLAYLIST_NOT_FOUND" });
  }
  return playlist;
}

function listPlaylistOrders(db: ReturnType<typeof libraryDatabase>, ownerId: string) {
  return db
    .select({ id: playlists.id, sortOrder: playlists.sortOrder })
    .from(playlists)
    .where(eq(playlists.ownerId, ownerId))
    .orderBy(...playlistOrderBy)
    .all();
}

function computeOrderPlan(
  others: readonly PlaylistOrderEntry[],
  afterPlaylistId: string,
): PlaylistOrderPlan {
  let insertIndex = 0;
  if (afterPlaylistId) {
    const targetIndex = others.findIndex((row) => row.id === afterPlaylistId);
    if (targetIndex === -1) {
      throw createError({ statusCode: 404, statusMessage: "PLAYLIST_ORDER_TARGET_NOT_FOUND" });
    }
    insertIndex = targetIndex + 1;
  }

  const prev = insertIndex > 0 ? others[insertIndex - 1] : undefined;
  const next = others[insertIndex];
  if (!prev && !next) {
    return { sortOrder: 0, rebalance: [] };
  }
  if (!prev && next) {
    const candidate = next.sortOrder - PLAYLIST_ORDER_STEP;
    if (Math.abs(candidate) <= PLAYLIST_ORDER_LIMIT) {
      return { sortOrder: candidate, rebalance: [] };
    }
  } else if (prev && !next) {
    const candidate = prev.sortOrder + PLAYLIST_ORDER_STEP;
    if (Math.abs(candidate) <= PLAYLIST_ORDER_LIMIT) {
      return { sortOrder: candidate, rebalance: [] };
    }
  } else if (prev && next && next.sortOrder - prev.sortOrder > 1) {
    return {
      sortOrder: prev.sortOrder + Math.floor((next.sortOrder - prev.sortOrder) / 2),
      rebalance: [],
    };
  }

  const rebalance: PlaylistOrderEntry[] = [];
  for (let index = 0; index < others.length; index++) {
    const slot = index < insertIndex ? index : index + 1;
    const nextOrder = slot * PLAYLIST_ORDER_STEP;
    const row = others[index];
    if (row && row.sortOrder !== nextOrder) {
      rebalance.push({ id: row.id, sortOrder: nextOrder });
    }
  }
  return { sortOrder: insertIndex * PLAYLIST_ORDER_STEP, rebalance };
}

export async function planNewPlaylistOrder(
  db: ReturnType<typeof libraryDatabase>,
  ownerId: string,
  afterPlaylistId: string,
) {
  const rows = await listPlaylistOrders(db, ownerId);
  return computeOrderPlan(rows, afterPlaylistId);
}

export async function planPlaylistReorder(
  db: ReturnType<typeof libraryDatabase>,
  ownerId: string,
  playlistId: string,
  afterPlaylistId: string,
) {
  const rows = await listPlaylistOrders(db, ownerId);
  const currentIndex = rows.findIndex((row) => row.id === playlistId);
  if (currentIndex === -1) {
    throw createError({ statusCode: 404, statusMessage: "PLAYLIST_NOT_FOUND" });
  }
  if (afterPlaylistId === playlistId) {
    throw createError({
      statusCode: 400,
      statusMessage: "INVALID_METADATA",
      data: { field: "afterPlaylistId", reason: "invalid" },
    });
  }
  const currentAfterId = currentIndex > 0 ? (rows[currentIndex - 1]?.id ?? "") : "";
  if (afterPlaylistId === currentAfterId) {
    return null;
  }
  const others = rows.filter((row) => row.id !== playlistId);
  return computeOrderPlan(others, afterPlaylistId);
}

export function playlistRebalanceQueries(
  db: ReturnType<typeof libraryDatabase>,
  ownerId: string,
  rebalance: readonly PlaylistOrderEntry[],
) {
  return rebalance.map((entry) =>
    db
      .update(playlists)
      .set({ sortOrder: entry.sortOrder })
      .where(playlistOwner(ownerId, entry.id)),
  );
}
