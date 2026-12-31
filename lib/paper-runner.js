// Offline, deterministic paper-only runner candidate. No external calls, no credentials.
// A production adapter must fence this runner against the browser lease and atomically
// commit its state/events before any side effect or notification. Not enabled by any route.
import {validateSnapshot,HOURS_48} from './paper-contract.js';
import '../public/paper-execution.js';
import '../public/protection.js';
import '../public/portfolio.js';
import '../public/margin-mode.js';
import '../public/indicators.js';
const E=globalThis.NexoPaperExecution,P=globalThis.NexoPortfolio,R=globalThis.NexoProtection,M=globalThis.NexoMarginMode,I=globalThis.NexoIndicators;
const STEPS={'1m':60000,'5m':300000,'15m':900000,'1H':3600000};
const positive=n=>Number.isFinite(n)&&n>0;
const timestamp=n=>Number.isSafeInteger(n)&&n>0;
const configured=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
function configValid(c){return c&&Object.entries({margin:[1,100000],lev:[1,30],fee:[0,.005],tp:[.002,.03],sl:[.002,.03],risk:[.5,10],target:[.1,30],early:[5,50],peak:[5,50],recover:[1,20],maxHold:[0,240]}).every(([k,[a,b]])=>configured(c[k],a,b))&&['isolated','cross'].includes(c.mode)&&c.tp>c.fee*2&&!c.manualProtection}
export function safetyStatus(loginAt,now){
 if(!timestamp(loginAt)||!timestamp(now)||now<loginAt)return {stage:'blocked',canOpen:false,notification:null};
 const age=now-loginAt;
 const stage=age>=HOURS_48?'lock48':age>=47*3600000?'warn47':age>=36*3600000?'remind36':'normal';
 return {stage,canOpen:age<HOURS_48,notification:stage==='normal'?null:{key:'safety:'+loginAt+':'+stage,kind:stage}};
}
export function createRunner(snapshot){
 validateSnapshot(snapshot);
 return {version:1,mode:'paper-only',snapshot:structuredClone(snapshot),control:{running:false,armedAt:0,armedLoginAt:0,lastQuoteTs:0,lastBar:0,coolUntil:0,pending:0,config:null,status:'STOPPED',lastSafetyKey:null,lastSafetyLoginAt:0,lastSafetyRank:0}};
}
export function checkState(state){
 if(state?.version!==1||state.mode!=='paper-only'||!state.control||typeof state.control.running!=='boolean')throw Error('INVALID_RUNNER');
 validateSnapshot(state.snapshot);
 const c=state.control;
 if(![c.armedAt,c.armedLoginAt,c.lastQuoteTs,c.lastBar,c.coolUntil,c.lastSafetyLoginAt,c.lastSafetyRank].every(n=>Number.isSafeInteger(n)&&n>=0)||![0,1,-1].includes(c.pending)||(c.config!==null&&!configValid(c.config))||(c.running&&!c.config))throw Error('INVALID_CONTROL');
 return structuredClone(state);
}
function cleanBars(bars,frame,now){
 const step=STEPS[frame];
 if(!Array.isArray(bars)||bars.length<201||bars.length>800||!step)return null;
 if(!bars.every((b,i)=>timestamp(b.t)&&b.t%step===0&&b.t+step<=now&&[b.o,b.h,b.l,b.c].every(positive)&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&(i===0||b.t-bars[i-1].t===step)))return null;
 const last=bars.at(-1).t;
 if(now-last>2*step+15000)return null;
 return {last,signal:R.signal(bars,I.compute(bars))};
}
function quoteOk(q,s,now){return q&&q.symbol===s.pair&&timestamp(q.ts)&&q.ts<=now&&now-q.ts<=20000&&[q.p,q.b,q.a,q.mark].every(positive)&&q.a>=q.b}
const botCash=s=>s.base+s.logs.filter(x=>x.session===s.session&&x.source==='Bot').reduce((a,x)=>a+x.pl,0);
const botStats=s=>R.stats(s.logs,s.session,'Bot');
const active=s=>Object.values(s.positions).filter(Boolean);
const stop=(c,reason)=>{c.running=false;c.pending=0;c.status=reason};
// Only an authenticated/explicit owner start command may invoke this function.
export function armRunner(state,{config,loginAt,now,bars,quote}){
 const next=checkState(state),s=next.snapshot,c=next.control,history=cleanBars(bars,s.frame,now),safety=safetyStatus(loginAt,now);
 if(!safety.canOpen||loginAt<c.lastSafetyLoginAt||s.logs.length>=5000||!history||!quoteOk(quote,s,now)||!configValid(config)||s.locked||botStats(s).streak>=2)throw Error('ARM_REJECTED');
 if(c.lastQuoteTs&&quote.ts<c.lastQuoteTs)throw Error('STALE_ARM');
 if(s.positions.Bot&&(!configValid(s.positions.Bot.cfg)||s.positions.Bot.cfg.manualProtection))throw Error('INVALID_EXISTING_BOT');
 c.config=structuredClone(s.positions.Bot?.cfg??config);c.running=true;c.armedAt=now;c.armedLoginAt=loginAt;c.lastBar=history.last;c.lastQuoteTs=quote.ts;c.pending=0;c.coolUntil=Math.max(c.coolUntil,history.last+STEPS[s.frame]);c.status='WAIT_NEXT_CANDLE';
 return next;
}
export function disarmRunner(state){const next=checkState(state);stop(next.control,'OWNER_STOP');return next}
export function tickRunner(state,{loginAt,now,bars,quote}){
 const next=checkState(state),s=next.snapshot,c=next.control,events=[],notices=[],safety=safetyStatus(loginAt,now);
 if(!timestamp(now))throw Error('INVALID_TIME');
 const rank={normal:0,remind36:1,warn47:2,lock48:3}[safety.stage]??0;
 if(timestamp(loginAt)&&loginAt>c.lastSafetyLoginAt){c.lastSafetyLoginAt=loginAt;c.lastSafetyRank=0;c.lastSafetyKey=null}
 if(loginAt===c.lastSafetyLoginAt&&safety.notification&&rank>c.lastSafetyRank){notices.push(safety.notification);c.lastSafetyRank=rank;c.lastSafetyKey=safety.notification.key}
 // Missing, expired, or changed login disarms new entries. A fresh login never auto-arms.
 if(c.running&&(!safety.canOpen||c.armedLoginAt!==loginAt||loginAt<c.lastSafetyLoginAt||c.armedAt<loginAt||c.armedAt>now))stop(c,'REAUTH_AND_EXPLICIT_START_REQUIRED');
 if(c.running&&s.logs.length>=5000)stop(c,'JOURNAL_LIMIT_REVIEW_REQUIRED');
 if(!quoteOk(quote,s,now)){if(c.running)stop(c,'STALE_QUOTE');return {state:next,events,notices,safety,protection:'WAIT_FRESH_QUOTE'}}
 // Monotonic observed quote timestamp fences duplicate and out-of-order tick replays.
 if(quote.ts<=c.lastQuoteTs)return {state:next,events,notices,safety,protection:'DUPLICATE_OR_OLD_QUOTE'};
 c.lastQuoteTs=quote.ts;
 const step=STEPS[s.frame],history=cleanBars(bars,s.frame,now);
 if(c.running&&(!history||history.last<c.lastBar||history.last-c.lastBar>step))stop(c,'CANDLE_GAP_REARM_REQUIRED');
 if(c.running&&history&&history.last>c.lastBar){c.lastBar=history.last;c.pending=history.signal.side}
 const lastBar=history?.last??c.lastBar;
 function log(p,event,fill){
  const row={ts:quote.ts,session:s.session,cycle:p.id,source:p.source,symbol:s.pair,leverage:p.cfg.lev,marginLimit:p.cfg.margin,marginMode:p.cfg.mode,event,side:p.side===1?'LONG':'SHORT',price:fill.price,qty:fill.qty,fee:fill.fee,pl:fill.net};
  s.logs.unshift(row);if(s.logs.length>5000)s.logs.pop();events.push(row);
 }
 function exit(p,qty,event,patch=null){
  if(s.positions[p.source]!==p)return;
  const fill=E.exitFill(p,qty,quote);s.cash+=fill.net;p.real+=fill.net;p.margin*=1-fill.qty/p.qty;p.qty-=fill.qty;
  if(patch&&p.qty>=1e-9)Object.assign(p,patch);log(p,event,fill);
  if(p.qty<1e-9){s.closed++;if(p.real>0)s.wins++;s.positions[p.source]=null;
   if(p.source==='Bot'){c.coolUntil=lastBar+step;c.pending=0;
    if(botStats(s).streak>=2)stop(c,'TWO_CONSECUTIVE_LOSSES');
    if(botCash(s)>=s.base*(1+p.cfg.target/100)&&!s.targetHit){s.targetHit=true;notices.push({kind:'target',key:'target:'+s.session})}
    if(botCash(s)<=s.base*(1-p.cfg.risk/100)){s.locked=true;stop(c,'SESSION_LOSS_LIMIT')}
   }
  }
 }
 // Position safety is intentionally independent of entry arming and login state.
 if(P.crossPool(s.cash,active(s),quote.mark).breached){for(const p of active(s).filter(p=>p.cfg.mode==='cross'))exit(p,p.qty,'Thanh lý Cross ước tính');s.locked=true;stop(c,'ESTIMATED_LIQUIDATION')}
 for(const p of active(s).filter(p=>p.cfg.mode!=='cross')){
  const liq=M.liquidation({entry:p.entry,qty:p.qty,side:p.side,mode:p.cfg.mode,cash:s.cash,margin:p.margin});
  if(liq>0&&p.side*(quote.mark-liq)<=0){exit(p,p.qty,'Thanh lý Isolated ước tính');s.locked=true;stop(c,'ESTIMATED_LIQUIDATION')}
 }
 for(const p of active(s)){
  const d=E.precheck(p,{quote,historyOk:!!history,lastBar,signalSide:history?.signal.side??0});
  Object.assign(p,d.patch);
  if(d.event){exit(p,p.qty,d.event);continue}
  if(d.manual)continue;
  while(s.positions[p.source]===p){const tp=E.takeProfit(p,d.price);if(!tp)break;exit(p,tp.qty,tp.event,{stage:tp.stage,stop:tp.stop,best:tp.best})}
  if(s.positions[p.source]===p){const patch=E.trailing(p,d.price);if(patch)Object.assign(p,patch)}
 }
 const bot=s.positions.Bot;
 if(bot&&botCash(s)+P.pnl(bot,quote.mark)<=s.base*(1-bot.cfg.risk/100)){s.locked=true;exit(bot,bot.qty,'Hạn mức lỗ phiên BOT');stop(c,'SESSION_LOSS_LIMIT')}
 if(c.running&&s.logs.length>=5000)stop(c,'JOURNAL_LIMIT_REVIEW_REQUIRED');
 if(c.running&&history&&!s.positions.Bot&&!s.locked&&c.pending&&lastBar>=c.coolUntil){
  if(botStats(s).streak>=2)stop(c,'TWO_CONSECUTIVE_LOSSES');
  else{
   const cfg=c.config,effective=botCash(s)-P.riskReserve(active(s).filter(p=>p.source==='Bot')),size=R.size({base:s.base,cash:effective,margin:cfg.margin,lev:cfg.lev,sl:cfg.sl,fee:cfg.fee,risk:cfg.risk,bid:quote.b,ask:quote.a});
   const margin=Math.min(size.margin,P.free(s.cash,active(s),quote.mark)/(1+cfg.lev*cfg.fee)),side=c.pending;c.pending=0;
   if(margin<1)c.status='RISK_BUDGET_OR_SPREAD';
   else{
    const fill=E.entryFill(side,quote,margin*cfg.lev,cfg.fee),p={id:s.cycle+1,source:'Bot',opened:quote.ts,side,entry:fill.price,anchor:fill.price,qty:fill.qty,total:fill.qty,margin,adds:1,stage:0,real:fill.net,best:fill.price,stop:fill.price*(1-side*cfg.sl),cfg:{...cfg,margin,protected:true},peakROE:0,reversed:false,lastCheckedBar:lastBar};
    if(P.riskReserve([p])+fill.fee>botCash(s)-s.base*(1-cfg.risk/100)+1e-8)stop(c,'SESSION_RISK_BUDGET');
    else{s.cycle++;s.positions.Bot=p;s.cash+=fill.net;log(p,'Vào đợt 1',fill);c.status='POSITION_OPEN'}
   }
  }
 }
 if(c.running&&s.positions.Bot)c.status='POSITION_OPEN';
 else if(c.running&&c.status!=='RISK_BUDGET_OR_SPREAD')c.status=history?.signal.reason??'WAIT_NEXT_CANDLE';
 validateSnapshot(s);
 return {state:next,events,notices,safety,protection:'EVALUATED'};
}
