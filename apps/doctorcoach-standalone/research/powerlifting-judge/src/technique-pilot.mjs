import {validateTechniqueReference,compareTechniqueReference,matchTechniqueEvents} from './technique.mjs';
export const PILOT_REFERENCE_SCHEMA='dc-technique-pilot-reference-v1';
const tpFinite=Number.isFinite,tpRound=n=>Math.round(n*1000)/1000;
const tpCode=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{3,24}$/.test(s);
/** Attestation is not verified identity, independent expertise, or clinical ground truth. */
export function makePilotReference(reference,reviewer,attested=false){
 if(!tpCode(reviewer)||!attested)throw Error('Reviewer code and attestations required');
 return {schema:PILOT_REFERENCE_SCHEMA,reviewer:reviewer.toLowerCase(),blindAttested:true,exhaustiveAttested:true,independentAttested:true,reference:validateTechniqueReference(reference)};
}
export function parsePilotReference(data){
 if(data?.schema!==PILOT_REFERENCE_SCHEMA||data.blindAttested!==true||data.exhaustiveAttested!==true||data.independentAttested!==true)throw Error('Invalid pilot reference');
 return makePilotReference(data.reference,data.reviewer,true);
}
export function pilotReferenceMatches(data,{lift,duration,recordingSha256}){
 const ref=parsePilotReference(data).reference;
 return ref.lift===lift&&ref.recordingSha256===recordingSha256&&tpFinite(duration)&&Math.abs(ref.duration-duration)<=.05;
}
/** Two separately attested annotations, compared to the same raw pose event stream. No majority or truth claim. */
export function evaluateTechniquePilot(evidence,first,second){
 const fail=reason=>({available:false,reason,independentlyValidated:false});let a,b;
 try{a=parsePilotReference(first);b=parsePilotReference(second);}catch{return fail('invalid-references');}
 if(a.reviewer===b.reviewer)return fail('distinct-reviewers-required');
 if(!evidence||!pilotReferenceMatches(a,evidence)||!pilotReferenceMatches(b,evidence))return fail('recording-mismatch');
 const modelA=compareTechniqueReference(evidence,a.reference,{method:'pose',blinded:true,exhaustive:true,tolerance:.35}),modelB=compareTechniqueReference(evidence,b.reference,{method:'pose',blinded:true,exhaustive:true,tolerance:.35});
 if(!modelA.available||!modelB.available)return fail('full-recording-scan-required');
 const pairs=matchTechniqueEvents(a.reference.events,b.reference.events.map((e,i)=>({...e,id:i})),.35);
 const byTime=new Map(a.reference.events.map(e=>[e.t,e.finding]));
 let comparable=0,agree=0,uncertain=0;for(const p of pairs){const x=byTime.get(p.referenceTime),y=b.reference.events[p.predictedId].finding;if(x==='uncertain'||y==='uncertain'){uncertain++;continue;}comparable++;agree+=Number(x===y);}
 const human={aEvents:a.reference.events.length,bEvents:b.reference.events.length,matched:pairs.length,unmatchedA:a.reference.events.length-pairs.length,unmatchedB:b.reference.events.length-pairs.length,meanAbsoluteSeconds:pairs.length?tpRound(pairs.reduce((sum,p)=>sum+Math.abs(p.errorSeconds),0)/pairs.length):null,findingComparable:comparable,findingAgree:agree,findingUncertain:uncertain};
 return {available:true,schema:'dc-technique-pilot-comparison-v1',scope:'self-attested two-reviewer event timing, not ground truth',lift:evidence.lift,toleranceSeconds:.35,human,modelA,modelB,independentlyValidated:false,automaticLoadAdjustment:false};
}
/** Quality is observability, not probability of correct technique. */
export function techniquePilotQuality(evidence){
 const p=evidence?.quality,method=evidence?.methods?.pose;
 if(!p||!method||!Array.isArray(method.events)||!Number.isInteger(p.total)||p.total<1||!Number.isInteger(p.observed)||p.observed<0||p.observed>p.total||!tpFinite(p.longestSeconds)||p.longestSeconds<0||!Number.isInteger(p.runs)||p.runs<0)return null;
 const complete=method.events.length;
 return {total:p.total,observed:p.observed,coveragePercent:tpRound(100*p.observed/p.total),longestSeconds:p.longestSeconds,runs:p.runs,side:p.side,complete,partial:evidence.partialPose,state:!method.full?'incomplete-scan':complete===0?'no-complete-candidate':'candidate-review-only',calibratedConfidence:null};
}
