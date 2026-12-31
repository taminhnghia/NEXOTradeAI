import assert from 'node:assert/strict';import {previousDayReport} from '../lib/paper-report.js';
const now=Date.parse('2026-12-31T17:03:00Z'),start=Date.parse('2026-12-30T17:00:00Z'),end=Date.parse('2026-12-31T17:00:00Z');
const logs=[{ts:start-1,pl:5,fee:.1,event:'TP1'},{ts:start,pl:-.2,fee:.2,event:'Vào đợt 1'},{ts:end-1,pl:2,fee:.1,event:'TP1'},{ts:end,pl:3,fee:.2,event:'TP2'}];
const r=previousDayReport({now,coverageFrom:start,coverageThrough:end,logs});assert.equal(r.day,'2026-12-31');assert.equal(r.cashDelta,1.8);assert.ok(Math.abs(r.fees-.3)<1e-9);assert.equal(r.entries,1);assert.equal(r.exits,1);
assert.equal(previousDayReport({now,coverageFrom:start+1,coverageThrough:end,logs}),null);
assert.equal(previousDayReport({now,coverageFrom:start,coverageThrough:end-1,logs}),null);
assert.equal(previousDayReport({now,coverageFrom:start,coverageThrough:end,logs:[{...logs[1],fee:NaN}]}),null);
console.log('Daily ICT paper report: boundaries, fees, cash delta, verified-coverage gate PASS');
