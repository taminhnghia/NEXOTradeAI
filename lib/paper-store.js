// All operations use an explicit verified owner ID and an RLS-scoped transaction.
export function makeStore(sql) {
 const scoped=(owner,queries)=>sql.transaction([sql`SELECT set_config('app.user_id', ${owner}, true)`,...queries]);
 const publicRow=row=>row?{snapshot:row.snapshot,revision:row.revision,engineMode:row.engine_mode||'browser',leaseActive:row.lease_active===true,leaseRemainingMs:Math.max(0,Number(row.lease_ms)||0),updatedAt:row.updated_at}: {snapshot:null,revision:0,leaseActive:false,leaseRemainingMs:0,updatedAt:null};
 async function authInfo(owner){
  const rows=await sql`SELECT u.id::text AS id, u."emailVerified" AS verified, max(s."createdAt") AS "lastLogin" FROM neon_auth."user" u LEFT JOIN neon_auth."session" s ON s."userId"=u.id AND s."expiresAt">now() WHERE u.id::text=${owner} GROUP BY u.id,u."emailVerified"`;
  return rows[0]||null;
 }
 async function read(owner){
  const [,rows]=await scoped(owner,[sql`SELECT snapshot,revision,engine_mode,lease_until>now() AS lease_active,updated_at FROM nexo.paper_cloud WHERE owner_id=${owner}`]);
  return publicRow(rows[0]);
 }
 async function acquire(owner,id){
  const [,,rows]=await scoped(owner,[sql`INSERT INTO nexo.paper_cloud(owner_id) VALUES(${owner}) ON CONFLICT(owner_id) DO NOTHING`,
   sql`UPDATE nexo.paper_cloud SET lease_id=${id},lease_until=now()+interval '30 seconds' WHERE owner_id=${owner} AND engine_mode='browser' AND (lease_until IS NULL OR lease_until<=now() OR lease_id=${id}) RETURNING snapshot,revision,true AS lease_active,extract(epoch FROM lease_until-now())*1000 AS lease_ms,updated_at`]);
  return rows[0]?publicRow(rows[0]):null;
 }
 async function renew(owner,id){
  const [,rows]=await scoped(owner,[sql`UPDATE nexo.paper_cloud SET lease_until=now()+interval '30 seconds' WHERE owner_id=${owner} AND engine_mode='browser' AND lease_id=${id} AND lease_until>now() RETURNING revision,true AS lease_active,extract(epoch FROM lease_until-now())*1000 AS lease_ms,updated_at`]);
  return rows[0]?publicRow(rows[0]):null;
 }
 async function save(owner,id,revision,snapshot){
  const [,rows]=await scoped(owner,[sql`UPDATE nexo.paper_cloud SET snapshot=${JSON.stringify(snapshot)}::jsonb,revision=revision+1,updated_at=now(),lease_until=now()+interval '30 seconds' WHERE owner_id=${owner} AND engine_mode='browser' AND lease_id=${id} AND lease_until>now() AND revision=${revision} RETURNING revision,true AS lease_active,extract(epoch FROM lease_until-now())*1000 AS lease_ms,updated_at`]);
  return rows[0]?publicRow(rows[0]):null;
 }
 async function release(owner,id){
  await scoped(owner,[sql`UPDATE nexo.paper_cloud SET lease_id=NULL,lease_until=NULL WHERE owner_id=${owner} AND engine_mode='browser' AND lease_id=${id}`]);
 }
 async function subscriptions(owner){
  const [,rows]=await scoped(owner,[sql`SELECT subscription FROM nexo.paper_push_subscriptions WHERE owner_id=${owner} ORDER BY created_at DESC LIMIT 10`]);
  return rows.map(x=>x.subscription)
 }
 async function addSubscription(owner,sub){
  const [,rows]=await scoped(owner,[sql`INSERT INTO nexo.paper_push_subscriptions(owner_id,endpoint,subscription) SELECT ${owner},${sub.endpoint},${JSON.stringify(sub)}::jsonb WHERE (SELECT count(*) FROM nexo.paper_push_subscriptions WHERE owner_id=${owner})<10 OR EXISTS(SELECT 1 FROM nexo.paper_push_subscriptions WHERE owner_id=${owner} AND endpoint=${sub.endpoint}) ON CONFLICT(owner_id,endpoint) DO UPDATE SET subscription=excluded.subscription RETURNING endpoint`]);
  return !!rows.length
 }
 async function removeSubscription(owner,endpoint){await scoped(owner,[sql`DELETE FROM nexo.paper_push_subscriptions WHERE owner_id=${owner} AND endpoint=${endpoint}`])}
 async function claimEvent(owner,key){
  const [,rows]=await scoped(owner,[sql`INSERT INTO nexo.paper_push_events(owner_id,event_key) VALUES(${owner},${key}) ON CONFLICT DO NOTHING RETURNING event_key`]);return !!rows.length
 }
 return {authInfo,read,acquire,renew,save,release,subscriptions,addSubscription,removeSubscription,claimEvent};
}
