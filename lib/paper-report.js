// Paper journal report only. A durable adapter must establish complete coverage before reporting.
// ICT has a fixed UTC+7 offset; this reports realized wallet changes, not mark-to-market returns.
const DAY=86400000,ICT=7*3600000;
export function previousDayReport({now,coverageFrom,coverageThrough,logs}){
 if(!Number.isSafeInteger(now)||now<=0||!Number.isSafeInteger(coverageFrom)||coverageFrom<=0||!Number.isSafeInteger(coverageThrough)||coverageThrough>now||!Array.isArray(logs))return null;
 const end=Math.floor((now+ICT)/DAY)*DAY-ICT,start=end-DAY;
 if(coverageFrom>start||coverageThrough<end||coverageThrough<coverageFrom)return null;
 let cashDelta=0,fees=0,entries=0,exits=0;
 for(const e of logs){
  if(!e||!Number.isSafeInteger(e.ts)||!Number.isFinite(e.pl)||!Number.isFinite(e.fee)||e.fee<0||typeof e.event!=='string')return null;
  if(e.ts<start||e.ts>=end)continue;
  cashDelta+=e.pl;fees+=e.fee;if(e.event.startsWith('Vào đợt'))entries++;else exits++;
 }
 if(![cashDelta,fees].every(Number.isFinite))return null;
 const day=new Date(start+ICT).toISOString().slice(0,10);
 return {key:'daily:'+day,kind:'daily',day,start,end,cashDelta,fees,entries,exits,scope:'paper_realized_cash_excludes_unsettled_funding'};
}
