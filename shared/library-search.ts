import type { ArtistSummary, SongSummary } from "./types/library";

export function sortArtistSummaries(items: readonly ArtistSummary[]): ArtistSummary[] {
  return [...items]
    .filter((item) => item.name.length > 0 && item.songCount > 0)
    .sort(
      (a, b) =>
        (b.favoritedAt ?? 0) - (a.favoritedAt ?? 0) ||
        b.songCount - a.songCount ||
        a.name.localeCompare(b.name, "zh-CN"),
    );
}

export function normalizeLibrarySearch(query: string) {
  return query.trim().slice(0, 250).normalize("NFC").toLowerCase();
}

export function matchesLibrarySearch(
  { title, artist, album }: Pick<SongSummary, "title" | "artist" | "album">,
  term: string,
) {
  return [title, artist, album].some((value) =>
    value?.normalize("NFC").toLowerCase().includes(term),
  );
}

export function songCursor({ createdAt, id }: Pick<SongSummary, "createdAt" | "id">) {
  return `${createdAt}:${id}`;
}

export function parseSongCursor(cursor: string) {
  const parsed = /^(\d+):([\da-f-]{36})$/.exec(cursor);
  const createdAt = Number(parsed?.[1]);
  return parsed?.[2] && Number.isSafeInteger(createdAt) ? { createdAt, id: parsed[2] } : null;
}

export function isAfterSongCursor(
  song: Pick<SongSummary, "createdAt" | "id">,
  cursor: Pick<SongSummary, "createdAt" | "id">,
) {
  return (
    song.createdAt < cursor.createdAt ||
    (song.createdAt === cursor.createdAt && song.id < cursor.id)
  );
}
