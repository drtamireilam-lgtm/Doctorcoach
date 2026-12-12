import test from 'node:test';
import assert from 'node:assert/strict';
import {simpleJudgeReview,simpleNearestSample} from '../src/simple-judge.mjs';
const pt=(x,y)=>({x,y,visibility:.99});
function fixture(lift){
 const values=[0,0,0,.25,.55,.85,1,.75,.4,.1,0,0,0];
 return values.map((b,i)=>{
  const points=Array(33).fill(null), side=[11,23,25,27,13,15];
  const hipY=.50+.13*b,shY=.25+.13*b;
  const raw=lift==='bench'?[[.25,.58],[.58,.58],[.78,.68],[.85,.88],[.26,.48+.10*b],[.26,.30+.22*b]]:[[.50,shY],[.5,hipY],[.51+.06*b,.72],[.52,.92],[.45,shY+.03],lift==='deadlift'?[.50,hipY+.15]:[.50,shY+.02]];
  side.forEach((id,j)=>points[id]=pt(...raw[j]));
  const a=170-80*b;
  return {t:i/5,status:'measured',personCount:1,points,angles:{leftKnee:lift==='bench'?170:a,leftHip:lift==='bench'?170:a,leftElbow:lift==='bench'?a:80}};
 });
}
test('one complete squat cycle classified without manual selection; no official verdict',()=>{
 const r=simpleJudgeReview(fixture('squat'),{width:512,height:910,duration:2.6});assert.equal(r.lift,'squat');assert.equal(r.rows.length,1);assert.equal(r.officialJudgment,null);
});
test('bench geometry separates from squat; no official verdict',()=>{
 const r=simpleJudgeReview(fixture('bench'),{width:910,height:512,duration:2.6});assert.equal(r.lift,'bench');assert.equal(r.rows.length,1);assert.equal(r.officialJudgment,null);
});
test('ambiguous or incomplete footage is withheld',()=>{
 const opts={width:512,height:910,duration:2.6};
 assert.equal(simpleJudgeReview(fixture('squat').map(s=>({...s,status:'ambiguous',personCount:2})),opts).lift,null);
 assert.equal(simpleJudgeReview(fixture('squat').slice(0,8),opts).reason,'incomplete');
 assert.equal(simpleNearestSample([{t:1,status:'ambiguous',personCount:2}],1),null);
 assert.equal(simpleNearestSample(fixture('squat'),3),null);
});
test('deadlift-like ascent with hands below hips is not confused with squat',()=>{
 const r=simpleJudgeReview(fixture('deadlift'),{width:512,height:910,duration:2.6});
 assert.equal(r.lift,'deadlift');assert.equal(r.rows.length,1);assert.equal(r.officialJudgment,null);
});

test('file selection alone invokes model scan and returns a clear result without any second action',async()=>{
 const {initSimpleJudge}=await import('../src/simple-judge.mjs');
 const draws=[];
 class E{
  constructor(){this.hidden=false;this.disabled=false;this.children=[];this.listeners={};this.textContent='';this.style={};this.classList={add(){},remove(){}};}
  append(...n){this.children.push(...n);} replaceChildren(){this.children=[];}
  addEventListener(k,cb){(this.listeners[k]??=[]).push(cb);}
  removeEventListener(k,cb){this.listeners[k]=(this.listeners[k]??[]).filter(x=>x!==cb);}
  emit(k,event){for(const f of [...(this.listeners[k]??[])])f(event);}
  getBoundingClientRect(){return {width:200,height:300,left:10,top:20};}
  getContext(){return {clearRect(){},drawImage(){},getImageData(x,y,w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},save(){},restore(){},beginPath(){},moveTo(x,y){draws.push(['move',x,y]);},lineTo(x,y){draws.push(['line',x,y]);},stroke(){},fill(){},setLineDash(){},arc(x,y,r){draws.push(['arc',x,y,r]);},fillRect(){},fillText(t){draws.push(['text',t]);}};}
 }
 const ids=['simpleFile','simplePlayer','simpleOverlay','simpleStatus','simpleResults','simpleEvents','simpleSave','simpleCancel','simpleJudge','simpleSummary','simpleChecks','simpleVerdict','language','simpleDepthTools','simpleDepthInfo','simpleDepthMark','simpleDepthCancel','simpleDepthReset','simpleGuideTools','simpleGuidePlay','simpleGuideInfo','simpleAdjustQuick','simpleAdjustTools','simpleAdjustInfo','simpleAdjustKnee','simpleAdjustHip','simpleAdjustClear','simpleAdjustDone','simpleAdjustMeasurement'];
 const els=Object.fromEntries(ids.map(k=>[k,new E()]));
 const player=els.simplePlayer;
 player.getContext=undefined;player.videoWidth=512;player.videoHeight=910;player.duration=.8;player.readyState=2;player.seeking=false;player.paused=true;player._t=0;
 Object.defineProperty(player,'currentTime',{get(){return this._t},set(t){this._t=t;queueMicrotask(()=>this.emit('seeked'))}});
 player.pause=()=>{player.paused=true;};player.removeAttribute=()=>{player.src='';};player.load=()=>{if(player.src)queueMicrotask(()=>player.emit('loadeddata'));};
 const old=globalThis.document;globalThis.document={getElementById:k=>els[k],querySelector(){},createElement:()=>new E(),documentElement:{lang:'he'}};
 let loaded=0,samples=0;
 try{
  initSimpleJudge({loadModel:async()=>{loaded++;return{detect(){samples++;return{landmarks:[]};}}}});
  els.simpleFile.files=[new Blob(['video'],{type:'video/mp4'})];els.simpleFile.onchange();
  for(let i=0;i<400&&els.simpleStatus.textContent!=='הניתוח הסתיים';i++)await new Promise(r=>setTimeout(r,5));
   assert.equal(els.simpleStatus.textContent,'הניתוח הסתיים');
  assert.equal(loaded,1);assert.equal(samples,4);assert.equal(els.simpleResults.hidden,false);assert.match(els.simpleSummary.textContent,/לא ניתן/);assert.equal(els.simpleVerdict.textContent,'אין מספיק תצפיות לקביעת שיפוט');assert.equal(els.simpleFile.disabled,false);assert.equal(els.simpleGuideTools.hidden,true);
  const buttons=els.simpleEvents.children.flatMap(e=>e.children).filter(e=>e.textContent==='סקוואט'||e.textContent==='בנץ׳ פרס'||e.textContent==='דדליפט');
  assert.equal(buttons.length,0,'failed automatic analysis must not ask for a manually selected lift');
  assert.equal(els.simpleOverlay.listeners.click?.length??0,0,'ordinary user must not enter manual landmark annotation');
  assert.equal(els.simpleDepthMark.onclick,undefined);
  assert.equal(draws.filter(d=>d[0]==='arc').length,0);
  assert.match(els.simpleChecks.textContent,/צלמ|צילום|תמונה/);
  assert.equal(player.currentTime,0);
  assert.equal(els.simpleAdjustQuick.hidden,false,'no detection must still allow manual frame selection');
  player.currentTime=.37;await new Promise(r=>setTimeout(r,5));
  els.simpleAdjustQuick.onclick();
  assert.equal(player.currentTime,.37);assert.equal(els.simpleAdjustTools.hidden,false);
  assert.match(els.simpleAdjustInfo.textContent,/0.37s/);
  const ptr=(x,y)=>({clientX:x,clientY:y,pointerId:1,preventDefault(){}});
  els.simpleOverlay.emit('pointerdown',ptr(160,150));els.simpleOverlay.emit('pointerup',ptr(160,150));
  els.simpleOverlay.emit('pointerdown',ptr(70,180));els.simpleOverlay.emit('pointerup',ptr(70,180));
  assert.match(els.simpleAdjustMeasurement.textContent,/מתחת.*px/);
  player.currentTime=.5;await new Promise(r=>setTimeout(r,5));
  assert.equal(els.simpleAdjustTools.hidden,true);assert.equal(els.simpleAdjustQuick.hidden,false);
  els.simpleAdjustQuick.onclick();assert.doesNotMatch(els.simpleAdjustMeasurement.textContent,/px/);
 }finally{globalThis.document=old;}
});

const shiftSubject=(s,dx)=>({...s,points:s.points.map(p=>p?{...p,x:p.x+dx}:null)});
test('unique moving lifter amid a still spotter survives detection-order changes',async()=>{
 const {simpleChooseSubject}=await import('../src/simple-judge.mjs');
 const seq=fixture('squat'),stationary=shiftSubject(seq[0],.32);
 const frames=seq.map((s,i)=>({t:s.t,people:i%2?[stationary,s]:[s,stationary]}));
 const result=simpleChooseSubject(frames,{width:512,height:910,duration:2.6});
 assert.equal(result.report.lift,'squat');assert.equal(result.report.rows.length,1);assert.equal(result.report.subjectVerified,false);
 assert.ok(result.samples.every(s=>s.points[23]?.x===.5));
});
test('two complete simultaneous movement candidates do not get an invented identity',async()=>{
 const {simpleChooseSubject}=await import('../src/simple-judge.mjs');
 const seq=fixture('squat'),frames=seq.map(s=>({t:s.t,people:[s,shiftSubject(s,.32)]}));
 const result=simpleChooseSubject(frames,{width:512,height:910,duration:2.6});
 assert.equal(result.report.lift,null);assert.equal(result.report.reason,'ambiguous');assert.equal(result.report.officialJudgment,null);
});
test('near-overlap and identity crossing do not create a continuous subject track',async()=>{
 const {simpleChooseSubject}=await import('../src/simple-judge.mjs');
 const seq=fixture('squat'),frames=seq.map((s,i)=>({t:s.t,people:[s,shiftSubject(s,i>=4&&i<=8?.015:.32)]}));
 const result=simpleChooseSubject(frames,{width:512,height:910,duration:2.6});
 assert.equal(result.report.lift,null);assert.equal(result.report.officialJudgment,null);
});

test('per-criterion results distinguish observed geometry from legal depth',async()=>{
 const {simpleReviewChecks}=await import('../src/simple-judge.mjs');
 const checks=simpleReviewChecks('squat',{jointCentreDifference:4,endKneeAngle:175,endHipAngle:150,bottomAt:1,ascentEnd:2});
 assert.equal(checks.find(c=>c.key==='depth-proxy').status,'observed');
 assert.equal(checks.find(c=>c.key==='legal-depth').status,'unknown');
 assert.equal(checks.find(c=>c.key==='knee-extension').status,'observed');
 assert.equal(checks.find(c=>c.key==='hip-extension').status,'review');
 assert.equal(checks.find(c=>c.key==='hip-extension').at,2);
 assert.equal(simpleReviewChecks('squat',{jointCentreDifference:-4}).find(c=>c.key==='depth-proxy').status,'review');
});
test('bench and deadlift do not treat untracked bar motion as success',async()=>{
 const {simpleReviewChecks}=await import('../src/simple-judge.mjs');
 for(const lift of ['bench','deadlift']){
  const checks=simpleReviewChecks(lift,{endElbowAngle:172,endKneeAngle:172,endHipAngle:172,bottomAt:1,ascentEnd:2});
  assert.equal(checks.find(c=>c.key==='bar-reversal').status,'unknown');
  assert.equal(checks.find(c=>c.key=== (lift==='bench'?'pause':'hitching')).status,'unknown');
 }
});
test('manual lift hint rechecks same frames, and never fabricates a cycle or identity',async()=>{
 const {simpleChooseSubject}=await import('../src/simple-judge.mjs');
 const seq=fixture('squat'),frames=seq.map(s=>({t:s.t,people:[s]}));
 const dims={width:512,height:910,duration:2.6};
 assert.equal(simpleChooseSubject(frames,{...dims,liftHint:'squat'}).report.lift,'squat');
 assert.equal(simpleChooseSubject(frames,{...dims,liftHint:'bench'}).report.lift,null);
 assert.equal(simpleChooseSubject(frames.map(f=>({...f,people:[...f.people,shiftSubject(f.people[0],.32)]})),{...dims,liftHint:'squat'}).report.reason,'ambiguous');
});
test('failure reason distinguishes no body evidence from no complete cycle',async()=>{
 const {simpleChooseSubject}=await import('../src/simple-judge.mjs');
 const seq=fixture('squat'),dims={width:512,height:910,duration:2.6};
 const empty=seq.map(s=>({t:s.t,people:[]}));
 const still=seq.map(s=>({t:s.t,people:[{...seq[0],t:s.t}]}));
 assert.equal(simpleChooseSubject(empty,dims).report.reason,'coverage');
 assert.equal(simpleChooseSubject(still,dims).report.reason,'no-cycle');
});
test('squat overlay uses visible points and reports signed image-space difference',async()=>{
 const {simpleDepthGeometry,simpleDepthAt}=await import('../src/simple-judge.mjs');
 const hip=pt(.4,.64),knee=pt(.61,.56);
 const g=simpleDepthGeometry(hip,knee);
 assert.equal(g.relation,'below');assert.equal(g.difference,8);assert.equal(g.source,'joint-centres');
 assert.equal(simpleDepthGeometry(pt(.4,.50),knee).relation,'above');
 assert.equal(simpleDepthGeometry(pt(.4,.57),knee).relation,'level');
 assert.equal(simpleDepthGeometry({...hip,visibility:.3},knee),null);
 assert.equal(simpleDepthGeometry({...hip,x:1.2},knee),null);
 assert.equal(simpleDepthAt({status:'ambiguous',personCount:2,points:[]},'left'),null);
 const s=fixture('squat')[6];assert.equal(simpleDepthAt(s,'left').source,'joint-centres');assert.equal(simpleDepthAt(s,'right'),null);
});
test('manual landmarks are explicitly marked, never a legal-depth verdict',async()=>{
 const {simpleDepthGeometry}=await import('../src/simple-judge.mjs');
 const g=simpleDepthGeometry({x:.4,y:.75},{x:.65,y:.6},{manual:true});
 assert.equal(g.source,'manual-surface');assert.equal(g.relation,'below');assert.equal(g.difference,15);
 assert.equal(g.officialJudgment,undefined);
 assert.equal(simpleDepthGeometry({x:.4,y:.75},{x:.65,y:.6}),null);
});
test('explicit squat selection can preview a single observed track without inventing a rep',async()=>{
 const {simpleChooseSubject}=await import('../src/simple-judge.mjs');
 const seq=fixture('squat'),frames=seq.map(s=>({t:s.t,people:[{...seq[0],t:s.t}]})),dims={width:512,height:910,duration:2.6};
 const result=simpleChooseSubject(frames,{...dims,liftHint:'squat'});
 assert.equal(result.report.depthPreview,true);assert.equal(result.report.previewSide,'left');assert.equal(result.report.lift,null);assert.equal(result.report.rows.length,0);assert.equal(result.report.officialJudgment,null);
 assert.equal(simpleChooseSubject(frames,dims).report.depthPreview,undefined);
 assert.equal(simpleChooseSubject(frames.map(f=>({...f,people:[...f.people,shiftSubject(f.people[0],.32)]})),{...dims,liftHint:'squat'}).report.depthPreview,undefined);
});
test('guided clip uses observed depth, half-speed ascent and an end summary hold for every lift',async()=>{
 const {simpleGuidedPlan}=await import('../src/simple-judge.mjs');
 for(const lift of ['squat','bench','deadlift']){
  const plan=simpleGuidedPlan({lift,rows:[{bottomAt:1,ascentEnd:2},{bottomAt:3,ascentEnd:4}]},5);
  assert.deepEqual(plan.map(x=>x.phase),['approach','bottom','ascent','finish','approach','bottom','ascent','summary']);
  assert.deepEqual(plan.filter(x=>x.kind==='hold').map(x=>x.at),[1,2,3,4]);
  assert.ok(plan.filter(x=>x.phase==='ascent').every(x=>x.rate===.5));
  assert.equal(plan.at(-1).ms,2800);
 }
 assert.deepEqual(simpleGuidedPlan({lift:'squat',rows:[]},5),[]);
 assert.deepEqual(simpleGuidedPlan({lift:'squat',rows:[{bottomAt:3,ascentEnd:2}]},5),[]);
 assert.deepEqual(simpleGuidedPlan({lift:'squat',rows:[{bottomAt:1,ascentEnd:3},{bottomAt:2,ascentEnd:4}]},5),[]);
});
test('guided playback and export share the same timing driver, freezes do not advance media',async()=>{
 const {simpleRunGuide,simpleGuidedPlan}=await import('../src/simple-judge.mjs');
 let clock=0,at=0,playing=false,rate=1,phase=null;const events=[],seen=[];
 const plan=simpleGuidedPlan({lift:'squat',rows:[{bottomAt:1,ascentEnd:2}]},3);
 const result=await simpleRunGuide(plan,{active:()=>true,seek:async t=>{at=t;},play:async()=>{playing=true;},pause:()=>{playing=false;},rate:r=>{rate=r;},time:()=>at,paused:()=>!playing,stage:s=>{phase=s.phase;events.push([s.phase,at,clock]);},draw:()=>{seen.push([phase,at,playing]);},now:()=>clock,wait:async ms=>{clock+=ms;if(playing)at+=ms/1000*rate;}});
 assert.equal(result,true);assert.deepEqual(events.map(x=>x[0]),['approach','bottom','ascent','summary']);
 assert.ok(seen.filter(x=>x[0]==='bottom').every(x=>x[1]===1&&!x[2]));
 assert.ok(seen.filter(x=>x[0]==='summary').every(x=>x[1]===2&&!x[2]));
 assert.ok(events[3][2]-events[2][2]>=1900);assert.ok(clock-events[3][2]>=2800);
});
test('guide cancellation during hold prevents any next playback action',async()=>{
 const {simpleRunGuide}=await import('../src/simple-judge.mjs');
 let clock=0,active=true,played=0;
 const result=await simpleRunGuide([{kind:'hold',phase:'bottom',at:1,ms:1700},{kind:'play',phase:'ascent',from:1,to:2,rate:.5}],{active:()=>active,seek:async()=>{},play:async()=>{played++;},pause:()=>{},rate:()=>{},time:()=>1,paused:()=>true,stage:()=>{},draw:()=>{},now:()=>clock,wait:async ms=>{clock+=ms;active=false;}});
 assert.equal(result,false);assert.equal(played,0);
});
test('unique squat candidate can be detected as the fifth person amongst four still spotters',async()=>{
 const {simpleChooseSubject,SIMPLE_MAX_PEOPLE}=await import('../src/simple-judge.mjs');
 assert.equal(SIMPLE_MAX_PEOPLE,5);
 const seq=fixture('squat'),stationary=[-.36,-.18,.18,.36].map(dx=>shiftSubject(seq[0],dx));
 const frames=seq.map((s,i)=>({t:s.t,people:i%2?[...stationary,s]:[s,...stationary.reverse()]}));
 const r=simpleChooseSubject(frames,{width:512,height:910,duration:2.6});
 assert.equal(r.report.lift,'squat');assert.equal(r.report.rows.length,1);assert.equal(r.report.subjectVerified,false);
});
test('crowd tracking refuses competing complete motion even in the fifth detection',async()=>{
 const {simpleChooseSubject}=await import('../src/simple-judge.mjs');
 const seq=fixture('squat'),stationary=[-.36,-.18,.18].map(dx=>shiftSubject(seq[0],dx));
 const frames=seq.map(s=>({t:s.t,people:[s,...stationary,shiftSubject(s,.36)]}));
 const r=simpleChooseSubject(frames,{width:512,height:910,duration:2.6});
 assert.equal(r.report.lift,null);assert.equal(r.report.reason,'ambiguous');
});
test('private reference audit separates timing from anatomical agreement and records abstention',async()=>{
 const {compareSquatReference}=await import('../scripts/squat-reference-audit.mjs');
 const hash='a'.repeat(64),caseInfo={sha256:hash,reference:{sourceSha256:hash,bottomAt:13,depth:'uncertain',independent:false}};
 const r=compareSquatReference(caseInfo,{status:'completed',lift:'squat',rows:[{bottomAt:13.2,depthProxy:4}]});
 assert.equal(r.status,'timing-compared');assert.equal(r.timingErrorSeconds,.2);assert.equal(r.withinQuarterSecond,true);
 assert.equal(r.anatomicalAgreement,null);assert.equal(r.officialJudgment,null);assert.equal(r.referenceIndependent,false);
 assert.equal(compareSquatReference(caseInfo,{status:'completed',lift:null,rows:[]}).status,'abstained-or-unmatched');
 assert.equal(compareSquatReference(caseInfo,{status:'failed'}).status,'scan-unavailable');
 assert.equal(compareSquatReference({...caseInfo,sha256:'b'.repeat(64)},{status:'completed',lift:'squat',rows:[]}).status,'unlabeled');
});

 test('default upload-only markup keeps the optional current-frame editor hidden initially',async()=>{
 const {readFile}=await import('node:fs/promises');const markup=(await readFile(new URL('../src/index.html',import.meta.url),'utf8')).split(' <div id="researchWorkspace"')[0];
 assert.doesNotMatch(markup,/simpleDepthMark|simpleDepthTools|simpleDepthReset/);
 assert.match(markup,/id="simpleAdjustTools"[^>]*hidden/);
 });
 test('automatic side timing produces only provisional review windows and refuses conflicting scouts',async()=>{
 const {simpleAutomaticBarRows,simpleGuidedPlan}=await import('../src/simple-judge.mjs');
 const w=(t,source='far-yellow-plate-reversal-candidate')=>({bottomAt:t,observedStart:t-.5,observedEnd:t+.5,source,releaseEligible:false,anatomicalDepthVerified:false,officialJudgment:null});
 const rows=simpleAutomaticBarRows(null,[],[w(2),w(4)],6);
 assert.deepEqual(rows.map(r=>r.bottomAt),[2,4]);assert.ok(rows.every(r=>r.officialJudgment===null&&!r.anatomicalDepthVerified&&!r.releaseEligible));
 assert.ok(simpleGuidedPlan({lift:'bar',rows},6).length);
 assert.deepEqual(simpleAutomaticBarRows(null,[w(2,'side-plate-reversal-candidate')],[w(3)],6),[]);
 assert.deepEqual(simpleAutomaticBarRows(null,[],[{...w(2),releaseEligible:true}],6),[]);
 });

test('one upload automatically reaches multi-window timing-only guide without any user selection',async()=>{
 const {initSimpleJudge}=await import('../src/simple-judge.mjs');
 let player;const manualDraws=[],zoomDraws=[];
 class E{
  constructor(){this.hidden=false;this.disabled=false;this.children=[];this.listeners={};this.textContent='';this.style={};this.dataset={};this.classList={add(){},remove(){},toggle(){}};}
  append(...n){this.children.push(...n);}replaceChildren(){this.children=[];}
  addEventListener(k,cb){(this.listeners[k]??=[]).push(cb);}
  removeEventListener(k,cb){this.listeners[k]=(this.listeners[k]??[]).filter(x=>x!==cb);}
  emit(k,e){for(const f of [...(this.listeners[k]??[])])f(e);}
  getBoundingClientRect(){return {width:200,height:300,left:0,top:0};}
  getContext(){return {clearRect(){},drawImage(...args){if(args.length===9)zoomDraws.push(args.slice(1));},save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},fillText(){},fillRect(){},arc(){manualDraws.push(1)},setLineDash(){},getImageData(x,y,w,h){
   const data=new Uint8ClampedArray(w*h*4),t=player.currentTime,cy=.328125*h+Math.round(.1640625*h*Math.max(0,1-Math.abs(t-2),1-Math.abs(t-6)));
   for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){
    const bg=yy<h*.19?((Math.floor(xx/7)+Math.floor(yy/6))%2?160:65):110;
    const yellow=(xx-.722222*w)**2+(yy-cy)**2<(.083333*w)**2;
    data.set(yellow?[220,200,35,255]:[bg,bg,bg,255],(yy*w+xx)*4);
   }
   return {width:w,height:h,data};
  }};}
 }
 const ids=['simpleFile','simplePlayer','simpleOverlay','simpleStatus','simpleResults','simpleEvents','simpleSave','simpleCancel','simpleJudge','simpleSummary','simpleChecks','simpleVerdict','language','simpleGuideTools','simpleGuidePlay','simpleGuideInfo','simpleAdjustQuick','simpleAdjustTools','simpleAdjustInfo','simpleAdjustKnee','simpleAdjustHip','simpleAdjustClear','simpleAdjustDone','simpleAdjustMeasurement','simpleZoomTools','simpleZoomIn','simpleZoomOut','simpleZoomReset','simpleZoomPan','simpleZoomHint'];
 const els=Object.fromEntries(ids.map(k=>[k,new E()]));player=els.simplePlayer;
 player.getContext=undefined;player.videoWidth=512;player.videoHeight=910;player.duration=8;player.readyState=2;player.seeking=false;player.paused=true;player._t=0;
 Object.defineProperty(player,'currentTime',{get(){return this._t},set(t){this._t=t;queueMicrotask(()=>this.emit('seeked'))}});
 player.pause=()=>{player.paused=true};player.removeAttribute=()=>{player.src=''};player.load=()=>{if(player.src)queueMicrotask(()=>player.emit('loadeddata'))};
 const old=globalThis.document;globalThis.document={getElementById:k=>els[k],querySelector(){},createElement:()=>new E(),documentElement:{lang:'he'}};
 try{
  initSimpleJudge({loadModel:async()=>({detect(){return {landmarks:[]}}})});
  els.simpleFile.files=[new Blob(['synthetic video'],{type:'video/mp4'})];els.simpleFile.onchange();
  for(let i=0;i<2400&&!els.simpleStatus.textContent.includes('אנטומיה לא אומתה');i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(els.simpleResults.dataset.lift,'bar');
  assert.equal(els.simpleResults.dataset.officialJudgment,'unverified');
  assert.equal(els.simpleEvents.children.length,2);
  assert.ok(Math.abs(Number(els.simpleEvents.children[0].dataset.bottomAt)-2)<=.15);
  assert.ok(Math.abs(Number(els.simpleEvents.children[1].dataset.bottomAt)-6)<=.15);
  assert.equal(els.simpleGuideTools.hidden,false);
  assert.match(els.simpleVerdict.textContent,/עומק אנטומי לא אומת/);
  assert.equal(els.simpleOverlay.listeners.click?.length??0,0);
  assert.equal(els.simpleAdjustTools.hidden,true);
  await new Promise(r=>setTimeout(r,5));assert.equal(els.simpleAdjustQuick.hidden,false);
  assert.equal(player.currentTime,0,'automatic timing does not jump to a candidate');
  player.currentTime=3.5;await new Promise(r=>setTimeout(r,5));
  els.simpleAdjustQuick.onclick();
  assert.equal(player.currentTime,3.5,'manual review must never seek to a model checkpoint');
  assert.equal(els.simpleAdjustTools.hidden,false);assert.match(els.simpleAdjustInfo.textContent,/3.50s/);
  // Zooming crops original video pixels, preserves the selected timestamp,
  // and maps new annotations back into the original 910px frame.
  assert.equal(els.simpleZoomTools.hidden,false);
  els.simpleZoomIn.onclick();els.simpleZoomIn.onclick();
  assert.equal(els.simpleZoomReset.textContent,'2×');
  assert.deepEqual(zoomDraws.at(-1).slice(0,4),[128,227.5,256,455]);
  const zoomPtr=(x,y)=>({clientX:x,clientY:y,pointerId:1,preventDefault(){}});
  els.simpleOverlay.emit('pointerdown',zoomPtr(150,120));els.simpleOverlay.emit('pointerup',zoomPtr(150,120));
  els.simpleOverlay.emit('pointerdown',zoomPtr(50,180));els.simpleOverlay.emit('pointerup',zoomPtr(50,180));
  const measured=els.simpleAdjustMeasurement.textContent;assert.match(measured,/\+91 px.*\+10.0%/);
  els.simpleZoomPan.onclick();
  els.simpleOverlay.emit('pointerdown',zoomPtr(100,150));els.simpleOverlay.emit('pointermove',zoomPtr(150,180));els.simpleOverlay.emit('pointerup',zoomPtr(150,180));
  assert.deepEqual(zoomDraws.at(-1).slice(0,4),[64,182,256,455]);
  assert.equal(els.simpleAdjustMeasurement.textContent,measured,'panning never changes geometry');
  els.simpleZoomPan.onclick();els.simpleZoomReset.onclick();
  assert.equal(els.simpleZoomReset.textContent,'1×');assert.equal(els.simpleAdjustMeasurement.textContent,measured);
  assert.equal(player.currentTime,3.5);
  els.simpleAdjustDone.onclick();assert.equal(els.simpleZoomTools.hidden,true);
  // A 6ms difference can cross a presentation boundary, even on a 25fps video.
  // Input time and media readiness must both match before restoring an annotation.
  player.seeking=true;manualDraws.length=0;player.emit('seeking');
  assert.equal(manualDraws.length,0,'no stale marks during seek');
  player.seeking=false;player.currentTime=3.494;await Promise.resolve();
  els.simpleAdjustQuick.onclick();
  assert.doesNotMatch(els.simpleAdjustMeasurement.textContent,/px/,'adjacent seek must start empty');
  els.simpleAdjustDone.onclick();
  player.currentTime=3.5;await Promise.resolve();els.simpleAdjustQuick.onclick();
  assert.equal(els.simpleAdjustMeasurement.textContent,measured,'returning to the exact time restores the original');
  els.simpleAdjustDone.onclick();
  const target=Number(els.simpleEvents.children[0].dataset.bottomAt);
  player.currentTime=target-.006;await Promise.resolve();
  const open=els.simpleEvents.children[0].children.find(e=>e.dataset?.adjustDepth==='0');assert.ok(open);
  await open.onclick();await new Promise(r=>setTimeout(r,5));
  assert.equal(player.currentTime,target,'a close timestamp must not bypass the requested seek');
  assert.equal(els.simpleAdjustTools.hidden,false);assert.equal(els.simpleAdjustMeasurement.textContent.includes('px'),false);
  const pointer=(x,y,id=1)=>({clientX:x,clientY:y,pointerId:id,preventDefault(){}});
  els.simpleOverlay.emit('pointerdown',pointer(100,160));els.simpleOverlay.emit('pointerup',pointer(100,160));
  els.simpleOverlay.emit('pointerdown',pointer(80,160));els.simpleOverlay.emit('pointerup',pointer(80,160));
  assert.match(els.simpleAdjustMeasurement.textContent,/בגובה/);
  els.simpleOverlay.emit('pointerdown',pointer(80,160));els.simpleOverlay.emit('pointermove',pointer(80,190));els.simpleOverlay.emit('pointerup',pointer(80,190));
  assert.match(els.simpleAdjustMeasurement.textContent,/מתחת/);
  els.simpleOverlay.emit('pointerdown',pointer(80,190));els.simpleOverlay.emit('pointermove',pointer(80,130));els.simpleOverlay.emit('pointerup',pointer(80,130));
  assert.match(els.simpleAdjustMeasurement.textContent,/מעל/);
  // Drag the green line vertically; the red point stays fixed.
  els.simpleOverlay.emit('pointerdown',pointer(180,160));els.simpleOverlay.emit('pointermove',pointer(140,100));els.simpleOverlay.emit('pointerup',pointer(140,100));
  assert.match(els.simpleAdjustMeasurement.textContent,/מתחת/);
  els.simpleOverlay.emit('pointerdown',pointer(180,100));els.simpleOverlay.emit('pointermove',pointer(160,160));els.simpleOverlay.emit('pointerup',pointer(160,160));
  assert.match(els.simpleAdjustMeasurement.textContent,/מעל/);
  els.simpleAdjustDone.onclick();assert.equal(els.simpleAdjustTools.hidden,true);
  assert.ok(els.simpleEvents.children[0].children.some(e=>e.textContent.includes('מעל לקו הברך')));
  manualDraws.length=0;player.currentTime=3.7;await new Promise(r=>setTimeout(r,5));assert.equal(manualDraws.length,0,'manual mark must not be carried to other frames');
  const open2=els.simpleEvents.children[1].children.find(e=>e.dataset?.adjustDepth==='1');assert.ok(open2);
  const superseded=open2.onclick();player.currentTime=4.321;await superseded;
  assert.equal(els.simpleAdjustTools.hidden,true,'another seek cannot finish the previous edit request');
  assert.match(els.simpleStatus.textContent,/לא ניתן לעצור/);
  await open2.onclick();await new Promise(r=>setTimeout(r,5));
  assert.equal(els.simpleAdjustMeasurement.textContent.includes('px'),false,'marks must not leak between reps');
  // Model a running media clock advancing while the export rewind settles.
  // Stop at capture setup: encoding is covered by the browser smoke.
  els.simpleAdjustDone.onclick();
  const capture=[],rewinds=[];
  const element=document.createElement;
  document.createElement=name=>{
   const node=element(name);
   if(name==='canvas')node.captureStream=()=>{capture.push(player.currentTime);throw Error('capture probe');};
   return node;
  };
  const dispatch=player.emit.bind(player);
  player.emit=(event,...args)=>{
   if(event==='seeked'&&player.currentTime===0){
    rewinds.push(player.paused);
    if(!player.paused)player._t+=.004;
   }
   return dispatch(event,...args);
  };
  player.paused=false;
  els.simpleSave.onclick();
  await new Promise(r=>setTimeout(r,5));
  assert.deepEqual(rewinds,[true],'pause before rewinding a playing clip for export');
  assert.deepEqual(capture,[0],'recording must begin on the first frame');
  assert.ok(player.paused&&player.controls&&!els.simpleSave.disabled,'release controls if capture fails');
  els.simpleCancel.onclick();assert.equal(els.simpleAdjustTools.hidden,true);assert.equal(els.simpleAdjustQuick.hidden,true);
 }finally{globalThis.document=old;}
});

 test('manual depth gap is signed vertical image distance only, and never fills missing points',async()=>{
 const {simpleManualDepthGap,simpleCanAdjustDepth}=await import('../src/simple-judge.mjs');
 assert.equal(simpleManualDepthGap(null,{x:.5,y:.7},1001),null);
 const below=simpleManualDepthGap(.6,{x:.9,y:.7},1001),above=simpleManualDepthGap(.6,{x:.1,y:.5},1001);
 assert.equal(below.signedPixels,100);assert.equal(below.signedPercent,10);assert.equal(below.relation,'below');
 assert.equal(above.signedPixels,-100);assert.equal(above.relation,'above');
 assert.equal(simpleManualDepthGap(.6,{x:.2,y:.6},1001).relation,'level');
 assert.equal(simpleManualDepthGap(.6,{x:1.1,y:.7},1001),null);
 assert.equal(below.officialJudgment,null);assert.equal(below.anatomicalDepthVerified,false);
 const row={bottomAt:2,ascentEnd:3};
 assert.equal(simpleCanAdjustDepth({lift:'squat',rows:[row]},0,8),true);
 assert.equal(simpleCanAdjustDepth({lift:'bench',rows:[row]},0,8),false);
 assert.equal(simpleCanAdjustDepth({lift:'squat',rows:[]},0,8),false);
 assert.equal(simpleCanAdjustDepth({lift:'squat',rows:[{...row,anatomicalDepthVerified:true}]},0,8),false);
 });

test('bounded zoom and pan preserve inverse mapping to source image coordinates',async()=>{
 const {simpleZoomViewport,simpleZoomSourcePoint,simpleZoomPan}=await import('../src/simple-judge.mjs');
 const full=simpleZoomViewport();assert.deepEqual(full,{scale:1,left:0,top:0,span:1});
 const z=simpleZoomViewport(2,.5,.5);assert.deepEqual(z,{scale:2,left:.25,top:.25,span:.5});
 assert.deepEqual(simpleZoomSourcePoint(z,.75,.4),{x:.625,y:.45});
 const q=simpleZoomPan(z,.25,-.5);assert.deepEqual(q,{scale:2,left:.125,top:.5,span:.5});
 assert.deepEqual(simpleZoomPan(z,5,-5),{scale:2,left:0,top:.5,span:.5});
 assert.deepEqual(simpleZoomViewport(99,1,0),{scale:4,left:.75,top:0,span:.25});
 assert.deepEqual(simpleZoomViewport(-2),full);
 assert.equal(simpleZoomSourcePoint(q,NaN,.5),null);
});
