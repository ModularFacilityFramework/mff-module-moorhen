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
-- ('stable' | 'dev'), roots (JSON array: "~" = the user's home, or absolute
-- folders), monomer_library (folder).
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
  project_id BIGINT NOT NULL,
  channel VARCHAR(16) NOT NULL,
  opened_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_project (project_id, opened_at),
  KEY idx_user (user_id, opened_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every model saved from Moorhen to the server (written as the user).
CREATE TABLE IF NOT EXISTS moorhen_saves (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_id BIGINT NULL,
  user_id BIGINT NOT NULL,
  project_id BIGINT NOT NULL,
  account_name VARCHAR(32) NOT NULL,
  file_path VARCHAR(4096) NOT NULL,
  size_bytes BIGINT NOT NULL,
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
  project_id BIGINT NOT NULL,
  ser_no VARCHAR(191) NOT NULL,
  meta MEDIUMTEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_backup (user_id, project_id, ser_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS moorhen_backup_chunks (
  backup_id BIGINT NOT NULL,
  seq INT NOT NULL,
  data MEDIUMBLOB NOT NULL,
  PRIMARY KEY (backup_id, seq)
) ENGINE=InnoDB;

-- State of the viewer page (on the apps origin, so not core's page state):
-- the last server folder opened, per user.
CREATE TABLE IF NOT EXISTS moorhen_user_state (
  user_id BIGINT NOT NULL,
  state_key VARCHAR(64) NOT NULL,
  state_value TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, state_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
