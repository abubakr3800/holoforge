-- Synthetic load: 2k users, 200 workspaces, 20k projects, 600k revisions (+payloads), 20k materials. For EXPLAIN/benchmarks only.
SET SESSION cte_max_recursion_depth = 1000000;
SET SESSION foreign_key_checks = 0;
SET SESSION unique_checks = 0;
USE holoforge;

INSERT INTO users (public_id, email, name, password, locale)
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 2000)
SELECT LPAD(CONV(i,10,32),26,'0'), CONCAT('user',i,'@example.com'), CONCAT('User ',i), 'x', IF(i%2,'ar','en') FROM n;

INSERT INTO workspaces (public_id, slug, name)
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 200)
SELECT LPAD(CONV(i+100000,10,32),26,'0'), CONCAT('ws-',i), CONCAT('Workspace ',i) FROM n;

INSERT INTO workspace_members (workspace_id, user_id, role)
SELECT w.id, u.id, 'editor' FROM workspaces w JOIN users u ON u.id % 200 = w.id % 200;

INSERT INTO projects (public_id, workspace_id, module_id, name, created_by, created_at, updated_at, fixture_count, deleted_at)
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 20000)
SELECT LPAD(CONV(i+200000,10,32),26,'0'), 1 + (i % 200), 1, CONCAT('Project ', i),
       1 + (i % 2000), NOW(3) - INTERVAL (i % 400) DAY, NOW(3) - INTERVAL (i % 400) DAY - INTERVAL (i % 86400) SECOND,
       (i * 7) % 5000, IF(i % 25 = 0, NOW(3), NULL)
FROM n;

INSERT INTO project_revisions (project_id, number, kind, scene_schema, content_hash, fixture_count, payload_bytes, scene_bytes, source, author_id, created_at)
WITH RECURSIVE r(k) AS (SELECT 1 UNION ALL SELECT k+1 FROM r WHERE k < 30)
SELECT p.id, r.k, IF((r.k-1) % 20 = 0, 'snapshot', 'patch'), 2, UNHEX(SHA2(CONCAT(p.id,'-',r.k),256)),
       p.fixture_count, IF((r.k-1) % 20 = 0, 4096, 256), IF((r.k-1) % 20 = 0, 40000, 40000), 'edit', p.created_by,
       p.created_at + INTERVAL r.k HOUR
FROM projects p CROSS JOIN r;

INSERT INTO revision_payloads (revision_id, encoding, storage, data)
SELECT id, 'gzip', 'inline', IF(kind='snapshot', REPEAT(RANDOM_BYTES(1024),4), RANDOM_BYTES(256)) FROM project_revisions;

UPDATE projects p JOIN project_revisions r ON r.project_id = p.id AND r.number = 30
SET p.head_revision_id = r.id, p.revision_count = 30;

INSERT INTO project_heads (project_id, revision_id, revision_number, content_hash, encoding, data)
SELECT p.id, p.head_revision_id, 30, UNHEX(SHA2(p.id,256)), 'gzip', REPEAT(RANDOM_BYTES(1024),8) FROM projects p;

INSERT INTO materials (public_id, workspace_id, source, external_id, name_en, name_ar, category, tags, params, license)
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 20000)
SELECT LPAD(CONV(i+500000,10,32),26,'0'), NULL, 'ambientcg', CONCAT('Mat', LPAD(i,5,'0')),
       ELT(1 + i % 6, 'Concrete','Marble','Brick','Metal','Wood','Plaster'),
       ELT(1 + i % 6, 'خرسانة','رخام','طوب','معدن','خشب','بياض'),
       ELT(1 + i % 6, 'concrete','stone','brick','metal','wood','plaster'),
       CONCAT('rough pbr tile ', ELT(1 + i % 3, 'grey','warm','dark')),
       JSON_OBJECT('roughness', 0.7, 'metalness', 0), 'CC0'
FROM n;

SET SESSION foreign_key_checks = 1;
SET SESSION unique_checks = 1;
ANALYZE TABLE projects, project_revisions, revision_payloads, project_heads, materials;
