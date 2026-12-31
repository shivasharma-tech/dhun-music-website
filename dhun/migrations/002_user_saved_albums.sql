CREATE TABLE IF NOT EXISTS user_saved_albums (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, album_id)
);

CREATE INDEX IF NOT EXISTS user_saved_albums_album_idx ON user_saved_albums(album_id);
