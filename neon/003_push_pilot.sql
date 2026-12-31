BEGIN;
CREATE TABLE IF NOT EXISTS nexo.paper_push_subscriptions(
 owner_id text NOT NULL, endpoint text NOT NULL,
 subscription jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,endpoint)
);
CREATE TABLE IF NOT EXISTS nexo.paper_push_events(
 owner_id text NOT NULL,event_key text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,event_key)
);
ALTER TABLE nexo.paper_push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_push_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_push_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_push_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS push_subscription_owner ON nexo.paper_push_subscriptions;
CREATE POLICY push_subscription_owner ON nexo.paper_push_subscriptions USING(owner_id=nullif(current_setting('app.user_id',true),'')) WITH CHECK(owner_id=nullif(current_setting('app.user_id',true),''));
DROP POLICY IF EXISTS push_event_owner ON nexo.paper_push_events;
CREATE POLICY push_event_owner ON nexo.paper_push_events USING(owner_id=nullif(current_setting('app.user_id',true),'')) WITH CHECK(owner_id=nullif(current_setting('app.user_id',true),''));
COMMIT;
-- GRANT SELECT,INSERT,UPDATE,DELETE ON nexo.paper_push_subscriptions TO nexo_runtime;
-- GRANT SELECT,INSERT ON nexo.paper_push_events TO nexo_runtime;
