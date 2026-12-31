import assert from 'node:assert/strict';
import '../public/market-analysis.js';
const m=globalThis.NexoMarketAnalysis,step=300000,day=86400000;
const b=Array.from({length:576},(_,i)=>({t:i*step,o:100+i*.1,h:101+i*.1,l:99+i*.1,c:100.5+i*.1,v:10}));
assert.equal(m.compute(b.slice(0,200),step),null);
let a=m.compute(b,step);assert.equal(a.pdh,101+287*.1);assert.equal(a.pdl,99);assert(a.adx>90);assert(a.atr>0);assert(a.diPlus>a.diMinus);assert(a.vwap>0);assert(a.linreg>0);assert(a.wr<=0&&a.wr>=-100);assert(a.fib382>a.fib618);assert.equal(m.compute(b.slice(10),step).pdh,null);
assert.equal(m.compute(b.slice(300),step).vwap,null);
assert.equal(m.compute(b.map(x=>({...x,v:null})),step).vwap,null);
console.log('Market analysis: confirmed closed candles, daily coverage, volume availability, trend and volatility calculations PASS');
