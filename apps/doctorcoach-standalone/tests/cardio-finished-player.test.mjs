import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const require=createRequire(import.meta.url);
const {buildSync}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const {outputFiles}=buildSync({
 entryPoints:[fileURLToPath(new URL('../components/cardio-player.tsx',import.meta.url))],
 platform:'node',bundle:true,format:'cjs',packages:'external',jsx:'automatic',write:false
});
const player={exports:{}};
new Function('module','exports','require',outputFiles[0].text)(player,player.exports,require);

function render(status,durationSeconds){
 const item={exerciseId:'cardio:rowing_machine',occurrenceId:'row',results:[],
  cardio:{activityId:'rowing_machine',mode:'intervals',targets:{},rounds:3,
   intervals:[{id:'a',phase:'work',durationSeconds:60},{id:'b',phase:'recovery',durationSeconds:30}]},
  cardioResult:{status,elapsedSeconds:15,checkpointAt:'2026-12-01T10:00:15Z',
   metrics:durationSeconds==null?{}:{durationSeconds},metricSources:{}}
 };
 return renderToStaticMarkup(createElement(player.exports.CardioWorkoutPlayer,{
  item,session:{id:'synthetic',items:[item]},controller:{busy:false}
 }));
}

test('paused cardio retains its live interval and the remaining prescribed time',()=>{
 const html=render('paused');
 assert.match(html,/cardio-current-interval/);
 assert.match(html,/cardio-timer/);
 assert.match(html,/4:15/);
});

for(const [duration,expected] of [[180,'3:00'],[240,'4:00'],[undefined,'0:15']]){
 test('completed cardio shows the result without a live interval or countdown: '+expected,()=>{
  const html=render('completed',duration);
  assert.match(html,/cardio-results/);
  assert.ok(html.includes(expected));
  assert.ok(html.includes('4:30'),'retain the original prescription');
  assert.ok(!html.includes('cardio-current-interval'),'finished activity still shows a current interval');
  assert.ok(!html.includes('cardio-timer'),'finished activity still shows a live countdown');
 });
}
