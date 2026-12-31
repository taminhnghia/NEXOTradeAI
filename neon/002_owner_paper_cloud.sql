-- Apply only to a verified branch after Neon Auth is configured.
-- This table contains browser-simulated paper snapshots, never real orders.
BEGIN;
CREATE SCHEMA IF NOT EXISTS nexo;
CREATE TABLE IF NOT EXISTS nexo.paper_cloud (
  owner_id text PRIMARY KEY,
  snapshot jsonb CHECK (snapshot IS NULL OR jsonb_typeof(snapshot)='object'),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  lease_id text,
  lease_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((lease_id IS NULL) = (lease_until IS NULL))
);
ALTER TABLE nexo.paper_cloud ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_cloud FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cloud_owner ON nexo.paper_cloud;
CREATE POLICY cloud_owner ON nexo.paper_cloud
 USING (owner_id = nullif(current_setting('app.user_id',true),''))
 WITH CHECK (owner_id = nullif(current_setting('app.user_id',true),''));
COMMIT;
-- Create a dedicated NON-BYPASSRLS login role separately.
-- GRANT USAGE ON SCHEMA nexo, neon_auth TO nexo_runtime;
-- GRANT SELECT, INSERT, UPDATE ON nexo.paper_cloud TO nexo_runtime;
-- GRANT SELECT (id, "emailVerified") ON neon_auth."user" TO nexo_runtime;
-- GRANT SELECT ("userId", "createdAt", "expiresAt") ON neon_auth."session" TO nexo_runtime;
