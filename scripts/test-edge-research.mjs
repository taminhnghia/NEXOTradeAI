import assert from 'node:assert/strict';
import '../public/edge-research.js';
const {replay,metrics}=globalThis.NexoEdgeResearch;
const bars=[{o:100,h:101,l:99,c:100},{o:100,h:102,l:98,c:100},{o:100,h:103,l:99.9,c:102},{o:100,h:100.1,l:99.9,c:100}];
const out=replay(bars,()=>1,0,bars.length,{sl:.01,tp:.02,fee:.001,slip:0});
assert.equal(out.count,2);assert.equal(out.trades[0].entryIndex,1);assert.match(out.trades[0].reason,/SL trước/);assert.ok(out.trades[0].r< -1);assert.ok(out.trades[1].r<2&&out.trades[1].r>0);assert.equal(out.open,true);
assert.equal(metrics([]).expectancy,null);
assert.equal(metrics([{r:-1},{r:-1},{r:2}]).maxStreak,2);
console.log('Edge replay: next-candle entries, conservative ambiguous SL and transaction costs PASS');
