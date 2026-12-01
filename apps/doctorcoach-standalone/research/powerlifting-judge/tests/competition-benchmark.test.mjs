import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const runner=new URL('../scripts/evaluate-competition.mjs',import.meta.url);
function run(rows,trace){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dc-benchmark-'));
 try{
  const manifest=path.join(dir,'manifest.json'),report=path.join(dir,'report.json'),tracePath=path.join(dir,'trace.json');
  if(trace)fs.writeFileSync(tracePath,JSON.stringify(trace));
  fs.writeFileSync(manifest,JSON.stringify(rows.map(r=>r.trace==='fixture'?{...r,trace:tracePath}:r)));
  const result=spawnSync(process.execPath,[runner.pathname,manifest,report],{encoding:'utf8'});
  return {status:result.status,stderr:result.stderr,report:fs.existsSync(report)?JSON.parse(fs.readFileSync(report)):null};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
const row={id:'a',group:'athlete1',lift:'squat',split:'development',officialResult:'pass'};
test('missing video is not counted as analyzed or judged',()=>{
 const {report,status}=run([row]);assert.equal(status,0);assert.equal(report.counts.processed,0);assert.equal(report.counts.missing,1);assert.equal(report.officialAccuracy,null);assert.equal(report.rows[0].judgment,null);
});
test('same athlete cannot leak between tuning and holdout',()=>{
 const r=run([row,{...row,id:'b',split:'holdout'}]);assert.notEqual(r.status,0);assert.match(r.stderr,/Group leakage/);
});
test('processed trace with no pose does not yield a ruling',()=>{
 const {report,status}=run([{...row,trace:'fixture'}],{schema:'dc-pose-samples-v1',width:640,height:360,samples:[{t:0,poses:[]},{t:.2,poses:[]}]});assert.equal(status,0);assert.equal(report.counts.processed,1);assert.equal(report.rows[0].statuses['no-pose'],2);assert.equal(report.rows[0].completeCandidates,0);assert.equal(report.rows[0].judgment,null);
});
