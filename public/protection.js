'use strict';
(function(root){
function signal(bars,d){if(bars.length<201)return {side:0,reason:'Chưa đủ 201 nến cho EMA200'};let i=bars.length-1,c=bars[i].c,e5=d.ema5[i],e20=d.ema20[i],e89=d.ema89[i],e200=d.ema200[i],r=d.rsi12[i],h=d.hist[i],st=d.st.dir[i];if(![c,e5,e20,e89,e200,r,h].every(Number.isFinite))return {side:0,reason:'Chỉ báo chưa đủ dữ liệu'};let up=e5>e20&&e20>e89&&e89>e200&&c>e20&&st===1&&h>0&&r>=52&&r<=68;let down=e5<e20&&e20<e89&&e89<e200&&c<e20&&st===-1&&h<0&&r>=32&&r<=48;const checks=(long)=>[
 [long?e5>e20&&e20>e89&&e89>e200:e5<e20&&e20<e89&&e89<e200,'thứ tự EMA'],
 [long?c>e20:c<e20,'giá/EMA20'],
 [long?st===1:st===-1,'Supertrend'],
 [long?h>0:h<0,'MACD'],
 [long?r>=52&&r<=68:r>=32&&r<=48,'RSI12 '+r.toFixed(1)]
 ];const missing=checks=>checks.filter(x=>!x[0]).map(x=>x[1]);
 return {side:up?1:down?-1:0,reason:up||down?'Đồng thuận EMA, Supertrend, RSI12 và MACD':'LONG thiếu: '+missing(checks(true)).join(', ')+' · SHORT thiếu: '+missing(checks(false)).join(', ')};}
function stats(logs,session,source){let groups=new Map();for(let x of logs){if(x.session!==session||x.source!==source||!Number.isFinite(x.qty)||!Number.isFinite(x.pl))continue;let g=groups.get(x.cycle)||{in:0,out:0,net:0,ts:0};if(x.event.startsWith('Vào đợt'))g.in+=x.qty;else g.out+=x.qty;g.net+=x.pl;g.ts=Math.max(g.ts,x.ts);groups.set(x.cycle,g)}let closed=[...groups.values()].filter(g=>g.in>0&&Math.abs(g.in-g.out)<=Math.max(1e-9,g.in*1e-8)).sort((a,b)=>b.ts-a.ts);let streak=0;for(let g of closed){if(g.net<0)streak++;else break}return {closed:closed.length,wins:closed.filter(g=>g.net>0).length,losses:closed.filter(g=>g.net<0).length,net:closed.reduce((s,g)=>s+g.net,0),streak};}
function size({base,cash,margin,lev,sl,fee,risk,bid,ask}){if(![base,cash,margin,lev,sl,fee,risk,bid,ask].every(Number.isFinite)||base<=0||cash<=0||margin<=0||lev<=0||sl<=0||fee<0||risk<=0||bid<=0||ask<bid)return {margin:0,reason:'Báo giá hoặc cấu hình không hợp lệ'};let spread=(ask-bid)/bid,remaining=Math.max(0,cash-base*(1-risk/100)),budget=Math.min(base*.005,remaining),cost=sl+2*fee+spread;if(spread>sl*.25)return {margin:0,reason:'Chênh lệch giá quá lớn so với SL'};let allowed=Math.min(margin,budget/(lev*cost),cash/(1+lev*fee));return {margin:allowed>=1?allowed:0,reason:allowed>=1?'Giới hạn rủi ro ảo mỗi lệnh: tối đa 0,5% vốn':'Ngân sách rủi ro còn lại không đủ'};}
root.NexoProtection={signal,stats,size};
})(typeof window==='undefined'?globalThis:window);
