import {isRecord, type SetResult} from './training.ts';
export type SetDraftFields=Pick<SetResult,'amount'|'weight'|'weightSource'> & {actualRpe:number|null;targetRpe:number|null;painDuring:number|null};
export type SetDraftContext={ownerId:string;sessionId:string;exerciseId:string;occurrenceId:string;setIndex:number};
// The workout revision bounds recovery but is never part of the device key.
type DraftSnapshotContext=SetDraftContext & {sessionVersion?:number};
export type IncompleteEffort='target'|'actual'|'both';
export type SetDraftReview={reviewWeight?:boolean;reviewAmount?:boolean;reviewActual?:boolean;reviewTarget?:boolean};
const editKeys=['painEdited','actualEdited','targetEdited','amountEdited','weightEdited'] as const;
type DraftEdits=Partial<Record<typeof editKeys[number],boolean>>;
export type CachedSetDraft=DraftSnapshotContext & SetDraftReview & DraftEdits & {incompleteEffort?:IncompleteEffort;key:string;revision:string;updatedAt:number;base:SetDraftFields & {done:boolean};fields:SetDraftFields};
export const cachedSetKey=(context:SetDraftContext)=>JSON.stringify([context.ownerId,context.sessionId,context.occurrenceId,context.exerciseId,context.setIndex]);
export function setDraftFields(value:Partial<SetResult>&{targetRpe?:number|null}):SetDraftFields {
 return {amount:value.amount??null,weight:value.weight??null,actualRpe:value.actualRpe??null,targetRpe:value.targetRpe??null,painDuring:value.painDuring??null,
  ...(value.weightSource?{weightSource:value.weightSource}:{})};
}
// Typing the suggested number can also change an automatic load to manual.
export function draftWeightChanged(base:Pick<SetResult,'weight'|'weightSource'>,fields:Pick<SetResult,'weight'|'weightSource'>){
 return fields.weight!==base.weight||fields.weightSource!==base.weightSource;
}
function draftEdits(base:SetDraftFields,fields:SetDraftFields){
 return {
  painEdited:(fields.painDuring??null)!==(base.painDuring??null),
  actualEdited:fields.actualRpe!==base.actualRpe,
  targetEdited:fields.targetRpe!==base.targetRpe,
  amountEdited:fields.amount!==base.amount,
  weightEdited:draftWeightChanged(base,fields)
 };
}
function recordedEdits(record:Pick<CachedSetDraft,'base'|'fields'> & DraftEdits){
 const edits=draftEdits(record.base,record.fields);
 for(const key of editKeys)edits[key]=record[key]??edits[key];
 return edits;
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
export function makeWorkoutDraft(context:DraftSnapshotContext,base:SetResult&{targetRpe:number|null},fields:SetResult&{targetRpe:number|null},previous?:CachedSetDraft,conflicted=false,incompleteEffort?:IncompleteEffort,review:SetDraftReview={}):CachedSetDraft {
 const mode=conflicted&&previous?draftRecovery(previous,context,base):'ignore';
 const keepBase=previous&&mode!=='ignore';
 // An unfinished decimal is not a measurement. Cache only which fields need
 // re-entry and keep the server values in place of any intermediate digits.
 const editable=setDraftFields(fields);
 if(incompleteEffort==='actual'||incompleteEffort==='both')editable.actualRpe=base.actualRpe??null;
 if(incompleteEffort==='target'||incompleteEffort==='both')editable.targetRpe=base.targetRpe;
 // Compare new edits to the current row. Partial agreement on one field
 // does not resolve it while another field is still in conflict. Carry only
 // unchanged local choices, never server values copied into the form.
 const edits=keepBase?draftEdits(setDraftFields(base),editable):undefined;
 if(previous&&edits&&mode!=='synced'){
  const prior=recordedEdits(previous);
  const changed=draftEdits(previous.fields,editable);
  if(!changed.painEdited&&prior.painEdited)edits.painEdited=true;
  if(!changed.weightEdited&&prior.weightEdited&&!previous.reviewWeight)edits.weightEdited=true;
  if(!changed.amountEdited&&prior.amountEdited&&!previous.reviewAmount)edits.amountEdited=true;
  if(!changed.actualEdited&&prior.actualEdited&&!previous.reviewActual&&incompleteEffort!=='actual'&&incompleteEffort!=='both')edits.actualEdited=true;
  if(!changed.targetEdited&&prior.targetEdited&&!previous.reviewTarget&&!base.done&&incompleteEffort!=='target'&&incompleteEffort!=='both')edits.targetEdited=true;
 }
 return {...context,
  ...(keepBase&&previous?.sessionVersion!==undefined?
    {sessionVersion:Math.max(previous.sessionVersion,context.sessionVersion??previous.sessionVersion)}:{}),
  ...edits,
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
// Older drafts have only their original baseline and possibly a pain marker.
export function recoveredSetFields(record:Pick<CachedSetDraft,'base'|'fields'|'reviewActual'> & DraftEdits,saved:Partial<SetResult>&{targetRpe?:number|null}):SetDraftFields {
 const {fields}=record;
 const edits=recordedEdits(record);
 const merged=setDraftFields(saved);
 // Only confirmed effort binds the weight and reps to the report.
 // Keep a pending digit for review without claiming the rest of the set.
 const reported=edits.actualEdited&&fields.actualRpe!=null&&!record.reviewActual;
 if(reported||edits.amountEdited)merged.amount=fields.amount;
 if(edits.actualEdited)merged.actualRpe=fields.actualRpe;
 if(edits.painEdited)merged.painDuring=fields.painDuring??null;
 if(!saved.done&&edits.targetEdited)merged.targetRpe=fields.targetRpe;
 // A preview cannot replace a recorded load or a manual choice.
 const preview=fields.weightSource==='automatic'&&(fields.actualRpe==null||record.reviewActual);
 const loadEffort=record.reviewActual?saved.actualRpe:merged.actualRpe;
 const allowPreview=!saved.done&&loadEffort==null&&saved.weightSource!=='manual';
 if(reported||(edits.weightEdited&&(!preview||allowPreview))){
  // updateSet retains a manual choice even when the trainee typed the
  // suggested number. An effort-only draft must agree with that receipt.
  if(saved.weightSource!=='manual'||saved.weight!==fields.weight){
   merged.weight=fields.weight;
   merged.weightSource=fields.weightSource;
  }
 }
 return merged;
}
/** Restore fields only, never a cached completion action or another owner's/session's/exercise's values. */
export function draftRecovery(record:unknown,context:DraftSnapshotContext,saved:Partial<SetResult>&{targetRpe?:number|null}) {
 if(!isRecord(record)||record.key!==cachedSetKey(context)||!['ownerId','sessionId','exerciseId','occurrenceId','setIndex'].every(k=>record[k]===context[k as keyof SetDraftContext])||
  typeof record.revision!=='string'||!record.revision||!validFields(record.fields)||!validFields(record.base)||!isRecord(record.base)||typeof record.base.done!=='boolean')return 'ignore';
 const fields=record.fields as SetDraftFields,base=record.base as CachedSetDraft['base'];
 for(const flag of ['reviewWeight','reviewAmount','reviewActual','reviewTarget']){
  if(record[flag]!==undefined&&record[flag]!==true)return 'ignore';
 }
 if(record.incompleteEffort!==undefined&&!['target','actual','both'].some(v=>v===record.incompleteEffort))return 'ignore';
 const edits:DraftEdits={};
 for(const key of editKeys){
  const value=record[key];
  if(value===undefined)continue;
  if(typeof value!=='boolean')return 'ignore';
  edits[key]=value;
 }
 // An earlier server row can equal the values the user is restoring.
 // Keep it for review until a response reaches the draft's baseline.
 if(record.sessionVersion!==undefined&&(
    typeof record.sessionVersion!=='number'||!Number.isSafeInteger(record.sessionVersion)||
    context.sessionVersion===undefined||!Number.isSafeInteger(context.sessionVersion)||
    context.sessionVersion<record.sessionVersion))return 'conflict';
 if(!record.incompleteEffort){
  const desired=recoveredSetFields({base,fields,...edits,reviewActual:record.reviewActual===true},saved);
  if(sameDraftFields(desired,saved))return 'synced';
 }
 return base.done===saved.done&&sameDraftFields(base,saved)?'restore':'conflict';
}
