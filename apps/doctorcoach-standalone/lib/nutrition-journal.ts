import {nutritionDiaryFields} from './nutrition-care-pathway.ts';
export type JournalEntry={id:string;day:string;version:number;mealDescription?:string;mealTiming?:string;appetiteDaily?:string;appetiteContext?:string;toleranceNotes?:string;hydrationContext?:string;dayType?:string;note?:string;reviewed:boolean};
export type JournalReview={id:string;recordId:string;recordVersion:number;day:string;note:string;createdAt:string};
export type JournalContext={day:string;completedWorkouts:number;sleep:number|null;energy:number|null};
export type NutritionJournalBundle={viewer:'patient'|'dietitian';today:string;from:string;to:string;canReview:boolean;available:boolean;entries:JournalEntry[];reviews:JournalReview[];context:JournalContext[];reviewHistoryLimited:boolean};
export const journalTextKeys=[...nutritionDiaryFields.filter(k=>k!=='appetiteDaily'),'note'] as const;
export const journalAppetites=['usual','reduced','increased','variable'] as const;
// Same predicate in the per-client journal and staff aggregate. Measurements alone
// never create a dietary review obligation. No clinical scoring or targets.
export function journalPredicate(alias:string){
 if(!['w','j'].includes(alias))throw Error('Invalid internal journal alias');
 return '('+journalTextKeys.map(k=>`length(trim(COALESCE(json_extract(${alias}.content_json,'$.${k}'),'')))>0`).concat(`json_extract(${alias}.content_json,'$.appetiteDaily') IN ('usual','reduced','increased','variable')`).join(' OR ')+')';
}
export function journalSummary(entries:readonly JournalEntry[]){
 const appetite=Object.fromEntries(journalAppetites.map(k=>[k,entries.filter(r=>r.appetiteDaily===k).length]));
 return {days:new Set(entries.map(r=>r.day)).size,reviewed:entries.filter(r=>r.reviewed).length,awaiting:entries.filter(r=>!r.reviewed).length,appetite,trainingDays:entries.filter(r=>r.dayType==='training').length,restDays:entries.filter(r=>r.dayType==='rest').length};
}
