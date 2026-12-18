CREATE TABLE favorite_artist (
  owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  artist TEXT NOT NULL,
  favorited_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, artist)
);
CREATE INDEX favorite_artist_owner_order ON favorite_artist(owner_id, favorited_at DESC);
