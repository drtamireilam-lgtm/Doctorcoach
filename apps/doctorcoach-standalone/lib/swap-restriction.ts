import {TrainingError,type SessionExercise,type TrainingSession} from './training.ts';
import {trainingWriteGuard} from './training-write-guard.ts';
import {healthConsentGuard} from './consent-server.ts';
import {combineCareGuards} from './care-write-guard.ts';
import {swapBlockedByResults} from './smart-exercise.ts';
import type {ProgramAuthorConfig} from './program-author.ts';
// Medical return-plan restrictions are free text. Do not interpret them as
// clearance or claim any alternative is medically safe. A clinician must
// explicitly clear/edit the restrictions or change the prescribed plan.
export function swapRestrictionGuard(owner:string){
 return {sql:`NOT EXISTS(SELECT 1 FROM wellness_records w WHERE w.client_id=? AND w.kind='return'
 AND length(trim(COALESCE(json_extract(w.content_json,'$.limits'),'')))>0
 AND (COALESCE(json_extract(w.content_json,'$.episodeId'),'')='' OR NOT EXISTS(SELECT 1 FROM wellness_records e WHERE e.client_id=w.client_id AND e.kind='episode' AND e.id=json_extract(w.content_json,'$.episodeId') AND json_extract(e.content_json,'$.status')='closed')))`,args:[owner]};
}
export async function requireSwapRestrictions(db:D1Database,owner:string){
 const g=swapRestrictionGuard(owner),r=await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>();
 if(!r?.allowed)throw new TrainingError('קיימות בתיק הנחיות רפואיות להגבלת פעילות. יש לבדוק עם הרופא לפני החלפת תרגיל.',403);
}
// Pain-map reports are independent of set results. Keep their exercise association
// intact, including legacy reports that did not specify a unique occurrence.
export function swapPainGuard(owner:string,sessionId:string,item:Pick<SessionExercise,'exerciseId'|'occurrenceId'>){
 return {sql:`NOT EXISTS(SELECT 1 FROM wellness_records w WHERE w.client_id=? AND w.kind='painLocation'
 AND json_extract(w.content_json,'$.sessionId')=? AND json_extract(w.content_json,'$.exerciseId')=?
 AND (COALESCE(json_extract(w.content_json,'$.occurrenceId'),'')='' OR json_extract(w.content_json,'$.occurrenceId')=?)
 AND COALESCE(json_extract(w.content_json,'$.intensity'),0)>0)`,args:[owner,sessionId,item.exerciseId,item.occurrenceId??'']};
}
export async function requireSwapPainFree(db:D1Database,owner:string,sessionId:string,item:SessionExercise){
 const g=swapPainGuard(owner,sessionId,item),r=await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>();
 if(!r?.allowed)throw new TrainingError('תועד כאב בתרגיל במפת הכאב. יש לבדוק עם הצוות לפני החלפה.',403);
}
export type SwapAvailability={ownerId:string;sessionId:string;version:number;allowed:boolean;reason:'medical-limits'|'recorded'|'pain'|'cardio'|'permission'|null};
export async function swapAvailability(db:D1Database,owner:string,session:TrainingSession,item:SessionExercise,config:ProgramAuthorConfig={}):Promise<SwapAvailability>{
 const g=combineCareGuards(trainingWriteGuard(owner,session,config),healthConsentGuard(owner),{sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[owner]});
 const permission=await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>();
 const base={ownerId:owner,sessionId:session.id,version:session.version};
 if(!permission?.allowed||session.status!=='active')return {...base,allowed:false,reason:'permission'};
 const blocked=swapBlockedByResults(item);if(blocked)return {...base,allowed:false,reason:blocked};
 const pain=swapPainGuard(owner,session.id,item),painFree=await db.prepare(`SELECT CASE WHEN ${pain.sql} THEN 1 ELSE 0 END allowed`).bind(...pain.args).first<{allowed:number}>();
 if(!painFree?.allowed)return {...base,allowed:false,reason:'pain'};
 const r=swapRestrictionGuard(owner),available=await db.prepare(`SELECT CASE WHEN ${r.sql} THEN 1 ELSE 0 END allowed`).bind(...r.args).first<{allowed:number}>();
 // The actual write repeats the same gates atomically.
 return {...base,allowed:!!available?.allowed,reason:available?.allowed?null:'medical-limits'};
}
