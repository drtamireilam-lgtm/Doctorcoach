'use client';
import {useLoadUnit} from './load-unit-picker';
import {fromKg} from '../lib/load-units';
import {useLanguage} from './language-provider';
import type {SessionExercise} from '../lib/training';
import {targetRpeForSet} from '../lib/training';
import {effortName,effortValue} from '../lib/effort';
import {recommendationExplanation} from '../lib/training-recommendation';
import type {nextSetLoad} from '../lib/set-load';
/** Presentation only; the shared engine owns all load guardrails. */
export function NextSetCalculation({item,index,suggestion,loadLabel,preview=false,expanded=false,actualRpe,sourceWeight,targetRpe}:{item:SessionExercise;index:number;suggestion:ReturnType<typeof nextSetLoad>;loadLabel?:string;preview?:boolean;expanded?:boolean;actualRpe?:number|null;sourceWeight?:number|null;targetRpe?:number|null}){
 const unit=useLoadUnit();
 const english=useLanguage().language==='en';
 const actual=actualRpe===undefined?item.results[index].actualRpe:actualRpe,target=targetRpe===undefined?targetRpeForSet(item,index):targetRpe;
 const feedback=actual!=null&&target!=null?(actual>target?(english?'Harder than target':'קשה מהיעד'):actual<target?(english?'Easier than target':'קל מהיעד'):(english?'On target':'בהתאם ליעד')):null;
 const comparison=feedback&&<small>{feedback} · <bdi>{effortName(item.effortScale)} {effortValue(actual,item.effortScale)} / {english?'target':'יעד'} {effortValue(target,item.effortScale)}</bdi></small>;
 if(!item.results[index+1])return expanded&&comparison?<div className="workout-recommendation" role="status">{comparison}</div>:null;
 if(suggestion.calculatedWeight===null||suggestion.weight===null){
  if(!expanded)return null;
  const reasons:Record<string,string>={
   'אין המלצת משקל לסט לפי זמן. אפשר להזין משקל ידנית.':'Timed sets have no load recommendation. You can enter the weight manually.',
   'יש לבדוק את השינויים במכשיר לפני חישוב המשקל הבא.':'Check changes on this device before calculating the next load.',
   'שמרו או בטלו את השינויים בסט הבא כדי לעדכן את האומדן.':'Save or discard changes to the next set to update the estimate.',
   'שמרו או בטלו את השינויים בסט קודם כדי לעדכן את האומדן.':'Save or discard changes to the earlier set to update the estimate.',
   'משקל סיוע אינו עומס חיצוני; נדרשת התאמה מפורשת של המאמן.':'Assistance weight is not external resistance; ask your coach to adjust it.',
   'סמנו את הסט כבוצע כדי לחשב את המשקל לסט הבא.':'Record the completed set before calculating the next load.',
   'המשקל נמדד לכל צד; נדרש עומס כולל מפורש לחישובי כוח.':'Per-side load needs an explicit total load before a recommendation can be calculated.',
   'הצעת משקל זמינה לתרגילי האימון בלבד, לא לחימום או למתיחות.':'Load recommendations apply to working sets, not warm-ups or stretches.',
   'דווח כאב — התאמת העומס תיעשה עם הצוות.':'Pain reported — discuss load adjustments with your team.',
   'לחישוב נדרשים משקל חיצוני, 1–35 חזרות ו־RPE בין 6 ל־10.':'Enter an external load, 1–35 repetitions and RPE between 6 and 10.',
   'לחישוב נדרשים משקל חיצוני, 1–35 חזרות ו־RIR בין 0 ל־4.':'Enter an external load, 1–35 repetitions and RIR between 0 and 4.',
   'להתאמת משקל נדרש RPE יעד בין 6 ל־10.':'A target RPE between 6 and 10 is required.',
   'להתאמת משקל נדרש RIR יעד בין 0 ל־4.':'A target RIR between 0 and 4 is required.',
   'בדקו את מספר החזרות בסט הבא.':'Check the next set: this method requires 1–10 repetitions.',
   'בטווח 11–35 נדרשת אותה כמות חזרות בשני הסטים; אין המרה בין טווחים.':'For 11–35 repetitions, both sets must have the same repetition count. No cross-range conversion.',
   'כבר נשמר ביצוע בסט מאוחר יותר.':'A later set has already been recorded.',
   'כבר דווח מאמץ בפועל בסט הבא; המשקל שהוזן נשמר.':'Actual effort has already been entered for the next set; its weight is preserved.',
  };
  return <div className="next-set-calculation workout-recommendation" role="status">{comparison}<span>{english?'No load recommendation':'אין המלצת משקל'}</span><small>{english?(reasons[suggestion.text]??'No compatible practical load is available. Check set data, pain reports, and the equipment increment with your coach.'):suggestion.text}</small></div>;
 }
 const high=suggestion.method==='high-rep-effort';
 const highNote=high&&<small>{english?'High-rep effort heuristic — no e1RM estimate.':'התאמה לפי מאמץ בחזרות גבוהות — ללא אומדן e1RM.'}</small>;
 const explanation=recommendationExplanation(item,index,suggestion,sourceWeight);
 const format=(value:number,digits=1)=>new Intl.NumberFormat(english?'en-GB':'he-IL',{maximumFractionDigits:digits}).format(value);
 const weight=new Intl.NumberFormat(english?'en-GB':'he-IL',{maximumFractionDigits:4}).format(fromKg(suggestion.weight??suggestion.calculatedWeight,unit));
 const change=suggestion.weight!=null?suggestion.weight-(sourceWeight??item.results[index].weight??suggestion.weight):suggestion.relativePercent??0;
 const direction=change>0?'↑':change<0?'↓':'↔';
 const next=item.results[index+1],nextTarget=targetRpeForSet(item,index+1)??(preview&&!item.targetRpes&&item.targetRpe==null?target??null:null);
 const nextContext=nextTarget!=null&&<small data-load-detail="next-target">{english?'Next target':'יעד הסט הבא'}: <bdi>{effortName(item.effortScale)} {effortValue(nextTarget,item.effortScale)}{next.amount!=null?' · '+next.amount:''} {next.amount!=null?(english?'reps':'חזרות'):''}</bdi></small>;
 const manual=next.weightSource==='manual'&&next.weight!=null&&<small data-load-detail="manual-choice">{english?'Manual next load retained':'המשקל הידני לסט הבא נשמר'}: <bdi>{format(fromKg(next.weight,unit),4)} {unit}</bdi></small>;

 const compact=<span data-load-detail="practical" className="next-set-calculation compact-next-set">{loadLabel??(english?'Next set estimate':'אומדן לסט הבא')}: <strong dir="ltr">{weight} {unit} {direction}</strong>{preview&&<small>{english?'Preview':'תצוגה מקדימה'}</small>}</span>;
 if(!expanded)return <span className="compact-set-recommendation" role="status">{compact}{manual}{highNote}{suggestion.fatigueLimited&&<small className="workout-performance-note">{english?'Declining performance across three sets: no increase suggested.':'ירידה בביצוע בשלושה סטים: לא מוצעת עלייה במשקל.'}</small>}</span>;
 return <div className="workout-recommendation" role="status">{compact}{comparison}{nextContext}{manual}{highNote}{suggestion.fatigueLimited&&<small className="workout-performance-note">{english?'Declining performance across three sets: no increase suggested.':'ירידה בביצוע בשלושה סטים: לא מוצעת עלייה במשקל.'}</small>}<details className="set-calculation-details"><summary>{english?'How was this calculated?':'איך חושב המשקל?'}</summary><small data-load-detail="raw">{high?(english?'Effort-based load before guardrails':'עומס לפי מאמץ לפני מגבלות'):(english?'Raw model estimate':'אומדן מודל לפני מגבלות')}: <bdi>≈ {format(fromKg(suggestion.rawWeightKg??suggestion.calculatedWeight,unit))} {unit}</bdi></small>{explanation.deltaKg!==null&&<small data-load-detail="delta">{english?'Practical change from this set':'שינוי מעשי מהסט הזה'}: <bdi>{explanation.deltaKg>0?'+':''}{format(fromKg(explanation.deltaKg,unit),2)} {unit} · {explanation.deltaPercent!>0?'+':''}{format(explanation.deltaPercent!)}%</bdi></small>}<small>{english?'Heuristic estimate, not an individual strength measurement. Extra decimals describe the calculation, not certainty.':'אומדן לפי כלל אצבע, אינו מדידת כוח אישית. הספרות העשרוניות מתארות חישוב ולא ודאות.'}</small><small>{high?(english?'Same 11–35 reps, actual and target RPE 6–10. Change limited to 2.5%; no increase for 21–35 reps. This is a conservative product heuristic, not a validated strength equation.':'אותה כמות חזרות 11–35, מאמץ בפועל ויעד RPE ‏6–10. שינוי עד 2.5%; אין העלאה ב־21–35 חזרות. זהו כלל שמרני של המערכת, לא נוסחת כוח מאומתת.'):(english?'Supported calculation: external total load, 1–10 reps, actual and target RPE 6–10 (RIR 0–4). Product rules limit each change to 5% and round toward the current load for available equipment.':'החישוב נתמך בעומס חיצוני כולל, 1–10 חזרות ו־RPE בפועל ויעד 6–10 (RIR ‏0–4). כללי המוצר מגבילים שינוי ל־5% ומעגלים לכיוון המשקל הנוכחי לפי הציוד.')}</small></details><small>{english?'Calculated estimate; choose the actual load that suits you.':'אומדן מחושב; המשקל בפועל לבחירתך.'}</small></div>;
}
