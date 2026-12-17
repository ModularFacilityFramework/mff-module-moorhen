-- This module's own tables. No migrations, ever - this file is the single
-- source of truth for this module's schema, edited directly (same rule as
-- mff-core's own App_backend/install/schema.sql). Every table MUST be
-- prefixed with module.manifest.json's tablePrefix ("moorhen_").
--
-- Imported by mff-core's own moduleDatabaseProvisioner.js, against this
-- module's own dedicated database (mff_module_<id>) created for it at
-- Install/Update time. No FK to setup_users(id) or to projects: those live
-- in core's and Science's own databases.

-- Module settings set by administrators (Settings tab): default_channel
-- ('stable' | 'dev'), site_roots (JSON list of folders for everyone) and
-- monomer_library. Until the last two are saved, core's .env
-- (MODULE_MOORHEN_*) counts; the helper path is only there.
CREATE TABLE IF NOT EXISTS moorhen_settings (
  setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_by BIGINT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every Moorhen window opened: who, in which project, which build.
CREATE TABLE IF NOT EXISTS moorhen_sessions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL DEFAULT 0,
  channel VARCHAR(16) NOT NULL DEFAULT 'stable',
  opened_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_project (project_id, opened_at),
  KEY idx_user (user_id, opened_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every model saved from Moorhen to the server (written as the user).
-- (v0.1.3 had a table moorhen_saves with other NOT NULL columns; it is no
-- longer used, and this one has a new name so no migration is needed.)
CREATE TABLE IF NOT EXISTS moorhen_saved_models (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT NULL,
  user_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL DEFAULT 0,
  account_name VARCHAR(32) NOT NULL DEFAULT '',
  file_path VARCHAR(4096) NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_project (project_id, created_at),
  KEY idx_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Moorhen's own backups (its "time capsule": sessions, models, MTZ and map
-- data), kept per user AND project instead of in the browser. One row per
-- backup with Moorhen's own key fields as JSON (`meta`); the data in 1 MB
-- chunks so no single packet is large.
CREATE TABLE IF NOT EXISTS moorhen_backups (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL DEFAULT 0,
  ser_no VARCHAR(191) NOT NULL,
  meta MEDIUMTEXT NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_backup (user_id, project_id, ser_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS moorhen_backup_chunks (
  backup_id BIGINT NOT NULL,
  seq INT NOT NULL,
  data MEDIUMBLOB NOT NULL,
  PRIMARY KEY (backup_id, seq)
) ENGINE=InnoDB;

-- Per-user state: the last server folder opened in the viewer (on the apps
-- origin, so not core's page state) and the user's own extra folders
-- (extraRoots, from their Settings tab).
CREATE TABLE IF NOT EXISTS moorhen_user_state (
  user_id BIGINT NOT NULL,
  state_key VARCHAR(64) NOT NULL,
  state_value TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, state_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
