// Server-only persistence candidate; no exported HTTP route or service is enabled.
import {checkState} from './paper-runner.js';
import {validLeaseId,validRevision} from './paper-contract.js';
import {keyOf,kindOf} from './paper-push.js';
const flat=state=>Object.values(state.snapshot.positions).every(x=>x===null);
function guard(owner,id,revision){
 if(typeof owner!=='string'||!owner||owner.length>256||id!==undefined&&!validLeaseId(id)||revision!==undefined&&!validRevision(revision))throw Error('INVALID_WORKER_CONTROL');
}
const pack=row=>row?{revision:row.revision,state:{version:1,mode:'paper-only',snapshot:row.snapshot,control:row.runner_control},leaseActive:row.lease_active===true}:null;
export function makeWorkerStore(sql){
 const scoped=(owner,queries)=>sql.transaction([sql`SELECT set_config('app.user_id', ${owner}, true)`,...queries]);
 // Explicit offline handoff only, flat account and no active browser lease.
 async function activate(owner,revision,state){
  guard(owner,undefined,revision);const checked=checkState(state);
  if(checked.control.running||!flat(checked))throw Error('HANDOFF_REQUIRES_STOPPED_FLAT');
  const [,rows]=await scoped(owner,[sql`UPDATE nexo.paper_cloud SET engine_mode='worker',runner_control=${JSON.stringify(checked.control)}::jsonb,revision=revision+1,lease_id=NULL,lease_until=NULL,updated_at=now() WHERE owner_id=${owner} AND engine_mode='browser' AND revision=${revision} AND snapshot=${JSON.stringify(checked.snapshot)}::jsonb AND (lease_until IS NULL OR lease_until<=now()) RETURNING revision,snapshot,runner_control,false AS lease_active`]);
  return pack(rows[0]);
 }
 async function acquire(owner,id){
  guard(owner,id);const [,rows]=await scoped(owner,[sql`UPDATE nexo.paper_cloud SET lease_id=${id},lease_until=now()+interval '30 seconds' WHERE owner_id=${owner} AND engine_mode='worker' AND (lease_until IS NULL OR lease_until<=now() OR lease_id=${id}) RETURNING revision,snapshot,runner_control,true AS lease_active`]);
  return pack(rows[0]);
 }
 async function renew(owner,id){
  guard(owner,id);const [,rows]=await scoped(owner,[sql`UPDATE nexo.paper_cloud SET lease_until=now()+interval '30 seconds' WHERE owner_id=${owner} AND engine_mode='worker' AND lease_id=${id} AND lease_until>now() RETURNING revision,snapshot,runner_control,true AS lease_active`]);
  return pack(rows[0]);
 }
 async function release(owner,id){
  guard(owner,id);await scoped(owner,[sql`UPDATE nexo.paper_cloud SET lease_id=NULL,lease_until=NULL WHERE owner_id=${owner} AND engine_mode='worker' AND lease_id=${id}`]);
 }
 async function commit(owner,id,revision,result){
  guard(owner,id,revision);const state=checkState(result.state);
  if(!Array.isArray(result.events)||result.events.length>12||!Array.isArray(result.notices)||result.notices.length>3)throw Error('INVALID_TICK_EVENTS');
  const keys=new Set(state.snapshot.logs.slice(0,12).map(keyOf));
  const out=result.events.map(e=>{const key=keyOf(e);if(!keys.has(key))throw Error('EVENT_NOT_IN_SNAPSHOT');return {event_key:key,payload:{kind:kindOf(e)}}});
  for(const x of result.notices){
   if(!x||!['remind36','warn47','lock48','target','daily'].includes(x.kind)||typeof x.key!=='string'||!(/^(?:safety:\d+:(?:remind36|warn47|lock48)|target:\d+|daily:\d{4}-\d{2}-\d{2})$/.test(x.key)))throw Error('INVALID_NOTICE');
   out.push({event_key:x.key,payload:{kind:x.kind}});
  }
  // Snapshot, decision state and deduplicated notification outbox commit in one statement.
  const [,rows]=await scoped(owner,[sql`WITH saved AS (
    UPDATE nexo.paper_cloud SET snapshot=${JSON.stringify(state.snapshot)}::jsonb,runner_control=${JSON.stringify(state.control)}::jsonb,revision=revision+1,updated_at=now(),lease_until=now()+interval '30 seconds'
    WHERE owner_id=${owner} AND engine_mode='worker' AND lease_id=${id} AND lease_until>now() AND revision=${revision} RETURNING owner_id,revision,snapshot,runner_control
   ),queued AS (
    INSERT INTO nexo.paper_worker_outbox(owner_id,event_key,payload) SELECT saved.owner_id,e.event_key,e.payload FROM saved CROSS JOIN jsonb_to_recordset(${JSON.stringify(out)}::jsonb) AS e(event_key text,payload jsonb)
    ON CONFLICT(owner_id,event_key) DO NOTHING RETURNING event_key
   ) SELECT revision,snapshot,runner_control,true AS lease_active,(SELECT count(*) FROM queued) AS queued FROM saved`]);
  return rows[0]?{...pack(rows[0]),queued:Number(rows[0].queued)}:null;
 }
 // Explicit rollback only after the worker stops, all positions are flat, and lease is released.
 async function deactivate(owner,revision){
  guard(owner,undefined,revision);const [,rows]=await scoped(owner,[sql`UPDATE nexo.paper_cloud SET engine_mode='browser',runner_control=NULL,revision=revision+1,lease_id=NULL,lease_until=NULL,updated_at=now() WHERE owner_id=${owner} AND engine_mode='worker' AND revision=${revision} AND (lease_until IS NULL OR lease_until<=now()) AND runner_control->'running'='false'::jsonb AND snapshot->'positions'->'Bot'='null'::jsonb AND snapshot->'positions'->'Thủ công'='null'::jsonb RETURNING revision`]);
  return rows[0]||null;
 }
 return {activate,acquire,renew,release,commit,deactivate};
}
