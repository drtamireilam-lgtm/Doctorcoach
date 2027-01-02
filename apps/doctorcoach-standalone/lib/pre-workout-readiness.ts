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
