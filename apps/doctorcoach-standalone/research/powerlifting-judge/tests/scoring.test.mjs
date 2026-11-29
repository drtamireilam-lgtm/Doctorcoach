import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreCues} from '../src/scoring.mjs';
const label={command:'Press',min:2,max:3,rep:1,status:'expected'};
const cue=(t,command='Press',rep=1)=>({kind:'command',command,rep,t});
test('inclusive window and duplicate classification',()=>{const r=scoreCues([cue(2),cue(2.5)],[label]);assert.deepEqual(r.counts,{'in-window':1,duplicate:1});assert.equal(r.passed,false);});
test('early, late, missed and false cue are distinct',()=>{assert.equal(scoreCues([cue(1)],[label]).rows[0].outcome,'early');assert.equal(scoreCues([cue(4)],[label]).rows[0].outcome,'late');assert.equal(scoreCues([],[label]).rows[0].outcome,'missed');assert.equal(scoreCues([cue(2)],[{...label,status:'abstain'}]).rows[0].outcome,'false-cue');});
test('abstention is not a success on unknown label',()=>{assert.equal(scoreCues([],[{...label,status:'unresolved'}]).rows[0].outcome,'unresolved');assert.equal(scoreCues([],[{...label,status:'abstain'}]).rows[0].outcome,'justified-abstention');});
