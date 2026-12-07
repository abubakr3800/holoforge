# Holoforge database design (MySQL 8.0 / 8.4, InnoDB)

Source of truth: `apps/api/database/sql/00*.sql` (22 tables). Future changes are normal incremental Laravel migrations.
Everything below marked **measured** was run on MySQL 8.0.46 with 2,000 users, 200 workspaces, 20,000 projects,
600,000 revisions (+600,000 payload rows, 1.4 GB) and 20,000 materials (`tools/db/seed.sql`, `tools/db/bench.sql`).

## Design rules

| Rule | Why |
|---|---|
| `BIGINT UNSIGNED AUTO_INCREMENT` clustered PK + `public_id CHAR(26)` ULID | Sequential inserts keep the B-tree hot and compact; ids are never exposed or guessable; ULIDs sort by time |
| History is **narrow rows + separate payload table** | `project_revisions` is ~205 B/row (data+index, **measured** 123 MB for 600k rows) while payloads were 1.07 GB. History pages and `COUNT`s never touch blobs |
| `project_heads` holds the full newest document | Opening a project is one PK lookup, never a patch replay |
| Snapshot every 20th revision, RFC 6902 patches between | Any revision rebuilds from ≤ 19 patches; storage stays small even for 100k-fixture scenes (a one-cell edit is ~100 bytes) |
| **Autosave never inserts revisions**: it merges into one `project_drafts` row | Removes write amplification (one row rewrite instead of one revision per edit); checkpoint on save/idle/import/restore |
| Per-project `SELECT … FOR UPDATE` on the project row | Gap-free revision numbers and no lost writes with contention limited to a single project (**tested**: 8 processes × 25 commits → exactly 200 consecutive revisions, all operations present) |
| Content-addressed `assets` (sha256 UNIQUE) + `workspace_assets` | Identical bytes stored once; duplicating a project copies no assets; visibility stays per workspace |
| Denormalized counters on `projects` (`revision_count`, `fixture_count`) | List views never open scenes or run `COUNT(*)` |
| Library tables use `scope_ws = IFNULL(workspace_id,0)` generated column in UNIQUE keys | NULL = global library without losing uniqueness. **Found while testing:** MySQL forbids `ON DELETE CASCADE` on the base column of a stored generated column, so those two FKs are RESTRICT |
| `audit_events`: monthly RANGE partitions, no FKs | Retention = `DROP PARTITION` (instant). InnoDB cannot partition tables that have FKs, which is why only this append-only table is partitioned |
| `DATETIME(3)` UTC, `utf8mb4_0900_ai_ci`, ascii columns for ids/hashes/codes | No 2038 limit, Arabic-safe, smaller indexes |
| ENUM only for tiny stable sets; open sets (module codes) are rows | Adding a module never needs `ALTER TABLE` |

## Domain map

```
identity    workspaces ─< workspace_members >─ users
catalog     modules · assets ─< workspace_assets · asset_derivatives · environments ─< environment_versions
            materials ─< material_maps · fixture_types
projects    projects ─< project_revisions ─1 revision_payloads
                  ├─1 project_heads (materialized newest document)
                  ├─1 project_drafts (coalesced autosave)
                  ├─< project_shares · project_templates
jobs/audit  import_jobs · export_jobs (UNIQUE revision+format+options_hash = result cache) · audit_events (partitioned)
```

## Hot queries (EXPLAIN ANALYZE, **measured**, buffer pool warm)

| Query | Plan | Actual time |
|---|---|---|
| Projects menu (24 newest of a workspace) | `ix_projects_list` reverse index scan, no filesort | 0.09 ms |
| Projects menu, next page (keyset, OR form) | covering index range scan | 0.02 ms (row-constructor `(a,b) < (x,y)` was *not* range-optimized, so the OR form is used) |
| Open project by public id | unique `public_id` const lookup → `project_heads` PK | < 0.2 ms |
| Revision history page (20 rows) | `uq_rev_number` reverse scan | 0.07 ms |
| Latest snapshot ≤ N | covering `ix_rev_snapshot` | 0.01 ms |
| Material full-text search (EN + AR + tags) | `ft_materials` | 1.0 ms for 24 hits of 20,000 |
| Project name prefix search | `ix_projects_name` range | 0.07 ms |
| Export queue poll (`SKIP LOCKED`) | `ix_export_status` | 0.004 ms |

Sizes extrapolated linearly (not measured): 100 M revisions ≈ 20 GB of revision metadata; payload volume depends on scene size.

## Scaling playbook (in the order you will need it)

1. **Now:** one primary, buffer pool ≈ working set (heads + indexes). Slow log on at 200 ms (`infra/mysql/hf.cnf`).
2. **Read replicas:** Laravel read/write split (`DB_READ_HOST`, sticky writes). Safe reads: project list, history, materials, asset metadata. Keep `loadHead` for editors on the primary.
3. **Large payloads:** `revision_payloads.storage` / `project_heads.storage` already support `asset` (bytes in object storage, row keeps the hash). Switch on when a scene exceeds ~1 MB (`loadHead` raises 501 until wired).
4. **Retention:** nightly job compacts old patch runs into snapshots, skipping `is_milestone`; `hf:db:partitions --keep=18` drops old audit months.
5. **Cache:** Redis for hot `project_heads` (keyed by revision number = immutable) and ambientCG search results.
6. **Sharding (when one primary stops being enough):** shard key `workspace_id`. Every tenant table already carries it or reaches it in one join; ids are ULIDs so rows can move between shards without renumbering public ids.
7. **Ops:** online DDL (`ALGORITHM=INPLACE/INSTANT`) for column adds, `pt-online-schema-change`/gh-ost for the rest; weekly restore drill from backup; monitor replication lag, buffer-pool hit rate, lock waits on `projects`.

## Not done yet (honest list)

Asset GC job (mark-and-sweep over `assets` vs referencing tables), revision compaction job, hard-delete purge job (soft-deleted projects), `asset`-storage branch for oversized heads, read-replica routing config.
