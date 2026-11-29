import test from 'node:test';import assert from 'node:assert/strict';import {buildTechniqueEvidence,compareTechniqueReference,validateTechniqueReference,TECH_REFERENCE_SCHEMA} from '../src/technique.mjs';
const sha='a'.repeat(64),duration=2;
const sample=(t)=>({t,status:'measured',personCount:1,angles:{leftKnee:95,leftHip:100,leftElbow:80},depthProxy:{left:5},torsoLean:15});
const poseSamples=Array.from({length:11},(_,i)=>sample(i*.2));const frames=poseSamples.map(s=>({t:s.t,tracked:true,metricEligible:true,barY:.5,x:.5}));
const motion=lift=>({source:'local-video',lift,poseMotion:{rows:[{id:'pose-1',side:'left',kind:lift==='deadlift'?'pose-ascent-candidate':'pose-cycle-candidate',bottomAt:.8,ascentEnd:1.6},{id:'part',side:'left',kind:'pose-partial-extension',bottomAt:1,ascentEnd:1.8}],partialCandidates:1},rows:[{id:'bar-1',kind:'closed-motion-candidate',bottomEnter:.8,ascentStart:.8,ascentEnd:1.6,bottomStillSeconds:.24},{id:'bar-2',kind:'partial-ascent',ascentStart:.8,ascentEnd:1.6}],partialCandidates:1});
const build=(lift='squat',extra={})=>buildTechniqueEvidence({source:'local-video',motion:motion(lift),poseSource:'local-model',poseSamples,frames,duration,recordingSha256:sha,...extra});
const ref=(lift='squat',events=[{t:.9,finding:'uncertain'}],extra={})=>({schema:TECH_REFERENCE_SCHEMA,lift,recordingSha256:sha,duration,events,...extra});
const opts={blinded:true,exhaustive:true};
test('squat projects same-side centres and angles; deadlift end angles and bench bar stillness remain separate',()=>{
 const s=build();assert.equal(s.methods.pose.events[0].t,.8);assert.equal(s.methods.pose.events[0].hipKneeCenterDifferencePercent,5);assert.equal(s.methods.pose.events[0].officialJudgment,null);assert.equal(s.partialPose,1);assert.equal(s.methods.bar.events[0].lowerStillSeconds,null);
 const d=build('deadlift');assert.equal(d.methods.pose.events[0].t,1.6);assert.deepEqual(d.methods.pose.events[0].angles,{knee:95,hip:100});assert.equal(d.methods.pose.events[0].hipKneeCenterDifferencePercent,null);
 const b=build('bench');assert.equal(b.methods.pose.events[0].angles.elbow,80);assert.equal(b.methods.pose.events[0].lowerStillSeconds,null);assert.equal(b.methods.bar.events[0].lowerStillSeconds,.24);assert.equal(b.officialJudgment,null);assert.equal(b.loadRecommendation,null);assert.equal(b.independentlyValidated,false);
});
test('synthetic or imported data never become measured pose evidence; missing single-person angles abstain',()=>{
 assert.equal(build('squat',{source:'synthetic'}).methods.pose.events.length,0);assert.equal(build('squat',{poseSource:'imported-unverified'}).methods.pose.events.length,0);
 const p=poseSamples.map(s=>s.t===.8?{...s,personCount:2}:s);assert.equal(build('squat',{poseSamples:p}).methods.pose.events.length,0);
 const q=poseSamples.map(s=>s.t===.8?{...s,angles:{leftKnee:95}}:s);assert.equal(build('squat',{poseSamples:q}).methods.pose.events.length,0);
});
test('timing comparison uses exact recording, lift, duration, full scan and both attestations',()=>{
 const s=build();assert.equal(compareTechniqueReference(s,ref(),opts).matched,1);assert.equal(compareTechniqueReference(s,ref(),opts).meanAbsoluteSeconds,.1);assert.equal(compareTechniqueReference(s,ref(),{...opts,method:'bar'}).matched,1);assert.equal(compareTechniqueReference(s,ref(),{blinded:true}).available,false);
 for(const patch of [{recordingSha256:'b'.repeat(64)},{lift:'bench'},{duration:3}])assert.equal(compareTechniqueReference(s,ref('squat',undefined,patch),opts).available,false);
 for(const p of [poseSamples.slice(3),poseSamples.slice(0,5),[sample(0),sample(.2),sample(1.8),sample(2)]])assert.equal(compareTechniqueReference(build('squat',{poseSamples:p}),ref(),opts).available,false);
 assert.equal(compareTechniqueReference(s,ref(),{...opts,tolerance:.5}).available,false);
});
test('zero-event references account for extras; missing candidates and ambiguous matches cannot inflate scores',()=>{
 const s=build();const empty=compareTechniqueReference(s,ref('squat',[]),opts);assert.equal(empty.extra,1);assert.equal(empty.missing,0);assert.equal(empty.matchRateReference,null);assert.equal(empty.matchRatePredicted,0);
 const p=build('squat',{motion:{...motion('squat'),poseMotion:{rows:[],partialCandidates:0}}});const missed=compareTechniqueReference(p,ref(),opts);assert.equal(missed.missing,1);assert.equal(missed.matchRatePredicted,null);
 const two=ref('squat',[{t:.75,finding:'depth-below'},{t:.9,finding:'depth-not-below'}]);const matched=compareTechniqueReference(s,two,opts);assert.equal(matched.matched,1);assert.equal(matched.missing,1);assert.equal(matched.pairs[0].referenceTime,.75);
 assert.equal(matched.independentlyValidated,false);assert.match(matched.scope,/timing/);
});
test('ordered dynamic matching maximizes pairs then minimizes error instead of double-counting',()=>{
 const s=build();s.methods.pose.events=[{id:'a',t:.1},{id:'b',t:.4}];const r=ref('squat',[{t:.35,finding:'uncertain'},{t:.6,finding:'uncertain'}]);const c=compareTechniqueReference(s,r,opts);assert.equal(c.matched,2);assert.equal(c.extra,0);assert.equal(c.pairs[0].predictedId,'a');assert.equal(c.pairs[1].predictedId,'b');
});
test('reference rejects malformed hashes, duplicate/non-finite/out-of-range timestamps and cross-lift findings',()=>{
 for(const r of [ref('constructor',[]),ref('squat',[],{recordingSha256:'x'}),ref('squat',[{t:NaN,finding:'uncertain'}]),ref('squat',[{t:3,finding:'uncertain'}]),ref('squat',[{t:0,finding:'extension-seen'}]),ref('squat',[{t:1,finding:'uncertain'},{t:1,finding:'uncertain'}])])assert.throws(()=>validateTechniqueReference(r));
 const clean=validateTechniqueReference({...ref(),name:'do not carry participant names'});assert.equal(clean.name,undefined);
});
