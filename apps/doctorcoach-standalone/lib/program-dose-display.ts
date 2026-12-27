import {repetitionLabel,setEffortLabel,unitLabels,type PlanItem} from './training.ts';

type ProgramLoad=Pick<PlanItem,'weight'|'weightUnspecified'|'load'>;

// The editable value is always canonical kg. Summaries use the prescribed unit.
export function openingWeightLabel(item:ProgramLoad,english:boolean){
  if(item.load?.basis==='per-side')return english?'Opening weight (kg per side)':'משקל פתיחה (ק״ג לכל צד)';
  return english?'Opening weight (kg)':'משקל פתיחה (ק״ג)';
}

export function programLoadLabel(item:ProgramLoad,english:boolean){
  if(item.weightUnspecified)return english?'Weight unspecified':'לא הוגדר משקל';
  // A kg edit on an imported lb plan can produce a long conversion.
  // Show the exact kg entry instead of rounding distinct loads to the same lb.
  const pounds=item.load?.sourceUnit==='lb'?item.load.sourceValue:null;
  const value=pounds!==null&&Number(pounds.toFixed(4))===pounds?`${pounds} lb`:`${item.weight} kg`;
  const basis=item.load?.basis==='per-side'?(english?' per side':' לכל צד'):'';
  return value+basis;
}

export function programComparisonDose(item:PlanItem,english:boolean){
  if(item.cardio)return english?'Cardio':'אירובי';
  const unit=english?item.unit:unitLabels[item.unit];
  const [first,...rest]=item.setReps??[];
  const count=rest.some(r=>r.min!==first.min||r.max!==first.max)
    ?`${item.sets} ${english?'sets':'סטים'} · `
    :`${item.sets} × `;
  const parts=[count+repetitionLabel(item)+' '+unit];
  const effort=setEffortLabel(item,'value');
  if(effort)parts.push(effort);
  parts.push(programLoadLabel(item,english));
  if(item.restSeconds!=null)parts.push(`${item.restSeconds} ${english?'s':'שנ׳'}`);
  return parts.join(' · ');
}
