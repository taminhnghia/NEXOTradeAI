'use strict';
(function(root){
 const metrics=trades=>{let equity=0,peak=0,drawdown=0,lossStreak=0,maxStreak=0,grossWin=0,grossLoss=0,wins=0;for(const t of trades){equity+=t.r;peak=Math.max(peak,equity);drawdown=Math.max(drawdown,peak-equity);if(t.r>0){wins++;grossWin+=t.r;lossStreak=0}else if(t.r<0){grossLoss-=t.r;maxStreak=Math.max(maxStreak,++lossStreak)}else lossStreak=0}return {count:trades.length,wins,winRate:trades.length?wins/trades.length:null,net:equity,expectancy:trades.length?equity/trades.length:null,pf:grossLoss?grossWin/grossLoss:null,drawdown,maxStreak}}
 function replay(bars,signal,from,to,{sl=.004,tp=.005,fee=.0006,slip=.0002}={}){
  const trades=[];let p=null;
  for(let i=from;i<to;i++){
   let b=bars[i];
   if(!p&&i>from){const side=signal(i-1);if(side===1||side===-1){let entry=b.o*(1+side*slip);p={side,entry,stop:entry*(1-side*sl),target:entry*(1+side*tp),i}}}
   if(!p)continue;
   let {side,entry,stop,target}=p,stopHit=side===1?b.l<=stop:b.h>=stop,targetHit=side===1?b.h>=target:b.l<=target,raw=null,reason='';
   if(side*(b.o-stop)<=0){raw=b.o;reason='gap SL'}
   else if(side*(b.o-target)>=0){raw=target;reason='TP gap'}
   else if(stopHit){raw=stop;reason=targetHit?'SL trước (mơ hồ)':'SL'}
   else if(targetHit){raw=target;reason='TP'}
   if(raw!==null){let exit=raw*(1-side*slip),r=(side*(exit-entry)-(entry+exit)*fee)/(entry*sl);trades.push({entryIndex:p.i,exitIndex:i,r,reason});p=null}
  }
  return {...metrics(trades),trades,open:!!p}
 }
 function compare(bars,options){
  if(bars.length<400)return null;
  const data=root.NexoIndicators.compute(bars),cut=Math.floor(bars.length*.6),baseline=i=>root.NexoProtection.signal(bars.slice(0,i+1),data).side;
  const candidate=i=>{let side=baseline(i);if(!side)return 0;let swing=root.NexoFibonacci.swing(bars.slice(Math.max(0,i-79),i+1)),b=bars[i];return swing?.direction===side&&swing.retrace>=.382&&swing.retrace<=.786&&side*(b.c-b.o)>0?side:0};
  return {cut,total:bars.length,rows:[{name:'EMA/ST/RSI/MACD',sample:'Đầu 60%',...replay(bars,baseline,201,cut,options)},{name:'Thêm Fibonacci pullback',sample:'Đầu 60%',...replay(bars,candidate,201,cut,options)},{name:'EMA/ST/RSI/MACD',sample:'Sau 40% (ngoài mẫu)',...replay(bars,baseline,cut,bars.length,options)},{name:'Thêm Fibonacci pullback',sample:'Sau 40% (ngoài mẫu)',...replay(bars,candidate,cut,bars.length,options)}]};
 }
 root.NexoEdgeResearch={metrics,replay,compare};
})(typeof window==='undefined'?globalThis:window);
