import test from 'node:test';import assert from 'node:assert/strict';
import {makeAthleteScope,makeSceneSignature,scopeBarFrames} from '../src/athlete-scope.mjs';
import {planLiftFocus,mapLiftFocusPose,selectLiftAwareAthlete,createLiftAwareTrackingSession} from '../src/lift-specific-tracking.mjs';
import {planTrackedAthlete} from '../src/athlete-tracking.mjs';
import {analyzePoseMotion} from '../src/pose-motion.mjs';
import {syntheticRepFusion} from '../fixtures/rep-fusion.mjs';
const scope=makeAthleteScope({x:.1,y:.08},{x:.9,y:.98},{width:320,height:480,at:0});
const box={x:.19,y:.1,w:.62,h:.84,score:.9},sig=makeSceneSignature(new Uint8Array(2304).fill(60));
const v=p=>({x:p[0],y:p[1],visibility:1,presence:1});
const pose=entries=>{const p=Array(33).fill(null);for(const [i,x,y] of entries)p[i]=v([x,y]);return p;};
const leg=pose([[23,.48,.43],[25,.56,.65],[27,.49,.86],[24,.40,.43],[26,.44,.65],[28,.39,.86]]);
const arm=pose([[11,.64,.51],[23,.29,.51],[13,.67,.44],[15,.68,.30]]);
const armBox={x:.17,y:.27,w:.58,h:.43,score:.92};
function crop(p,c,rot=0){return p.map(q=>{if(!q)return null;const x=(q.x*scope.width-c.x)/c.w,y=(q.y*scope.height-c.y)/c.h;return {...q,x:rot===90?1-y:rot===-90?y:x,y:rot===90?x:rot===-90?1-x:y};});}
function obs(t,full=[],people=[box]){return {t,signature:sig,people,fullPoses:full,cropPoses:[],widePoses:[],tightPoses:[]};}
function fill(o,lift,p,rotation=0){return {...o,liftFocus:planLiftFocus(o,scope,lift).map(x=>({id:x.id,poses:x.rotation===rotation?[crop(p,x.crop,x.rotation)]:[]}))};}
test('quarter-turn inverse mapping recovers original pixel geometry for both rotations',()=>{
 for(const rotation of [-90,90,0]){const variant={crop:scope.crop,rotation},s=mapLiftFocusPose([crop(arm,variant.crop,rotation)],variant,scope,0);for(const i of [11,23,13,15]){assert.ok(Math.abs(s.points[i].x-arm[i].x)<1e-9);assert.ok(Math.abs(s.points[i].y-arm[i].y)<1e-9);}assert.ok(Number.isFinite(s.angles.leftElbow));}
 assert.throws(()=>mapLiftFocusPose([],{crop:scope.crop,rotation:45},scope,0),/rotation/);
});
test('occluded upper body yields separately labeled lower-limb measurements, never invented shoulders or a bar candidate',()=>{
 const o=fill(obs(0,[leg]),'squat',leg),r=selectLiftAwareAthlete(o,scope,'squat');
 assert.equal(r.sample.scopeAccepted,true);assert.equal(r.sample.scopeCoverage,'partial-lower-body');assert.equal(r.sample.focusedSide,'both');assert.equal(r.sample.points[11],null);assert.equal(r.sample.angles.leftHip,null);assert.ok(Number.isFinite(r.sample.angles.leftKnee));
 const s=createLiftAwareTrackingSession(scope,'squat');assert.equal(s.observe(o),true);s.observe(fill(obs(.2,[leg]),'squat',leg));const report=s.result();assert.equal(report.report.partialLowerBody,2);assert.equal(report.report.fullBodyAccepted,0);
 assert.deepEqual(scopeBarFrames([{t:0,metricEligible:true},{t:.2,metricEligible:true}],report.samples,report.report).map(x=>x.metricEligible),[false,false]);assert.equal(analyzePoseMotion(report.samples,'squat',scope).completeCandidates,0);
});
test('different actual crop geometries and consistent same-side witness are required; rival or contradictory observation remains withheld',()=>{
 const o=obs(0,[leg]),p=planLiftFocus(o,scope,'squat');assert.equal(p.length,2);assert.notDeepEqual(p[0].crop,p[1].crop);
 const a=fill(o,'squat',leg);assert.equal(selectLiftAwareAthlete({...a,liftFocus:a.liftFocus.slice(0,1)},scope,'squat').sample.scopeAccepted,false);
 const shifted=leg.map(q=>q?{...q,x:q.x+.20}:null);a.liftFocus[1].poses=[crop(shifted,p[1].crop)];assert.equal(selectLiftAwareAthlete(a,scope,'squat').sample.scopeAccepted,false);
 const rival={x:.40,y:.38,w:.25,h:.49,score:.8};assert.equal(selectLiftAwareAthlete(fill(obs(0,[leg],[box,rival]),'squat',leg),scope,'squat').sample.scopeAccepted,false);
});
test('bench uses same orientation pair and horizontal torso, no mixing or competing pose',()=>{
 const o=fill(obs(0,[],[armBox]),'bench',arm,90),p=planLiftFocus(o,scope,'bench');
 assert.deepEqual(p.map(x=>x.rotation),[-90,-90,90,90]);const r=selectLiftAwareAthlete(o,scope,'bench');assert.equal(r.sample.scopeCoverage,'focused-upper-body');assert.equal(r.sample.focusRotation,90);assert.equal(r.sample.points[25],null);
 const bad=fill(obs(0,[],[armBox]),'bench',pose([[11,.5,.36],[23,.5,.61],[13,.6,.44],[15,.64,.3]]),90);assert.equal(selectLiftAwareAthlete(bad,scope,'bench').sample.scopeAccepted,false);
 o.liftFocus[2].poses.push(o.liftFocus[2].poses[0]);assert.equal(selectLiftAwareAthlete(o,scope,'bench').sample.scopeReason,'lift-focus-ambiguous');
});
test('valid standard track is unchanged and does not request more inference; deadlift has a separate reported profile',()=>{
 const full=structuredClone(syntheticRepFusion('squat').poseSamples[0].points),o=obs(0,[full]);const p=planTrackedAthlete(o.people,o.fullPoses,scope);
 o.cropPoses=[crop(full,scope.crop)];o.widePoses=[crop(full,p.crops.wide)];o.tightPoses=[crop(full,p.crops.tight)];
 assert.deepEqual(planLiftFocus(o,scope,'deadlift'),[]);const s=createLiftAwareTrackingSession(scope,'deadlift');s.observe(o);assert.equal(s.result().report.fullBodyAccepted,1);assert.equal(s.result().report.liftProfile,'deadlift-leg');
});
