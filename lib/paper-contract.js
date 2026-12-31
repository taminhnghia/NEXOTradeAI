export const HOURS_48=48*60*60*1000;
export const LEASE_SECONDS=30;
export const MAX_SNAPSHOT_BYTES=2_000_000;
export const SYMBOLS=['ZECUSDT','BTCUSDT','ETHUSDT','SOLUSDT','XRPUSDT'];
const finite=(n,min=-1e12,max=1e12)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const positive=n=>finite(n,Number.MIN_VALUE);
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const timestamp=n=>integer(n)&&n>0&&n<1e13;
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const mode=x=>['isolated','cross'].includes(x);
const source=x=>['Bot','Thủ công'].includes(x);
const config=x=>obj(x)&&positive(x.margin)&&finite(x.lev,1,30)&&finite(x.fee,0,.005)&&finite(x.tp,.002,.03)&&finite(x.sl,.002,.03)&&finite(x.risk,.5,10)&&finite(x.target,.1,30)&&finite(x.early,5,50)&&finite(x.peak,5,50)&&finite(x.recover,1,20)&&finite(x.maxHold,0,240)&&mode(x.mode)&&(!x.manualProtection||(positive(x.manualProtection.stop)&&positive(x.manualProtection.target)));
const position=(p,s)=>p===null||(obj(p)&&p.source===s&&integer(p.id)&&p.id>0&&timestamp(p.opened)&&[1,-1].includes(p.side)&&positive(p.entry)&&positive(p.anchor)&&positive(p.qty)&&positive(p.total)&&p.qty<=p.total+1e-8&&positive(p.margin)&&integer(p.stage)&&p.stage<=3&&finite(p.real)&&positive(p.best)&&positive(p.stop)&&config(p.cfg)&&finite(p.peakROE)&&typeof p.reversed==='boolean'&&integer(p.lastCheckedBar));
const event=e=>obj(e)&&timestamp(e.ts)&&timestamp(e.session)&&integer(e.cycle)&&source(e.source)&&SYMBOLS.includes(e.symbol)&&['LONG','SHORT'].includes(e.side)&&typeof e.event==='string'&&e.event.length<=160&&positive(e.price)&&positive(e.qty)&&finite(e.fee,0)&&finite(e.pl);
export function validateSnapshot(x){
 if(!obj(x)||!finite(x.base,10,1e6)||!finite(x.cash)||!integer(x.closed)||!integer(x.wins)||x.wins>x.closed||typeof x.locked!=='boolean'||typeof x.targetHit!=='boolean'||!integer(x.cycle)||!timestamp(x.session)||!SYMBOLS.includes(x.pair)||!['1m','5m','15m','1H'].includes(x.frame)||!mode(x.marginMode)||!obj(x.positions)||!Object.hasOwn(x.positions,'Bot')||!Object.hasOwn(x.positions,'Thủ công')||!position(x.positions.Bot,'Bot')||!position(x.positions['Thủ công'],'Thủ công')||!Array.isArray(x.logs)||x.logs.length>5000||!x.logs.every(event))throw Error('INVALID_SNAPSHOT');
 if(Buffer.byteLength(JSON.stringify(x))>MAX_SNAPSHOT_BYTES)throw Error('SNAPSHOT_TOO_LARGE');
 return x;
}
export const validLeaseId=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
export const validRevision=x=>Number.isSafeInteger(x)&&x>=0&&x<2147483647;
export function configStatus(env){
 if(env.NEXO_CLOUD_ENABLED!=='true')return {mode:'local',ready:false,realTrading:false};
 try {
  // Managed auth is an isolated pilot only until Google + enforced MFA has been verified.
  if(env.NEXO_CLOUD_PILOT!=='true')throw Error();
  const base=new URL(env.NEON_AUTH_BASE_URL),keys=new URL(env.NEON_AUTH_JWKS_URL);
  if(base.protocol!=='https:'||keys.protocol!=='https:'||base.origin!==keys.origin||base.username||base.password||!env.NEXO_OWNER_USER_ID||!env.NEXO_RUNTIME_DATABASE_URL)throw Error();
  return {mode:'cloud',ready:true,authUrl:base.href,realTrading:false};
 }catch{return {mode:'blocked',ready:false,realTrading:false}}
}
