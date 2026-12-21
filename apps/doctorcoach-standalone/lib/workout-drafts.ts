import {isRecord, type SetResult} from './training.ts';
export type SetDraftFields=Pick<SetResult,'amount'|'weight'|'weightSource'> & {actualRpe:number|null;targetRpe:number|null;painDuring:number|null};
export type SetDraftContext={ownerId:string;sessionId:string;exerciseId:string;occurrenceId:string;setIndex:number};
export type IncompleteEffort='target'|'actual'|'both';
export type SetDraftReview={reviewWeight?:boolean;reviewAmount?:boolean;reviewActual?:boolean;reviewTarget?:boolean};
export type CachedSetDraft=SetDraftContext & SetDraftReview & {incompleteEffort?:IncompleteEffort;key:string;revision:string;updatedAt:number;base:SetDraftFields & {done:boolean};fields:SetDraftFields};
export const cachedSetKey=(context:SetDraftContext)=>JSON.stringify([context.ownerId,context.sessionId,context.occurrenceId,context.exerciseId,context.setIndex]);
export function setDraftFields(value:Partial<SetResult>&{targetRpe?:number|null}):SetDraftFields {
 return {amount:value.amount??null,weight:value.weight??null,actualRpe:value.actualRpe??null,targetRpe:value.targetRpe??null,painDuring:value.painDuring??null,
  ...(value.weightSource?{weightSource:value.weightSource}:{})};
}
// Typing the suggested number can also change an automatic load to manual.
export function draftWeightChanged(base:Pick<SetResult,'weight'|'weightSource'>,fields:Pick<SetResult,'weight'|'weightSource'>){
 return fields.weight!==base.weight||fields.weightSource!==base.weightSource;
}
// A first manual override protects the input but still permits comparison
// with the estimate. Replacing an existing manual value invalidates its label.
// Pain is handled separately across the entire workout.
type LoadFields=Pick<SetResult,'amount'|'weight'|'weightSource'|'actualRpe'> & {targetRpe:number|null};
// The automatic weight depends on both fields. Returning just one of them
// to its saved value still needs a blur before the new pair can be applied.
export function needsLoadInputReview(base:LoadFields&{done:boolean},fields:LoadFields,key:'amount'|'targetRpe'){
 if(fields[key]!==base[key])return true;
 return !base.done&&fields.weightSource==='automatic'&&fields.actualRpe==null&&
  (fields.amount!==base.amount||fields.targetRpe!==base.targetRpe);
}
export function affectsNextLoadPreview(saved:LoadFields,fields:LoadFields){
 return fields.amount!==saved.amount||fields.targetRpe!==saved.targetRpe||
  (fields.actualRpe??null)!==(saved.actualRpe??null)||
  (saved.weightSource==='manual'&&draftWeightChanged(saved,fields));
}
export const sameDraftFields=(a:Partial<SetResult>&{targetRpe?:number|null},b:Partial<SetResult>&{targetRpe?:number|null})=>JSON.stringify(setDraftFields(a))===JSON.stringify(setDraftFields(b));
export function makeWorkoutDraft(context:SetDraftContext,base:SetResult&{targetRpe:number|null},fields:SetResult&{targetRpe:number|null},previous?:CachedSetDraft,conflicted=false,incompleteEffort?:IncompleteEffort,review:SetDraftReview={}):CachedSetDraft {
 const keepBase=conflicted&&previous&&draftRecovery(previous,context,base)!=='ignore';
 // An unfinished decimal is not a measurement. Cache only which fields need
 // re-entry and keep the server values in place of any intermediate digits.
 const editable=setDraftFields(fields);
 if(incompleteEffort==='actual'||incompleteEffort==='both')editable.actualRpe=base.actualRpe??null;
 if(incompleteEffort==='target'||incompleteEffort==='both')editable.targetRpe=base.targetRpe;
 return {...context,
  ...(review.reviewWeight&&draftWeightChanged(base,editable)?{reviewWeight:true}:{}),
  ...(review.reviewAmount&&needsLoadInputReview(base,editable,'amount')?{reviewAmount:true}:{}),
  ...(review.reviewActual&&editable.actualRpe!==(base.actualRpe??null)?{reviewActual:true}:{}),
  ...(review.reviewTarget&&!base.done&&needsLoadInputReview(base,editable,'targetRpe')?{reviewTarget:true}:{}),
  ...(incompleteEffort?{incompleteEffort}:{}),key:cachedSetKey(context),revision:crypto.randomUUID(),updatedAt:Date.now(),
  base:keepBase?structuredClone(previous.base):{...setDraftFields(base),done:base.done},fields:editable};
}
function validFields(value:unknown) {
 if(!isRecord(value))return false;
 for(const [key,max] of [['amount',3600],['weight',1000],['actualRpe',10],['targetRpe',10],['painDuring',10]] as const){
  if(key!=='painDuring'&&!Object.hasOwn(value,key))return false;
  const n=value[key];if(n!=null&&(typeof n!=='number'||!Number.isFinite(n)||n<0||n>max))return false;
 }
 return value.weightSource===undefined||value.weightSource==='manual'||value.weightSource==='automatic';
}
/** Restore fields only, never a cached completion action or another owner's/session's/exercise's values. */
export function draftRecovery(record:unknown,context:SetDraftContext,saved:Partial<SetResult>&{targetRpe?:number|null}) {
 if(!isRecord(record)||record.key!==cachedSetKey(context)||!['ownerId','sessionId','exerciseId','occurrenceId','setIndex'].every(k=>record[k]===context[k as keyof SetDraftContext])||
  typeof record.revision!=='string'||!record.revision||!validFields(record.fields)||!validFields(record.base)||!isRecord(record.base)||typeof record.base.done!=='boolean')return 'ignore';
 const fields=record.fields as SetDraftFields,base=record.base as CachedSetDraft['base'];
 for(const flag of ['reviewWeight','reviewAmount','reviewActual','reviewTarget']){
  if(record[flag]!==undefined&&record[flag]!==true)return 'ignore';
 }
 if(record.incompleteEffort!==undefined&&!['target','actual','both'].some(v=>v===record.incompleteEffort))return 'ignore';
 if(!record.incompleteEffort&&sameDraftFields(fields,saved))return 'synced';
 return base.done===saved.done&&sameDraftFields(base,saved)?'restore':'conflict';
}
