'use strict';
(function(root){
 const valid=n=>Number.isFinite(n)&&n>0;
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const pad=n=>String(n).padStart(2,'0');
 function percent(price,current){
  if(!valid(price)||!valid(current))return null;
  const n=(price/current-1)*100;return Number.isFinite(n)?n:null;
 }
 function percentLabel(n){
  if(!Number.isFinite(n))return '—';
  const rounded=Math.round(n*100)/100;
  return (rounded>0?'+':'')+rounded.toFixed(2)+'%';
 }
 function countdown(quoteTs,interval,now){
  if(!valid(quoteTs)||!valid(now)||![60000,300000,900000,3600000].includes(interval))return null;
  if(Math.abs(now-quoteTs)>20000)return null;
  const end=(Math.floor(quoteTs/interval)+1)*interval;
  const seconds=Math.ceil(clamp(end-now,0,interval)/1000),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);
  return hours?hours+':'+pad(minutes)+':'+pad(seconds%60):pad(minutes)+':'+pad(seconds%60);
 }
 function priceAt(y,top,bottom,lo,hi){
  if(![y,top,bottom,lo,hi].every(Number.isFinite)||bottom<=top||hi<=lo||y<top||y>bottom)return null;
  const v=hi-(y-top)/(bottom-top)*(hi-lo);return valid(v)?v:null;
 }
 // Live marker has priority; move the hover marker away rather than hide or cover the current price.
 // Keep anchor coordinates separate so a displaced marker can have a leader to the true level.
 function layout({top,bottom,live,hover,height=30,gap=2}){
  if(![top,bottom,height,gap].every(Number.isFinite)||bottom-top<height||height<=0||gap<0)return {live:null,hover:null};
  const low=top,high=bottom-height,box=y=>Number.isFinite(y)?{anchor:clamp(y,top,bottom),top:clamp(y-height/2,low,high),off:y<top?'above':y>bottom?'below':null}:null;
  const l=box(live),h=box(hover);
  if(!l||!h)return {live:l,hover:h};
  if(h.top+height+gap<=l.top||h.top>=l.top+height+gap)return {live:l,hover:h};
  const candidates=[l.top-height-gap,l.top+height+gap].filter(y=>y>=low&&y<=high);
  if(!candidates.length){
   // At compact heights near the diagram centre, allow both labels to move while preserving anchor leaders.
   if(bottom-top<2*height+gap)return {live:l,hover:null};
   const first=Math.max(low,Math.min(high-height-gap,(l.anchor+h.anchor)/2-height-gap/2));
   if(h.anchor<=l.anchor){h.top=first;l.top=first+height+gap}else{l.top=first;h.top=first+height+gap}
  }else h.top=candidates.sort((a,b)=>Math.abs(a-h.top)-Math.abs(b-h.top))[0];
  return {live:l,hover:h};
 }
 root.NexoPriceAxis={percent,percentLabel,countdown,priceAt,layout};
})(typeof window==='undefined'?globalThis:window);
