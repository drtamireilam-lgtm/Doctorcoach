// Local review handoff only; not a write to the DoctorCoach training database.
export function buildTrainingReview({lift,source,measurement,summary,hybrid=null}){
 if(source!=='local-video'||!['squat','bench','deadlift'].includes(lift)||!Array.isArray(measurement?.rows)||measurement.rows.length>1000)throw Error('Local video review required');
 const rows=measurement.rows.map(r=>{
  if(!/^rep-[1-9][0-9]*$/.test(r.id)||!Number.isInteger(r.segment)||r.segment<0||!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.end<=r.start)throw Error('Invalid candidate');
  const reviewed=measurement.calibrated===true&&r.review==='user-confirmed'&&Number.isFinite(r.meanVelocityMps)&&r.meanVelocityMps>0;
  return {id:r.id,segment:r.segment,ascentStartSeconds:r.start,ascentEndSeconds:r.end,status:reviewed?'user-reviewed-projection':'candidate-only',meanVerticalVelocityMps:reviewed?r.meanVelocityMps:null};
 });
 return {schema:'dc-smart-training-review-v1',source,lift,reviewOnly:true,independentlyValidated:false,automaticLoadAdjustment:false,candidates:rows,hybridEvidence:hybrid?.samples>0?{samples:hybrid.samples,eligible:hybrid.eligible,provisional:hybrid.provisional,missing:hybrid.missing,independentlyValidated:false}:null,coverage:{observed:summary.observed,missing:summary.missing,provisional:summary.provisional,segments:summary.segments}};
}
