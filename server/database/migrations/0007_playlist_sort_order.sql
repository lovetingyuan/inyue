ALTER TABLE playlist ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

UPDATE playlist
SET sort_order = (
  SELECT COUNT(*)
  FROM playlist AS p2
  WHERE p2.owner_id = playlist.owner_id
    AND (
      p2.created_at > playlist.created_at
      OR (p2.created_at = playlist.created_at AND p2.id > playlist.id)
    )
) * 1024;

CREATE INDEX playlist_owner_order ON playlist(owner_id, sort_order ASC, created_at DESC, id DESC);
