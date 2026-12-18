export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  year: number | null;
  lyricist: string | null;
  composer: string | null;
  description: string | null;
  lyrics: string | null;
  duration: number | null;
  audioId?: string;
  coverId: string | null;
  createdAt: number;
}

export interface SongPage {
  items: SongListItem[];
  nextCursor: string | null;
  total?: number;
}

export interface Playlist {
  id: string;
  name: string;
  coverId: string | null;
  songCount?: number;
}

export interface ArtistSummary {
  name: string;
  songCount: number;
  favoritedAt?: number | null;
}

export interface ArtistFavoriteResult {
  name: string;
  favoritedAt: number | null;
}

export interface LibrarySongFilters {
  playlist: string;
  artist: string;
  q: string;
}

export interface PlaylistSummary {
  items: Playlist[];
  artists: ArtistSummary[];
  allCount: number;
  defaultCount: number;
}

export type SongSummary = Omit<Song, "lyrics">;

export interface SongListItem extends SongSummary {
  playlistIds: string[];
}

export interface SongDetails extends SongListItem {
  lyrics: string | null;
}

export type SongDetailsPreview = Pick<
  Song,
  "id" | "title" | "artist" | "album" | "year" | "coverId"
> &
  Partial<Pick<Song, "lyricist" | "composer" | "description">> &
  Partial<Pick<SongListItem, "playlistIds">>;

export interface AccountProfile {
  id: string;
  name: string;
  image?: string | null;
  hasCustomAvatar?: boolean;
}

export interface Account extends AccountProfile {
  email: string;
  google?: boolean;
  storage: { usedBytes: number; quotaBytes: number };
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  year: number | null;
  lyrics: string | null;
  duration: number | null;
  audioId?: string;
  url: string;
  coverId: string | null;
  coverUrl: string | null;
}

export type PlaybackMode = "sequential" | "loop" | "single" | "single-stop" | "shuffle";

export interface PlaybackSnapshot {
  ids: string[];
  order: string[];
  id: string;
  position: number;
  mode: PlaybackMode;
  volume: number;
  queueKey?: string;
}

export interface LrcLine {
  time: number;
  lines: string[];
}
