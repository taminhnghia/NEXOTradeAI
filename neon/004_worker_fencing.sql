-- Candidate only. Apply after 002/003 to an approved isolated branch; no worker is activated.
BEGIN;
ALTER TABLE nexo.paper_cloud ADD COLUMN IF NOT EXISTS engine_mode text NOT NULL DEFAULT 'browser';
ALTER TABLE nexo.paper_cloud ADD COLUMN IF NOT EXISTS runner_control jsonb;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='paper_engine_mode_guard' AND conrelid='nexo.paper_cloud'::regclass) THEN
  ALTER TABLE nexo.paper_cloud ADD CONSTRAINT paper_engine_mode_guard CHECK (
   (engine_mode='browser' AND runner_control IS NULL) OR
   (engine_mode='worker' AND runner_control IS NOT NULL AND jsonb_typeof(runner_control)='object')
  );
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS nexo.paper_worker_outbox(
 owner_id text NOT NULL,event_key text NOT NULL,payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner_id,event_key)
);
ALTER TABLE nexo.paper_worker_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE nexo.paper_worker_outbox FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS worker_outbox_owner ON nexo.paper_worker_outbox;
CREATE POLICY worker_outbox_owner ON nexo.paper_worker_outbox
 USING(owner_id=nullif(current_setting('app.user_id',true),''))
 WITH CHECK(owner_id=nullif(current_setting('app.user_id',true),''));
COMMIT;
-- The existing pilot role already has table privileges on paper_cloud.
-- Grant outbox access only to the future dedicated server worker role.
-- GRANT SELECT, INSERT ON nexo.paper_worker_outbox TO nexo_worker;
-- The outbox is persisted only, not delivered by this migration.
