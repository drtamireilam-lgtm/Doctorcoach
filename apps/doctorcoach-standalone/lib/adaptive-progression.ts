import {workoutOrder} from './workout-order.ts';
import {hasTotalLoad} from './load-units.ts';
import {planItemKey,workoutDayId} from './workout-days.ts';
import {workoutSection} from './workout-sections.ts';
import {holdLoadIncrease,nextLoad,sameEffortAndRest,targetRpeForSet,type PlanItem,type TrainingFeed} from './training.ts';
import {supportedEffort} from './high-rep-load.ts';
export type ProgressionPolicy={strategy:'double'|'reps'|'load'|'rpe';requiredSessions:number;loadStep:number};
export type ProgressionDraft={patch:Pick<Partial<PlanItem>,'weight'|'reps'|'targetRpe'>|null;reason:string;sourceIds:string[];strategy:ProgressionPolicy['strategy'];draftOnly:true};
/** Coach-selected deterministic policy; no stored prescription or history is mutated. */
export function adaptiveProgression(item:PlanItem,programId:string,feed:TrainingFeed,policy:ProgressionPolicy):ProgressionDraft {
 const sourceIds:string[]=[];
 const result=(patch:ProgressionDraft['patch'],reason:string):ProgressionDraft=>({patch,reason,sourceIds,strategy:policy.strategy,draftOnly:true});
 if(!['double','reps','load','rpe'].includes(policy.strategy)||!Number.isInteger(policy.requiredSessions)||policy.requiredSessions<1||policy.requiredSessions>10||!Number.isFinite(policy.loadStep)||policy.loadStep<=0||policy.loadStep>50)return result(null,'בדקו את מדיניות ההתקדמות של המאמן.');
 if(feed.active)return result(null,'יש לסיים את האימון הפעיל לפני הצעת התקדמות.');
 if(item.exerciseId==='assisted-pull-up'||item.unit!=='reps'||item.weightUnspecified||!hasTotalLoad(item)||!Number.isFinite(item.weight)||item.weight<=0||workoutSection(item)!=='main')return result(null,'נדרשים חזרות ועומס חיצוני כולל מפורש בתרגיל אימון.');
 if(!Number.isInteger(item.reps)||item.reps<1||!Number.isInteger(item.repsMax??item.reps)||(item.repsMax??item.reps)<item.reps)return result(null,'נדרש טווח חזרות ויעד מאמץ תקין.');
 const {entries,ambiguous}=workoutOrder(feed.history.filter(s=>s.status==='completed'&&s.programId===programId&&s.items.some(i=>workoutDayId(i)===workoutDayId(item))),policy.requiredSessions);
 if(ambiguous)return result(null,'סדר הביצוע באותו יום אינו ידוע. יש לבדוק את שעות האימונים לפני בחירת אימוני המקור.');
 const history=entries.slice(0,policy.requiredSessions).map(e=>e.session);
 if(history.length<policy.requiredSessions)return result(null,`נדרשים ${policy.requiredSessions} אימונים תואמים שהושלמו.`);
 let allTop=true,allEasy=true;
 let loadCeiling=Infinity;
 for(const session of history){
  sourceIds.push(session.id);
  // Warm-ups are stored separately. Keep the existing positive-score
  // check even for an out-of-range value in an older record.
  const painReported=session.items.some(i=>[...i.results,...(i.warmupResults??[])].some(r=>(r.painDuring??0)>0));
  if(session.before!==0||session.after!==0||(session.followup?.pain??0)>0||painReported)return result(null,'דווח כאב או חסר דיווח — יש לבדוק עם הצוות.');
  const source=session.items.find(i=>planItemKey(i)===planItemKey(item));
  if(!source||source.swappedFrom||source.exerciseId!==item.exerciseId||(source.side??'both')!==(item.side??'both')||(source.load?.sourceUnit??'kg')!==(item.load?.sourceUnit??'kg')||JSON.stringify(source.customExercise??null)!==JSON.stringify(item.customExercise??null)||source.unit!==item.unit||source.reps!==item.reps||(source.repsMax??null)!==(item.repsMax??null)||source.weight!==item.weight||source.load?.basis!==item.load?.basis||JSON.stringify(source.setReps??null)!==JSON.stringify(item.setReps??null)||JSON.stringify(source.tempo??null)!==JSON.stringify(item.tempo??null))return result(null,'התרגיל או המינון באימון האחרון שונים מהטיוטה.');
  // Backfilled workouts may expand a shared target to one value per set.
  // An explicit blank still means that set has no target.
  if(!sameEffortAndRest(source,item))return result(null,'מספר הסטים, יעד המאמץ או זמן המנוחה השתנו. יש לקבוע עומס מחדש.');
  const targets=source.results.map((_,n)=>targetRpeForSet(item,n));
  if(!targets.every(supportedEffort))return result(null,'נדרש טווח חזרות ויעד מאמץ תקין.');
  if(source.results.length!==item.sets||source.results.some((r,n)=>!r.done||r.weight!==item.weight||r.amount===null||!Number.isInteger(r.amount)||r.amount<(item.setReps?.[n]?.min??item.reps)||!supportedEffort(r.actualRpe)||r.actualRpe>targets[n]))return result(null,'נדרש ביצוע מלא בטווח החזרות וביעד המאמץ בכל אימון תומך.');
  allTop&&=source.results.every((r,n)=>r.amount!>=(item.setReps?.[n]?.max??item.repsMax??item.reps));
  allEasy&&=source.results.every((r,n)=>r.actualRpe!<=targets[n]-1);
  // Only constrain a weight change. Keep the coach's short-set step, but
  // respect the same decline check and high-rep limits as the standard guide.
  if((policy.strategy==='load'||policy.strategy==='double')&&allTop&&allEasy){
   if((source.repsMax??source.reps)>10||source.results.some(r=>r.amount!>10)){
    loadCeiling=Math.min(loadCeiling,nextLoad(source,session).weight??item.weight);
   }else if(holdLoadIncrease(source))loadCeiling=item.weight;
  }
 }
 if(item.setReps)return result(null,'טווחים שונים לכל סט דורשים התאמה מפורשת של המאמן.');
 if(policy.strategy==='rpe')return allEasy&&!item.targetRpes&&supportedEffort(item.targetRpe)&&item.targetRpe<10?result({targetRpe:Math.min(10,item.targetRpe+.5)},'טיוטה: העלאת יעד RPE בחצי נקודה לפי מדיניות המאמן.'):result(null,'אין תנאים לשינוי יעד המאמץ.');
 if(policy.strategy==='reps'||policy.strategy==='double'&&!allTop)return item.reps<(item.repsMax??item.reps)?result({reps:item.reps+1},'טיוטה: תוספת חזרה בתוך הטווח שהגדיר המאמן.'):result(null,'הגעתם לקצה טווח החזרות.');
 if(!allTop||!allEasy)return result(null,'העלאת עומס דורשת הגעה לקצה הטווח עם מרווח מאמץ בכל האימונים התומכים.');
 const weight=Math.round((item.weight+policy.loadStep)*10000)/10000;
 // Allow for floating point error at an exact equipment boundary (100 × 1.025).
 if(weight<=item.weight||weight>loadCeiling+1e-9)return result(null,'מגמת המאמץ או טווח החזרות אינם מאפשרים העלאה במדרגת המשקל שנבחרה.');
 if(weight>1000||weight>item.weight*1.05)return result(null,'מדרגת הציוד חורגת ממגבלת המוצר של 5%; נדרשת החלטת מאמן.');
 return result(policy.strategy==='double'?{weight,reps:item.reps}:{weight},'טיוטה בלבד: מדרגת עומס שהגדיר המאמן לאחר ביצועים חוזרים.');
}
