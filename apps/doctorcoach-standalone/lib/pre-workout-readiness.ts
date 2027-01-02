import {careRequest,CareRequestError} from './care-request.ts';
import type {WellnessBundle,WellnessRecord} from './wellness.ts';

function validDay(day:string){
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
 const ms=Date.parse(day+'T00:00:00Z');
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===day;
}
const rating=(value:unknown)=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=10;

// Only a verified absence (null) can open a new entry. An incomplete
// response (undefined) must be read again before offering the form.
export function readinessForToday({today,records}:WellnessBundle):WellnessRecord|null|undefined{
 if(!validDay(today)||!Array.isArray(records))return undefined;
 let found:WellnessRecord|null=null;
 for(const row of records){
  if(!row||typeof row.kind!=='string'||!row.kind)return undefined;
  if(row.kind!=='readiness')continue;
  if(!validDay(row.day))return undefined;
  if(row.day!==today)continue;
  if(found||typeof row.id!=='string'||!row.id.trim()||!Number.isSafeInteger(row.version)||row.version<1)return undefined;
  const data=row.data;
  if(!data||typeof data.sleep!=='number'||!Number.isFinite(data.sleep)||data.sleep<0||data.sleep>24||
     !rating(data.energy)||!rating(data.stress)||(data.note!=null&&typeof data.note!=='string'))return undefined;
  found=row;
 }
 return found;
}

// The form closes on a successful return. A current account alone is
// insufficient evidence that this particular edit reached the store.
function confirmsReadiness(bundle:WellnessBundle,payload:Record<string,unknown>,owner:string){
 if(bundle.viewerId!==owner||bundle.self!==true||bundle.ownerId!==owner)
  throw new CareRequestError('יש לטעון מחדש.',401);
 const saved=readinessForToday(bundle);
 if(!saved||saved.id!==payload.id||saved.day!==payload.day||
    typeof payload.version!=='number'||saved.version!==payload.version+1)return false;
 const draft=payload.data as WellnessRecord['data'];
 if(!draft||typeof draft!=='object'||Array.isArray(draft))return false;
 const note=draft.note??'';
 if(typeof note!=='string'||(saved.data.note??'')!==note.trim())return false;
 // Optional ratings may be absent on older forms. An explicit null
 // clears a rating and must be confirmed just like a numeric edit.
 return Object.entries(draft).every(([key,value])=>
  key==='note'||value===undefined||value===saved.data[key]);
}

// One explicit submission, at most one fresh read. Replaying a POST
// automatically could collide with a correction made in another tab.
export async function saveWorkoutReadiness(payload:Record<string,unknown>,owner:string,english:boolean){
 const url='/api/wellness';
 try{
  const result=await careRequest<WellnessBundle>(url,{...payload,expectedViewerId:owner});
  if(confirmsReadiness(result,payload,owner))return result;
 }catch(error){
  if(!(error instanceof CareRequestError)||error.status>0&&error.status<500)throw error;
 }
 try{
  const current=await careRequest<WellnessBundle>(url);
  if(confirmsReadiness(current,payload,owner))return current;
 }catch(error){
  if(!(error instanceof CareRequestError)||error.status===401||error.status===403)throw error;
 }
 throw new CareRequestError(english
  ?'We couldn’t confirm the save. Your entries are still in the form. Check the saved report before trying again.'
  :'לא ניתן לאשר שהדיווח נשמר. הנתונים עדיין בטופס. בדקו את הדיווח השמור לפני ניסיון נוסף.',502);
}
