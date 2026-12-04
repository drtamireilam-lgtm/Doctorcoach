import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sportTendons,tendonTargets,tendonTarget} from '../lib/sport-tendons.ts';
const inventory=JSON.parse(readFileSync(new URL('../lib/prepared/detailed-model.json',import.meta.url))).structures;
test('sport tendon cards resolve bilateral source surfaces and related muscles; only Achilles has separate geometry',()=>{
 const targets=tendonTargets();assert.equal(targets.length,16);assert.equal(new Set(targets.map(t=>t.id)).size,16);
 for(const t of targets){assert.ok(t.point.every(v=>Number.isFinite(v)&&v>=0&&v<=1));assert.equal(inventory.find(s=>s.id===t.bone)?.layer,'bone',t.bone);for(const id of t.related)assert.ok(inventory.some(s=>s.id===id),id);if(t.geometry)assert.ok(inventory.some(s=>s.id===t.geometry),t.geometry);assert.equal(Boolean(t.geometry),t.tendon.id==='achilles');assert.equal(tendonTarget(t.id)?.id,t.id);}
 assert.equal(tendonTarget('unknown'),undefined);
 for(const t of sportTendons){for(const k of ['name','muscles','attachment','function','injury','load','rehab'])assert.ok(t[k].he.length>3&&t[k].en.length>3);assert.match(t.source,/^https:\/\/www\.orthoinfo\.org\//);}
});
