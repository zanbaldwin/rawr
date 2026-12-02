-- Observations: AO3 work stats as the rawr addon saw them on one page at one
-- time. Append-only. Unlike the cache database, this is user data that a
-- library scan cannot rebuild.
CREATE TABLE IF NOT EXISTS observations (
    id BLOB NOT NULL CHECK (length(id) = 16), -- Client-generated UUIDv7
    work_id INT NOT NULL,
    observed_at INT NOT NULL, -- Unix timestamp
    received_at INT NOT NULL, -- Unix timestamp
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    authors TEXT NOT NULL, -- JSON Array
    fandoms TEXT NOT NULL, -- JSON Array
    rating TEXT,
    language TEXT,
    -- NULL means "not shown on the page", which is not the same as 0.
    words INT,
    chapters_written INT,
    chapters_total INT,
    kudos INT,
    bookmarks INT,
    comments INT,
    hits INT,
    completed INT,
    published TEXT, -- YYYY-MM-DD
    updated TEXT -- YYYY-MM-DD
);

-- Retries are idempotent on the client ID.
CREATE UNIQUE INDEX IF NOT EXISTS idx_observations_id ON observations(id);
