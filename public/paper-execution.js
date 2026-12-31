'use strict';
(function(root){
 // Linear USDT paper contracts. Pure arithmetic, no broker calls or credentials.
 const positive=n=>Number.isFinite(n)&&n>0, sideOK=s=>s===1||s===-1;
 const feeOK=f=>Number.isFinite(f)&&f>=0&&f<1;
 function executionPrice(side,quote,opening){
  if(!sideOK(side)||!positive(quote?.b)||!positive(quote?.a)||quote.a<quote.b)throw Error('INVALID_BOOK');
  return (opening?side===1:side===-1)?quote.a:quote.b;
 }
 function entryFill(side,quote,notional,feeRate){
  if(!positive(notional)||!feeOK(feeRate))throw Error('INVALID_ENTRY');
  const price=executionPrice(side,quote,true),qty=notional/price,fee=notional*feeRate;
  if(!positive(qty)||!Number.isFinite(fee))throw Error('INVALID_ENTRY');
  return {price,qty,fee,net:-fee};
 }
 function exitFill(position,requested,quote){
  const {side,entry,qty:remaining,cfg}=position;
  if(!positive(entry)||!positive(remaining)||!positive(requested)||!feeOK(cfg?.fee))throw Error('INVALID_EXIT');
  const price=executionPrice(side,quote,false),qty=Math.min(requested,remaining),gross=(price-entry)*qty*side,fee=price*qty*cfg.fee,net=gross-fee;
  if(![gross,fee,net].every(Number.isFinite))throw Error('INVALID_EXIT');
  return {price,qty,gross,fee,net};
 }
 // Research-only depth fill. A snapshot cannot guarantee an exchange fill.
 // Reject stale, crossed, unsorted, malformed and insufficient depth; never invent missing size.
 function depthFill({side,qty,book,now,maxAgeMs=2000,feeRate}){
  if(!sideOK(side)||!positive(qty)||!positive(now)||!positive(maxAgeMs)||!positive(book?.ts)||now-book.ts<0||now-book.ts>maxAgeMs||!feeOK(feeRate))throw Error('INVALID_OR_STALE_DEPTH');
  const valid=(levels,ascending)=>Array.isArray(levels)&&levels.length>0&&levels.every((x,i)=>Array.isArray(x)&&positive(x[0])&&positive(x[1])&&(i===0||(ascending?x[0]>levels[i-1][0]:x[0]<levels[i-1][0])));
  if(!valid(book.asks,true)||!valid(book.bids,false)||book.asks[0][0]<book.bids[0][0])throw Error('INVALID_DEPTH');
  const levels=side===1?book.asks:book.bids,top=levels[0][0];
  let left=qty,notional=0,used=0;
  for(const [price,available] of levels){const take=Math.min(left,available);notional+=price*take;left-=take;used++;if(left<=0)break}
  if(left>0)throw Error('INSUFFICIENT_DEPTH');
  const price=notional/qty,slippage=side*(price-top),fee=notional*feeRate;
  if(![price,slippage,fee].every(Number.isFinite))throw Error('INVALID_DEPTH');
  return {qty,price,notional,fee,slippageUsdt:Math.max(0,slippage*qty),levelsUsed:used};
 }
 // Caller must supply settled notional and actual settlement rate, not ticker estimates.
 // Positive funding: longs pay, shorts receive. Negative funding is the reverse.
 function fundingCashDelta({side,positionValue,rate}){
  if(!sideOK(side)||!positive(positionValue)||!Number.isFinite(rate)||Math.abs(rate)>=1)throw Error('INVALID_FUNDING');
  const cashDelta=-side*positionValue*rate;
  if(!Number.isFinite(cashDelta))throw Error('INVALID_FUNDING');
  return cashDelta===0?0:cashDelta;
 }
 // Protection decisions deliberately do not depend on whether new entries are enabled.
 // Caller owns freshness, persistence, lease and actual fill application.
 function precheck(p,{quote,historyOk,lastBar,signalSide}){
  const price=executionPrice(p.side,quote,false);
  if(!positive(quote.ts)||!positive(p.entry)||!positive(p.qty)||!positive(p.margin)||!positive(p.stop))throw Error('INVALID_POSITION');
  const patch={};let persist=false,event=null;
  if(p.cfg.manualProtection){
   if(p.side*(price-p.stop)<=0)event='SL thủ công';
   else if(p.side*(price-p.cfg.manualProtection.target)>=0)event='TP thủ công';
   return {price,patch,persist,event,manual:true};
  }
  const roe=(price-p.entry)*p.qty*p.side/p.margin*100;
  const peakROE=Math.max(p.peakROE,roe);
  if(peakROE>p.peakROE){patch.peakROE=peakROE;persist=p.peakROE<p.cfg.peak&&peakROE>=p.cfg.peak}
  const reversed=p.reversed||(peakROE>=p.cfg.peak&&roe<0);
  if(reversed&&!p.reversed){patch.reversed=true;persist=true}
  if(p.side*(price-p.stop)<=0)event='Cắt lỗ / dừng động';
  else if(reversed&&roe>=p.cfg.recover)event='Chốt hồi phục ROE';
  else if(p.cfg.maxHold>0&&quote.ts-p.opened>=p.cfg.maxHold*60000)event='Hết thời hạn giữ';
  else if(historyOk&&lastBar>p.lastCheckedBar){patch.lastCheckedBar=lastBar;if(roe>=p.cfg.early&&signalSide!==p.side)event='Chốt sớm · động lượng suy yếu'}
  return {price,patch,persist,event,manual:false};
 }
 function takeProfit(p,price){
  if(p.stage<0||p.stage>=3||p.side*(price/p.entry-1)<p.cfg.tp*[1,1.5,2][p.stage])return null;
  const stage=p.stage+1;
  return {stage,qty:p.total*[.3,.3,.25][p.stage],event:'TP'+stage,stop:p.entry*(1+p.side*(stage>=2?p.cfg.tp:0)),best:price};
 }
 function trailing(p,price){
  if(p.stage<3)return null;
  const best=p.side===1?Math.max(p.best,price):Math.min(p.best,price),t=best*(1-p.side*p.cfg.sl),stop=p.side===1?Math.max(p.stop,t):Math.min(p.stop,t);
  return best!==p.best||stop!==p.stop?{best,stop}:null;
 }
 root.NexoPaperExecution={entryFill,exitFill,depthFill,fundingCashDelta,precheck,takeProfit,trailing};
})(typeof window==='undefined'?globalThis:window);
