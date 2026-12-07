-- Part 4: job tracking (domain state; the queue itself is Redis/Horizon) and the partitioned audit log.

CREATE TABLE import_jobs (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id       CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  workspace_id    BIGINT UNSIGNED NOT NULL,
  kind            ENUM('project','environment','material','texture') NOT NULL,
  status          ENUM('queued','running','succeeded','failed','canceled') NOT NULL DEFAULT 'queued',
  source_asset_id BIGINT UNSIGNED NULL,
  params          JSON NULL,
  result          JSON NULL,                                  -- dry-run report, created ids, warnings
  error           TEXT NULL,
  attempts        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  requested_by    BIGINT UNSIGNED NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  started_at      DATETIME(3) NULL,
  finished_at     DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_import_public (public_id),
  KEY ix_import_status (status, created_at),
  KEY ix_import_ws (workspace_id, created_at),
  CONSTRAINT fk_import_ws    FOREIGN KEY (workspace_id)    REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_import_asset FOREIGN KEY (source_asset_id) REFERENCES assets (id)
) ENGINE=InnoDB;

CREATE TABLE export_jobs (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id       CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  project_id      BIGINT UNSIGNED NOT NULL,
  revision_id     BIGINT UNSIGNED NOT NULL,
  format          ENUM('json','json_v1','hfpack','glb','glb_web','fbx','unity') NOT NULL,
  options         JSON NULL,
  options_hash    BINARY(16) NOT NULL,                        -- md5 of canonical options: identical requests reuse one job/result
  status          ENUM('queued','running','succeeded','failed','canceled') NOT NULL DEFAULT 'queued',
  result_asset_id BIGINT UNSIGNED NULL,
  error           TEXT NULL,
  requested_by    BIGINT UNSIGNED NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  started_at      DATETIME(3) NULL,
  finished_at     DATETIME(3) NULL,
  expires_at      DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_export_public (public_id),
  UNIQUE KEY uq_export_cache (revision_id, format, options_hash),
  KEY ix_export_status (status, created_at),
  KEY ix_export_project (project_id, created_at),
  KEY ix_export_expiry (expires_at),
  CONSTRAINT fk_export_project FOREIGN KEY (project_id)      REFERENCES projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_export_asset   FOREIGN KEY (result_asset_id) REFERENCES assets (id)
) ENGINE=InnoDB;

-- Append-only, time-partitioned (monthly). InnoDB cannot combine partitioning with foreign keys, so there are none here.
-- Old months are dropped in O(1) with ALTER TABLE ... DROP PARTITION; new ones are added by `php artisan hf:db:partitions`.
CREATE TABLE audit_events (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  workspace_id BIGINT UNSIGNED NOT NULL,
  actor_id     BIGINT UNSIGNED NULL,
  action       VARCHAR(64) CHARACTER SET ascii NOT NULL,
  subject_type VARCHAR(32) CHARACTER SET ascii NOT NULL,
  subject_id   BIGINT UNSIGNED NOT NULL,
  ctx          JSON NULL,
  ip           VARBINARY(16) NULL,
  PRIMARY KEY (id, created_at),
  KEY ix_audit_ws (workspace_id, created_at),
  KEY ix_audit_subject (subject_type, subject_id, created_at)
) ENGINE=InnoDB
PARTITION BY RANGE (TO_DAYS(created_at)) (
  PARTITION p202611 VALUES LESS THAN (TO_DAYS('2026-12-01')),
  PARTITION p202612 VALUES LESS THAN (TO_DAYS('2027-01-01')),
  PARTITION p202701 VALUES LESS THAN (TO_DAYS('2027-02-01')),
  PARTITION p202702 VALUES LESS THAN (TO_DAYS('2027-03-01')),
  PARTITION pmax    VALUES LESS THAN MAXVALUE
);

INSERT INTO modules (code, name_en, name_ar) VALUES ('lighting', 'Lighting simulation', 'محاكاة الإضاءة');
