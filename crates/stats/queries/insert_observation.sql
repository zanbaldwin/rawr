INSERT INTO observations (
    id, work_id, observed_at, received_at, url, title, authors, fandoms, rating, language,
    words, chapters_written, chapters_total, kudos, bookmarks, comments, hits, completed, published, updated
)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (id) DO NOTHING
