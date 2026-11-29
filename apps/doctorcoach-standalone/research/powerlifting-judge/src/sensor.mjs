// Compare already reviewed video ascent estimates with an explicit external sensor reference.
// No sensor is simulated as a real device and no alignment is inferred from velocity.
export const SENSOR_SCHEMA='dc-sensor-reference-v1';
export function validateSensorReference(input){
 if(!input||input.schema!==SENSOR_SCHEMA||!['squat','bench','deadlift'].includes(input.lift)||!Array.isArray(input.reps)||input.reps.length>200||!input.reps.length)throw Error('Invalid sensor reference');
 const ids=new Set();let end=-Infinity;
 const reps=input.reps.map(r=>{
  if(!r||typeof r.id!=='string'||!/^rep-[1-9][0-9]{0,2}$/.test(r.id)||ids.has(r.id)||![r.start,r.end,r.meanVelocityMps].every(Number.isFinite)||r.start<0||r.end<=r.start||r.start<end||r.meanVelocityMps<=0||r.meanVelocityMps>4)throw Error('Invalid sensor rep');
  ids.add(r.id);end=r.end;return {id:r.id,start:r.start,end:r.end,meanVelocityMps:r.meanVelocityMps};
 });
 return {schema:SENSOR_SCHEMA,lift:input.lift,reps};
}
export function compareSensorReference(rows,input,{lift,sameRecording=false,timeAligned=false,source='local-video',maxOffset=.12}={}){
 const empty=reason=>({available:false,reason,matched:0,referenceCount:input?.reps?.length??0,meanAbsoluteErrorMps:null,biasMps:null,maxAbsoluteErrorMps:null,rows:[]});
 if(!sameRecording||!timeAligned||source!=='local-video')return empty('reference-not-confirmed');
 let reference;try{reference=validateSensorReference(input);}catch{return empty('invalid-reference');}
 if(reference.lift!==lift)return empty('lift-mismatch');
 if(!Array.isArray(rows)||!Number.isFinite(maxOffset)||maxOffset<=0||maxOffset>.25)return empty('invalid-video-results');
 const output=[];
 for(const s of reference.reps){
  const r=rows.find(r=>r.id===s.id);
  if(!r||r.review!=='user-confirmed'||!Number.isFinite(r.meanVelocityMps)||r.meanVelocityMps<=0||!Number.isFinite(r.start)||!Number.isFinite(r.end)||Math.abs(r.start-s.start)>maxOffset||Math.abs(r.end-s.end)>maxOffset){output.push({id:s.id,status:'unmatched'});continue;}
  const err=r.meanVelocityMps-s.meanVelocityMps;
  output.push({id:s.id,status:'matched',videoMps:r.meanVelocityMps,sensorMps:s.meanVelocityMps,errorMps:err,startOffsetSeconds:r.start-s.start,endOffsetSeconds:r.end-s.end});
 }
 const matches=output.filter(r=>r.status==='matched');if(!matches.length)return {...empty('no-reviewed-aligned-pairs'),rows:output};
 const round=n=>Math.round(n*1000)/1000;
 return {available:true,reason:'user-supplied-sensor-comparison',matched:matches.length,referenceCount:reference.reps.length,meanAbsoluteErrorMps:round(matches.reduce((s,r)=>s+Math.abs(r.errorMps),0)/matches.length),biasMps:round(matches.reduce((s,r)=>s+r.errorMps,0)/matches.length),maxAbsoluteErrorMps:round(Math.max(...matches.map(r=>Math.abs(r.errorMps)))),rows:output.map(r=>r.status==='matched'?{...r,errorMps:round(r.errorMps),startOffsetSeconds:round(r.startOffsetSeconds),endOffsetSeconds:round(r.endOffsetSeconds)}:r),independentlyValidated:false};
}
