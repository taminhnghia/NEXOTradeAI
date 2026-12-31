import assert from 'node:assert/strict';
import '../public/price-axis.js';
const A=globalThis.NexoPriceAxis;
assert.equal(A.percentLabel(A.percent(1060.05,1049.16)),'+1.04%');
assert.equal(A.percentLabel(A.percent(99,100)),'-1.00%');
assert.equal(A.percentLabel(A.percent(100,100)),'0.00%');
assert.equal(A.percentLabel(A.percent(100,null)),'—');
assert.equal(A.priceAt(50,0,100,100,200),150);
assert.equal(A.priceAt(null,0,100,100,200),null);
assert.equal(A.priceAt(101,0,100,100,200),null);
const t=1800000000000;
assert.equal(A.countdown(t+63000,300000,t+63000),'03:57');
assert.equal(A.countdown(t+64000,300000,t+64000),'03:56');
assert.equal(A.countdown(t+299999,300000,t+300000),'00:00');
assert.equal(A.countdown(t+300000,300000,t+300000),'05:00');
assert.equal(A.countdown(t,3600000,t),'1:00:00');
assert.equal(A.countdown(t,60000,t+21000),null);
assert.equal(A.countdown(t,1234,t),null);
const cases=[[0,120,59,60],[9,90,48,49],[9,75,42,42],[9,130,-400,450],[9,130,50,null],[9,130,null,50]];
for(const [top,bottom,live,hover] of cases){
 const x=A.layout({top,bottom,live,hover});
 for(const m of [x.live,x.hover].filter(Boolean)){assert(m.top>=top);assert(m.top+30<=bottom);assert(m.anchor>=top&&m.anchor<=bottom)}
 if(x.live&&x.hover)assert(x.live.top+32<=x.hover.top||x.hover.top+32<=x.live.top,'markers collide');
}
assert.equal(A.layout({top:9,bottom:90,live:-5,hover:null}).live.off,'above');
assert.equal(A.layout({top:9,bottom:90,live:200,hover:null}).live.off,'below');
assert.equal(A.layout({top:9,bottom:50,live:20,hover:21}).hover,null);
console.log('Price axis: signed hover percent, time-frame rollover, stale guard, offscreen and collision handling PASS');
