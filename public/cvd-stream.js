'use strict';
(()=>{
 // USDT notional from actual public taker trades. Each segment begins at zero.
 // No claim of complete exchange history: a connection break starts a new segment.
 function createSegment(maxTrades=50000){
  const seen=new Map();let buy=0,sell=0,first=0,last=0,invalid=false;
  function ingest(rows,now=Date.now()){
   if(invalid||!Array.isArray(rows)||!rows.length)return false;
   const fresh=new Map();
   for(const row of rows){
    const id=row?.tradeId,price=Number(row?.price),size=Number(row?.size),ts=Number(row?.ts),side=row?.side,value=price*size;
    if(typeof id!=='string'||!id||!['buy','sell'].includes(side)||![price,size,ts,value].every(Number.isFinite)||price<=0||size<=0||ts>now+20000||now-ts>120000){invalid=true;return false}
    const old=seen.get(id)||fresh.get(id);
    if(old){if(old.price!==price||old.size!==size||old.ts!==ts||old.side!==side){invalid=true;return false}continue}
    fresh.set(id,{price,size,ts,side,value});
   }
   if(seen.size+fresh.size>maxTrades){invalid=true;return false}
   let nextBuy=buy,nextSell=sell;
   for(const t of fresh.values()){if(t.side==='buy')nextBuy+=t.value;else nextSell+=t.value}
   if(!Number.isFinite(nextBuy+nextSell)){invalid=true;return false}
   buy=nextBuy;sell=nextSell;
   for(const [id,t] of fresh){seen.set(id,t);first=first?Math.min(first,t.ts):t.ts;last=Math.max(last,t.ts)}
   return true;
  }
  function snapshot(now=Date.now()){
   if(invalid||!seen.size||now-last>120000)return null;
   return {buy,sell,cvd:buy-sell,count:seen.size,first,last};
  }
  return {ingest,snapshot};
 }
 globalThis.NexoCvd={createSegment};
 if(typeof document==='undefined'||typeof WebSocket==='undefined')return;
 const element=document.getElementById('flowCvd'),pair=document.getElementById('fPair');
 if(!element||!pair)return;
 let socket=null,activePair='',segment=null,connected=false,opened=0,ackAt=0,pingAt=0,lastPing=0,retryAt=0,delay=2000,reason='Đang kết nối luồng khớp…';
 const fmt=x=>x.toLocaleString('en-US',{notation:'compact',maximumFractionDigits:2});
 const clock=t=>new Date(t).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour12:false});
 function display(){
  const x=connected&&segment?.snapshot();
  if(!x){element.textContent='CVD — · '+reason;element.className='foot flow-cvd';return}
  element.textContent='CVD '+(x.cvd>=0?'+':'')+fmt(x.cvd)+' USDT · từ '+clock(x.first)+' · '+x.count.toLocaleString('en-US')+' lượt';
  element.className='foot flow-cvd '+(x.cvd>=0?'good':'bad');
 }
 function reset(message,backoff=true){
  const old=socket;socket=null;connected=false;segment=null;reason=message;opened=ackAt=pingAt=lastPing=0;
  if(old)try{old.close()}catch{}
  retryAt=Date.now()+(backoff?delay:0);
  if(backoff)delay=Math.min(30000,delay*2);else delay=2000;
  display();
 }
 function start(){
  if(socket||document.hidden||Date.now()<retryAt)return;
  const symbol=pair.value;if(!/^[A-Z0-9]{3,30}USDT$/.test(symbol)){reason='Cặp không hợp lệ';display();return}
  activePair=symbol;reason='Đang kết nối luồng khớp…';opened=Date.now();segment=createSegment();display();
  let ws;try{ws=new WebSocket('wss://ws.bitget.com/v2/ws/public')}catch{reset('Không mở được WebSocket');return}
  socket=ws;
  ws.onopen=()=>{if(socket!==ws)return;try{ws.send(JSON.stringify({op:'subscribe',args:[{instType:'USDT-FUTURES',channel:'trade',instId:symbol}]}))}catch{reset('Không đăng ký được luồng khớp')}};
  ws.onmessage=e=>{
   if(socket!==ws||symbol!==pair.value)return;
   if(e.data==='pong'){pingAt=0;return}
   let message;try{message=JSON.parse(e.data)}catch{reset('Thông điệp không hợp lệ · làm mới đoạn CVD');return}
   if(message.event==='error'){reset('Bitget từ chối đăng ký');return}
   if(message.arg?.instType!=='USDT-FUTURES'||message.arg?.channel!=='trade'||message.arg?.instId!==symbol)return;
   if(message.event==='subscribe'){connected=true;ackAt=Date.now();delay=2000;reason='Đợi lượt khớp trực tiếp';return}
   // Previous snapshots are deliberately not included in a live segment.
   if(!connected||message.action!=='update')return;
   if(!segment.ingest(message.data)){reset('Dữ liệu bất thường hoặc vượt giới hạn đoạn · đặt lại');return}
  };
  ws.onerror=()=>{if(socket===ws)reset('Lỗi WebSocket · CVD không nối qua khoảng trống')};
  ws.onclose=()=>{if(socket===ws)reset('Mất kết nối · CVD sẽ bắt đầu lại')};
 }
 function tick(){
  if(document.hidden){if(socket)reset('Tạm dừng khi ứng dụng ở nền',false);return}
  if(activePair&&activePair!==pair.value){reset('Đổi cặp · bắt đầu đoạn mới',false);activePair=''}
  const now=Date.now();
  if(socket){
   if(!connected&&now-opened>15000){reset('Hết thời gian đăng ký · kết nối lại');return}
   if(pingAt&&now-pingAt>12000){reset('Mất heartbeat · bắt đầu lại CVD');return}
   if(socket.readyState===1&&now-lastPing>=25000&&!pingAt){try{socket.send('ping');lastPing=pingAt=now}catch{reset('Lỗi heartbeat');return}}
   if(connected&&!segment.snapshot(now)&&now-ackAt>120000){reset('Không có lượt khớp mới trong 120 giây');return}
  }else start();
  display();
 }
 pair.addEventListener('change',()=>{if(activePair!==pair.value){reset('Đổi cặp · bắt đầu đoạn mới',false);activePair='';start()}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset('Tạm dừng khi ứng dụng ở nền',false);else tick()});
 window.addEventListener('pagehide',()=>reset('Phiên trình duyệt đã đóng',false));
 setInterval(tick,1000);tick();
})();
