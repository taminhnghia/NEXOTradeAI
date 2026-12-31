import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet,jwtVerify } from 'jose';
import {configStatus,HOURS_48,validLeaseId,validRevision,validateSnapshot,MAX_SNAPSHOT_BYTES} from '../lib/paper-contract.js';
import {makeStore} from '../lib/paper-store.js';
import {isPushReady,validateSubscription,newEvents,deliverUpdates} from '../lib/paper-push.js';
let jwks,jwksUrl;
async function identity(header,env){
 if(typeof header!=='string'||!/^Bearer [^\s]+$/.test(header))return null;
 try{
  if(jwksUrl!==env.NEON_AUTH_JWKS_URL){jwks=createRemoteJWKSet(new URL(env.NEON_AUTH_JWKS_URL));jwksUrl=env.NEON_AUTH_JWKS_URL}
  const issuer=new URL(env.NEON_AUTH_BASE_URL).origin;
  const {payload}=await jwtVerify(header.slice(7),jwks,{issuer,audience:issuer,algorithms:['EdDSA'],requiredClaims:['sub','exp','iat']});
  return typeof payload.sub==='string'&&payload.sub===env.NEXO_OWNER_USER_ID?payload.sub:null;
 }catch{return null}
}
export function createHandler({env=process.env,verify=identity,storeFactory=()=>makeStore(neon(env.NEXO_RUNTIME_DATABASE_URL)),now=Date.now}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const send=(status,body)=>res.status(status).json(body);
  const fail=(status,error)=>send(status,{ok:false,error});
  const status=configStatus(env);
  if(req.method==='GET'&&req.query?.action==='config')return send(200,{ok:true,...status,pushPublicKey:status.ready&&isPushReady(env)?env.NEXO_VAPID_PUBLIC_KEY:null});
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return fail(405,'METHOD_NOT_ALLOWED')}
  if(status.mode!=='cloud'||!status.ready)return fail(503,'CLOUD_NOT_READY');
  const owner=await verify(req.headers?.authorization,env);
  if(!owner||owner!==env.NEXO_OWNER_USER_ID)return fail(401,'UNAUTHORIZED');
  try{
   const store=storeFactory(),info=await store.authInfo(owner);
   if(!info||info.verified!==true)return fail(403,'OWNER_NOT_VERIFIED');
   const login=Date.parse(info.lastLogin),deadline=login+HOURS_48;
   // JWT renewal or a heartbeat does not update the last interactive login.
   if(!Number.isFinite(login)||login>now()+60000||now()>=deadline)return fail(401,'REAUTH_REQUIRED');
   if(req.method==='GET')return send(200,{ok:true,...await store.read(owner),loginDeadline:deadline});
   if(Number(req.headers?.['content-length']||0)>MAX_SNAPSHOT_BYTES+2000)return fail(413,'PAYLOAD_TOO_LARGE');
   const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
   if(!body)return fail(400,'INVALID_BODY');
   if(body.action==='subscribe'||body.action==='unsubscribe'){
    if(!isPushReady(env))return fail(503,'PUSH_NOT_READY');
    if(body.action==='subscribe'){let sub;try{sub=validateSubscription(body.subscription)}catch{return fail(400,'INVALID_SUBSCRIPTION')}if(!await store.addSubscription(owner,sub))return fail(409,'DEVICE_LIMIT');return send(200,{ok:true})}
    if(typeof body.endpoint!=='string'||body.endpoint.length>2000)return fail(400,'INVALID_ENDPOINT');await store.removeSubscription(owner,body.endpoint);return send(200,{ok:true})
   }
   if(!validLeaseId(body.leaseId))return fail(400,'INVALID_LEASE');
   let data,events=[];
   switch(body.action){
    case 'acquire':data=await store.acquire(owner,body.leaseId);break;
    case 'renew':data=await store.renew(owner,body.leaseId);break;
    case 'save':if(!validRevision(body.revision))return fail(400,'INVALID_REVISION');
      try{validateSnapshot(body.snapshot)}catch(e){return fail(400,e.message)}
      const before=isPushReady(env)?await store.read(owner):null;
      data=await store.save(owner,body.leaseId,body.revision,body.snapshot);if(data&&before)events=newEvents(before.snapshot,body.snapshot);break;
    case 'release':await store.release(owner,body.leaseId);return send(200,{ok:true});
    default:return fail(400,'INVALID_ACTION')
   }
   if(!data)return fail(409,'LEASE_OR_REVISION_CONFLICT');
   if(events.length)await deliverUpdates(store,owner,events,env).catch(()=>{});
   return send(200,{ok:true,...data,loginDeadline:deadline});
  }catch(e){if(e instanceof SyntaxError)return fail(400,'INVALID_JSON');return fail(503,'CLOUD_UNAVAILABLE')}
 };
}
export default createHandler();
