import {
  integer,
  primaryKey,
  real,
  sqliteTable,
  sqliteView,
  text,
} from "drizzle-orm/sqlite-core";

export const files = sqliteTable("library_file", {
  id: text().primaryKey().notNull(),
  ownerId: text("owner_id").notNull(),
  contentType: text("content_type").notNull(),
  bytes: integer().notNull(),
  state: text({ enum: ["pending", "ready", "delete"] }).notNull(),
  createdAt: integer("created_at").notNull(),
  quotaBytes: integer("quota_bytes").notNull(),
  replacesId: text("replaces_id"),
});

export const quotaUsage = sqliteView("library_quota_usage", {
  ownerId: text("owner_id").notNull(),
  bytes: integer().notNull(),
}).existing();

export const songs = sqliteTable("song", {
  id: text().primaryKey().notNull(),
  ownerId: text("owner_id").notNull(),
  title: text().notNull(),
  artist: text().notNull(),
  album: text(),
  year: integer(),
  lyricist: text(),
  composer: text(),
  description: text(),
  lyrics: text(),
  duration: real(),
  audioId: text("audio_id").notNull(),
  coverId: text("cover_id"),
  createdAt: integer("created_at").notNull(),
});

export const playlists = sqliteTable("playlist", {
  id: text().primaryKey().notNull(),
  ownerId: text("owner_id").notNull(),
  name: text().notNull(),
  coverId: text("cover_id"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});

export const memberships = sqliteTable("playlist_song", {
  ownerId: text("owner_id").notNull(),
  playlistId: text("playlist_id").notNull(),
  songId: text("song_id").notNull(),
});

export const favoriteArtists = sqliteTable(
  "favorite_artist",
  {
    ownerId: text("owner_id").notNull(),
    artist: text().notNull(),
    favoritedAt: integer("favorited_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.artist] })],
);
