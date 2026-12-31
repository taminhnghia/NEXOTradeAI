-- Prepared migration only. Apply by owner to a verified Neon project after backup.
-- Never store exchange credentials in these tables. Paper-trading only.
BEGIN;
CREATE SCHEMA IF NOT EXISTS nexo;
CREATE TABLE IF NOT EXISTS nexo.paper_sessions (
 owner_id text NOT NULL, session_id text NOT NULL, symbol text NOT NULL,
 starting_equity numeric NOT NULL CHECK(starting_equity > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,session_id)
);
CREATE TABLE IF NOT EXISTS nexo.paper_events (
 owner_id text NOT NULL, session_id text NOT NULL, event_id text NOT NULL,
 occurred_at timestamptz NOT NULL, kind text NOT NULL, source text NOT NULL,
 symbol text NOT NULL, side text CHECK(side IN ('LONG','SHORT') OR side IS NULL),
 executed_price numeric CHECK(executed_price > 0), quantity numeric CHECK(quantity >= 0),
 fee numeric NOT NULL DEFAULT 0 CHECK(fee >= 0), pnl numeric,
 PRIMARY KEY(owner_id,session_id,event_id),
 FOREIGN KEY(owner_id,session_id) REFERENCES nexo.paper_sessions(owner_id,session_id)
);
CREATE TABLE IF NOT EXISTS nexo.paper_layout (
 owner_id text PRIMARY KEY, layout jsonb NOT NULL CHECK(jsonb_typeof(layout)='object'),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision > 0), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE nexo.paper_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_layout ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_events FORCE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_layout FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS session_owner ON nexo.paper_sessions;
CREATE POLICY session_owner ON nexo.paper_sessions USING(owner_id = nullif(current_setting('app.user_id',true),'')) WITH CHECK(owner_id = nullif(current_setting('app.user_id',true),''));
DROP POLICY IF EXISTS event_owner ON nexo.paper_events;
CREATE POLICY event_owner ON nexo.paper_events USING(owner_id = nullif(current_setting('app.user_id',true),'')) WITH CHECK(owner_id = nullif(current_setting('app.user_id',true),''));
DROP POLICY IF EXISTS layout_owner ON nexo.paper_layout;
CREATE POLICY layout_owner ON nexo.paper_layout USING(owner_id = nullif(current_setting('app.user_id',true),'')) WITH CHECK(owner_id = nullif(current_setting('app.user_id',true),''));
COMMIT;
