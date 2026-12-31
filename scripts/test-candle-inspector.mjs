import assert from 'node:assert/strict';
import '../public/candle-inspector.js';
const {indexAt,metrics,numberOrNull}=globalThis.NexoCandleInspector;
assert.equal(indexAt(0,100,20,30,10),20);
assert.equal(indexAt(99.9,100,20,30,10),29);
assert.equal(indexAt(100,100,20,30,10),null);
assert.equal(indexAt(-1,100,20,30,10),null);
assert.equal(indexAt(80,100,20,28,10),null); // blank future space
assert.equal(indexAt(40,100,20,28,10),24);
assert.deepEqual(metrics({o:100,h:104,l:98,c:102,v:22,turnover:2244}),{change:2,percent:2,rangePercent:6,volume:22,turnover:2244});
assert.deepEqual(metrics({o:100,h:100,l:98,c:98,v:null,turnover:null}),{change:-2,percent:-2,rangePercent:2,volume:null,turnover:null});
assert.equal(metrics({o:0,h:3,l:0,c:2}),null);
assert.equal(numberOrNull(''),null);assert.equal(numberOrNull('0'),0);assert.equal(numberOrNull(undefined),null);assert.equal(numberOrNull(-1),null);
console.log('Candle inspector: exact visible time index, future blank guards, OHLC metrics and missing volume PASS');
