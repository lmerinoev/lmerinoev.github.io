CREATE TABLE IF NOT EXISTS links (
    code        TEXT PRIMARY KEY,
    url         TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER,
    hits        INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS links_expires_at ON links (expires_at);
