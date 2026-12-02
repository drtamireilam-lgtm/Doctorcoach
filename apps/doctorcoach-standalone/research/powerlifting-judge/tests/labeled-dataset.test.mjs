import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {auditLabeledDataset} from '../scripts/audit-labeled-dataset.mjs';
const rows=JSON.parse(fs.readFileSync(new URL('../fixtures/ipf-attempt-index-v2.json',import.meta.url),'utf8'));
test('130 distinct records, 30 missed, verified primary labels, no video claims',()=>{
 const r=auditLabeledDataset(rows);
 assert.equal(r.attempts,130);assert.equal(r.recordedMade,100);assert.equal(r.recordedMissed,30);
 assert.equal(r.primaryVerified,113);assert.equal(r.primaryMissed,24);assert.equal(r.timestampIndexed,102);assert.equal(r.videoAnalyzed,0);assert.equal(r.officialAccuracy,null);
});
test('rejects duplicate, group leakage and fabricated media/official labels',()=>{
 const r=rows[0];
 assert.throws(()=>auditLabeledDataset([r,{...r,id:'duplicate'}]),/Duplicate/);
 assert.throws(()=>auditLabeledDataset([r,{...r,id:'new',attempt:r.attempt===1?2:1,split:r.split==='holdout'?'development':'holdout'}]),/Group leakage/);
 assert.throws(()=>auditLabeledDataset([{...r,primarySource:''}]),/Unverified/);
 assert.throws(()=>auditLabeledDataset([{...r,algorithmResult:'made'}]),/Metadata-only/);
 assert.throws(()=>auditLabeledDataset([{...r,seconds:r.seconds+1}]),/Timestamp mismatch/);
});
