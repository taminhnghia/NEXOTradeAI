import assert from 'node:assert/strict';import '../public/chart-layout.js';const {normalize,move}=globalThis.NexoLayoutState;
let a=normalize({order:['vol','price','vol','bad'],heights:{price:2,rsi:9999,vol:'oops'},layout:'grid',rail:'left',wide:true,window:999,collapsed:['rsi','bad','rsi']});assert.deepEqual(a.order,['vol','price','rsi','mfi','macd']);assert.equal(a.heights.price,140);assert.equal(a.heights.rsi,500);assert.equal(a.heights.vol,100);assert.equal(a.window,200);assert.deepEqual(a.collapsed,['rsi']);assert.equal(a.rail,'left');assert.equal(a.layout,'grid');assert.deepEqual(move(a.order,'price',0),['price','vol','rsi','mfi','macd']);assert.deepEqual(normalize(null).order,['price','rsi','mfi','macd','vol']);console.log('Chart layout: safe persisted settings, reordering and resize/zoom bounds PASS');
const {range}=globalThis.NexoLayoutState;
assert.deepEqual(range(500,65,100),{start:335,end:400,offset:100});
assert.deepEqual(range(500,65,999),{start:0,end:65,offset:435});
assert.deepEqual(range(20,65,10),{start:0,end:20,offset:0});
assert.deepEqual(range(500,65,-5),{start:435,end:500,offset:0});
console.log('Synchronized pan bounds PASS');
