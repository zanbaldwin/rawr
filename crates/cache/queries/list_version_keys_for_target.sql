SELECT DISTINCT v.work_id, v.chapters_written, v.words
FROM versions v
JOIN files f ON f.content_hash = v.content_hash
WHERE f.target = ?
ORDER BY v.work_id, v.chapters_written, v.words
