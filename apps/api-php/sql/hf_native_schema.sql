-- Holoforge native PHP API: tables. MySQL 5.7+/8.x and MariaDB 10.4+ (XAMPP, Namecheap).
-- Import once in phpMyAdmin (Import tab) into the database you already use. Every table starts with hf_, so nothing clashes
-- with your own tables. If you use your existing users table, you can skip hf_users (see config/config.example.php).
-- No foreign keys to users: that is what lets owner_id / user_id point at either hf_users or your own table.

CREATE TABLE IF NOT EXISTS hf_users (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email         VARCHAR(190) CHARACTER SET ascii NOT NULL,
  name          VARCHAR(160) NOT NULL,
  password_hash VARCHAR(255) CHARACTER SET ascii NOT NULL,   -- bcrypt/argon2 from password_hash(); never plain text, never MD5
  active        TINYINT(1) NOT NULL DEFAULT 1,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_login_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_hf_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS hf_projects (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id  CHAR(26) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,   -- ULID: the only id the browser ever sees
  owner_id   BIGINT UNSIGNED NOT NULL,
  name       VARCHAR(190) NOT NULL,
  revision   INT UNSIGNED NOT NULL DEFAULT 1,               -- compare-and-set counter: a save names the revision it started from
  rooms      INT UNSIGNED NOT NULL DEFAULT 0,               -- summary columns: the list never decodes plans
  area       DECIMAL(12,2) NOT NULL DEFAULT 0,
  levels     SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  encoding   ENUM('json','gzip') NOT NULL DEFAULT 'json',
  plan       MEDIUMBLOB NOT NULL,                           -- canonical JSON, gzip when 512 bytes or more
  plan_sha   BINARY(32) NOT NULL,                           -- same plan saved twice = no new revision
  size_bytes INT UNSIGNED NOT NULL,
  thumb      MEDIUMBLOB NULL,                               -- small PNG for the projects page (64 KB at most)
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_hf_projects_public (public_id),
  KEY ix_hf_projects_list (owner_id, deleted_at, updated_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS hf_revisions (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  number     INT UNSIGNED NOT NULL,
  kind       ENUM('auto','manual','restore') NOT NULL DEFAULT 'auto',
  label      VARCHAR(190) NULL,
  encoding   ENUM('json','gzip') NOT NULL DEFAULT 'json',
  plan       MEDIUMBLOB NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_hf_revisions (project_id, number),
  CONSTRAINT fk_hf_rev_project FOREIGN KEY (project_id) REFERENCES hf_projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Bearer tokens: only for programs (the Railway worker, tests). The browser uses a session cookie instead.
CREATE TABLE IF NOT EXISTS hf_tokens (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NOT NULL,
  token_sha    BINARY(32) NOT NULL,                         -- sha256 of the token; the token itself is never stored
  device       VARCHAR(64) NOT NULL DEFAULT '',
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_used_at DATETIME(3) NULL,
  expires_at   DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_hf_tokens_sha (token_sha),
  KEY ix_hf_tokens_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Failed sign-ins, for the cool-down after repeated failures. Old rows are deleted automatically.
CREATE TABLE IF NOT EXISTS hf_login_attempts (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email_hash BINARY(32) NOT NULL,
  ip         VARCHAR(45) CHARACTER SET ascii NOT NULL,
  at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_hf_attempts_email (email_hash, at),
  KEY ix_hf_attempts_ip (ip, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- What happened, not what was said: no passwords, tokens or plans. Rows older than 90 days are deleted automatically.
CREATE TABLE IF NOT EXISTS hf_audit (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    BIGINT UNSIGNED NULL,
  action     VARCHAR(40) CHARACTER SET ascii NOT NULL,
  target     VARCHAR(40) CHARACTER SET ascii NULL,
  result     VARCHAR(20) CHARACTER SET ascii NOT NULL,
  ip         VARCHAR(45) CHARACTER SET ascii NOT NULL,
  request_id CHAR(16) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_hf_audit_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
