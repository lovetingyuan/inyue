ALTER TABLE library_file ADD COLUMN replaces_id TEXT;

CREATE UNIQUE INDEX library_file_pending_replacement
ON library_file(replaces_id)
WHERE state = 'pending' AND replaces_id IS NOT NULL;

CREATE VIEW library_quota_usage AS
SELECT current.owner_id AS owner_id,
  SUM(current.bytes - CASE
    WHEN current.state = 'pending' AND previous.id IS NOT NULL
      THEN MIN(current.bytes, previous.bytes)
    ELSE 0
  END) AS bytes
FROM library_file AS current
LEFT JOIN library_file AS previous
  ON previous.id = current.replaces_id AND previous.owner_id = current.owner_id
    AND previous.state = 'ready'
WHERE current.state IN ('pending', 'ready')
GROUP BY current.owner_id;

DROP TRIGGER library_file_quota;

CREATE TRIGGER library_file_quota BEFORE INSERT ON library_file
BEGIN
  SELECT RAISE(ABORT, 'LIBRARY_COVER_CHANGED')
  WHERE NEW.replaces_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM library_file
    WHERE id = NEW.replaces_id AND owner_id = NEW.owner_id AND state = 'ready'
      AND content_type LIKE 'image/%' AND NEW.content_type LIKE 'image/%'
  );
  SELECT RAISE(ABORT, 'LIBRARY_QUOTA_EXCEEDED')
  WHERE MAX(0, NEW.bytes - COALESCE((
    SELECT bytes FROM library_file WHERE id = NEW.replaces_id
  ), 0)) + COALESCE((
    SELECT bytes FROM library_quota_usage WHERE owner_id = NEW.owner_id
  ), 0) > NEW.quota_bytes;
END;

CREATE TRIGGER song_check_cover_replacement BEFORE UPDATE OF cover_id ON song
WHEN EXISTS (
  SELECT 1 FROM library_file WHERE id = NEW.cover_id
    AND replaces_id IS NOT NULL AND replaces_id IS NOT OLD.cover_id
)
BEGIN
  SELECT RAISE(ABORT, 'LIBRARY_COVER_CHANGED');
END;

CREATE TRIGGER playlist_check_cover_replacement BEFORE UPDATE OF cover_id ON playlist
WHEN EXISTS (
  SELECT 1 FROM library_file WHERE id = NEW.cover_id
    AND replaces_id IS NOT NULL AND replaces_id IS NOT OLD.cover_id
)
BEGIN
  SELECT RAISE(ABORT, 'LIBRARY_COVER_CHANGED');
END;
