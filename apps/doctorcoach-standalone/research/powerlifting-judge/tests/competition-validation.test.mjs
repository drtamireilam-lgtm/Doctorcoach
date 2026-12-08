import test from 'node:test';import assert from 'node:assert/strict';
import {compareReference} from '../scripts/competition-validation.mjs';
test('audit excludes unverified references and reports abstentions separately',()=>{
 const mk=(ref,downward,available=true)=>({sha256:'a'.repeat(64),reference:ref,motion:{available,downward}});
 const valid=descent=>({sha256:'a'.repeat(64),independent:true,descent});
 const r=compareReference([mk(valid('present'),'candidate'),mk(valid('present'),'none-resolved'),mk(valid('absent'),'candidate'),mk(valid('absent'),'none-resolved'),mk(valid('absent'),'unknown',false),mk(valid('uncertain'),'candidate'),mk({sha256:'wrong',independent:true,descent:'present'},'candidate'),mk(null,'candidate')]);
 assert.deepEqual(r,{referenceTotal:6,referenceUncertain:1,matched:1,missed:1,falsePositive:1,trueNegative:1,abstained:1,unlabeled:2,evaluable:4,agreement:.5});
 assert.equal(compareReference([mk(null,'candidate')]).agreement,null);
});
