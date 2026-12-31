import {createHash} from 'node:crypto';
import webpush from 'web-push';
export function isPushReady(env){return !!(env.NEXO_VAPID_PUBLIC_KEY&&env.NEXO_VAPID_PRIVATE_KEY&&/^mailto:[^\s]+@[^\s]+$/.test(env.NEXO_VAPID_SUBJECT||''))}
export function validateSubscription(s){
 if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2000||!s.keys)throw Error('INVALID_SUBSCRIPTION');
 const url=new URL(s.endpoint);
 const host=url.hostname;
 if(url.protocol!=='https:'||url.username||url.password||url.port||!(host==='web.push.apple.com'||host.endsWith('.push.apple.com')||host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.notify.windows.com')))throw Error('INVALID_PUSH_ENDPOINT');
 const valid=(v,n)=>typeof v==='string'&&/^[A-Za-z0-9_-]+$/.test(v)&&Buffer.from(v,'base64url').length===n;
 if(!valid(s.keys.p256dh,65)||!valid(s.keys.auth,16))throw Error('INVALID_PUSH_KEYS');
 return {endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}};
}
export const keyOf=e=>createHash('sha256').update(JSON.stringify([e.session,e.cycle,e.ts,e.source,e.event,e.side,e.qty,e.price])).digest('hex');
export function newEvents(before,after){
 if(!before||!Array.isArray(before.logs))return []; // Initial local import must never replay old notifications.
 const old=new Set(before.logs.map(keyOf));
 return after.logs.slice(0,50).filter(e=>!old.has(keyOf(e))).reverse();
}
export function kindOf(e){
 const side=e.side==='LONG'?'LONG':'SHORT';
 if(e.event.startsWith('Vào'))return 'open '+side;
 if(/^TP(?:\d| thủ công)/.test(e.event)||e.event.includes('Chốt'))return 'take '+side;
 if(/Cắt lỗ|Thanh lý|Hạn mức|^SL thủ công/.test(e.event))return 'risk '+side;
 return 'close '+side;
}
export function safetyWindow(lastLogin,now=Date.now()){
 const h=(now-lastLogin)/3600000;
 if(!Number.isFinite(h)||h<0)return {stage:'blocked',canOpen:false};
 if(h>=48)return {stage:'lock48',canOpen:false};
 if(h>=47)return {stage:'warn47',canOpen:true};
 if(h>=36)return {stage:'remind36',canOpen:true};
 return {stage:'normal',canOpen:true};
}
export async function deliverUpdates(store,owner,events,env){
 if(!isPushReady(env)||!events.length)return;
 const subs=await store.subscriptions(owner);
 if(!subs.length)return;
 const vapidDetails={subject:env.NEXO_VAPID_SUBJECT,publicKey:env.NEXO_VAPID_PUBLIC_KEY,privateKey:env.NEXO_VAPID_PRIVATE_KEY};
 await Promise.allSettled(events.slice(-6).map(async e=>{
  if(!await store.claimEvent(owner,keyOf(e)))return; // at most one send attempt per event
  await Promise.allSettled(subs.map(async sub=>{
   try{await webpush.sendNotification(validateSubscription(sub),JSON.stringify({kind:kindOf(e)}),{vapidDetails,TTL:300,timeout:6000})}
   catch(err){if(err.statusCode===404||err.statusCode===410)await store.removeSubscription(owner,sub.endpoint)}
  }));
 }));
}
