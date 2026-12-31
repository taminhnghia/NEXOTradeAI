'use strict';
(()=>{
 function summarize(snapshot){
  if(!snapshot||!(snapshot.base>0)||!Array.isArray(snapshot.logs))return null;
  const logs=snapshot.logs.filter(x=>x.session===snapshot.session&&Number.isFinite(x.ts)&&Number.isFinite(x.pl)&&Number.isFinite(x.fee)&&x.fee>=0).sort((a,b)=>a.ts-b.ts);
  let cash=snapshot.base,peak=cash,drawdown=0,fees=0;const days=new Set();
  const date=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Ho_Chi_Minh'});
  for(const e of logs){cash+=e.pl;peak=Math.max(peak,cash);drawdown=Math.max(drawdown,peak>0?(peak-cash)/peak*100:0);fees+=e.fee;days.add(date.format(e.ts))}
  const expected=Number(snapshot.cash),complete=Number.isFinite(expected)&&Math.abs(expected-cash)<.01&&snapshot.logs.length<5000;
  return {net:expected-snapshot.base,netPct:100*(expected-snapshot.base)/snapshot.base,fees,realizedDrawdown:complete?drawdown:null,days:days.size,closed:snapshot.closed,count:logs.length,complete};
 }
 globalThis.NexoPaperReview={summarize};
 if(typeof document==='undefined')return;
 const box=document.getElementById('paperReview');let last='';
 function render(){if(document.body.dataset.cloudPrivate==='locked')return;const x=summarize(window.NexoPaper?.snapshot());if(!x)return;const key=JSON.stringify(x);if(key===last)return;last=key;box.replaceChildren();
  for(const [label,val] of [['P/L ròng đã thực hiện',x.net.toFixed(2)+' USDT'],['Phí ghi nhận',x.fees.toFixed(2)+' USDT'],['Drawdown đã thực hiện',x.realizedDrawdown===null?'Chưa đủ nhật ký':x.realizedDrawdown.toFixed(2)+'%'],['Vị thế đã đóng',String(x.closed)],['Ngày có sự kiện',x.days+' / 30–60'],['Số sự kiện phiên',String(x.count)]]){let d=document.createElement('div'),cap=document.createElement('span'),b=document.createElement('strong');cap.textContent=label;b.textContent=val;d.append(cap,b);box.append(d)}
  let p=document.createElement('p');p.textContent='Chỉ số drawdown trên số dư đã thực hiện, không phải drawdown vốn mark-to-market. Chưa tính funding, trượt giá hoặc kiểm định độc lập. Không dùng để kết luận hiệu suất thật.';box.append(p)}
 setInterval(render,2000);render()
})();
