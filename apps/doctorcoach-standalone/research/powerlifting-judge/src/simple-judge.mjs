import {createBarCheckpointScanner,createSidePlateCheckpointScanner,createFarYellowPlateCheckpointScanner} from './bar-checkpoint.mjs';
import {analyzePoseMotion} from './pose-motion.mjs';
import {assessPose,POSE_EDGES,usableLandmark} from './pose.mjs';

// Only complete, continuous, single-person observations qualify. These are
// joint-centre proxies; never promote them into official surface/bar judgments.
export function simpleJudgeReview(samples,{width,height,duration,liftHint=null}){
 const measured=samples.filter(s=>s.status==='measured'&&s.personCount===1);
 const dims={width,height}, candidates=[];
 const sideIds={left:[11,23,25,13,15],right:[12,24,26,14,16]};
 const coverage=samples.length?measured.length/samples.length:0;
 const complete=Number.isFinite(duration)&&duration>0&&samples.length>=2&&samples[0].t<=.25&&duration-samples.at(-1).t<=.45;
 const empty={lift:null,rows:[],coverage,complete,officialJudgment:null,reason:!complete?'incomplete':coverage<.45?'coverage':'no-cycle'};
 if(!complete||coverage<.45)return empty;
 for(const kind of ['squat','bench','deadlift'].filter(kind=>!liftHint||kind===liftHint)){
  const motion=analyzePoseMotion(samples,kind,dims);
  const rows=motion.rows.filter(r=>r.kind!=='pose-partial-extension').filter(r=>{
   const ids=sideIds[r.side];if(!ids)return false;
   const segment=measured.filter(s=>s.t>=(r.descentStart??r.bottomAt)-.01&&s.t<=r.ascentEnd+.01);
   let good=0,usable=0;
   for(const s of segment){
    const [sh,hip,knee,elbow,wrist]=ids.map(id=>s.points[id]);
    if(!sh||!hip||!wrist)continue;usable++;
    const horizontally=Math.abs(sh.x-hip.x)*width>Math.abs(sh.y-hip.y)*height*1.25;
    const wristAbove=wrist.y<hip.y-.025;
    if(kind==='bench'?horizontally&&wristAbove:kind==='squat'?wristAbove&&!horizontally:!wristAbove&&!horizontally&&wrist.y>hip.y+.02)good++;
   }
   return usable>=4&&usable>=segment.length*.65&&good/usable>=.75;
  });
  if(rows.length)candidates.push({lift:kind,rows});
 }
 if(candidates.length!==1)return {...empty,reason:candidates.length>1?'ambiguous':'no-cycle'};
 const chosen=candidates[0];
 const rows=chosen.rows.map(row=>{
  const bottom=simpleNearestSample(samples,row.bottomAt),end=simpleNearestSample(samples,row.ascentEnd);
  const side=row.side,hip=side==='left'?23:24,knee=side==='left'?25:26;
  const a=bottom?.points?.[hip],b=bottom?.points?.[knee];
  return {...row,ascentSeconds:Math.round((row.ascentEnd-row.bottomAt)*100)/100,
   jointCentreDifference:chosen.lift==='squat'&&a&&b?Math.round((a.y-b.y)*1000)/10:null,
   endKneeAngle:end?.angles?.[side+'Knee']??null,endHipAngle:end?.angles?.[side+'Hip']??null,endElbowAngle:end?.angles?.[side+'Elbow']??null};
 });
 return {...empty,lift:chosen.lift,rows,reason:null,officialJudgment:null};
}
export function simpleNearestSample(samples,time){
 if(!Number.isFinite(time))return null;
 let nearest=null;
 for(const s of samples){if(Math.abs(s.t-time)>.115)continue;if(!nearest||Math.abs(s.t-time)<Math.abs(nearest.t-time))nearest=s;}
 return nearest?.status==='measured'&&nearest.personCount===1?nearest:null;
}

// Match an observed torso across contiguous frames; never interpolate, merge
// crossing tracks, or select a second person simply because they are nearer the camera.
function simpleBodyAnchor(sample,width,height){
 const pts=sample?.points;
 if(sample?.status!=='measured'||!pts)return null;
 const shoulder=[pts[11],pts[12]].filter(Boolean),hip=[pts[23],pts[24]].filter(Boolean);
 if(!shoulder.length||!hip.length)return null;
 const avg=rows=>({x:rows.reduce((a,p)=>a+p.x,0)/rows.length*width/height,y:rows.reduce((a,p)=>a+p.y,0)/rows.length});
 const a=avg(shoulder),b=avg(hip),size=Math.hypot(a.x-b.x,a.y-b.y);
 if(size<.04||size>.85)return null;
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,size};
}
export const SIMPLE_MAX_PEOPLE=5;
export function simpleChooseSubject(frames,{width,height,duration,liftHint=null}){
 const dims={width,height,duration,liftHint},blank=t=>({t,status:'no-pose',personCount:0,points:[],angles:{}});
 if(!Array.isArray(frames)||!frames.length||frames.length>300||!Number.isFinite(width)||!Number.isFinite(height)||width<16||height<16)return {report:{lift:null,rows:[],reason:'invalid',officialJudgment:null},samples:[]};
 const tracks=[];let next=0,overloaded=false;
 for(const [fi,frame] of frames.entries()){
  if(!Number.isFinite(frame.t)||(fi&&frame.t<=frames[fi-1].t))return {report:{lift:null,rows:[],reason:'invalid',officialJudgment:null},samples:[]};
  const candidates=(frame.people??[]).slice(0,SIMPLE_MAX_PEOPLE).map(sample=>({sample:{...sample,t:frame.t},anchor:simpleBodyAnchor(sample,width,height)})).filter(c=>c.anchor);
  const pairs=[];
  for(const [ci,c] of candidates.entries())for(const tr of tracks){
   const gap=frame.t-tr.last;
   if(gap<=0||gap>.25+1e-6)continue;
   const ratio=c.anchor.size/tr.anchor.size,dist=Math.hypot(c.anchor.x-tr.anchor.x,c.anchor.y-tr.anchor.y);
   if(ratio<.72||ratio>1.38||dist>Math.max(.035,tr.anchor.size*.38))continue;
   pairs.push({ci,tr,score:dist/Math.max(.04,tr.anchor.size)+Math.abs(Math.log(ratio))*.45});
  }
  const used=new Set(),seen=new Set();
  for(const pair of pairs.sort((a,b)=>a.score-b.score)){
   if(used.has(pair.ci)||seen.has(pair.tr.id))continue;
   const otherForCandidate=pairs.filter(x=>x.ci===pair.ci&&x.tr.id!==pair.tr.id);
   const otherForTrack=pairs.filter(x=>x.tr.id===pair.tr.id&&x.ci!==pair.ci);
   if([...otherForCandidate,...otherForTrack].some(x=>x.score-pair.score<.15))continue;
   const c=candidates[pair.ci];pair.tr.samples.set(fi,c.sample);pair.tr.last=frame.t;pair.tr.anchor=c.anchor;used.add(pair.ci);seen.add(pair.tr.id);
  }
  for(const [ci,c] of candidates.entries()){
   if(used.has(ci))continue;
   // Unresolved near-collision is a discontinuity, not a new guessed identity.
   if(pairs.some(x=>x.ci===ci))continue;
   if(tracks.length>=24){overloaded=true;break;}
   tracks.push({id:++next,last:frame.t,anchor:c.anchor,samples:new Map([[fi,c.sample]])});
  }
 }
 const empty={lift:null,rows:[],reason:overloaded?'ambiguous':'coverage',officialJudgment:null};
 if(overloaded)return {report:empty,samples:frames.map(f=>blank(f.t))};
 const reviewed=tracks.map(tr=>{
  const samples=frames.map((f,i)=>tr.samples.get(i)??blank(f.t));
  return {samples,report:simpleJudgeReview(samples,dims)};
 });
 const observed=reviewed.filter(x=>x.report.lift&&x.report.rows.length);
 const coverage=Math.max(0,...reviewed.map(x=>x.report.coverage??0));
 const reason=observed.length>1||reviewed.some(x=>x.report.reason==='ambiguous')?'ambiguous':coverage<.45?'coverage':'no-cycle';
 if(observed.length!==1){
  // Explicit squat choice permits a single observed track preview, but never a lift verdict.
  // Do not choose a person if multiple tracks or competing candidates are present.
  if(!observed.length&&liftHint==='squat'&&reviewed.length===1&&coverage>=.45&&reason==='no-cycle'){
   const samples=reviewed[0].samples;
   const sides=['left','right'].map(side=>({side,count:samples.filter(s=>simpleDepthAt(s,side)).length})).sort((a,b)=>b.count-a.count);
   return {report:{...empty,coverage,reason,depthPreview:true,previewSide:sides[0].count?sides[0].side:null,subjectVerified:false},samples};
  }
  return {report:{...empty,coverage,reason},samples:frames.map(f=>blank(f.t))};
 }
 return {...observed[0],report:{...observed[0].report,subject:'unique-motion-candidate',subjectVerified:false}};
}


// Measured image signals only. Green describes an observed signal, not a legal lift.
// Do not call wrist motion bar motion or joint centres anatomical surfaces.
export function simpleReviewChecks(lift,row){
 const result=[];
 const add=(key,status,value=null,at=null)=>result.push({key,status,value,at});
 const extension=(key,angle)=>add(key,!Number.isFinite(angle)?'unknown':angle>=170?'observed':angle<160?'review':'borderline',Number.isFinite(angle)?angle:null,row.ascentEnd);
 if(lift==='squat'){
  const d=row.jointCentreDifference;
  add('depth-proxy',!Number.isFinite(d)?'unknown':d>2?'observed':d< -2?'review':'borderline',Number.isFinite(d)?d:null,row.bottomAt);
  add('legal-depth','unknown',null,row.bottomAt);
  extension('knee-extension',row.endKneeAngle);extension('hip-extension',row.endHipAngle);
  add('bar-path','unknown',null,row.bottomAt);
 }else if(lift==='bench'){
  add('chest-contact','unknown',null,row.bottomAt);add('pause','unknown',null,row.bottomAt);
  add('bench-depth','unknown',null,row.bottomAt);extension('elbow-extension',row.endElbowAngle);
  add('bar-reversal','unknown',null,row.bottomAt);
 }else if(lift==='deadlift'){
  extension('knee-extension',row.endKneeAngle);extension('hip-extension',row.endHipAngle);
  add('bar-reversal','unknown',null,row.ascentEnd);add('oscillation','unknown',null,row.ascentEnd);
  add('hitching','unknown',null,row.ascentEnd);
 }
 return result;
}


// Pure image-space geometry. Positive y means the marked hip is lower in the image.
// Automatic points are joint centres, not the competition-rule anatomical surfaces.
export function simpleDepthGeometry(hip,knee,{manual=false}={}){
 const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
 if(!valid(hip)||!valid(knee))return null;
 if(!manual&&(!usableLandmark(hip)||!usableLandmark(knee)))return null;
 const delta=hip.y-knee.y, difference=Math.round(delta*1000)/10;
 return {hip:{x:hip.x,y:hip.y},knee:{x:knee.x,y:knee.y},difference,relation:Math.abs(delta)<=.02?'level':delta>0?'below':'above',source:manual?'manual-surface':'joint-centres'};
}
export function simpleDepthAt(sample,side){
 if(sample?.status!=='measured'||sample.personCount!==1||!['left','right'].includes(side))return null;
 return simpleDepthGeometry(sample.points?.[side==='left'?23:24],sample.points?.[side==='left'?25:26]);
}


// Automatic timing-only fallback. Side scouts remain provisional and must not
// be used when side signals conflict or any candidate is malformed.
const SIDE_TIMING_SOURCES=new Set(['side-plate-reversal-candidate','far-yellow-plate-reversal-candidate']);
const barTimingRow=r=>r?.source==='paired-plate-reversal'||(SIDE_TIMING_SOURCES.has(r?.source)&&r.releaseEligible===false&&r.anatomicalDepthVerified===false&&r.officialJudgment===null);
export function simpleAutomaticBarRows(paired,side,yellow,duration){
 if(!Number.isFinite(duration)||duration<=0||duration>60)return [];
 if(paired){return paired.source==='paired-plate-reversal'&&Number.isFinite(paired.bottomAt)&&Number.isFinite(paired.ascentEnd)&&paired.bottomAt>=0&&paired.ascentEnd>paired.bottomAt&&paired.ascentEnd<=duration?[paired]:[];}
 if(!Array.isArray(side)||!Array.isArray(yellow)||(side.length&&yellow.length))return [];
 const windows=side.length?side:yellow,source=side.length?'side-plate-reversal-candidate':'far-yellow-plate-reversal-candidate';
 if(windows.length>24)return [];
 const rows=[];
 for(const w of windows){
  if(w?.source!==source||!barTimingRow(w)||![w.observedStart,w.bottomAt,w.observedEnd].every(Number.isFinite)||w.observedStart<0||w.observedStart>=w.bottomAt||w.bottomAt>=w.observedEnd||w.observedEnd>duration||(rows.length&&w.observedStart<rows.at(-1).ascentEnd))return [];
  rows.push({...w,descentStart:w.observedStart,ascentEnd:w.observedEnd,ascentSeconds:w.observedEnd-w.bottomAt});
 }
 return rows;
}

// Optional user-supplied image geometry. Never infer a hidden point and
// never convert image pixels to physical distance without calibration.
export function simpleManualDepthGap(kneeY,hip,frameHeight){
 const unit=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
 if(!unit(kneeY)||!hip||!unit(hip.x)||!unit(hip.y)||!Number.isInteger(frameHeight)||frameHeight<2)return null;
 const d=hip.y-kneeY,signedPixels=Math.round(d*(frameHeight-1))||0,signedPercent=Math.round(d*1000)/10||0;
 return {signedPixels,signedPercent,relation:signedPixels>0?'below':signedPixels<0?'above':'level',source:'user-adjusted-image-plane',anatomicalDepthVerified:false,officialJudgment:null,releaseEligible:false};
}
export function simpleCanAdjustDepth(report,rep,duration){
 if(!report||!Number.isInteger(rep)||rep<0||!Array.isArray(report.rows)||!Number.isFinite(duration)||duration<=0||duration>60||report.anatomicalDepthVerified===true)return false;
 const r=report.rows[rep];
 if(!r||r.anatomicalDepthVerified===true||!Number.isFinite(r.bottomAt)||!Number.isFinite(r.ascentEnd)||r.bottomAt<0||r.bottomAt>=r.ascentEnd||r.ascentEnd>duration)return false;
 return report.lift==='squat'||(report.lift==='bar'&&barTimingRow(r));
}

// The zoom crop is expressed entirely in original video coordinates.
 // Zoom/pan never modify a measurement or convert pixels to physical distance.
const clampUnit=x=>Math.max(0,Math.min(1,x));
export function simpleZoomViewport(scale=1,cx=.5,cy=.5){
 const z=Number.isFinite(scale)?Math.max(1,Math.min(4,scale)):1,span=1/z;
 const center=x=>Number.isFinite(x)?clampUnit(x):.5;
 const origin=x=>Math.max(0,Math.min(1-span,center(x)-span/2));
 return {scale:z,left:origin(cx),top:origin(cy),span};
}
export function simpleZoomSourcePoint(view,x,y){
 if(!Number.isFinite(x)||!Number.isFinite(y))return null;
 return {x:view.left+clampUnit(x)*view.span,y:view.top+clampUnit(y)*view.span};
}
export function simpleZoomPan(view,dx,dy){
 return simpleZoomViewport(view.scale,view.left+view.span/2-dx*view.span,view.top+view.span/2-dy*view.span);
}

// Build a deterministic presentation from observed motion boundaries only.
// The original video remains unchanged; the guided clip ends at the last observed finish.
export function simpleGuidedPlan(report,duration){
 if(!report||!['squat','bench','deadlift','bar'].includes(report.lift)||!Number.isFinite(duration)||duration<=0||duration>60||!Array.isArray(report.rows)||!report.rows.length||report.rows.length>40)return [];
 const rows=report.rows;
 if(report.lift==='bar'&&rows.some(r=>!barTimingRow(r)))return [];
 if(rows.some((r,i)=>!Number.isFinite(r.bottomAt)||!Number.isFinite(r.ascentEnd)||r.bottomAt<0||r.ascentEnd<=r.bottomAt||r.ascentEnd>duration||(i&&r.bottomAt<rows[i-1].ascentEnd)))return [];
 const plan=[];let cursor=0;
 for(const [i,row] of rows.entries()){
  if(row.bottomAt>cursor+.025)plan.push({kind:'play',phase:'approach',from:cursor,to:row.bottomAt,rate:1,rep:i});
  plan.push({kind:'hold',phase:'bottom',at:row.bottomAt,ms:1700,rep:i});
  plan.push({kind:'play',phase:'ascent',from:row.bottomAt,to:row.ascentEnd,rate:.5,rep:i});
  plan.push({kind:'hold',phase:i===rows.length-1?'summary':'finish',at:row.ascentEnd,ms:i===rows.length-1?2800:1500,rep:i});
  cursor=row.ascentEnd;
 }
 return plan;
}
export async function simpleRunGuide(plan,{active,seek,play,pause,rate,time,paused,stage,draw,wait=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>performance.now()}){
 for(const step of plan){
  if(!active())return false;
  pause();await seek(step.kind==='hold'?step.at:step.from);if(!active())return false;
  stage(step);draw();
  if(step.kind==='hold'){
   const end=now()+step.ms;while(active()&&now()<end){draw();await wait(Math.min(33,Math.max(1,end-now())));}
  }else{
   rate(step.rate);await play();if(!active())return false;
   const deadline=now()+1000*(step.to-step.from)/step.rate+8000;
   while(active()&&time()<step.to-.025){
    if(paused()||now()>deadline)throw Error('guide playback stopped');
    draw();await wait(25);
   }
   if(!active())return false;
   pause();await seek(step.to);if(!active())return false;draw();
  }
 }
 return active();
}

// Synchronous, on-demand export to the embedding set dialog only.
// Manual squat measurements remain distinct from motion estimates.
export function setReviewSnapshot(report,measurements,height){
 const detected=report?.lift;
 const pose=['bench','squat','deadlift'].includes(detected);
 const marks=[];
 if(!pose||detected==='squat'){
  for(const m of measurements.values()){
   const g=simpleManualDepthGap(m.kneeY,m.hip,height);
   if(g)marks.push({at:m.at,gap:g.signedPercent});
  }
 }
 const lift=pose?detected:marks.length?'squat':null;
 if(!lift)return null;
 const reps=pose?report.rows.map(r=>({seconds:r.ascentSeconds,knee:r.endKneeAngle,hip:r.endHipAngle,elbow:r.endElbowAngle})):[];
 return {lift,reps,marks};
}

export function initSimpleJudge({loadModel}){
 const doc=document, el=id=>doc.getElementById(id), file=el('simpleFile'),v=el('simplePlayer'),overlay=el('simpleOverlay'),status=el('simpleStatus'),results=el('simpleResults'),events=el('simpleEvents'),save=el('simpleSave'),cancel=el('simpleCancel'),panel=el('simpleJudge');
 if(!file||!v||typeof v.getContext==='function'||!overlay||typeof overlay.getContext!=='function'||typeof doc.querySelector!=='function')return;
 const ctx=overlay.getContext('2d');
 if(!ctx)return;
 const en=()=>doc.documentElement.lang==='en';
 const say=(he,english)=>en()?english:he;
 const statusText=(he,english)=>{status.textContent=say(he,english);};
 const state={epoch:0,url:null,mediaReady:false,samples:[],frames:[],report:null,barRows:[],measurements:new Map(),adjustment:null,editSerial:0,dragging:null,zoom:simpleZoomViewport(),panMode:false,guiding:false,guideId:0,guideStage:null,running:false,exporting:false,raf:null,recorder:null};
 if(typeof window!=='undefined'&&window.parent!==window&&new URLSearchParams(window.location.search).get('setReview')==='1'){
  panel.dataset.setReview='1';
  doc.addEventListener('dc:read-set-review',event=>{
   if(!state.mediaReady||state.running||state.exporting||state.adjustment||state.guiding)return;
   const result=setReviewSnapshot(state.report,state.measurements,v.videoHeight);
   if(result&&typeof event.detail==='function')event.detail(result);
  });
 }
 const finite=Number.isFinite;
 const setBusy=busy=>{state.running=busy;file.disabled=busy||state.exporting;cancel.hidden=!busy&&!state.exporting;save.disabled=busy||state.exporting||!state.report;v.controls=!busy&&!state.exporting&&!state.guiding;syncGuideUI();syncQuickAdjustment();};
 function stop(){
  state.epoch++;closeAdjustment();stopGuided();v.pause();if(state.recorder?.state==='recording')state.recorder.stop();
  state.exporting=false;state.guideStage=null;v.playbackRate=1;setBusy(false);
 }
 function clear(){
  stop();state.mediaReady=false;state.samples=[];state.frames=[];state.report=null;state.barRows=[];state.measurements.clear();state.guideStage=null;v.playbackRate=1;results.hidden=true;events.replaceChildren();el('simpleSummary').textContent='';el('simpleChecks').textContent='';
  save.hidden=true;overlay.hidden=true;if(el('simpleGuideTools'))el('simpleGuideTools').hidden=true;if(el('simpleAdjustQuick'))el('simpleAdjustQuick').hidden=true;
  if(state.url)URL.revokeObjectURL(state.url);state.url=null;v.removeAttribute('src');v.load();v.hidden=true;
 }
 function waitEvent(name,token,action,ready){
  return new Promise((resolve,reject)=>{
   if(token!==state.epoch)return reject(Error('cancelled'));
   let timer;const cleanup=()=>{v.removeEventListener(name,done);v.removeEventListener('error',fail);clearTimeout(timer);};
   const done=()=>{cleanup();token===state.epoch?resolve():reject(Error('cancelled'));};
   const fail=()=>{cleanup();reject(Error('video unavailable'));};
   if(ready?.())return done();
   v.addEventListener(name,done,{once:true});v.addEventListener('error',fail,{once:true});timer=setTimeout(fail,12000);
   try{action?.();}catch{fail();}
  });
 }
 async function seek(at,token){
  await waitEvent('seeked',token,()=>v.currentTime=at,()=>!v.seeking&&v.readyState>=2&&sameTime(v.currentTime,at));
  // A concurrent seek can complete this listener. Never inspect or freeze
  // an unrelated target. Allow one microsecond for media clock conversion.
  if(v.seeking||v.readyState<2||!Number.isFinite(v.currentTime)||Math.abs(v.currentTime-at)>1e-6)throw Error('seek interrupted');
 }
 function resize(){
  if(!v.videoWidth||!v.videoHeight)return false;
  const scale=Math.min(1,960/Math.max(v.videoWidth,v.videoHeight));
  const w=Math.max(2,Math.round(v.videoWidth*scale/2)*2),h=Math.max(2,Math.round(v.videoHeight*scale/2)*2);
  if(overlay.width!==w||overlay.height!==h){overlay.width=w;overlay.height=h;}
  const rect=v.getBoundingClientRect?.();
  if(rect?.width&&rect?.height&&overlay.style){overlay.style.width=rect.width+'px';overlay.style.height=rect.height+'px';}
  return true;
 }
 const activeRow=at=>state.report?.rows.find(r=>at>=(r.descentStart??r.bottomAt)-.12&&at<=r.ascentEnd+.12);
 // Manual review is independent of model/timing output. A marker belongs
 // only to the decoded frame the user chose, never to a guessed bottom.
 const adjustPanel=()=>el('simpleAdjustTools');
 // Nearby times can straddle a frame boundary. Reuse an edit only at
 // the same media clock value, even if two nearby times decode alike.
 const sameTime=(a,b)=>Number.isFinite(a)&&a===b;
 const manualAt=at=>[...state.measurements.values()].find(m=>sameTime(m.at,at));
 function canUseManualFrame(){
  return state.mediaReady&&!state.running&&!state.exporting&&!state.guiding&&!v.seeking&&v.readyState>=2&&Number.isFinite(v.currentTime)&&v.currentTime>=0&&v.currentTime<=v.duration&&!!v.videoWidth&&!!v.videoHeight;
 }
 function syncQuickAdjustment(){
  const button=el('simpleAdjustQuick');if(!button)return;
  button.hidden=!canUseManualFrame()||!!state.adjustment;
  if(!button.hidden){
   button.textContent=v.paused?say('סמן בפריים הנוכחי','Mark current frame'):say('עצור וסמן בפריים הנוכחי','Pause and mark current frame');
   button.onclick=()=>{if(!canUseManualFrame())return;v.pause();openCurrentAdjustment();};
  }
 }
 function closeAdjustment(){
  state.editSerial++;state.adjustment=null;state.dragging=null;state.zoom=simpleZoomViewport();state.panMode=false;
  overlay.classList?.remove('simple-adjust-picking');overlay.classList?.remove('simple-zoom-pan');syncZoomUI();
  if(adjustPanel())adjustPanel().hidden=true;
  syncQuickAdjustment();
 }
 function visibleManual(at){
  if(!state.exporting&&!v.paused)return null;
  if(state.guideStage&&state.guideStage.phase!=='bottom')return null;
  return manualAt(at)??null;
 }
 function measurementText(g){
  if(!g)return say('מקמו את שני הסמנים רק אם הם נראים בבירור.','Place both markers only if they are clearly visible.');
  const relation=g.relation==='below'?say('נקודת הירך מתחת לקו הברך','Hip point below knee line'):g.relation==='above'?say('נקודת הירך מעל לקו הברך','Hip point above knee line'):say('נקודת הירך בגובה קו הברך','Hip point level with knee line');
  const sign=g.signedPixels>0?'+':g.signedPixels<0?'−':'';
  return relation+' · '+sign+Math.abs(g.signedPixels)+' px · '+sign+Math.abs(g.signedPercent).toFixed(1)+'% '+say('מגובה הפריים','of frame height')+' · '+say('סימון המשתמש, לא שיפוט רשמי','User-adjusted, not an official ruling');
 }
 function syncZoomUI(){
  const tools=el('simpleZoomTools');if(!tools)return;
  const open=!!state.adjustment;tools.hidden=!open;
  const z=state.zoom.scale;
  el('simpleZoomOut').disabled=z<=1;el('simpleZoomIn').disabled=z>=4;
  el('simpleZoomReset').textContent=z.toFixed(z%1===0?0:1)+'×';
  el('simpleZoomReset').setAttribute?.('aria-label',say('אפס זום','Reset zoom'));
  el('simpleZoomIn').setAttribute?.('aria-label',say('הגדל זום','Zoom in'));
  el('simpleZoomOut').setAttribute?.('aria-label',say('הקטן זום','Zoom out'));
  const pan=el('simpleZoomPan');pan.disabled=z<=1;pan.setAttribute?.('aria-pressed',String(state.panMode));
  pan.textContent=state.panMode?say('סיים הזזה','Finish moving'):say('הזז תמונה','Move image');
  if(state.panMode)overlay.classList?.add('simple-zoom-pan');else overlay.classList?.remove('simple-zoom-pan');
  el('simpleZoomHint').textContent=state.panMode?say('גרור את התמונה למיקום הרצוי. לאחר מכן חזור לסימון.','Drag the image into position, then return to marking.'):say('הגדל ב־+; לחץ על המכפיל לאיפוס. הזזה אינה משנה את הסימונים.','Use + to zoom; tap the magnification to reset. Moving does not change markers.');
 }
 function changeZoom(z){
  if(!state.adjustment)return;
  const old=state.zoom;
  state.zoom=simpleZoomViewport(z,old.left+old.span/2,old.top+old.span/2);
  if(state.zoom.scale===1)state.panMode=false;
  syncAdjustment();paint();
 }
 function syncAdjustment(){
  const t=adjustPanel();if(!t)return;syncZoomUI();
  const e=state.adjustment,m=e&&state.measurements.get(e.key);t.hidden=!e||!m;if(!e||!m)return;
  if(el('simpleAdjustTitle'))el('simpleAdjustTitle').textContent=say('מדידה בפריים שבחרת','Measure selected frame');
  el('simpleAdjustKnee').textContent=say('קו ברך ירוק','Green knee line');
  el('simpleAdjustHip').textContent=say('נקודת ירך אדומה','Red hip point');
  el('simpleAdjustClear').textContent=say('נקה','Clear');
  el('simpleAdjustDone').textContent=say('סיום סימון','Done marking');
  if(el('simpleAdjustResume'))el('simpleAdjustResume').textContent=say('▶ המשך ניגון','▶ Resume playback');
  el('simpleAdjustKnee').setAttribute?.('aria-pressed',String(e.handle==='knee'));
  el('simpleAdjustHip').setAttribute?.('aria-pressed',String(e.handle==='hip'));
  el('simpleAdjustInfo').textContent=say('פריים שנבחר · ','Selected frame · ')+m.at.toFixed(3).replace(/(\.\d\d)0$/,'$1')+'s · '+(e.handle==='knee'?say('געו בגבול העליון של הברך כדי למקם קו אופקי, או גררו את הקו.','Tap the top of the knee to place the horizontal line, or drag it.'):say('געו בקפל הירך כדי למקם את הנקודה, או גררו אותה.','Tap the hip crease to place the point, or drag it.'))+' '+say('אם נקודה מוסתרת, אל תסמנו אותה.','Do not mark a hidden point.');
  el('simpleAdjustMeasurement').textContent=measurementText(simpleManualDepthGap(m.kneeY,m.hip,v.videoHeight));
 }
 function openCurrentAdjustment(rep=null){
  if(!adjustPanel()||!canUseManualFrame()||!v.paused)return;
  closeAdjustment();
  const at=v.currentTime,old=manualAt(at);
  const key=old?.key??(rep===null?'frame:'+at:rep);
  if(!old)state.measurements.set(key,{key,rep,at,kneeY:null,hip:null});
  state.adjustment={key,handle:'knee'};overlay.hidden=false;overlay.classList?.add('simple-adjust-picking');
  syncAdjustment();paint();overlay.scrollIntoView?.({block:'center'});
 }
 async function openAdjustment(rep){
  if(!adjustPanel()||state.running||state.exporting||!simpleCanAdjustDepth(state.report,rep,v.duration))return;
  stopGuided();closeAdjustment();v.pause();const token=state.epoch,serial=state.editSerial,row=state.report.rows[rep];
  try{
   await seek(row.bottomAt,token);
   if(token!==state.epoch||serial!==state.editSerial||!v.paused||v.seeking||!sameTime(v.currentTime,row.bottomAt))return;
   openCurrentAdjustment(rep);
  }catch{if(token===state.epoch&&serial===state.editSerial)statusText('לא ניתן לעצור בפריים הזה.','Could not pause at this frame.');}
 }
 function editPoint(e,initial=false){
  const vEdit=state.adjustment,m=vEdit&&state.measurements.get(vEdit.key);
  if(!m||!v.paused||v.seeking||state.running||state.exporting||!sameTime(v.currentTime,m.at))return;
  const rect=overlay.getBoundingClientRect();if(!rect.width||!rect.height)return;
  const nx=(e.clientX-rect.left)/rect.width,ny=(e.clientY-rect.top)/rect.height;
  if(!Number.isFinite(nx)||!Number.isFinite(ny)||(initial&&(nx<0||nx>1||ny<0||ny>1)))return;
  // Move the crop in pan mode, never the anatomy markers.
  if(state.panMode||(state.dragging&&state.dragging.handle==='pan')){
   if(initial){state.dragging={pointerId:e.pointerId,handle:'pan',nx,ny,view:state.zoom};try{overlay.setPointerCapture?.(e.pointerId);}catch{}}
   if(state.dragging?.pointerId!==e.pointerId||state.dragging.handle!=='pan')return;
   e.preventDefault?.();state.zoom=simpleZoomPan(state.dragging.view,nx-state.dragging.nx,ny-state.dragging.ny);paint();return;
  }
  const {x,y}=simpleZoomSourcePoint(state.zoom,nx,ny);
  if(initial){
   // Existing marks are draggable directly; otherwise use the chosen tool.
   const red=m.hip&&Math.hypot((x-m.hip.x)*rect.width*state.zoom.scale,(y-m.hip.y)*rect.height*state.zoom.scale)<=24;
   const green=m.kneeY!==null&&Math.abs(y-m.kneeY)*rect.height*state.zoom.scale<=18;
   const handle=vEdit.handle==='hip'&&!m.hip?'hip':vEdit.handle==='knee'&&m.kneeY===null?'knee':red?'hip':green?'knee':vEdit.handle;
   state.dragging={pointerId:e.pointerId,handle};vEdit.handle=handle;try{overlay.setPointerCapture?.(e.pointerId);}catch{}
  }
  if(!state.dragging||state.dragging.pointerId!==e.pointerId)return;
  e.preventDefault?.();
  if(state.dragging.handle==='knee')m.kneeY=y;else m.hip={x,y};
  syncAdjustment();paint();
 }
 function finishDrag(e){
  if(!state.dragging||state.dragging.pointerId!==e.pointerId)return;
  const handle=state.dragging.handle;state.dragging=null;
  const a=state.adjustment,m=a&&state.measurements.get(a.key);
  if(a&&m&&handle==='knee'&&!m.hip)a.handle='hip';
  try{overlay.releasePointerCapture?.(e.pointerId);}catch{}syncAdjustment();paint();
 }
 if(adjustPanel()){
  adjustPanel().hidden=true;
  overlay.addEventListener('pointerdown',e=>editPoint(e,true));
  overlay.addEventListener('pointermove',e=>editPoint(e));
  overlay.addEventListener('pointerup',finishDrag);overlay.addEventListener('pointercancel',finishDrag);
  if(el('simpleZoomTools')){
   el('simpleZoomIn').onclick=()=>changeZoom(state.zoom.scale+.5);
   el('simpleZoomOut').onclick=()=>changeZoom(state.zoom.scale-.5);
   el('simpleZoomReset').onclick=()=>changeZoom(1);
   el('simpleZoomPan').onclick=()=>{if(state.adjustment&&state.zoom.scale>1){state.panMode=!state.panMode;syncAdjustment();paint();}};
   syncZoomUI();
  }
  el('simpleAdjustKnee').onclick=()=>{if(state.adjustment){state.panMode=false;state.adjustment.handle='knee';syncAdjustment();}};
  el('simpleAdjustHip').onclick=()=>{if(state.adjustment){state.panMode=false;state.adjustment.handle='hip';syncAdjustment();}};
  el('simpleAdjustClear').onclick=()=>{const e=state.adjustment,m=e&&state.measurements.get(e.key);if(m){m.kneeY=null;m.hip=null;e.handle='knee';syncAdjustment();paint();}};
  el('simpleAdjustDone').onclick=()=>{closeAdjustment();if(state.report)show();else paint();};
  if(el('simpleAdjustResume'))el('simpleAdjustResume').onclick=()=>{closeAdjustment();if(state.report)show();v.play().catch(()=>paint());};
 }
 function drawManualGap(c,w,h,m,view=simpleZoomViewport()){
  if(!m||m.kneeY===null&&!m.hip)return;
  const ky=m.kneeY===null?null:(m.kneeY-view.top)*view.scale*h,hx=m.hip?(m.hip.x-view.left)*view.scale*w:null,hy=m.hip?(m.hip.y-view.top)*view.scale*h:null;
  const sourceHeight=h*view.scale;
  const fs=Math.max(11,Math.min(w*.035,h*.034)),lw=Math.max(3,w*.007),xScale=w*.94;
  c.save();c.lineCap='round';
  const line=(color,width,x,y,x2,y2)=>{c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.stroke();};
  if(ky!==null){
   line('#0b2014',lw+3,0,ky,w,ky);line('#39f568',lw,0,ky,w,ky);
   // A relative image-height ruler: 0 is the manually placed knee line.
   const top=Math.max(0,ky-.20*sourceHeight),bottom=Math.min(h,ky+.20*sourceHeight);
   if(bottom>=top)line('#e8edf1',Math.max(1,w*.003),xScale,top,xScale,bottom);
   c.font='bold '+fs*.75+'px system-ui';c.textAlign='right';c.textBaseline='middle';
   for(let k=-10;k<=10;k++){
    const yy=ky+k*.02*sourceHeight;if(yy<fs*.5||yy>h-fs*.5)continue;
    const len=(k%2===0?.032:.018)*w;
    line(k===0?'#39f568':'#e8edf1',k===0?lw:Math.max(1,w*.002),xScale-len,yy,xScale,yy);
    if(k===0||k%2===0){c.fillStyle='rgba(10,20,28,.82)';c.fillRect(xScale-w*.15,yy-fs*.48,w*.11,fs*.96);c.fillStyle=k===0?'#39f568':'#fff';c.fillText(k===0?'0':(k>0?'+':'−')+Math.abs(k*2)+'%',xScale-len-4,yy);}
   }
  }
  if(m.hip){
   c.fillStyle='#ff3535';c.strokeStyle='#fff';c.lineWidth=Math.max(2,w*.004);c.beginPath();c.arc(hx,hy,Math.max(6,w*.015),0,Math.PI*2);c.fill();c.stroke();
  }
  if(ky!==null&&m.hip){
   c.setLineDash?.([Math.max(3,w*.01),Math.max(3,w*.008)]);line('#ff7777',Math.max(2,w*.004),hx,hy,xScale,hy);c.setLineDash?.([]);
   line('#fff',Math.max(2,w*.005),xScale,ky,xScale,hy);
   if(view.scale>1){c.restore();return;} // Keep the enlarged anatomy unobstructed; the measurement remains in the panel.
   const g=simpleManualDepthGap(m.kneeY,m.hip,v.videoHeight),bar=fs*2.5,yy=Math.max(hy,ky)>h-bar?0:h-bar;
   c.fillStyle='rgba(10,20,28,.94)';c.fillRect(0,yy,w,bar);c.font='bold '+fs*.85+'px system-ui';c.textAlign='center';c.textBaseline='middle';c.fillStyle='white';
   const relation=g?.relation==='below'?say('מתחת לקו','Below line'):g?.relation==='above'?say('מעל לקו','Above line'):say('בגובה הקו','Level with line');
   if(g){const sign=g.signedPixels>0?'+':g.signedPixels<0?'−':'';c.fillText(relation+' · '+sign+Math.abs(g.signedPixels)+' px · '+sign+Math.abs(g.signedPercent).toFixed(1)+'%',w/2,yy+fs*.70,w*.94);c.fillText(say('מדידה ידנית במישור התמונה · לא שיפוט','Manual image-plane measure · not a ruling'),w/2,yy+fs*1.70,w*.94);}
  }
  c.restore();
 }
 function guideText(step){
  const r=state.report,row=r?.rows[step?.rep];if(!row)return null;
  const fmt=(value,unit)=>Number.isFinite(value)?value.toFixed(1)+unit:say('לא אומת','Unverified');
  const rep=(barTimingRow(row)?say('תצפית מוט ','Bar observation '):say('חזרה משוערת ','Estimated rep '))+(step.rep+1)+' / '+r.rows.length;
  if(step.phase==='bottom'){
   if(barTimingRow(row))return {title:say('עצירה משוערת בהיפוך המוט','Estimated bar reversal checkpoint'),detail:say('תנועת מוט בלבד; עומק אנטומי לא אומת','Bar motion only; anatomical depth unverified'),rep};
   if(r.lift==='squat')return {title:say('עצירה בתחתית משוערת','Pause at estimated bottom'),detail:say('עומק אנטומי לא אומת; אין סימון של נקודות משוערות','Anatomical depth unverified; no guessed landmarks'),rep};
   return {title:r.lift==='bench'?say('עצירה בנקודה התחתונה','Pause at estimated bottom'):say('נקודת תחילת העלייה','Estimated ascent start'),detail:r.lift==='bench'?say('מגע ועצירה על החזה לא אומתו','Chest contact and pause unverified'):say('מסלול המוט לא אומת','Bar path unverified'),rep};
  }
  if(step.phase==='ascent')return {title:say('עלייה · הילוך איטי ×0.5','Ascent · 0.5× slow motion'),detail:(barTimingRow(row)?say('חלון תנועה לאחר ההיפוך: ','Motion window after reversal: '):say('משך העלייה המקורי המשוער: ','Estimated original ascent: '))+fmt(row.ascentSeconds,'s'),rep};
  if(step.phase==='finish'||step.phase==='summary'){
   if(barTimingRow(row))return {title:say('סיכום ראשוני של תנועת המוט','Provisional bar motion summary'),detail:say('נקודת היפוך משוערת; סיום והרמה לא אומתו','Estimated reversal; finish and lift unverified'),rep,summary:say('לא בוצע שיפוט אנטומי','No anatomical ruling'),limitation:say('עומק לא אומת','Depth unverified')};
   const angles=r.lift==='bench'?say('יישור מרפק: ','Elbow extension: ')+fmt(row.endElbowAngle,'°'):say('ברך: ','Knee: ')+fmt(row.endKneeAngle,'°')+say(' · ירך: ',' · Hip: ')+fmt(row.endHipAngle,'°');
   const checks=(step.phase==='summary'?r.rows.flatMap(x=>simpleReviewChecks(r.lift,x)):simpleReviewChecks(r.lift,row)).filter(c=>c.key!=='depth-proxy'),positive=checks.filter(x=>x.status==='observed').length,review=checks.filter(x=>x.status==='review'||x.status==='borderline').length,unknown=checks.filter(x=>x.status==='unknown').length;
   const limitation=r.lift==='squat'?say('עומק חוקי ומסלול המוט לא אומתו','Legal depth and bar path unverified'):r.lift==='bench'?say('מגע, עצירה ועומק חוקי לא אומתו','Contact, pause and legal depth unverified'):say('תנודות מוט, ירידה חוזרת ו-Hitching לא אומתו','Bar reversal, oscillation and hitching unverified');
   return {title:step.phase==='summary'?say('סיכום הניתוח','Review summary'):say('סיום העלייה','Estimated finish'),detail:angles,rep,limitation,summary:say(positive+' אותות חיוביים · '+review+' לסקירה · '+unknown+' לא אומתו',positive+' positive · '+review+' review · '+unknown+' unverified')};
  }
  return {title:say('הכנה / ירידה','Setup / descent'),detail:say('סריקת תנועה שנצפתה','Observed movement review'),rep};
 }
 function drawGuide(context,w,h,at){
  const cue=guideText(state.guideStage);if(!cue)return;
  const fs=Math.max(11,Math.min(w*.04,h*.043)),line=fs*1.3,bar=line*(cue.summary?5:3);
  const y=0;
  context.save();context.fillStyle='rgba(10,20,28,.94)';context.fillRect(0,y,w,bar);
  context.textAlign='center';context.textBaseline='middle';context.fillStyle='#b1c3c5';context.font=fs*.75+'px system-ui';context.fillText(cue.rep,w/2,y+line*.5,w*.94);
  context.fillStyle='#fff';context.font='bold '+fs+'px system-ui';context.fillText(cue.title,w/2,y+line*1.5,w*.94);
  context.font=fs*.88+'px system-ui';context.fillText(cue.detail,w/2,y+line*2.5,w*.94);
  if(cue.summary){context.fillText(cue.summary,w/2,y+line*3.5,w*.94);context.fillStyle='#f3c56b';context.fillText(cue.limitation,w/2,y+line*4.5,w*.94);}
  context.restore();
 }
 function marks(context,w,h,at){
  const row=activeRow(at),s=simpleNearestSample(state.samples,at);
  if(row&&s&&!state.adjustment){
   const p=s.points;
   context.lineWidth=Math.max(2,w*.004);context.strokeStyle='#82eccb';context.fillStyle='#82eccb';
   for(const [i,j] of POSE_EDGES){if(!p[i]||!p[j])continue;context.beginPath();context.moveTo(p[i].x*w,p[i].y*h);context.lineTo(p[j].x*w,p[j].y*h);context.stroke();}
   for(const pt of p.slice(11)){if(!pt)continue;context.beginPath();context.arc(pt.x*w,pt.y*h,Math.max(2,w*.005),0,Math.PI*2);context.fill();}
   if(!state.guideStage){const label=at<row.bottomAt-.12?say('ירידה','Descent'):Math.abs(at-row.bottomAt)<=.12?say('תחתית משוערת','Estimated bottom'):say('עלייה','Ascent');
   const fs=Math.max(12,w*.034);context.font='bold '+fs+'px system-ui';context.fillStyle='rgba(10,20,28,.88)';context.fillRect(0,0,w,fs*2.8);context.fillStyle='white';context.textAlign='center';context.fillText(label+' · '+at.toFixed(2)+'s',w/2,fs*1.1,w*.94);context.font=Math.max(10,w*.025)+'px system-ui';context.fillText(say('מרכזי מפרקים בלבד – לא שיפוט','Joint centres only – not a ruling'),w/2,fs*2.15,w*.94);}
  }
  const manual=visibleManual(at);if(manual)drawManualGap(context,w,h,manual,state.adjustment?state.zoom:simpleZoomViewport());
  drawGuide(context,w,h,at);
 }
 function paint(){
  if(state.adjustment){const m=state.measurements.get(state.adjustment.key);if(!m||!v.paused||v.seeking||!sameTime(v.currentTime,m.at))closeAdjustment();}
  syncQuickAdjustment();
  if(!state.mediaReady||!resize())return;
  ctx.clearRect(0,0,overlay.width,overlay.height);
  if(v.seeking||v.readyState<2)return;
  if(state.adjustment&&state.zoom.scale>1){
   const q=state.zoom;
   ctx.drawImage(v,q.left*v.videoWidth,q.top*v.videoHeight,q.span*v.videoWidth,q.span*v.videoHeight,0,0,overlay.width,overlay.height);
  }
  marks(ctx,overlay.width,overlay.height,v.currentTime);
 }
 function loop(){
  if(!v.paused||state.exporting){paint();state.raf=requestAnimationFrame(loop);}else state.raf=null;
 }
 v.addEventListener('play',()=>{closeAdjustment();if(state.raf===null)loop();});for(const e of ['seeking','seeked','pause','timeupdate','loadeddata'])v.addEventListener(e,paint);
 function syncGuideUI(){
  const tools=el('simpleGuideTools');if(!tools)return;
  const plan=simpleGuidedPlan(state.report,v.duration),toggle=el('simpleGuidePlay'),message=el('simpleGuideInfo');
  tools.hidden=!plan.length;if(tools.dataset)tools.dataset.phase=state.guideStage?.phase??'idle';
  toggle.disabled=state.running||state.exporting;
  toggle.textContent=state.guiding?say('עצירת סקירה','Stop review'):say('▶ נגן ניתוח מודרך','▶ Play guided review');
  const cue=guideText(state.guideStage);
  const text=cue?cue.title+' · '+cue.detail+(cue.summary?' · '+cue.summary+' · '+cue.limitation:''):say('עצירה בנקודת התנועה המשוערת, עלייה איטית וסיכום בסיום.','Freeze at the estimated motion checkpoint, slow ascent and final summary.');
  if(message.textContent!==text)message.textContent=text;
 }
 function stopGuided(){
  if(!state.guiding)return;
  state.guideId++;state.guiding=false;state.guideStage=null;v.pause();v.playbackRate=1;setBusy(state.running);paint();
 }
 function guideDriver(plan,active,token,draw){
  return simpleRunGuide(plan,{active,seek:at=>seek(at,token),play:()=>v.play(),pause:()=>v.pause(),rate:r=>{v.playbackRate=r;},time:()=>v.currentTime,paused:()=>v.paused,stage:step=>{state.guideStage=step;syncGuideUI();},draw});
 }
 async function playGuided(){
  if(state.guiding){stopGuided();return;}
  if(state.running||state.exporting)return;
  const plan=simpleGuidedPlan(state.report,v.duration);if(!plan.length)return;
  const token=state.epoch,id=++state.guideId;
  closeAdjustment();state.guiding=true;setBusy(false);overlay.scrollIntoView?.({block:'center'});
  const active=()=>token===state.epoch&&id===state.guideId&&state.guiding;
  try{
   const complete=await guideDriver(plan,active,token,paint);
   if(complete&&active())statusText('הסקירה המודרכת הסתיימה','Guided review complete');
  }catch{if(active())statusText('הצפייה המודרכת נעצרה, אפשר להמשיך בנגן הרגיל.','Guided review stopped; ordinary playback is available.');}
  finally{if(active()){state.guiding=false;state.guideStage=null;v.pause();v.playbackRate=1;setBusy(false);paint();}}
 }
 if(el('simpleGuidePlay'))el('simpleGuidePlay').onclick=()=>void playGuided();
 function show(){
  const r=state.report;if(!r)return;
  results.hidden=false;overlay.hidden=false;events.replaceChildren();
  if(results.dataset){results.dataset.lift=r.lift??'';results.dataset.reason=r.reason??'';results.dataset.coverage=Number.isFinite(r.coverage)?String(r.coverage):'';results.dataset.subjectVerified='false';results.dataset.officialJudgment='unverified';}
  const names={bar:say('תנועת מוט משוערת','Estimated bar motion'),squat:say('סקוואט','Squat'),bench:say('בנץ׳ פרס','Bench press'),deadlift:say('דדליפט','Deadlift')};
  const lift=r.lift;
  el('simpleSummary').textContent=lift==='bar'?say('נקודות היפוך משוערות במוט: ','Estimated bar reversals: ')+r.rows.length:lift?say('הרמה שזוהתה: ','Detected lift: ')+names[lift]+(r.rows.length?' · '+r.rows.length+say(' רצפי תנועה',' motion sequences'):''):say('לא ניתן לזהות הרמה בוודאות','Lift could not be identified reliably');
  const allChecks=r.rows.flatMap(row=>simpleReviewChecks(r.lift,row)).filter(c=>c.key!=='depth-proxy');
  const positive=allChecks.filter(c=>c.status==='observed').length,review=allChecks.filter(c=>['review','borderline'].includes(c.status)).length,unknown=allChecks.filter(c=>c.status==='unknown').length;
  el('simpleVerdict').textContent=barTimingRow(r.rows[0])?say('תזמון משוער בלבד – עומק אנטומי לא אומת','Estimated timing only – anatomical depth unverified'):r.rows.length?say('נצפו '+positive+' אותות חיוביים · '+review+' לסקירה · '+unknown+' לא אומתו',positive+' positive signals · '+review+' to review · '+unknown+' unverified'):say('אין מספיק תצפיות לקביעת שיפוט','Not enough evidence for a ruling');
  const reasons={model:say('מנגנון זיהוי הגוף לא זמין כרגע. נסו שוב מאוחר יותר; לא נדרש סימון כדי לנתח את הסרטון.','Body detection unavailable. Retry later; no annotation is required.'),coverage:say('לא נמצאו מספיק פריימים רציפים של מתאמן אחד. לצילום הבא: הציבו מצלמה מהצד וודאו שהגוף והברכיים בתוך התמונה וללא הסתרה.','Not enough continuous frames of one lifter. Next time use a side view with the body and knees visible and unobstructed.'),ambiguous:say('נמצאו מספר מועמדים או שהמעקב לא מאפשר להבחין ביניהם.','Multiple candidates or unresolved tracking overlap.'),'no-cycle':say('נראה גוף, אך לא זוהה רצף ירידה ועלייה או התחלה וסיום מלאים.','Body detected, but no complete motion sequence with start/end was identified.'),incomplete:say('חסר חלק מהסרטון.','Part of the clip was missing.')};
  el('simpleChecks').textContent=barTimingRow(r.rows[0])?say('תוצאה ראשונית לפי תנועת פלטות בלבד; ייתכן הבדל מנקודת העומק האנטומית.','Provisional result based on plate movement only; anatomical depth may occur at a different frame.'):r.rows.length?say('ירוק = אות תנועה שנצפה, כתום = דורש סקירה, אפור = לא ניתן לקבוע. לא אישור שיפוט רשמי.','Green = observed motion signal, amber = review, grey = cannot determine. Not an official ruling.'):(reasons[r.reason]||say('הניתוח חסר.','Analysis unavailable.'))+(Number.isFinite(r.coverage)?say(' כיסוי פריימים: ',' Frame coverage: ')+Math.round(r.coverage*100)+'%':'');
  const descriptions={
   'legal-depth':say('עומק חוקי: קפל הירך מול החלק העליון של הברך','Legal depth: hip crease vs top of knee'),
   'knee-extension':say('יישור ברך מוקרן','Projected knee extension'),'hip-extension':say('יישור ירך מוקרן','Projected hip extension'),'elbow-extension':say('יישור מרפק מוקרן','Projected elbow extension'),
   'bar-path':say('מסלול המוט','Bar path'),'chest-contact':say('מגע המוט בחזה','Chest contact'),'pause':say('עצירה על החזה','Chest pause'),'bench-depth':say('עומק בנץ׳','Bench depth'),'bar-reversal':say('ירידה חוזרת של המוט בעלייה','Downward bar motion during ascent'),'oscillation':say('תנודות המוט','Bar oscillation'),'hitching':say('Hitching / תמיכה בירכיים','Hitching / thigh support')};
  const statuses={observed:say('אות חיובי נצפה','Positive signal observed'),review:say('דורש סקירה','Needs review'),borderline:say('גבולי','Borderline'),unknown:say('לא אומת','Not verified')};
  for(const [n,row] of r.rows.entries()){
   const item=doc.createElement('div');item.className='simple-rep';
   if(item.dataset){item.dataset.rep=String(n+1);item.dataset.bottomAt=String(row.bottomAt);item.dataset.ascentEnd=String(row.ascentEnd);item.dataset.depthProxy=Number.isFinite(row.jointCentreDifference)?String(row.jointCentreDifference):'';item.dataset.endKneeAngle=Number.isFinite(row.endKneeAngle)?String(row.endKneeAngle):'';item.dataset.endHipAngle=Number.isFinite(row.endHipAngle)?String(row.endHipAngle):'';item.dataset.endElbowAngle=Number.isFinite(row.endElbowAngle)?String(row.endElbowAngle):'';}
   const head=doc.createElement('h3');head.textContent=(barTimingRow(row)?say('תצפית מוט משוערת ','Estimated bar observation '):say('חזרה משוערת ','Estimated rep '))+(n+1);item.append(head);
   const details=doc.createElement('p');details.textContent=(barTimingRow(row)?say('חלון תנועה לאחר ההיפוך: ','Motion window after reversal: '):say('משך עלייה משוער: ','Estimated ascent: '))+row.ascentSeconds.toFixed(2)+' s';item.append(details);
   for(const check of simpleReviewChecks(r.lift,row).filter(c=>c.key!=='depth-proxy')){
    const line=doc.createElement('div');line.className='simple-check simple-check-'+check.status;
    const label=doc.createElement('strong');label.textContent=descriptions[check.key];
    const finding=doc.createElement('p');finding.textContent=statuses[check.status];
    if(check.value!==null)finding.textContent+=' · '+check.value.toFixed(1)+'°';
    line.append(label,finding);
    if(Number.isFinite(check.at)){const jump=doc.createElement('button');jump.type='button';jump.className='quiet';jump.textContent=say('צפה בפריים ','View frame ')+check.at.toFixed(2)+'s';jump.onclick=()=>{if(state.exporting)return;closeAdjustment();stopGuided();v.pause();v.currentTime=check.at;};line.append(jump);}
    item.append(line);
   }
   const manual=manualAt(row.bottomAt),gap=manual&&simpleManualDepthGap(manual.kneeY,manual.hip,v.videoHeight);
   if(gap){const summary=doc.createElement('p');summary.className='simple-adjust-measurement';summary.textContent=measurementText(gap);item.append(summary);}
   if(adjustPanel()&&simpleCanAdjustDepth(r,n,v.duration)){
    const edit=doc.createElement('button');edit.type='button';edit.className='quiet simple-adjust-open';if(edit.dataset)edit.dataset.adjustDepth=String(n);
    edit.textContent=barTimingRow(row)?say('אם זה סקוואט: מדידת עומק אופציונלית','If this is a squat: optional depth measurement'):say('מדידת עומק אופציונלית','Optional depth measurement');
    edit.onclick=()=>openAdjustment(n);item.append(edit);
   }
   events.append(item);
  }
  save.hidden=!r.rows.length||typeof MediaRecorder==='undefined'||typeof overlay.captureStream!=='function';save.disabled=state.exporting;syncGuideUI();
  paint();
 }
 function selectReport(){
  const selection=simpleChooseSubject(state.frames,{width:v.videoWidth,height:v.videoHeight,duration:v.duration,liftHint:null});
  state.samples=selection.samples;state.report=selection.report;
  if(!state.report.rows.length&&state.barRows.length){
   state.samples=[];state.report={lift:'bar',rows:state.barRows,reason:'bar-only',coverage:0,officialJudgment:null};
  }else if(!state.report.rows.length&&!state.frames.length)state.report={...state.report,reason:'model'};
  show();
 }
 async function analyze(f){
  clear();const token=state.epoch;
  if(!f)return;
  if(f.size>150*1024*1024){statusText('הסרטון גדול מדי. נסו קטע קצר עד 150MB.','Video is too large. Try a short clip up to 150 MB.');return;}
  setBusy(true);statusText('פותחים את הסרטון…','Opening video…');
  try{
   state.url=URL.createObjectURL(f);v.hidden=false;
   await waitEvent('loadeddata',token,()=>{v.src=state.url;v.load();},()=>false);
   if(!finite(v.duration)||v.duration<=0||v.duration>60)throw Error('duration');
   state.mediaReady=true;v.pause();statusText('טוענים מנגנון ניתוח…','Loading analysis…');
   let model;try{model=await loadModel();}catch{model=null;}if(token!==state.epoch)return;
   const frameCanvas=doc.createElement('canvas'),scale=Math.min(1,512/Math.max(v.videoWidth,v.videoHeight));frameCanvas.width=Math.max(16,Math.round(v.videoWidth*scale/2)*2);frameCanvas.height=Math.max(16,Math.round(v.videoHeight*scale/2)*2);
   const frameCtx=frameCanvas.getContext('2d',{willReadFrequently:true});
   const count=Math.max(1,Math.ceil(v.duration*5)),peopleFrames=[];
   for(let i=0;model&&i<count;i++){
    if(token!==state.epoch)return;
    await seek(i/5,token);
    frameCtx.drawImage(v,0,0,frameCanvas.width,frameCanvas.height);
    let people;try{people=(model.detect(frameCanvas).landmarks??[]).slice(0,SIMPLE_MAX_PEOPLE).map(p=>assessPose([p],frameCanvas.width,frameCanvas.height));}catch{model=null;peopleFrames.length=0;break;}
    peopleFrames.push({t:v.currentTime,people});
    if(i%4===0)statusText('מנתחים את הסרטון… '+Math.round((i+1)/count*100)+'%','Analyzing your video… '+Math.round((i+1)/count*100)+'%');
    await new Promise(resolve=>setTimeout(resolve,0));
   }
   if(token!==state.epoch)return;
   state.frames=peopleFrames;
   const poseReview=simpleChooseSubject(state.frames,{width:v.videoWidth,height:v.videoHeight,duration:v.duration,liftHint:null});
   if(!poseReview.report.rows.length){
    statusText('זיהוי גוף לא מספיק; בודקים תנועת מוט…','Insufficient pose evidence; reviewing bar motion…');
    const scanner=createBarCheckpointScanner(),sideScanner=createSidePlateCheckpointScanner(),yellowScanner=createFarYellowPlateCheckpointScanner(),small=doc.createElement('canvas'),factor=Math.min(1,256/Math.max(v.videoWidth,v.videoHeight));
    small.width=Math.max(32,Math.round(v.videoWidth*factor/2)*2);small.height=Math.max(32,Math.round(v.videoHeight*factor/2)*2);
    const cx=small.getContext('2d',{willReadFrequently:true});
    if(cx)for(let i=0;i<Math.ceil(v.duration*10);i++){
     if(token!==state.epoch)return;
     await seek(i/10,token);cx.drawImage(v,0,0,small.width,small.height);const image=cx.getImageData(0,0,small.width,small.height);scanner.add(v.currentTime,image);sideScanner.add(v.currentTime,image);yellowScanner.add(v.currentTime,image);
     if(i%10===0){statusText('בודקים תנועת מוט… '+Math.round((i+1)/Math.ceil(v.duration*10)*100)+'%','Reviewing bar motion… '+Math.round((i+1)/Math.ceil(v.duration*10)*100)+'%');await new Promise(resolve=>setTimeout(resolve,0));}
    }
    state.barRows=simpleAutomaticBarRows(scanner.finish(),sideScanner.finish(),yellowScanner.finish(),v.duration);
   }
   if(token!==state.epoch)return;
   // Give normal playback back at the start, not at an estimated checkpoint.
   await seek(0,token);if(token!==state.epoch)return;
   setBusy(false);selectReport();
   statusText(state.barRows.length?'נמצאו נקודות היפוך משוערות; אנטומיה לא אומתה':'הניתוח הסתיים',state.barRows.length?'Estimated reversals found; anatomy unverified':'Analysis complete');
  }catch(e){if(token!==state.epoch)return;state.samples=[];state.report=null;statusText(e.message==='duration'?'יש לבחור סרטון עד 60 שניות.':e.message==='model'?'לא ניתן לנתח: מנגנון זיהוי הגוף לא נטען. בדקו חיבור ורעננו.':'לא ניתן לקרוא את פריימי הסרטון במכשיר. נסו MP4 קצר.',e.message==='duration'?'Choose a clip up to 60 seconds.':e.message==='model'?'Could not analyze: pose model failed to load. Check connection and refresh.':'Could not read video frames on this device. Try a short MP4.');}
  finally{if(token===state.epoch)setBusy(false);}
 }
 file.onchange=()=>{const f=file.files?.[0];file.value='';if(f)void analyze(f);};
 cancel.onclick=()=>{clear();statusText('בחרו סרטון כדי להתחיל','Choose a video to begin');};
 async function exportVideo(){
  if(state.running||state.exporting||!state.report?.rows.length)return;
  const plan=simpleGuidedPlan(state.report,v.duration);if(!plan.length)return;stopGuided();
  const token=state.epoch;
  closeAdjustment();state.exporting=true;setBusy(false);statusText('מכינים סרטון מסומן…','Preparing annotated video…');
  let stream,recorder;
  try{
   const canvas=doc.createElement('canvas');resize();canvas.width=overlay.width;canvas.height=overlay.height;
   const c=canvas.getContext('2d');if(!c||typeof canvas.captureStream!=='function')throw Error('unsupported');
   // Export may start during ordinary playback. Freeze the media clock
   // before rewinding so it cannot advance while the seek settles.
   v.pause();
   await seek(0,token);stream=canvas.captureStream(30);
   const mime=['video/mp4','video/webm;codecs=vp8','video/webm'].find(m=>MediaRecorder.isTypeSupported?.(m));
   recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);state.recorder=recorder;const chunks=[];
   const stopped=new Promise((res,rej)=>{recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onstop=()=>res();recorder.onerror=rej;});
   const draw=()=>{c.drawImage(v,0,0,canvas.width,canvas.height);marks(c,canvas.width,canvas.height,v.currentTime);};
   // No guide stage yet. Do not capture an unrelated manual mark at t=0.
   c.drawImage(v,0,0,canvas.width,canvas.height);recorder.start(500);
   const completed=await guideDriver(plan,()=>token===state.epoch&&state.exporting,token,draw);
   if(!completed&&token===state.epoch)throw Error('incomplete guided export');
   if(recorder.state==='recording')recorder.stop();await stopped;if(token!==state.epoch)return;
   if(!chunks.length)throw Error('empty');const type=recorder.mimeType||chunks[0].type;const data=new Blob(chunks,{type}),a=doc.createElement('a'),url=URL.createObjectURL(data);
   a.href=url;a.download='DoctorCoach-Judge-annotated.'+(type.includes('mp4')?'mp4':'webm');a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
   statusText('הסרטון המסומן הוכן (ללא קול).','Annotated video prepared (no audio).');
  }catch{if(token===state.epoch)statusText('ייצוא וידאו אינו נתמך במכשיר זה. אפשר לצפות בסימון בנגן.','Video export unsupported here; annotated playback remains available.');}
  finally{if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(t=>t.stop());if(token===state.epoch){state.recorder=null;state.exporting=false;state.guideStage=null;v.pause();v.playbackRate=1;setBusy(false);paint();}}
 }
 save.onclick=()=>void exportVideo();
 el('language').addEventListener('click',()=>{if(state.report){show();syncAdjustment();}else if(!state.running)statusText('בחרו סרטון כדי להתחיל','Choose a video to begin');});
 statusText('בחרו סרטון כדי להתחיל','Choose a video to begin');
}

