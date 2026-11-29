// Read-only local file boundary. Never interpreted as authenticated coaching or load data.
export type TechniqueLift='squat'|'bench'|'deadlift';
export type TechniqueAngle={raw:number;median:number;range:number;samples:3};
export type TechniqueReviewEvent={t:number;rawEventTime:number;confirmationAt:number;kind:string;side:'left'|'right';observedSpanSeconds:number|null;angles:Record<string,TechniqueAngle>|null};
export type TechniqueTrainingReview={schema:'dc-smart-training-technique-review-v1';source:'local-video';lift:TechniqueLift;duration:number;reviewOnly:true;independentlyValidated:false;automaticLoadAdjustment:false;events:TechniqueReviewEvent[]};
const kinds:Record<TechniqueLift,string>={squat:'minimum-projected-angle',bench:'projected-wrist-lower-band-entry',deadlift:'projected-upper-stability-entry'};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const num=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
export function parseTechniqueTrainingReview(input:unknown):TechniqueTrainingReview{
 const bad=()=>new Error('Invalid local technique review');
 if(!obj(input)||input.schema!=='dc-smart-training-technique-review-v1'||input.source!=='local-video'||typeof input.lift!=='string'||!Object.hasOwn(kinds,input.lift)||!num(input.duration,0.001,3600)||input.reviewOnly!==true||input.independentlyValidated!==false||input.automaticLoadAdjustment!==false||!Array.isArray(input.events)||input.events.length<1||input.events.length>300)throw bad();
 const lift=input.lift as TechniqueLift,duration=input.duration;let last=-1;
 const events:TechniqueReviewEvent[]=input.events.map((e:unknown)=>{
  if(!obj(e)||!num(e.t,0,duration+.001)||e.t<=last||!num(e.rawEventTime,0,duration+.001)||!num(e.confirmationAt,e.t,duration+.001)||e.kind!==kinds[lift]||(e.side!=='left'&&e.side!=='right')||(e.observedSpanSeconds!==null&&!num(e.observedSpanSeconds,0,duration)))throw bad();
  if(lift==='squat'&&e.observedSpanSeconds!==null||lift!=='squat'&&(e.observedSpanSeconds===null||Math.abs((e.confirmationAt-e.t)-(e.observedSpanSeconds as number))>.002))throw bad();
  last=e.t;let angles:Record<string,TechniqueAngle>|null=null;
  if(e.angles!==null){if(!obj(e.angles)||!Object.keys(e.angles).length)throw bad();angles={};for(const [k,a] of Object.entries(e.angles)){if(!(lift==='bench'?['elbow']:['knee','hip']).includes(k)||!obj(a)||!num(a.raw,0,180)||!num(a.median,0,180)||!num(a.range,0,25)||a.samples!==3||Math.abs(a.raw-a.median)>a.range+.001)throw bad();angles[k]={raw:a.raw,median:a.median,range:a.range,samples:3};}}
  return {t:e.t,rawEventTime:e.rawEventTime,confirmationAt:e.confirmationAt,kind:e.kind as string,side:e.side,observedSpanSeconds:e.observedSpanSeconds as number|null,angles};
 });
 return {schema:'dc-smart-training-technique-review-v1',source:'local-video',lift,duration,reviewOnly:true,independentlyValidated:false,automaticLoadAdjustment:false,events};
}
