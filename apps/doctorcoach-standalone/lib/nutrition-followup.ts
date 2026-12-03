import type {WellnessRecord} from './wellness.ts';
export function observationSeries(records:readonly WellnessRecord[]){
 const groups=new Map<string,{name:string;unit:string;points:{id:string;day:string;value:number}[]}>();
 for(const r of records){
  if(r.kind!=='nutritionObservation'||typeof r.data.testName!=='string'||typeof r.data.unit!=='string'||typeof r.data.value!=='number'||!Number.isFinite(r.data.value))continue;
  const name=r.data.testName.trim(),unit=r.data.unit.trim(),key=JSON.stringify([name.toLocaleLowerCase(),unit]);
  if(!groups.has(key))groups.set(key,{name,unit,points:[]});
  groups.get(key)!.points.push({id:r.id,day:r.day,value:r.data.value});
 }
 return [...groups.entries()].map(([key,g])=>({key,...g,points:g.points.sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id))}));
}
export function nutritionFollowupSummary(records:readonly WellnessRecord[]){
 const dates=(kind:WellnessRecord['kind'])=>records.filter(r=>r.kind===kind).map(r=>r.day).sort();
 const daily=records.filter(r=>r.kind==='daily'),appetite=Object.fromEntries(['usual','reduced','increased','variable'].map(k=>[k,daily.filter(r=>r.data.appetiteDaily===k).length]));
 return {journalDays:new Set(daily.filter(r=>['mealDescription','mealTiming','appetiteContext','toleranceNotes','hydrationContext'].some(k=>typeof r.data[k]==='string'&&String(r.data[k]).trim())||['usual','reduced','increased','variable'].includes(String(r.data.appetiteDaily))).map(r=>r.day)).size,appetite,latestObservation:dates('nutritionObservation').at(-1)??null,latestVisit:dates('nutritionVisit').at(-1)??null,observations:dates('nutritionObservation').length,visits:dates('nutritionVisit').length};
}
