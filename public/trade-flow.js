'use strict';
(()=>{
 function aggregate(rows,now=Date.now()){
  const unique=new Map();
  for(const x of Array.isArray(rows)?rows:[]){
   const price=Number(x.price),size=Number(x.size),ts=Number(x.ts);
   if(typeof x.execId!=='string'||!x.execId||!['buy','sell'].includes(x.side)||![price,size,ts].every(Number.isFinite)||price<=0||size<=0||ts>now+20000||now-ts>120000||!Number.isFinite(price*size))continue;
   unique.set(x.execId,{value:price*size,side:x.side,ts});
  }
  const trades=[...unique.values()].sort((a,b)=>b.ts-a.ts).slice(0,100);
  if(!trades.length)return null;
  let buy=0,sell=0;for(const t of trades){if(t.side==='buy')buy+=t.value;else sell+=t.value}
  if(!Number.isFinite(buy+sell)||buy+sell<=0)return null;
  return {buy,sell,count:trades.length,first:trades.at(-1).ts,last:trades[0].ts,buyPct:100*buy/(buy+sell)};
 }
 globalThis.NexoTradeFlow={aggregate};
 if(typeof document==='undefined')return;
 const $=id=>document.getElementById(id);let epoch=0,inFlight=false,timer,snapshot=null;
 const fmt=x=>x.toLocaleString('en-US',{notation:'compact',maximumFractionDigits:2});
 function blank(message){snapshot=null;$('flowBuy').textContent='Mua —';$('flowSell').textContent='Bán —';$('flowBuyBar').style.width=$('flowSellBar').style.width='0';$('flowStatus').textContent=message}
 function paint(x){snapshot=x;$('flowBuy').textContent='Mua '+fmt(x.buy)+' USDT · '+x.buyPct.toFixed(0)+'%';$('flowSell').textContent='Bán '+fmt(x.sell)+' USDT · '+(100-x.buyPct).toFixed(0)+'%';$('flowBuyBar').style.width=x.buyPct+'%';$('flowSellBar').style.width=(100-x.buyPct)+'%';$('flowStatus').textContent=x.count+' lượt khớp gần nhất · '+Math.max(1,Math.ceil((x.last-x.first)/1000))+' giây mẫu · Δ '+(x.buy-x.sell>=0?'+':'')+fmt(x.buy-x.sell)+' USDT'}
 async function poll(){
  if(document.hidden||inFlight)return;
  const symbol=$('fPair').value,token=epoch;inFlight=true;
  try{const u=new URL('https://api.bitget.com/api/v3/market/fills');u.searchParams.set('category','USDT-FUTURES');u.searchParams.set('symbol',symbol);u.searchParams.set('limit','100');const r=await fetch(u,{cache:'no-store',signal:AbortSignal.timeout(7000)}),j=await r.json();if(epoch!==token||symbol!==$('fPair').value)return;if(!r.ok||j.code!=='00000')throw Error();const x=aggregate(j.data);if(x)paint(x);else blank('Chưa có lượt khớp mới trong 120 giây.')}
  catch{if(token===epoch)blank('Không lấy được dữ liệu mua/bán · không ước đoán.')}
  finally{inFlight=false}
 }
 $('fPair').addEventListener('change',()=>{epoch++;blank('Đang tải lượt khớp cặp mới…');void poll()});
 // A Cloud snapshot can switch pairs without a user select event.
 let lastPair=$('fPair').value;
 timer=setInterval(()=>{if(lastPair!==$('fPair').value){lastPair=$('fPair').value;epoch++;blank('Đang tải lượt khớp cặp mới…')}if(snapshot&&Date.now()-snapshot.last>120000)blank('Dữ liệu mua/bán đã quá hạn.');void poll()},10000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll()});void poll();
})();
