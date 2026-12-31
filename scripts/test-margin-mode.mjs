import assert from 'node:assert/strict';
import '../public/margin-mode.js';
const {normalize,label,collateral,liquidation}=globalThis.NexoMarginMode;
const input={entry:100,qty:2,cash:100,margin:10,side:1};
assert.equal(normalize(undefined),'isolated');assert.equal(label('cross'),'Cross');
assert.equal(collateral({...input,mode:'isolated'}),10);
assert.equal(collateral({...input,mode:'cross'}),100);
assert.ok(liquidation({...input,mode:'cross'})<liquidation({...input,mode:'isolated'}));
assert.ok(liquidation({...input,side:-1,mode:'cross'})>liquidation({...input,side:-1,mode:'isolated'}));
for (const mode of ['isolated','cross']) for (const side of [1,-1]) {
 const x={...input,mode,side},price=liquidation(x);
 assert.ok(Math.abs(collateral(x)+side*(price-x.entry)*x.qty-price*x.qty*.005)<1e-8);
}
assert.equal(liquidation({...input,cash:300,mode:'cross'}),0);
assert.ok(Number.isNaN(liquidation({...input,qty:0})));
console.log('Isolated/Cross collateral and liquidation estimates PASS');
