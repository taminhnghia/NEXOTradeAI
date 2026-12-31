import assert from 'node:assert/strict';
import '../public/paper-execution.js';
const E=globalThis.NexoPaperExecution;
const eq=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const quote={b:100,a:101,ts:1000000};
const long=E.entryFill(1,quote,101,.001),short=E.entryFill(-1,quote,100,.001);
eq(long.price,101);eq(long.qty,1);eq(long.fee,.101);eq(short.price,100);eq(short.qty,1);
const p={side:1,entry:100,qty:1,total:1,margin:10,stop:99,stage:0,best:100,opened:1000,peakROE:0,reversed:false,lastCheckedBar:0,cfg:{fee:.001,tp:.01,sl:.01,early:12,peak:15,recover:5,maxHold:0}};
const frozen=JSON.stringify(p);
let exit=E.exitFill(p,.3,{b:102,a:103});eq(exit.qty,.3);eq(exit.gross,.6);eq(exit.fee,.0306);eq(exit.net,.5694);
exit=E.exitFill({...p,side:-1},2,{b:97,a:98});eq(exit.qty,1);eq(exit.net,1.902);
assert.throws(()=>E.entryFill(1,{b:101,a:100},100,.001),/INVALID_BOOK/);
assert.throws(()=>E.exitFill(p,0,quote),/INVALID_EXIT/);
const book={ts:1000,asks:[[100,1],[101,2]],bids:[[99,1],[98,2]]};
let d=E.depthFill({side:1,qty:2,book,now:2000,feeRate:.001});eq(d.price,100.5);eq(d.slippageUsdt,1);eq(d.fee,.201);assert.equal(d.levelsUsed,2);
d=E.depthFill({side:-1,qty:2,book,now:2000,feeRate:.001});eq(d.price,98.5);eq(d.slippageUsdt,1);
assert.throws(()=>E.depthFill({side:1,qty:4,book,now:2000,feeRate:.001}),/INSUFFICIENT_DEPTH/);
assert.throws(()=>E.depthFill({side:1,qty:1,book,now:3001,feeRate:.001}),/STALE_DEPTH/);
assert.throws(()=>E.depthFill({side:1,qty:1,book:{...book,asks:[[101,1],[100,1]]},now:2000,feeRate:.001}),/INVALID_DEPTH/);
for(const side of [1,-1])for(const rate of [.0001,-.0001])eq(E.fundingCashDelta({side,positionValue:10000,rate}),-side*10000*rate);
assert.throws(()=>E.fundingCashDelta({side:1,positionValue:10000,rate:NaN}),/INVALID_FUNDING/);
const decide=(pos,b,a=b+.01,extra={})=>E.precheck(pos,{quote:{b,a,ts:1000000},historyOk:false,lastBar:0,signalSide:0,...extra});
assert.equal(decide(p,98.9).event,'Cắt lỗ / dừng động');
assert.equal(decide({...p,side:-1,stop:101},101,101.1).event,'Cắt lỗ / dừng động');
assert.equal(decide({...p,cfg:{...p.cfg,manualProtection:{target:101}}},101.1).event,'TP thủ công');
assert.equal(decide({...p,cfg:{...p.cfg,maxHold:1}},100).event,'Hết thời hạn giữ');
assert.equal(decide({...p,peakROE:20,reversed:true},100.6).event,'Chốt hồi phục ROE');
assert.equal(decide({...p,peakROE:20},99.5).patch.reversed,true);
assert.equal(decide(p,101.3,101.31,{historyOk:true,lastBar:1,signalSide:-1}).event,'Chốt sớm · động lượng suy yếu');
assert.equal(decide(p,101.3,101.31,{historyOk:false,lastBar:1,signalSide:-1}).event,null);
for(const side of [1,-1]){
 let pos={...p,side,stop:100-side,best:100};let price=100+side*3;
 for(const [i,qty] of [.3,.3,.25].entries()){const tp=E.takeProfit(pos,price);assert.equal(tp.stage,i+1);eq(tp.qty,qty);pos={...pos,stage:tp.stage,qty:pos.qty-tp.qty,stop:tp.stop,best:tp.best}}
 eq(pos.qty,.15);assert.equal(E.takeProfit(pos,price),null);
 const next=E.trailing(pos,100+side*5);assert.ok(side*(next.stop-pos.stop)>=0);
 assert.equal(E.trailing({...pos,...next},100+side*4),null);
}
assert.equal(JSON.stringify(p),frozen,'decision code must not mutate input');
console.log('Shared paper fills, partial exits, depth/slippage, funding sign, protection priority and trailing PASS');
