USE holoforge;
SELECT '1 projects menu' AS q;
EXPLAIN ANALYZE SELECT id, public_id, name, updated_at, fixture_count, thumbnail_asset_id FROM projects WHERE workspace_id = 42 AND deleted_at IS NULL ORDER BY updated_at DESC, id DESC LIMIT 24\G
SELECT '2 open project (public_id -> head)' AS q;
EXPLAIN ANALYZE SELECT p.id, p.head_revision_id, h.revision_number, h.encoding, h.data FROM projects p JOIN project_heads h ON h.project_id = p.id WHERE p.public_id = LPAD(CONV(12345+200000,10,32),26,'0')\G
SELECT '3 revision history page' AS q;
EXPLAIN ANALYZE SELECT id, number, kind, message, author_id, fixture_count, created_at FROM project_revisions WHERE project_id = 777 ORDER BY number DESC LIMIT 20\G
SELECT '4 latest snapshot <= N' AS q;
EXPLAIN ANALYZE SELECT id, number FROM project_revisions WHERE project_id = 777 AND kind = 'snapshot' AND number <= 25 ORDER BY number DESC LIMIT 1\G
SELECT '5 material search (fulltext, global library)' AS q;
EXPLAIN ANALYZE SELECT id, public_id, name_en, name_ar FROM materials WHERE scope_ws = 0 AND deleted_at IS NULL AND MATCH(name_en, name_ar, tags) AGAINST ('concrete grey' IN NATURAL LANGUAGE MODE) LIMIT 24\G
SELECT '6 material browse by category' AS q;
EXPLAIN ANALYZE SELECT id, public_id, name_en FROM materials WHERE scope_ws = 0 AND deleted_at IS NULL AND category = 'marble' ORDER BY id LIMIT 24\G
SELECT '7 project name prefix search' AS q;
EXPLAIN ANALYZE SELECT id, name FROM projects WHERE workspace_id = 42 AND name LIKE 'Project 1%' LIMIT 24\G
SELECT '8 export queue poll' AS q;
EXPLAIN ANALYZE SELECT id FROM export_jobs WHERE status = 'queued' ORDER BY created_at LIMIT 10 FOR UPDATE SKIP LOCKED\G
