import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {bundledExerciseDemos} from '../lib/bundled-exercise-demos.ts';

// The 19 November LAB audit recorded the public demo inventory and exact file digests.
// New demos may be added, but integration must preserve every audited pair.
const inventory = readFileSync(new URL('../../../docs/verification/quality-2026-11-19/lab-media.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
const headers = inventory.shift().split(',');
const rows = inventory.map(line => Object.fromEntries(line.split(',').map((value,index)=>[headers[index],value])));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('V93 audited demo inventory retains all 185 unique, public video/poster pairs byte for byte',()=>{
  assert.equal(rows.length,185);
  assert.equal(new Set(rows.map(row=>row.exercise_id)).size,185);
  const demos = new Map(bundledExerciseDemos.map(demo=>[demo.exerciseId,demo]));
  assert.equal(demos.size,bundledExerciseDemos.length,'duplicate demo IDs');
  for(const row of rows){
    const demo = demos.get(row.exercise_id);
    assert.ok(demo?.published && demo.status==='ready',row.exercise_id);
    assert.equal(demo.playbackPath,row.video_path,row.exercise_id);
    assert.equal(demo.posterPath,row.poster_path,row.exercise_id);
    assert.equal(demo.bytes,Number(row.video_bytes),row.exercise_id);
    for(const kind of ['video','poster']){
      const bytes = readFileSync(new URL('../public'+row[kind+'_path'],import.meta.url));
      assert.equal(sha256(bytes),row[kind+'_sha256'],`${row.exercise_id} ${kind}`);
    }
  }
});
