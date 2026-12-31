import assert from 'node:assert/strict';import '../public/chart-layout.js';const {normalize,move}=globalThis.NexoLayoutState;
let a=normalize({order:['vol','price','vol','bad'],heights:{price:2,rsi:9999,vol:'oops'},layout:'grid',rail:'left',wide:true,window:999,collapsed:['rsi','bad','rsi']});assert.deepEqual(a.order,['vol','price','rsi','mfi','macd']);assert.equal(a.heights.price,140);assert.equal(a.heights.rsi,500);assert.equal(a.heights.vol,100);assert.equal(a.window,200);assert.deepEqual(a.collapsed,['rsi']);assert.equal(a.rail,'left');assert.equal(a.layout,'grid');assert.deepEqual(move(a.order,'price',0),['price','vol','rsi','mfi','macd']);assert.deepEqual(normalize(null).order,['price','rsi','mfi','macd','vol']);console.log('Chart layout: safe persisted settings, reordering and resize/zoom bounds PASS');
const {range}=globalThis.NexoLayoutState;
assert.deepEqual(range(500,65,100),{start:335,end:400,offset:100});
assert.deepEqual(range(500,65,999),{start:0,end:65,offset:435});
assert.deepEqual(range(20,65,10),{start:0,end:20,offset:0});
assert.deepEqual(range(500,65,-5),{start:440,end:500,offset:-5});
assert.deepEqual(range(500,65,-999),{start:487,end:500,offset:-52});
assert.deepEqual(range(20,65,-10),{start:10,end:20,offset:-10});
assert.deepEqual(range(0,65,-10),{start:0,end:0,offset:0});
for(const shift of [-52,-30,-5,0,100]){const r=range(500,65,shift);assert.equal(r.end-r.start+Math.max(0,-r.offset),65);assert.ok(r.end<=500&&r.end>r.start);}
console.log('Synchronized pan bounds PASS');

const {fitHeight}=globalThis.NexoLayoutState;
assert.equal(fitHeight(300,900,150,90,50),598);
assert.equal(fitHeight(300,600,200,250,50),300);
assert.equal(fitHeight(400,1080,180,100,40),748);
assert.equal(fitHeight(300,NaN,150,90,50),300);
console.log("Auto-fit height PASS");
const {screenHeights}=globalThis.NexoLayoutState;
assert.equal(normalize({}).fit,true);
assert.equal(normalize({fit:false}).fit,false);
for(const available of [480,600,740,900]){
  const rows=[{open:true,chrome:48},{open:true,chrome:48}], h=screenHeights(available,44,rows);
  assert.ok(h.price>=140&&h.indicator>=48&&h.indicator<=100);
  assert.ok(h.price+2*h.indicator+44+96+8<=available);
}
const compact=screenHeights(600,44,[{open:false,chrome:26},{open:false,chrome:26}]);
assert.deepEqual(compact,{price:496,indicator:0});
assert.equal(screenHeights(600,44,[]).price,556);
console.log('Desktop auto-fit allocation, collapsed rows and preference migration PASS');
