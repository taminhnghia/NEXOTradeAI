'use strict';
(()=>{
 function parseDepth(raw,now=Date.now()){
  const ts=Number(raw?.ts);
  if(!Number.isFinite(ts)||Math.abs(now-ts)>20000||!Array.isArray(raw?.a)||!Array.isArray(raw?.b))return null;
  const normalize=(rows,side)=>rows.map(x=>({price:Number(x[0]),size:Number(x[1]),side})).filter(x=>Number.isFinite(x.price)&&Number.isFinite(x.size)&&x.price>0&&x.size>0&&Number.isFinite(x.price*x.size)).sort((x,y)=>side==='bid'?y.price-x.price:x.price-y.price).slice(0,20);
  const bids=normalize(raw.b,'bid'),asks=normalize(raw.a,'ask');
  if(!bids.length||!asks.length||bids[0].price>=asks[0].price)return null;
  const sum=arr=>arr.reduce((s,x)=>s+x.price*x.size,0),buy=sum(bids),sell=sum(asks),sizes=[...bids,...asks].map(x=>x.price*x.size).sort((a,b)=>a-b),median=sizes[Math.floor(sizes.length/2)];
  if(!Number.isFinite(buy+sell)||buy+sell<=0)return null;
  const large=[...bids,...asks].filter(x=>x.price*x.size>=3*median).sort((a,b)=>b.price*b.size-a.price*a.size).slice(0,3);
  return {bids,asks,buy,sell,buyPct:buy/(buy+sell)*100,large,ts};
 }
 globalThis.NexoOrderBook={parseDepth};
 if(typeof document==='undefined')return;
 const $=id=>document.getElementById(id),toggle=$('bookToggle'),panel=$('bookOverlay');
 let epoch=0,pending=false,lastPair=$('fPair').value,visible=matchMedia('(min-width:1100px)').matches;
 const fmt=x=>x.toLocaleString('en-US',{maximumFractionDigits:2,notation:'compact'}),price=x=>x.toLocaleString('en-US',{maximumFractionDigits:6});
 function setVisible(){panel.hidden=!visible;toggle.setAttribute('aria-expanded',String(visible))}
 toggle.onclick=()=>{visible=!visible;setVisible();if(visible)void poll()};setVisible();
 function clear(message){$('bookRatio').textContent='Chờ mua/bán —';$('bookRows').replaceChildren();$('bookLarge').textContent=message}
 function paint(book){
  $('bookRatio').textContent='Chờ mua '+book.buyPct.toFixed(0)+'% / bán '+(100-book.buyPct).toFixed(0)+'%';
  $('bookRows').replaceChildren();const levels=[...book.asks.slice(0,4).reverse(),...book.bids.slice(0,4)];
  const max=Math.max(...levels.map(x=>x.price*x.size));
  for(const x of levels){const row=document.createElement('div'),bar=document.createElement('i'),p=document.createElement('span'),q=document.createElement('span');row.className='book-row '+(x.side==='bid'?'bid':'ask');bar.style.width=(x.price*x.size/max*100)+'%';p.textContent=price(x.price);q.textContent=fmt(x.size);row.append(bar,p,q);$('bookRows').append(row)}
  $('bookLarge').textContent=book.large.length?'Vùng chờ lớn ≥3× trung vị: '+book.large.map(x=>price(x.price)).join(' · '):'Không có mức ≥3× trung vị';
 }
 async function poll(){
  if(document.hidden||pending)return;pending=true;let token=epoch,symbol=$('fPair').value;
  try{const u=new URL('https://api.bitget.com/api/v3/market/orderbook');for(const [key,val] of Object.entries({category:'USDT-FUTURES',symbol,limit:'20'}))u.searchParams.set(key,val);const r=await fetch(u,{cache:'no-store',signal:AbortSignal.timeout(6000)}),j=await r.json();if(token!==epoch||symbol!==$('fPair').value)return;const x=r.ok&&j.code==='00000'?parseDepth(j.data):null;if(x)paint(x);else clear('Sổ giá không hợp lệ hoặc quá hạn.')}
  catch{if(token===epoch)clear('Không lấy được sổ giá thật.')}
  finally{pending=false}
 }
 setInterval(()=>{if(lastPair!==$('fPair').value){lastPair=$('fPair').value;epoch++;clear('Đang tải cặp mới…')}void poll()},5000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll()});void poll()
})();
