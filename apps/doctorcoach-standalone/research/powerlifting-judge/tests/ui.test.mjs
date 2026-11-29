import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {execFileSync} from 'node:child_process';
execFileSync(process.execPath,['scripts/build.mjs'],{cwd:new URL('../',import.meta.url)});
const html=readFileSync(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url),'utf8');
const script=html.match(/<script type="module">([\s\S]*)<\/script>/)[1];
function harness(framePixels=null){
 class Element{
  constructor(tag='div'){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.style={};this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.checked=false;this.paused=true;this.listeners={};this.readyState=2;this.videoWidth=320;this.videoHeight=480;this.currentTime=0;this.files=[];}
  get options(){return this.children;} append(...nodes){this.children.push(...nodes);} replaceChildren(...nodes){this.children=nodes;if(this.tag==='select')this.value=nodes[0]?.value??'';}
  setAttribute(k,v){this.attrs[k]=v;} removeAttribute(k){delete this.attrs[k];}
  addEventListener(k,v){this.listeners[k]=v;} getContext(){return framePixels?{drawImage(){},getImageData(){return {data:framePixels}}}:{};} getBoundingClientRect(){return {left:0,top:0,width:180,height:320};} get parentElement(){return this;}
  pause(){this.paused=true;} load(){} click(){this.onclick?.();} scrollIntoView(){}
 }
 const elements=new Map([...html.matchAll(/<([a-zA-Z][\w-]*)[^>]*\bid="([^"]+)"[^>]*>/g)].map(m=>[m[2],new Element(m[1])]));
 const lifts=['squat','bench','deadlift'].map(l=>{const e=new Element('button');e.dataset.lift=l;return e;});
 const localized=[...html.matchAll(/data-i="([^"]+)"/g)].map(m=>{const e=new Element();e.dataset.i=m[1];return e;});
 const timers=new Map();let next=0,spoken=[];const doc={documentElement:{},hidden:false,getElementById:id=>elements.get(id),querySelectorAll:s=>s==='[data-lift]'?lifts:localized,createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t),addEventListener(){}};
 const speech={speaking:false,pending:false,speak:u=>spoken.push(u.text),cancel(){}};
 const win={speechSynthesis:speech,addEventListener(){}};
 const sandbox={crypto:webcrypto,document:doc,window:win,speechSynthesis:speech,SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},navigator:{mediaDevices:{getUserMedia:async()=>{throw Error('denied');}}},performance:{now:()=>0},URL,Blob,console,setTimeout:()=>0,setInterval:fn=>{timers.set(++next,fn);return next;},clearInterval:id=>timers.delete(id),cancelAnimationFrame(){},requestAnimationFrame(fn){queueMicrotask(fn);return 1;}};
 const context=vm.createContext(sandbox);vm.runInContext(script,context);
 return {eval:code=>vm.runInContext(code,context),elements,lifts,doc,spoken,run:()=>{for(let i=0;i<1000&&timers.size;i++)for(const fn of [...timers.values()])fn();},tick:n=>{for(let i=0;i<n;i++)for(const fn of [...timers.values()])fn();}};
}
test('offline bundle initializes and runs all three demos using their real event handlers',()=>{
 const h=harness();assert.equal(h.doc.documentElement.dir,'rtl');
 for(const [i,expected] of [[0,2],[1,3],[2,1]]){h.lifts[i].click();h.elements.get('demo').click();h.run();assert.equal(Number(h.elements.get('cueCount').textContent),expected);assert.ok(Number(h.elements.get('frameCount').textContent)>0);assert.equal(h.elements.get('export').disabled,false);}
 assert.equal(h.spoken.length,0);
});
test('English switch, stop and attempt isolation',()=>{
 const h=harness();h.elements.get('language').click();assert.equal(h.doc.documentElement.dir,'ltr');
 h.lifts[1].click();h.elements.get('demo').click();h.tick(12);h.elements.get('halt').click();const count=h.elements.get('frameCount').textContent;h.run();assert.equal(h.elements.get('frameCount').textContent,count);
 h.lifts[2].click();assert.equal(h.elements.get('cueCount').textContent,'0');assert.equal(h.elements.get('frameCount').textContent,'0');
});
test('camera denial presents fallback rather than live cues',async()=>{
 const h=harness();await h.elements.get('camera').onclick();assert.match(h.elements.get('status').textContent,/מצלמה אינה זמינה/);assert.equal(h.spoken.length,0);
});
test('manual import works and invalid input is rejected without audio',async()=>{
 const h=harness();const {makeTrace}=await import('../fixtures/synthetic.mjs');const file=JSON.stringify({lift:'bench',frames:makeTrace('bench')});
 await h.elements.get('jsonFile').onchange({target:{files:[{size:file.length,text:async()=>file}],value:'x'}});
 assert.equal(h.elements.get('cueCount').textContent,'3');assert.match(h.elements.get('sourceTag').textContent,/לא מאומתות/);assert.equal(h.spoken.length,0);
 await h.elements.get('jsonFile').onchange({target:{files:[{size:4,text:async()=>'{bad'}],value:'x'}});assert.match(h.elements.get('status').textContent,/לא ניתן לקרוא/);assert.equal(h.elements.get('cueCount').textContent,'0');
});
test('pose trace import and reset are distinct from judging and do not speak',async()=>{
 const h=harness(),p=(x,y)=>({x,y,visibility:.95,presence:.95}),body=Array.from({length:33},()=>({x:.5,y:.5,visibility:0}));body[23]=p(.4,.5);body[25]=p(.4,.7);body[27]=p(.4,.9);
 const data=JSON.stringify({schema:'dc-pose-samples-v1',width:512,height:910,samples:[{t:0,poses:[body]},{t:.2,poses:[body,body]}]});
 await h.elements.get('poseImport').onchange({target:{files:[{size:data.length,text:async()=>data}],value:'x'}});
 assert.equal(h.elements.get('poseTotal').textContent,'2');assert.equal(h.elements.get('poseMeasured').textContent,'1');assert.equal(h.elements.get('poseAmbiguous').textContent,'1');assert.equal(h.elements.get('poseLeftKnee').textContent,'180.0°');
 h.elements.get('poseIndex').value='1';await h.elements.get('poseIndex').oninput();assert.equal(h.elements.get('poseLeftKnee').textContent,'—');assert.equal(h.elements.get('cueCount').textContent,'0');assert.equal(h.spoken.length,0);
 h.elements.get('reset').click();assert.equal(h.elements.get('poseTotal').textContent,'0');assert.equal(h.elements.get('poseExport').disabled,true);
});
test('invalid pose sample order is rejected',async()=>{
 const h=harness(),data=JSON.stringify({schema:'dc-pose-samples-v1',width:512,height:910,samples:[{t:1,poses:[]},{t:0,poses:[]}]});
 await h.elements.get('poseImport').onchange({target:{files:[{size:data.length,text:async()=>data}],value:''}});
 assert.match(h.elements.get('poseStatus').textContent,/לא ניתן לקרוא/);assert.equal(h.elements.get('poseTotal').textContent,'0');
});
test('synthetic pose geometry is marked separately and works without model files',()=>{
 const h=harness();h.elements.get('poseDemo').click();assert.equal(h.elements.get('poseTotal').textContent,'3');assert.match(h.elements.get('poseStatus').textContent,/מלאכותית/);assert.equal(h.elements.get('cueCount').textContent,'0');assert.equal(h.spoken.length,0);
});
test('VBT synthetic demo gives three separate measurements, no judging and resets on lift change',()=>{const h=harness();h.elements.get('vbtDemo').click();assert.equal(h.elements.get('vbtCount').textContent,'3');assert.equal(h.elements.get('vbtVerified').textContent,'3');assert.equal(h.elements.get('vbtFastest').textContent,'0.667');assert.match(h.elements.get('vbtStatus').textContent,/מלאכותיים/);assert.equal(h.spoken.length,0);h.lifts[1].click();assert.equal(h.elements.get('vbtCount').textContent,'0');});
test('uncalibrated real track cannot be fabricated from no video',()=>{const h=harness();h.elements.get('vbtAnalyze').click();assert.equal(h.elements.get('vbtVerified').textContent,'0');h.elements.get('vbtCalibrate').click();assert.equal(h.elements.get('vbtFastest').textContent,'—');assert.match(h.elements.get('vbtCalStatus').textContent,/כיול חסר/);});
test('RPE profile import then personal prediction; same load only',async()=>{const h=harness();h.lifts[1].click();const rows=['a','b','c'].flatMap((session,i)=>[{lift:'bench',loadKg:80,velocityMps:.25+i*.015,rpe:9,session,intent:true},{lift:'bench',loadKg:80,velocityMps:.65+i*.015,rpe:6,session,intent:true}]);const data=JSON.stringify({schema:'dc-rpe-profile-v1',observations:rows});await h.elements.get('rpeImport').onchange({target:{files:[{size:data.length,text:async()=>data}],value:'x'}});h.elements.get('rpeLoad').value='80';h.elements.get('rpeVelocity').value='.45';h.elements.get('rpeIntent').checked=true;h.elements.get('rpePredict').click();assert.match(h.elements.get('rpeResult').textContent,/הערכת RPE ניסיונית/);h.elements.get('rpeLoad').value='90';h.elements.get('rpePredict').click();assert.match(h.elements.get('rpeResult').textContent,/אין מספיק/);});
test('sensor comparison refuses synthetic demo and absent reference; no false velocity error',async()=>{
 const h=harness();h.elements.get('vbtDemo').click();
 const data=JSON.stringify({schema:'dc-sensor-reference-v1',lift:'squat',reps:[{id:'rep-1',start:.8,end:1.4,meanVelocityMps:.65}]});
 await h.elements.get('sensorImport').onchange({target:{files:[{size:data.length,text:async()=>data}],value:'x'}});
 h.elements.get('sensorSame').checked=true;h.elements.get('sensorAligned').checked=true;h.elements.get('sensorCompare').click();assert.equal(h.elements.get('sensorPairs').textContent,'0');assert.equal(h.elements.get('sensorError').textContent,'—');assert.equal(h.elements.get('sensorExport').disabled,true);
});

test('real-model offline UI refuses no video, requires confirmation and invalidates on seek',async()=>{
 const w=180,h=320,a=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,d=Math.hypot(x-90,y-160);a[i]=d<26?180:30;a[i+1]=d<8?210:48;a[i+2]=d<26?65:36;a[i+3]=255;}
 const harn=harness(a),e=harn.elements;
 await e.get('barRealScan').onclick();assert.match(e.get('barScanStatus').textContent,/נדרש פריים/);assert.equal(e.get('track').disabled,true);
 e.get('videoFile').onchange({target:{files:[new Blob(['fake-video'])],value:'x'}});const v=e.get('player');v.videoWidth=w;v.videoHeight=h;v.readyState=2;v.paused=true;
 await e.get('barRealScan').onclick();assert.ok(e.get('barSelect').options.length>1);assert.equal(e.get('barConfirm').disabled,true);assert.equal(e.get('track').disabled,true);
 e.get('barSelect').value='1';e.get('barSelect').onchange();assert.equal(e.get('barConfirm').disabled,false);assert.equal(e.get('track').disabled,true);
 v.currentTime=.5;v.listeners.seeking();assert.equal(e.get('barConfirm').disabled,true);assert.equal(e.get('track').disabled,true);assert.equal(e.get('vbtVerified').textContent,'0');
});

test('hybrid offline UI refuses no video, requires confirmation and invalidates on seek',async()=>{
 const w=180,h=320,a=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,d=Math.hypot(x-90,y-160);a[i]=d<26?180:30;a[i+1]=d<8?210:48;a[i+2]=d<26?65:36;a[i+3]=255;}
 const harn=harness(a),e=harn.elements;
 await e.get('barHybridScan').onclick();assert.match(e.get('barScanStatus').textContent,/נדרש פריים/);assert.equal(e.get('track').disabled,true);
 e.get('videoFile').onchange({target:{files:[new Blob(['fake-video'])],value:'x'}});const v=e.get('player');v.videoWidth=w;v.videoHeight=h;v.readyState=2;v.paused=true;
 await e.get('barHybridScan').onclick();assert.ok(e.get('barSelect').options.length>1);assert.equal(e.get('barConfirm').disabled,true);assert.equal(e.get('track').disabled,true);
 e.get('barSelect').value='1';e.get('barSelect').onchange();assert.equal(e.get('barConfirm').disabled,false);assert.equal(e.get('track').disabled,true);
 v.currentTime=.5;v.listeners.seeking();assert.equal(e.get('barConfirm').disabled,true);assert.equal(e.get('track').disabled,true);assert.equal(e.get('vbtVerified').textContent,'0');
});

test('performance UI synthetic review, plot and set loss reset with source change',()=>{
 const h=harness(),e=h.elements;
 assert.equal(e.get('perfExport').disabled,true);e.get('vbtDemo').click();
 assert.equal(e.get('perfRows').children.length,3);assert.equal(e.get('perfPlot').hidden,false);assert.equal(e.get('perfGraph').children.length,16);
 assert.match(e.get('perfStatus').textContent,/מלאכותית/);assert.match(e.get('perfSet').textContent,/40%/);
 e.get('perfSelect').value='rep-3';e.get('perfSelect').onchange();assert.equal(e.get('perfSelect').value,'rep-3');assert.equal(e.get('perfExport').disabled,false);
 h.lifts[1].click();assert.equal(e.get('perfRows').children.length,0);assert.equal(e.get('perfPlot').hidden,true);assert.equal(e.get('perfExport').disabled,true);
});
test('artificial slowdown example highlights window but cannot become RPE sensor draft',()=>{
 const h=harness(),e=h.elements;e.get('perfSlowDemo').click();assert.equal(e.get('perfRows').children.length,1);assert.match(e.get('perfSlowdown').textContent,/60%/);assert.equal(e.get('perfPlot').hidden,false);
 e.get('perfLastRep').checked=true;e.get('perfLastRep').onchange();assert.equal(e.get('perfCopySensor').disabled,true);e.get('perfCopySensor').click();assert.equal(e.get('rpeVelocity').value,'');
});
test('biomechanics demo draws observed 2D paths and joint values; compares and resets',()=>{
 const h=harness(),e=h.elements;e.get('bioDemo').click();assert.match(e.get('bioStatus').textContent,/מלאכותית/);assert.match(e.get('bioMetrics').textContent,/4.5 cm/);assert.equal(e.get('bioPathPlot').hidden,false);assert.equal(e.get('bioAnglePlot').hidden,false);assert.ok(e.get('bioPathGraph').children.length>3);assert.ok(e.get('bioAngleGraph').children.length>7);
 e.get('bioCompare').value='rep-2';e.get('bioCompare').onchange();assert.match(e.get('bioComparison').textContent,/RMS/);assert.match(e.get('bioComparison').textContent,/זוגות/);assert.equal(e.get('bioPathGraph').children.filter(n=>n.tag==='polyline').length,2);
 e.get('bioJoint').value='torsoLean';e.get('bioJoint').onchange();assert.match(e.get('bioPoseStatus').textContent,/°/);
 e.get('language').click();assert.match(e.get('bioStatus').textContent,/Artificial/);assert.match(e.get('bioMetrics').textContent,/Horizontal range/);assert.equal(h.spoken.length,0);e.get('vbtDemo').click();assert.equal(e.get('bioPathPlot').hidden,true);assert.equal(e.get('bioAnglePlot').hidden,true);h.lifts[1].click();assert.equal(e.get('bioExport').disabled,true);
});
test('validation panel excludes artificial data, rejects malformed reference and clears on source change',async()=>{
 const h=harness(),e=h.elements;assert.equal(e.get('valFile').disabled,true);e.get('bioDemo').click();assert.match(e.get('valStatus').textContent,/הדגמה בלבד/);assert.equal(e.get('valExport').disabled,true);
 e.get('videoFile').onchange({target:{files:[new Blob(['private-video'])],value:'x'}});assert.equal(e.get('valFile').disabled,false);assert.match(e.get('valStatus').textContent,/כיסוי בלבד/);
 const ref=JSON.stringify({schema:'dc-angle-reference-v1',samples:[{t:1,angles:{leftKnee:100}}]});
 await e.get('valFile').onchange({target:{files:[{size:ref.length,text:async()=>ref}],value:'x'}});assert.match(e.get('valCompareStatus').textContent,/ייחוס נטען/);e.get('valSame').checked=true;e.get('valBlind').checked=true;e.get('valBlind').onchange();assert.match(e.get('valCompareStatus').textContent,/אין התאמות/);assert.equal(e.get('valRows').children.length,0);
 e.get('videoFile').onchange({target:{files:[new Blob(['other-video'])],value:'x'}});assert.equal(e.get('valSame').checked,false);assert.equal(e.get('valBlind').disabled,true);assert.match(e.get('valCompareStatus').textContent,/טרם יובא/);
 await e.get('valFile').onchange({target:{files:[{size:4,text:async()=>'{bad'}],value:'x'}});assert.match(e.get('valCompareStatus').textContent,/אינו תקין/);
});
test('dataset-informed shortlist still requires manual confirmation and invalidates after seek',async()=>{
 const w=180,h=320,a=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,d=Math.hypot(x-90,y-160);a[i]=d<26?180:30;a[i+1]=d<8?210:48;a[i+2]=d<26?65:36;a[i+3]=255;}
 const harn=harness(a),e=harn.elements;await e.get('barDatasetScan').onclick();assert.equal(e.get('barConfirm').disabled,true);e.get('videoFile').onchange({target:{files:[new Blob(['fake-video'])],value:'x'}});const v=e.get('player');v.videoWidth=w;v.videoHeight=h;v.readyState=2;v.paused=true;
 await e.get('barDatasetScan').onclick();assert.ok(e.get('barSelect').options.length>1);assert.equal(e.get('track').disabled,true);assert.equal(e.get('barConfirm').disabled,true);e.get('barSelect').value='1';e.get('barSelect').onchange();assert.equal(e.get('barConfirm').disabled,false);v.currentTime=.5;v.listeners.seeking();assert.equal(e.get('barConfirm').disabled,true);
});
test('pose coverage describes relevant same-side joints and clears with lift',()=>{
 const h=harness(),e=h.elements;e.get('poseDemo').click();assert.match(e.get('poseLiftCoverage').textContent,/כיסוי מפרקים/);assert.match(e.get('poseLiftCoverageDetail').textContent,/שני הצדדים/);h.lifts[1].click();assert.match(e.get('poseLiftCoverage').textContent,/0\/0/);e.get('language').click();assert.match(e.get('poseLiftCoverage').textContent,/Lift-relevant/);
});
test('motion review shows explicitly artificial candidates and resets on change of lift',()=>{
 const h=harness(),e=h.elements;assert.equal(e.get('motionAnalyze').disabled,true);e.get('vbtDemo').click();assert.equal(e.get('motionAnalyze').disabled,false);e.get('motionAnalyze').click();assert.match(e.get('motionStatus').textContent,/מלאכותית/);assert.ok(e.get('motionRows').children.length>0);assert.equal(e.get('motionExport').disabled,false);h.lifts[1].click();assert.equal(e.get('motionExport').disabled,true);assert.equal(e.get('motionRows').children.length,0);e.get('language').click();assert.match(e.get('motionStatus').textContent,/Track a local video/);
});

test('benchmark UI keeps clip-specific blind labels, refuses wrong clip, compares and resets',async()=>{
 const h=harness(),e=h.elements,v=e.get('player');v.duration=3;v.videoWidth=180;v.videoHeight=320;
 assert.equal(e.get('bbExportRef').disabled,true);assert.equal(e.get('bbExportTrace').disabled,true);
 e.get('videoFile').onchange({target:{files:[new Blob(['benchmark-video'])],value:'x'}});
 await h.eval("setTechniqueFile(new Blob(['benchmark-video']))");
 e.get('annotationSession').value='R01';e.get('annotationVisibility').value='visible';v.currentTime=.5;e.get('annotationAdd').click();v.listeners.click({clientX:90,clientY:160});
 v.currentTime=1;e.get('annotationAdd').click();v.listeners.click({clientX:90,clientY:160});
 e.get('bbBlind').checked=e.get('bbPlan').checked=true;e.get('bbPlan').listeners.input();assert.equal(e.get('bbExportRef').disabled,false);
 const ref=h.eval("makeBarBenchmarkReference(bbMeta(),bbDraftForReviewer(),{reviewer:'R01',blind:true,preselected:true})");assert.equal(ref.labels.length,2);
 // Synthetic observations injected into the real bundled UI, not a video decoder simulation.
 h.eval("exposeTechnique();source='bar';frames=[{t:.5,tracked:true,metricEligible:true,x:.5,barY:.5},{t:1,tracked:true,metricEligible:false,x:.5,barY:.5}];renderTracking()");assert.equal(e.get('bbExportRef').disabled,true);assert.equal(e.get('bbExportTrace').disabled,false);
 const importRef=async value=>{const data=JSON.stringify(value);await e.get('bbImport').onchange({target:{files:[{size:data.length,text:async()=>data}],value:'x'}});};
 await importRef({...ref,recordingSha256:'b'.repeat(64)});assert.equal(e.get('bbCompare').disabled,true);
 await importRef(ref);assert.equal(e.get('bbCompare').disabled,false);e.get('bbCompare').click();assert.equal(e.get('bbExportReport').disabled,false);assert.match(e.get('bbResult').textContent,/50.0%/);e.get('language').click();assert.match(e.get('bbResult').textContent,/Accuracy among eligible/);
 h.lifts[1].click();assert.equal(e.get('bbExportReport').disabled,true);assert.equal(e.get('bbCompare').disabled,true);assert.equal(e.get('bbResult').textContent,'');assert.equal(e.get('bbBlind').checked,false);
});

test('Smart Hub 4.0 is an explicit tracking option, retains mode at checkpoint and clears on source change',async()=>{
 const {contextFrame,CONTEXT_FIXTURE:C}=await import('../fixtures/context-recovery.mjs');const h=harness(contextFrame({x:90,y:160,variant:11})),e=h.elements,v=e.get('player');
 e.get('videoFile').onchange({target:{files:[new Blob(['context-engineering'])],value:'x'}});v.duration=4;v.videoWidth=C.width;v.videoHeight=C.height;v.paused=true;
 e.get('trackMode').value='context';e.get('trackMode').onchange();v.listeners.click({clientX:90,clientY:160});assert.equal(e.get('track').disabled,false);assert.equal(h.eval('tracker instanceof ContextRecoveryHubTracker'),true);assert.equal(h.eval('barSeedMethod'),'manual-context-recovery');
 h.eval("smartLostAt=.5;renderTracking()");assert.equal(e.get('smartAdvance').disabled,false);e.get('smartAdvance').click();assert.equal(e.get('trackMode').value,'context');assert.equal(v.currentTime,.75);
 h.lifts[1].click();assert.equal(h.eval('tracker'),null);assert.equal(e.get('smartAdvance').disabled,true);
});
test('Smart Hub 5.0 selection, trace transform and pose review remain scoped to current recording',async()=>{
 const {affineFrame,AFFINE_FIXTURE:C}=await import('../fixtures/affine-recovery.mjs'),h=harness(affineFrame({x:90,y:160})),e=h.elements,v=e.get('player');e.get('videoFile').onchange({target:{files:[new Blob(['affine-engineering'])],value:'x'}});v.duration=3;v.videoWidth=C.width;v.videoHeight=C.height;v.paused=true;v.playbackRate=1;
 e.get('trackMode').value='affine';e.get('trackMode').onchange();v.listeners.click({clientX:90,clientY:160});assert.equal(e.get('track').disabled,false);assert.equal(h.eval('tracker instanceof AffineRecoveryHubTracker'),true);assert.equal(h.eval('barSeedMethod'),'manual-affine');
 h.eval("source='bar';frames=[{t:.2,tracked:true,metricEligible:true,x:.5,barY:.6,transform:{angle:0,sx:1,sy:1},seedMethod:'manual-affine'},{t:.4,tracked:false,metricEligible:false,x:null,barY:null,seedMethod:'manual-affine'},{t:.6,tracked:true,metricEligible:true,x:.5,barY:.45,transform:{angle:90,sx:.8,sy:1},seedMethod:'manual-affine',recovered:true,breakBefore:true}];renderTracking()");assert.equal(e.get('affineExport').disabled,false);assert.match(e.get('affineStatus').textContent,/0 \/ 90/);assert.match(e.get('affinePoseStatus').textContent,/לא זמין: 1/);e.get('language').click();assert.match(e.get('affinePoseStatus').textContent,/Unavailable: 1/);
 h.eval('affinePreviousPlaybackRate=1;v.playbackRate=.5;stopTrack()');assert.equal(v.playbackRate,1);h.lifts[1].click();assert.equal(e.get('affineExport').disabled,true);assert.equal(e.get('affinePoseStatus').textContent,'');
});
test('Smart Hub 6.0 selects frozen plate memory, reports missing segments and resets by recording',async()=>{
 const {affineFrame,AFFINE_FIXTURE:C}=await import('../fixtures/affine-recovery.mjs'),h=harness(affineFrame({x:90,y:160})),e=h.elements,v=e.get('player');e.get('videoFile').onchange({target:{files:[new Blob(['plate-memory-engineering'])],value:'x'}});v.duration=3;v.videoWidth=C.width;v.videoHeight=C.height;v.paused=true;v.playbackRate=1;
 e.get('trackMode').value='plate-memory';e.get('trackMode').onchange();v.listeners.click({clientX:90,clientY:160});assert.equal(e.get('track').disabled,false);assert.equal(h.eval('tracker instanceof PlateMemoryHubTracker'),true);assert.equal(h.eval('barSeedMethod'),'manual-plate-memory');
 h.eval("source='bar';frames=[{t:.2,tracked:true,metricEligible:true,x:.5,barY:.6,seedMethod:'manual-plate-memory'},{t:.4,tracked:false,metricEligible:false,x:null,barY:null,seedMethod:'manual-plate-memory'},{t:.6,tracked:true,metricEligible:true,x:.5,barY:.45,seedMethod:'manual-plate-memory',recovered:true,breakBefore:true,memoryRecovery:true}];renderTracking()");assert.equal(e.get('plateMemoryExport').disabled,false);assert.match(e.get('plateMemoryStatus').textContent,/2 \/ 3/);e.get('language').click();assert.match(e.get('plateMemoryStatus').textContent,/Plate-memory reacquisitions: 1/);assert.equal(e.get('affineExport').disabled,true);
 h.lifts[1].click();assert.equal(e.get('plateMemoryExport').disabled,true);assert.equal(e.get('plateMemoryPose').textContent,'');
});
test('18.0 set report updates with demo, language, local missing data and lift reset',()=>{
 const h=harness(),e=h.elements;
 e.get('vbtDemo').click();
 assert.match(e.get('setReviewStatus').textContent,/מועמדות שלמות: 3/);
 assert.equal(e.get('setReviewRows').children.length,3);assert.equal(e.get('setReviewExport').disabled,false);
 e.get('language').click();assert.match(e.get('setReviewStatus').textContent,/Artificial example · Complete candidates: 3/);
 h.lifts[1].click();assert.equal(e.get('setReviewExport').disabled,true);
 h.eval("source='bar';mediaMode='file';frames=syntheticVbtTrace().frames.map(f=>({...f,metricEligible:true}));frames[28].tracked=false;renderTracking()");
 assert.match(e.get('setReviewStatus').textContent,/Complete candidates: 2/);
 h.eval('tracking=true;renderTracking()');assert.equal(e.get('setReviewExport').disabled,true);
});
test('19.0 fusion demo separates intact, gap-supported and pose-only, bilingual UI and reset',()=>{
 const h=harness(),e=h.elements;
 e.get('repFusionDemo').click();
 assert.equal(e.get('repFusionBarCount').textContent,'1');assert.equal(e.get('repFusionGapCount').textContent,'1');
 assert.equal(e.get('repFusionOnlyCount').textContent,'1');assert.equal(e.get('repFusionRows').children.length,3);
 assert.equal(e.get('repFusionExport').disabled,false);
 e.get('language').click();assert.match(e.get('repFusionStatus').textContent,/Artificial example · Candidates with bar evidence: 2/);
 e.get('repFusionExit').click();assert.equal(e.get('repFusionExport').disabled,true);
 e.get('repFusionDemo').click();h.lifts[1].click();assert.equal(e.get('repFusionExport').disabled,true);
 e.get('repFusionDemo').click();assert.equal(e.get('repFusionGapCount').textContent,'1');
 h.eval("repFusionExample=null;source='bar';mediaMode='file';frames=syntheticRepFusion(lift).frames;poseSamples=syntheticRepFusion(lift).poseSamples;poseSource='imported-unverified';renderTracking()");
 assert.equal(e.get('repFusionGapCount').textContent,'0');
 h.eval("poseSource='local-model';v.videoWidth=320;v.videoHeight=480;renderPose()");assert.equal(e.get('repFusionGapCount').textContent,'1');
 h.eval('tracking=true;renderTracking()');assert.equal(e.get('repFusionExport').disabled,true);
});
test('20.0 continuous demo compares both methods without combining counts, bilingual and reset',()=>{
 const h=harness(),e=h.elements;e.get('continuousRepDemo').click();
 assert.equal(e.get('repMotionMode').value,'turning-points');assert.match(e.get('repMotionCompare').textContent,/0 → 3/);
 assert.equal(e.get('repFusionGapCount').textContent,'1');assert.equal(e.get('repFusionOnlyCount').textContent,'1');
 e.get('repMotionMode').value='plateau';e.get('repMotionMode').onchange();
 assert.equal(e.get('repFusionGapCount').textContent,'0');assert.equal(e.get('repFusionOnlyCount').textContent,'0');
 assert.match(e.get('repMotionCompare').textContent,/0 → 3/);
 e.get('repMotionMode').value='turning-points';e.get('repMotionMode').onchange();
 e.get('language').click();assert.match(e.get('repMotionCompare').textContent,/Body candidates · 19.0 vs 20.0/);
 assert.equal(e.get('repFusionGapCount').textContent,'1');h.lifts[1].click();
 assert.equal(e.get('repFusionExport').disabled,true);assert.equal(e.get('repMotionCompare').textContent,'');
});
test('21.0 adaptive action reuses baseline, samples requested timestamps at 768 and resets',async()=>{
 const h=harness(),e=h.elements;
 h.eval("mediaMode='file';poseSource='local-model';const aq=syntheticRepFusion('squat',{continuous:true});poseBaseline=aq.poseSamples.map(s=>s.t===1.8?{...s,status:'low-confidence',points:[],angles:{},personCount:1}:s);poseSamples=poseBaseline.slice();poseModel={};v.duration=5;v.currentTime=3.8;v.seeking=false;seekPose=async at=>{v.currentTime=at;};const sampledSizes=[];poseSample=(model,at,size)=>{sampledSizes.push(size);const found=aq.poseSamples.find(s=>s.t===at);return found??{t:at,status:'no-pose',points:[],angles:{},personCount:0};};setTimeout=(fn)=>{fn();return 1;};");
 await e.get('poseAdaptiveScan').onclick();
 assert.equal(h.eval('poseAdaptiveReport.recovered'),1);assert.ok(h.eval('sampledSizes.every(s=>s===768)'));
 assert.match(e.get('poseAdaptiveStatus').textContent,/דגימות בסיס שהושבו: 1/);
 e.get('language').click();assert.match(e.get('poseAdaptiveStatus').textContent,/Recovered base samples: 1/);
 h.lifts[1].click();assert.match(e.get('poseAdaptiveStatus').textContent,/No adaptive scan yet/);
});
test('22.0 focused action runs two actual-shaped crop requests for missing single-person sample, local reset',async()=>{
 const h=harness(),e=h.elements;
 h.eval("mediaMode='file';poseSource='local-model';const sq22=syntheticRepFusion('squat',{continuous:true});poseBaseline=sq22.poseSamples.map(s=>s.t===1.8?{...s,points:s.points.map((p,i)=>[25,26].includes(i)?null:p),angles:{...s.angles,leftKnee:null,rightKnee:null}}:s);poseSamples=poseBaseline.slice();poseModel={};v.duration=5;v.currentTime=3.8;v.seeking=false;seekPose=async at=>{v.currentTime=at;};poseSample=(model,at,size)=>poseBaseline.find(s=>s.t===at)??{t:at,status:'no-pose',points:[],angles:{},personCount:0};const crops22=[];poseCropSample=(model,at,variant)=>{crops22.push(variant.id);return sq22.poseSamples.find(s=>s.t===at);};setTimeout=fn=>{fn();return 1;};");
 await e.get('poseSmartScan').onclick();
 assert.equal(h.eval('poseSmartReport.recovered'),1);assert.equal(h.eval('poseSmartReport.attempts'),2);
 assert.match(e.get('poseSmartStatus').textContent,/דגימות שהושבו בהסכמה בין הגדלות: 1/);
 e.get('language').click();assert.match(e.get('poseSmartStatus').textContent,/Recovered by two-scale agreement: 1/);
 h.lifts[1].click();assert.match(e.get('poseSmartStatus').textContent,/No focused scan yet/);
});
test('23.0 complementary-side demo exposes matched and single counts without double-counting, bilingual and reset',()=>{
 const h=harness(),e=h.elements;e.get('dualRepDemo').click();
 assert.equal(e.get('repMotionMode').value,'dual-side');assert.match(e.get('repDualCompare').textContent,/התאמות דו־צדדיות: 1/);
 assert.match(e.get('repDualCompare').textContent,/צד אחד בלבד: 2/);assert.equal(e.get('repFusionGapCount').textContent,'1');
 e.get('language').click();assert.match(e.get('repDualCompare').textContent,/Bilateral matches: 1/);
 e.get('repMotionMode').value='turning-points';e.get('repMotionMode').onchange();assert.equal(e.get('repDualCompare').textContent,'');
 h.lifts[1].click();assert.equal(e.get('repFusionExport').disabled,true);
});
test('23.0 no usable side after adaptive scan remains no observations rather than invalid provenance',()=>{
 const h=harness();
 h.eval("mediaMode='file';poseSource='local-model';poseSamples=[{t:0,status:'no-pose',personCount:0,points:[],angles:{}},{t:.2,status:'no-pose',personCount:0,points:[],angles:{}}];poseBaseline=poseSamples.slice();poseAdaptiveReport={side:null};$('repMotionMode').value='dual-side';");
 assert.equal(h.eval('currentRepFusion().poseStatus'),'no-observations');
 assert.equal(h.eval('currentRepFusion().poseCandidateCount'),0);
});
test('24.0 marked region is tied to paused frame, scope stops on cut and clears on recording change',async()=>{
 const h=harness(),e=h.elements;h.eval("mediaMode='file';v.duration=2;v.currentTime=0;v.seeking=false;poseModel={};");
 e.get('scopeMark').click();h.eval("scopeCapture(.2,.1);scopeCapture(.8,.95)");
 assert.equal(e.get('scopeScan').disabled,false);assert.match(e.get('scopeStatus').textContent,/אזור נבחר/);
 h.eval("seekPose=async at=>{v.currentTime=at;};const pp24=syntheticRepFusion('squat').poseSamples[0].points;scopeRawPose=(model,crop)=>crop?[pp24.map(p=>p?{...p,x:(p.x*v.videoWidth-crop.x)/crop.w,y:(p.y*v.videoHeight-crop.y)/crop.h}:null)]:[pp24];scopeImageSignature=()=>makeSceneSignature(new Uint8Array(2304).fill(v.currentTime<.4?40:220));setTimeout=fn=>{fn();return 1;};");
 await e.get('scopeScan').onclick();
 assert.equal(h.eval('poseScopeReport.accepted'),2);assert.equal(h.eval('poseScopeReport.stopReason'),'possible-scene-cut');
 assert.equal(e.get('scopeScan').disabled,true);e.get('language').click();assert.match(e.get('scopeStatus').textContent,/Possible scene cut/);
 h.lifts[1].click();assert.match(e.get('scopeStatus').textContent,/No region selected/);
});
test('24.0 marking across different paused frame invalidates the region',()=>{
 const h=harness(),e=h.elements;h.eval("mediaMode='file';v.currentTime=0;v.seeking=false;");e.get('scopeMark').click();
 h.eval("scopeCapture(.2,.1);v.currentTime=.2;scopeCapture(.8,.9)");assert.equal(e.get('scopeScan').disabled,true);
 assert.equal(h.eval('poseScope'),null);
});
test('24.0 scoped fusion exports only eligible target interval and retains scope provenance',()=>{
 const h=harness();h.eval("mediaMode='file';poseSource='local-model';source='bar';const a24=syntheticRepFusion('squat');frames=a24.frames;poseSamples=a24.poseSamples.map(s=>({...s,scopeAccepted:true}));poseScopeReport={start:0,eligibleEnd:null,stopReason:'scope-reselection-required'};$('repMotionMode').value='dual-side';");
 const r=h.eval('currentRepFusion()');assert.equal(r.barCompleteCount,0);assert.ok(r.athleteScope);
});
test('25.0 advanced lock uses both crops, reports crowd evidence, stops at cut, and resets',async()=>{
 const h=harness(),e=h.elements;h.eval("mediaMode='file';v.duration=2;v.currentTime=0;v.seeking=false;poseModel={};personModel={};");
 assert.equal(e.get('scopeLockScan').disabled,true);
 e.get('scopeMark').click();h.eval("scopeCapture(.2,.05);scopeCapture(.8,.98)");
 h.eval("seekPose=async at=>{v.currentTime=at;};const pp25=syntheticRepFusion('squat').poseSamples[0].points;scopeRawPose=(model,crop)=>crop?[pp25.map(p=>p?{...p,x:(p.x*v.videoWidth-crop.x)/crop.w,y:(p.y*v.videoHeight-crop.y)/crop.h}:null)]:[pp25];scopePersonBoxes=()=>[{x:.25,y:.1,w:.5,h:.85,score:.9},{x:.01,y:.05,w:.12,h:.6,score:.99}];scopeImageSignature=()=>makeSceneSignature(new Uint8Array(2304).fill(v.currentTime<.4?40:220));setTimeout=fn=>{fn();return 1;};");
 await e.get('scopeLockScan').onclick();assert.equal(h.eval('poseScopeReport.mode'),'detector-assisted');assert.equal(h.eval('poseScopeReport.accepted'),2);assert.equal(h.eval('poseScopeReport.maxDetectedPeople'),2);assert.equal(h.eval('poseScopeReport.stopReason'),'possible-scene-cut');assert.equal(e.get('scopeLockScan').disabled,true);
 e.get('scopeClear').click();assert.equal(e.get('scopeLockScan').disabled,true);assert.equal(h.eval('poseScopeReport'),null);
});
test('26.0 smart tracking confirms short loss, leaves missing slots, and reports recovery in both languages',async()=>{
 const h=harness(),e=h.elements;h.eval("mediaMode='file';v.duration=1.2;v.currentTime=0;v.seeking=false;poseModel={};personModel={};");
 assert.equal(e.get('scopeTrackScan').disabled,true);
 e.get('scopeMark').click();h.eval("scopeCapture(.15,.05);scopeCapture(.85,.98)");
 h.eval("seekPose=async at=>{v.currentTime=at;};const pp26=syntheticRepFusion('squat').poseSamples[0].points;scopeRawPose=(model,crop)=>crop?[pp26.map(p=>p?{...p,x:(p.x*v.videoWidth-crop.x)/crop.w,y:(p.y*v.videoHeight-crop.y)/crop.h}:null)]:[pp26];scopePersonBoxes=()=>Math.abs(v.currentTime-.4)<.01?[]:[{x:.25,y:.1,w:.5,h:.85,score:.9},{x:.19,y:.36,w:.11,h:.24,score:.72}];scopeImageSignature=()=>makeSceneSignature(new Uint8Array(2304).fill(40));setTimeout=fn=>{fn();return 1;};");
 await e.get('scopeTrackScan').onclick();assert.equal(h.eval('poseScopeReport.mode'),'smart-tracking');assert.equal(h.eval('poseScopeReport.recovered'),1);assert.equal(h.eval('poseScopeReport.accepted'),4);assert.equal(h.eval('poseSamples[2].scopeAccepted'),false);assert.equal(h.eval('poseSamples[3].scopeReason'),'recovery-confirming');
 assert.match(e.get('scopeStatus').textContent,/חידושי מעקב מאומתים: 1/);e.get('language').click();assert.match(e.get('scopeStatus').textContent,/Confirmed reacquisitions: 1/);
 e.get('scopeClear').click();assert.equal(e.get('scopeTrackScan').disabled,true);assert.equal(h.eval('poseScopeReport'),null);
});
test('27.0 lift-specific bench action requests both quarter-turn paths, restores coordinates and labels focused evidence',async()=>{
 const h=harness(),e=h.elements;h.lifts[1].click();h.eval("mediaMode='file';v.duration=.8;v.currentTime=0;v.seeking=false;poseModel={};personModel={};");
 assert.equal(e.get('scopeLiftScan').disabled,true);e.get('scopeMark').click();h.eval("scopeCapture(.1,.08);scopeCapture(.9,.98)");
 h.eval("seekPose=async at=>{v.currentTime=at;};const arm27=Array(33).fill(null);for(const [i,x,y] of [[11,.64,.51],[23,.29,.51],[13,.67,.44],[15,.68,.30]])arm27[i]={x,y,visibility:1,presence:1};const rotations27=[];scopeRawPose=(model,crop,maxSide,rotation=0)=>{rotations27.push(rotation);if(rotation!==90)return [];return [arm27.map(p=>{if(!p)return null;const x=(p.x*v.videoWidth-crop.x)/crop.w,y=(p.y*v.videoHeight-crop.y)/crop.h;return {...p,x:1-y,y:x};})];};scopePersonBoxes=()=>[{x:.17,y:.27,w:.58,h:.43,score:.92}];scopeImageSignature=()=>makeSceneSignature(new Uint8Array(2304).fill(40));setTimeout=fn=>{fn();return 1;};");
 await e.get('scopeLiftScan').onclick();assert.equal(h.eval('poseScopeReport.mode'),'lift-aware-tracking');assert.equal(h.eval('poseScopeReport.focusedUpperBody'),4);assert.equal(h.eval('poseScopeReport.fullBodyAccepted'),0);assert.equal(h.eval('rotations27.filter(x=>x===-90).length'),8);assert.equal(h.eval('rotations27.filter(x=>x===90).length'),8);
 assert.match(e.get('scopeStatus').textContent,/מדידות יד ממוקדות: 4/);e.get('language').click();assert.match(e.get('scopeStatus').textContent,/Focused arm observations: 4/);e.get('scopeClear').click();assert.equal(e.get('scopeLiftScan').disabled,true);assert.equal(h.eval('poseScopeReport'),null);
});
test('28.0 bench review marker scan, same-frame manual observations, bilingual display and source reset',async()=>{
 const h=harness(),e=h.elements;h.lifts[1].click();assert.equal(e.get('benchPanel').hidden,false);assert.equal(e.get('benchScan').disabled,true);
 h.eval("mediaMode='file';v.duration=.8;v.currentTime=0;v.seeking=false;v.videoWidth=180;v.videoHeight=320;seekPose=async at=>{v.currentTime=at;};setTimeout=fn=>{fn();return 1;};imageData=()=>{canvas.width=180;canvas.height=320;const a=new Uint8Array(180*320*4);for(let y=0;y<320;y++)for(let x=0;x<180;x++){const k=(y*180+x)*4,p=Math.abs(x-120)<=5&&Math.abs(y-(120+Math.round(v.currentTime*20)))<=5;a.set(p?[245,111,20,255]:[45,49,55,255],k);}return a;};renderBench();");
 e.get('benchMark').click();h.eval("benchCapture(120/180,120/320)");assert.equal(e.get('benchScan').disabled,false);await e.get('benchScan').onclick();assert.equal(h.eval('benchMarkerRows.length'),8);assert.equal(h.eval('benchMarkerRows.filter(r=>r.valid).length'),8);
 e.get('benchAssessment').value='obscured';e.get('benchSurfaceMark').click();assert.equal(h.eval('benchSurfaces.length'),1);assert.equal(h.eval('benchSurfaces[0].projectedGap'),null);
 e.get('benchSide').value='left';e.get('benchElbowMark').click();h.eval("benchCapture(.4,.4);benchCapture(.6,.4);benchCapture(.6,.2)");assert.equal(h.eval('benchElbows[0].angle'),90);
 assert.match(e.get('benchManualSummary').textContent,/90\.0°/);e.get('language').click();assert.match(e.get('benchStatus').textContent,/Valid marker observations: 8\/8/);
 h.lifts[0].click();assert.equal(e.get('benchPanel').hidden,true);assert.equal(h.eval('benchMarkerRows.length'),0);assert.equal(h.eval('benchSurfaces.length'),0);
});
test('29.0 grayscale bench review preserves separate manual checkpoints and resets on source change',async()=>{
 const h=harness(),e=h.elements;h.lifts[1].click();
 h.eval("mediaMode='file';v.duration=.4;v.currentTime=0;v.seeking=false;v.videoWidth=180;v.videoHeight=320;seekPose=async at=>{v.currentTime=at;};setTimeout=fn=>{fn();return 1;};imageData=()=>{canvas.width=180;canvas.height=320;const a=new Uint8Array(180*320*4);for(let y=0;y<320;y++)for(let x=0;x<180;x++){const k=(y*180+x)*4,dx=x-110,dy=y-120,p=Math.abs(dx)<=10&&Math.abs(dy)<=10?((dx*31+dy*17+dx*dy*13+10000)%170+170)%170+60:40;a.set([p,p,p,255],k);}return a;};renderBench();");
 e.get('benchFeatureMark').click();h.eval("benchCapture(110/180,120/320)");await e.get('benchScan').onclick();assert.equal(h.eval('benchMarkerRows.length'),12);assert.equal(h.eval('benchMarkerMode'),'grayscale');assert.equal(h.eval('benchMarkerRows.every(r=>r.valid)'),true);
 h.eval("v.duration=.8;v.currentTime=.5;renderBench();");assert.equal(e.get('benchFeatureCheckpoint').disabled,false);
 e.get('benchFeatureCheckpoint').click();h.eval("benchCapture(110/180,120/320)");await e.get('benchScan').onclick();assert.equal(h.eval('benchMarkerRows[12].breakBefore'),true);assert.equal(h.eval('benchMarkerRows[12].segment'),1);assert.equal(h.eval('benchReport().markerSegments'),2);
 e.get('language').click();assert.match(e.get('benchStatus').textContent,/Grayscale texture.*Tracking segments: 2/);
 h.lifts[0].click();assert.equal(h.eval('benchMarkerMode'),null);assert.equal(h.eval('benchMarkerRows.length'),0);
});
test('30.0 adaptive bench UI retains actual gaps, separates recovery and resets',async()=>{
 const h=harness(),e=h.elements;h.lifts[1].click();
 h.eval("mediaMode='file';v.duration=1;v.currentTime=0;v.seeking=false;v.videoWidth=180;v.videoHeight=320;seekPose=async at=>{v.currentTime=at;};setTimeout=fn=>{fn();return 1;};imageData=()=>{canvas.width=180;canvas.height=320;const a=new Uint8Array(180*320*4),i=Math.round(v.currentTime*30),cy=i<15?120+i:138;for(let y=0;y<320;y++)for(let x=0;x<180;x++){const k=(y*180+x)*4,dx=x-110,dy=y-cy,p=(i<15||i>=18)&&Math.abs(dx)<=10&&Math.abs(dy)<=10?((dx*31+dy*17+dx*dy*13+10000)%170+170)%170+60:40;a.set([p,p,p,255],k);}return a;};renderBench();");
 e.get('benchAdaptiveMark').click();h.eval("benchCapture(110/180,120/320)");await e.get('benchScan').onclick();
 assert.equal(h.eval('benchMarkerRows.length'),30);assert.equal(h.eval('benchMarkerMode'),'adaptive');
 assert.equal(h.eval('benchMarkerRows.slice(15,20).every(r=>!r.valid&&r.x===null&&r.y===null)'),true);
 assert.equal(h.eval('benchMarkerRows[20].recovered && benchMarkerRows[20].breakBefore'),true);
 assert.equal(h.eval('benchReport().markerRecoveries'),1);assert.equal(h.eval('benchReport().markerSegments'),2);
 e.get('language').click();assert.match(e.get('benchStatus').textContent,/Adaptive grayscale texture.*Tracking segments: 2.*Confirmed recoveries: 1/);
 e.get('benchClear').click();assert.equal(h.eval('benchMarkerRows.length'),0);
});
test('cycle-reference annotation requires paused unseen footage, saves sequential boundaries and isolates source',()=>{
 const h=harness(),e=h.elements;h.eval("mediaMode='file';v.duration=12;v.videoWidth=180;v.videoHeight=320;v.currentTime=1;v.seeking=false;techDigest='a'.repeat(64);renderCycleReference();");
 e.get('annotationSession').value='coach-01';assert.equal(e.get('cycleStart').disabled,false);e.get('cycleStart').click();
 h.eval('v.currentTime=2;renderCycleReference()');e.get('cycleBottom').click();
 h.eval('v.currentTime=3;renderCycleReference()');e.get('cycleEnd').click();
 assert.equal(h.eval('cycleDraft.length'),1);assert.equal(h.eval('cycleDraft[0].bottom'),2);
 assert.equal(e.get('cycleExport').disabled,true);e.get('cycleExhaustive').checked=true;e.get('cycleExhaustive').onchange();assert.equal(e.get('cycleExport').disabled,false);
 h.eval('exposeTechnique()');assert.equal(e.get('cycleExport').disabled,true);assert.equal(e.get('cycleStart').disabled,true);
 h.lifts[2].click();assert.equal(h.eval('cycleDraft.length'),0);
 h.eval("mediaMode='file';v.duration=12;v.currentTime=1;v.seeking=false;techDigest='b'.repeat(64);renderCycleReference();");e.get('cycleStart').click();assert.equal(h.eval('cyclePending.start===cyclePending.bottom'),true);assert.equal(e.get('cycleBottom').disabled,true);
 h.eval('v.currentTime=2;renderCycleReference()');e.get('cycleEnd').click();assert.equal(h.eval('cycleDraft.length'),1);
});
test('plate contour is selectable as an explicit RGBA bar mode',()=>{
 const h=harness(),e=h.elements;h.eval("mediaMode='file';v.duration=2;v.videoWidth=180;v.videoHeight=320;v.currentTime=0;v.seeking=false;imageData=()=>{canvas.width=180;canvas.height=320;const a=new Uint8Array(180*320*4);for(let y=0;y<320;y++)for(let x=0;x<180;x++){const dx=x-76,dy=y-130,p=dx*dx/144+dy*dy/400<1?[135,50,55]:[30,30,30],q=(dx>=-2&&dx<=22&&dy===0)||(dx===0&&Math.abs(dy)<=3)?[210,210,210]:p;a.set([...q,255],(y*180+x)*4);}return a;};");
 e.get('trackMode').value='plate-contour';e.get('player').listeners.click({clientX:76,clientY:130});assert.equal(h.eval('tracker instanceof PlateContourTracker'),true);assert.equal(h.eval('barSeedMethod'),'manual-plate-contour');assert.equal(e.get('track').disabled,false);
});
test('fixed release labeling plan opens preselected frame, counts labels and exports only complete blind plan',()=>{
 const h=harness(),e=h.elements;h.eval("mediaMode='file';v.duration=1;v.videoWidth=180;v.videoHeight=320;v.currentTime=0;v.seeking=false;techDigest='a'.repeat(64);");
 e.get('annotationSession').value='reviewer-01';h.eval('renderBenchmark();');assert.match(e.get('releaseLabelStatus').textContent,/0\/4/);assert.equal(e.get('releaseLabelNext').disabled,false);
 e.get('releaseLabelNext').click();assert.equal(h.eval('v.currentTime'),.125);assert.equal(e.get('releaseLabelExport').disabled,true);
 h.eval("bbDraft=makeReleaseLabelPlan(bbMeta()).times.map(time=>({session:'reviewer-01',time,lift,visibility:'uncertain',x:null,y:null}));renderBenchmark();");assert.match(e.get('releaseLabelStatus').textContent,/4\/4/);assert.equal(e.get('releaseLabelNext').disabled,true);
 e.get('bbBlind').checked=true;e.get('bbPlan').checked=true;h.eval('renderBenchmark();');assert.equal(e.get('releaseLabelExport').disabled,false);
 h.eval('exposeTechnique();renderBenchmark();');assert.equal(e.get('releaseLabelExport').disabled,true);
});
