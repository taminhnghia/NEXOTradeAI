-- NEXO Trade AI V5.9.0 — Additive, idempotent migration (non-destructive).
-- Prerequisite: Apply neon/001_paper_journal.sql first, after verifying backup.
-- Never store exchange API keys, live credentials, or tokens in these tables.
-- Paper-trading ONLY (real trading remains permanently OFF).
-- Runtime role should NOT be superuser and should NOT have BYPASSRLS.
-- Always call SELECT set_config('app.user_id', verified_owner_id, true) inside each transaction.

BEGIN;

CREATE SCHEMA IF NOT EXISTS nexo;

-- 1. Single-owner hashed login config (scrypt + random per-user salt).
--    If ADMIN_PASSCODE env var is set on the server, it overrides this fallback.
CREATE TABLE IF NOT EXISTS nexo.auth_config (
  config_id text PRIMARY KEY CHECK (config_id = 'primary'),
  owner_id text NOT NULL,
  email text NOT NULL,
  password_hash text NOT NULL,
  salt text NOT NULL,
  claimed_at bigint NOT NULL
);

-- 2. Active authenticated device sessions (stores SHA-256 hash of opaque token only).
--    last_verified_login_at enforces the strict 48-hour re-authentication window.
CREATE TABLE IF NOT EXISTS nexo.auth_sessions (
  token_hash text PRIMARY KEY,
  session_id text UNIQUE NOT NULL,
  owner_id text NOT NULL,
  email text NOT NULL,
  device_label text NOT NULL,
  created_at bigint NOT NULL,
  last_verified_login_at bigint NOT NULL,
  last_seen_at bigint NOT NULL,
  revoked_at bigint
);

CREATE INDEX IF NOT EXISTS idx_nexo_auth_sessions_owner
  ON nexo.auth_sessions (owner_id, last_seen_at DESC);

-- 3. Unified Desktop <-> Mobile synced paper workspace (balance, positions, logs, strategy).
--    Optimistic concurrency via revision prevents silent overwrites across devices.
CREATE TABLE IF NOT EXISTS nexo.paper_workspace (
  owner_id text PRIMARY KEY,
  state_json jsonb NOT NULL CHECK (jsonb_typeof(state_json) = 'object'),
  imported_event_keys jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(imported_event_keys) = 'array'),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at bigint NOT NULL
);

-- 4. Atomic ONE BOT - ONE SESSION distributed lock & server-independent runtime state.
CREATE TABLE IF NOT EXISTS nexo.bot_lock (
  lock_id text PRIMARY KEY CHECK (lock_id = 'nexo-primary-bot'),
  owner_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('STOPPED', 'RUNNING', 'PAUSED', 'STALE')),
  owner_session_id text,
  owner_device text,
  lease_until bigint,
  last_heartbeat_at bigint,
  started_at bigint,
  paused_at bigint,
  stopped_at bigint,
  last_action_id text,
  last_tick_at bigint,
  tick_count bigint NOT NULL DEFAULT 0 CHECK (tick_count >= 0),
  last_error text,
  runtime_mode text NOT NULL DEFAULT 'SERVER_IN_PROCESS',
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at bigint NOT NULL
);

-- 5. Append-only audit/activity log for Cloud sync & BOT lifecycle events.
CREATE TABLE IF NOT EXISTS nexo.bot_runtime_log (
  event_id text PRIMARY KEY,
  owner_id text NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'good', 'bad')),
  created_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nexo_bot_runtime_log_owner
  ON nexo.bot_runtime_log (owner_id, created_at DESC);

-- Row-Level Security (matching 001_paper_journal.sql pattern)
ALTER TABLE nexo.paper_workspace ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.bot_lock ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.bot_runtime_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_workspace FORCE ROW LEVEL SECURITY;
ALTER TABLE nexo.bot_lock FORCE ROW LEVEL SECURITY;
ALTER TABLE nexo.bot_runtime_log FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_owner ON nexo.paper_workspace;
CREATE POLICY workspace_owner ON nexo.paper_workspace
  USING (owner_id = nullif(current_setting('app.user_id', true), ''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id', true), ''));

DROP POLICY IF EXISTS bot_lock_owner ON nexo.bot_lock;
CREATE POLICY bot_lock_owner ON nexo.bot_lock
  USING (owner_id = nullif(current_setting('app.user_id', true), ''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id', true), ''));

DROP POLICY IF EXISTS bot_log_owner ON nexo.bot_runtime_log;
CREATE POLICY bot_log_owner ON nexo.bot_runtime_log
  USING (owner_id = nullif(current_setting('app.user_id', true), ''))
  WITH CHECK (owner_id = nullif(current_setting('app.user_id', true), ''));

COMMIT;
