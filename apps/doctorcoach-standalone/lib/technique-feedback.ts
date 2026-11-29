import {describeMovementProfile,emptyMovementProfile,parseMovementProfile,validMovementDate,type MovementProfile} from './technique-profile.ts';
export const FEEDBACK_SCHEMA='dc-technique-feedback-request-v1';
type Lang='he'|'en';
export type FeedbackRequest={schema:typeof FEEDBACK_SCHEMA;reviewOnly:true;independentlyValidated:false;automaticLoadAdjustment:false;date:string;profile:MovementProfile};
export type FeedbackDecision='reviewed-for-discussion'|'needs-more-evidence'|'not-supported';
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const signed=(n:number|null,d=2)=>n===null?'—':(n>0?'+':'')+n.toFixed(d);
/** Share only the selected session and at most three same-context baseline sessions. */
export function buildFeedbackRequest(input:MovementProfile,date:string):FeedbackRequest{
 const p=parseMovementProfile(input),s=p.sessions.find(x=>x.date===date);if(!s)throw Error('Missing selected date');
 const baseline=p.sessions.filter(x=>x.date<s.date&&x.weight===s.weight&&x.reps===s.reps).slice(0,3);
 return {schema:FEEDBACK_SCHEMA,reviewOnly:true,independentlyValidated:false,automaticLoadAdjustment:false,date,profile:{...emptyMovementProfile(),sessions:[...baseline,s]}};
}
export function parseFeedbackRequest(input:unknown):FeedbackRequest{
 if(!obj(input)||input.schema!==FEEDBACK_SCHEMA||input.reviewOnly!==true||input.independentlyValidated!==false||input.automaticLoadAdjustment!==false||!validMovementDate(input.date))throw Error('Invalid technique review request');
 const p=parseMovementProfile(input.profile),r=buildFeedbackRequest(p,input.date);
 if(p.sessions.length!==r.profile.sessions.length||p.sessions.length>4||p.sessions.at(-1)?.date!==input.date)throw Error('Invalid review scope');
 return r;
}
export async function feedbackFingerprint(input:unknown):Promise<string>{
 const normalized=parseFeedbackRequest(input),bytes=new TextEncoder().encode(JSON.stringify(normalized));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export function describeTechniqueFeedback(input:unknown,language:Lang){
 const request=parseFeedbackRequest(input),row=describeMovementProfile(request.profile).at(-1)!;
 const s=request.profile.sessions.at(-1)!,t=(he:string,en:string)=>language==='en'?en:he;
 const lift=s.series.lift==='squat'?t('סקוואט','Squat'):s.series.lift==='bench'?t('בנץ׳','Bench press'):t('דדליפט','Deadlift');
 const headline=t('משוב תנועה אישי — טיוטה לסקירת מאמן','Personal movement feedback — draft for coach review');
 const context=lift+' · '+(s.series.side==='left'?t('שמאל','Left'):t('ימין','Right'))+' · '+s.date+' · '+s.weight+' kg × '+s.reps+' · RPE '+s.rpe+' · e1RM '+(row.e1rm?.toFixed(1)??'—')+' kg';
 const observed=t('חציוני מדידות בתמונה','Projected observation medians')+': '+row.medians.ascentSeconds.toFixed(2)+' s · '+row.medians.angleExcursion.toFixed(1)+'° · '+(100*row.medians.projectedTravel).toFixed(1)+'%';
 const comparison=row.delta&&row.baseline?t('שינוי מול שלושת תאריכי הבסיס','Change versus three baseline dates')+' ('+row.baseline.dates.join(', ')+'): '+signed(row.delta.ascentSeconds)+' s · '+signed(row.delta.angleExcursion,1)+'° · '+signed(100*row.delta.projectedTravel,1)+'% · RPE '+signed(row.rpeDelta,1)+' · e1RM '+signed(row.e1rmDelta,1)+' kg':t('אין עדיין שלושה תאריכי בסיס תואמים. אין מסקנת שינוי לאורך זמן.','Fewer than three matched baseline dates. No longitudinal comparison yet.');
 const observation=row.timingOutsideObservedRange===true?t('משך העלייה מחוץ לטווח הבסיס בתוספת רזולוציית הדגימה. בדקו את הסרטון והקשר האימון עם המאמן.','Observed ascent duration is outside the baseline range plus sampling resolution. Review the recording and workout context with the coach.'):row.timingOutsideObservedRange===false?t('משך העלייה בתוך טווח הבסיס בתוספת רזולוציית הדגימה; אין בכך הוכחת שיפור או הידרדרות.','Observed ascent duration is within the baseline range plus sampling resolution; this does not establish improvement or deterioration.'):t('יש לאסוף תצפיות תואמות נוספות לפני השוואה.','Collect additional comparable observations before comparing.');
 const limits=t('נתונים דו־ממדיים והקשר בדיווח עצמי, לא אימות עצמאי. RPE מדווח ו-e1RM מחושב בנפרד; אין להסיק עייפות, טכניקה תקינה, סיכון או עומס מומלץ. נדרשת סקירת מאמן.','Projected observations and self-reported context, not independently validated. RPE is reported and e1RM separately estimated; no inference of fatigue, technique quality, risk or recommended load. Coach review required.');
 return {headline,context,observed,comparison,observation,limits,state:row.baseline?'comparison':'collecting'} as const;
}
export function coachReviewMessage(input:unknown,language:Lang,reference:string,decision:FeedbackDecision,note:string,sourceReviewed:boolean){
 if(!/^[0-9a-f]{64}$/.test(reference)||!['reviewed-for-discussion','needs-more-evidence','not-supported'].includes(decision)||typeof note!=='string'||note.trim().length<2||note.trim().length>600||decision==='reviewed-for-discussion'&&!sourceReviewed)throw Error('Review incomplete');
 const r=describeTechniqueFeedback(input,language),t=(he:string,en:string)=>language==='en'?en:he;
 const label=decision==='reviewed-for-discussion'?t('נסקר ואושר לדיון אישי בלבד','Reviewed and approved for individual discussion only'):decision==='needs-more-evidence'?t('נדרשות תצפיות נוספות','More evidence needed'):t('הממצא אינו נתמך בסקירת המאמן','Finding not supported by coach review');
 return [t('DoctorCoach · סקירת משוב תנועה','DoctorCoach · Movement feedback review'),t('מזהה דוח','Report fingerprint')+': '+reference,r.context,r.observed,r.comparison,r.observation,t('החלטת המאמן','Coach decision')+': '+label,t('בדיקת הסרטון וההקשר המקוריים','Original recording and context reviewed')+': '+(sourceReviewed?t('כן, לפי הצהרת המאמן','Yes, coach-attested'):t('לא','No')),t('הערת המאמן','Coach note')+': '+note.trim(),r.limits,t('הודעה זו אינה משנה את תוכנית האימון או המשקל. החלטה קלינית/אימונית תישאר בידי הצוות והמתאמן.','This message does not change the program or load. Training decisions remain with the coach and trainee.')].join('\n');
}
