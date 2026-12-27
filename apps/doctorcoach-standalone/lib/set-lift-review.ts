// Device-local review. Never add this data to a workout patch or a sync queue.
export type LiftKind='squat'|'bench'|'deadlift';
export function reviewLift(id:string):LiftKind|null{
 switch(id){
  case 'squat': case 'back-squat': case 'paused-squat': return 'squat';
  case 'barbell-bench': case 'paused-bench': case 'close-grip-bench': return 'bench';
  case 'deadlift': case 'sumo-deadlift': return 'deadlift';
  default: return null;
 }
}
export function reviewKey(owner:string|undefined,session:string,slot:string,id:string,index:number){
 if(!owner?.trim()||!session||!slot||!reviewLift(id)||!Number.isSafeInteger(index)||index<0)return null;
 return 'dc:lift-review:v1:'+JSON.stringify([owner,session,slot,id,index]);
}
type Rep={seconds:number;knee:number|null;hip:number|null;elbow:number|null};
export type LiftSummary={lift:LiftKind;reps:Rep[];marks:{at:number;gap:number}[]};
const object=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const within=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const angle=(v:unknown)=>within(v,0,180)?Math.round(v):null;

// Rebuild from an allowlist even on local reads. Never retain images, landmarks,
// file identifiers, inferred verdicts, load, or personal information from a frame.
export function parseReview(value:unknown,lift:LiftKind):LiftSummary|null{
 if(!object(value)||value.lift!==lift||!Array.isArray(value.reps)||!Array.isArray(value.marks)||
    value.reps.length>40||value.marks.length>60||(!value.reps.length&&!value.marks.length)||
    (value.marks.length&&lift!=='squat'))return null;
 const out:LiftSummary={lift,reps:[],marks:[]};
 for(const r of value.reps){
  if(!object(r)||!within(r.seconds,.01,60))return null;
  out.reps.push({seconds:Math.round(r.seconds*100)/100,knee:lift==='bench'?null:angle(r.knee),
    hip:lift==='bench'?null:angle(r.hip),elbow:lift==='bench'?angle(r.elbow):null});
 }
 for(const m of value.marks){
  if(!object(m)||!within(m.at,0,60)||!within(m.gap,-100,100))return null;
  out.marks.push({at:Math.round(m.at*1000)/1000,gap:Math.round(m.gap*10)/10});
 }
 return out;
}
export function storedReview(raw:string|null,lift:LiftKind){
 try{return raw&&raw.length<16384?parseReview(JSON.parse(raw),lift):null;}catch{return null;}
}
