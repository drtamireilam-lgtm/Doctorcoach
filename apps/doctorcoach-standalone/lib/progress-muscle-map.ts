import type {TrainingSession} from './training.ts';
import {completedMuscleSummary} from './completed-muscle-map.ts';
import type {WorkingMuscleRole,WorkoutMuscleRow} from './anatomy-workout.ts';
export const muscleGroups=[
 {id:'chest',he:'חזה',en:'Chest',slugs:['pectoralis-major','pectoralis-minor','serratus-anterior','intercostals','subclavius']},
 {id:'shoulders',he:'כתפיים',en:'Shoulders',slugs:['deltoid','supraspinatus','infraspinatus','teres-minor','subscapularis']},
 {id:'back',he:'גב',en:'Back',slugs:['latissimus-dorsi','trapezius','upper-trapezius','rhomboid-major','rhomboid-minor','teres-major','levator-scapulae','erector-spinae','iliocostalis','iliocostalis-lumborum','iliocostalis-thoracis','longissimus','longissimus-thoracis','spinalis-thoracis','multifidus','thoracic-multifidus','thoracic-erector-spinae','semispinalis-thoracis','quadratus-lumborum','interspinales','intertransversarii','rotatores','serratus-posterior-superior']},
 {id:'arms',he:'זרועות ואמות',en:'Arms & forearms',slugs:['biceps-brachii','triceps-brachii','brachialis','brachioradialis','anconeus','coracobrachialis','extensor-carpi-radialis-brevis','extensor-carpi-radialis-longus','extensor-carpi-ulnaris','extensor-digiti-minimi','extensor-digitorum','extensor-indicis','extensor-pollicis-brevis','extensor-pollicis-longus','flexor-carpi-radialis','flexor-carpi-ulnaris','flexor-digitorum-profundus','flexor-digitorum-superficialis','flexor-pollicis-longus','palmaris-longus','pronator-quadratus','pronator-teres','supinator','abductor-pollicis-longus','abductor-pollicis-brevis','adductor-pollicis','opponens-pollicis','flexor-pollicis-brevis','thenar-group','hypothenar-group','lumbricals-of-hand','dorsal-interossei','palmar-interossei','abductor-digiti-minimi','opponens-digiti-minimi','flexor-digiti-minimi-brevis']},
 {id:'core',he:'בטן וליבה',en:'Core',slugs:['rectus-abdominis','transversus-abdominis','external-oblique','internal-oblique','diaphragm','pelvic-floor']},
 {id:'hips',he:'ישבן וירכיים',en:'Glutes & hips',slugs:['gluteus-maximus','gluteus-medius','gluteus-minimus','iliacus','psoas-major','piriformis','tensor-fasciae-latae','inferior-gemellus','superior-gemellus','obturator-externus','obturator-internus','quadratus-femoris']},
 {id:'quads',he:'ירך קדמית',en:'Quadriceps',slugs:['rectus-femoris','vastus-lateralis','vastus-medialis','vastus-intermedius','sartorius']},
 {id:'hamstrings',he:'ירך אחורית',en:'Hamstrings',slugs:['biceps-femoris-long-head','biceps-femoris-short-head','semitendinosus','semimembranosus']},
 {id:'adductors',he:'מקרבי הירך',en:'Hip adductors',slugs:['adductor-brevis','adductor-longus','adductor-magnus','gracilis','pectineus']},
 {id:'lower-leg',he:'שוקיים וכפות רגליים',en:'Lower legs & feet',slugs:['gastrocnemius','soleus','plantaris','popliteus','tibialis-anterior','tibialis-posterior','fibularis-brevis','fibularis-longus','fibularis-tertius','extensor-digitorum-brevis','extensor-digitorum-longus','extensor-hallucis-brevis','extensor-hallucis-longus','flexor-digitorum-brevis','flexor-digitorum-longus','flexor-hallucis-brevis','flexor-hallucis-longus','abductor-hallucis','adductor-hallucis','dorsal-interossei-of-foot','plantar-interossei-of-foot','lumbricals-of-foot','quadratus-plantae']},
 {id:'neck',he:'צוואר',en:'Neck',slugs:['sternocleidomastoid','scalenes','longus-colli','longus-capitis','splenius-capitis','splenius-cervicis','semispinalis-capitis','suboccipital-group','rectus-capitis-posterior-major','rectus-capitis-posterior-minor','obliquus-capitis-superior','obliquus-capitis-inferior']},
 {id:'other',he:'שרירים נוספים',en:'Other mapped muscles',slugs:[]},
] as const;
export type MuscleGroupId=typeof muscleGroups[number]['id'];
const bySlug=new Map<string,MuscleGroupId>(muscleGroups.flatMap(g=>g.slugs.map(slug=>[slug,g.id] as [string,MuscleGroupId])));
const roleRank:Record<WorkingMuscleRole,number>={primary:3,secondary:2,stabilizer:1};
const zero=()=>({primary:0,secondary:0,stabilizer:0});
type Range={start:string;end:string};
function groupSummary(history:readonly TrainingSession[],range:Range){
 const result=completedMuscleSummary(history,{dateRange:range});
 const groups=muscleGroups.map(group=>{
  const rows=result.actual.muscles.filter(row=>(bySlug.get(row.slug)??'other')===group.id);
  const items=new Map<number,{role:WorkingMuscleRole;sets:number}>();
  for(const row of rows)for(const c of row.contributions){const old=items.get(c.index);if(!old||roleRank[c.role]>roleRank[old.role])items.set(c.index,{role:c.role,sets:c.sets});}
  const counts=zero();for(const {role,sets} of items.values())counts[role]+=sets;
  return {id:group.id,he:group.he,en:group.en,counts,rows,exerciseCount:items.size};
 });
 const workingSets=result.actualItems.reduce((n,item)=>n+item.sets,0);
 const unmappedSets=result.actual.unmapped.reduce((n,issue)=>n+(result.actualItems[issue.index]?.sets??0),0);
 return {result,groups,workingSets,unmappedSets,mappedSets:workingSets-unmappedSets,sessions:result.sessions.length};
}
/** Group-level documented set counts, not muscle activation or measured tissue load. Each item is counted once per group using its strongest authored role. */
export function progressMuscleMap(history:readonly TrainingSession[],current:Range,previous:Range,currentComplete:boolean,previousComplete:boolean){
 const now=groupSummary(history,current),prior=groupSummary(history,previous);
 const comparable=currentComplete&&previousComplete&&now.result.invalidDates===0&&prior.result.invalidDates===0&&now.result.invalidResults===0&&prior.result.invalidResults===0&&now.unmappedSets===0&&prior.unmappedSets===0;
 const groups=now.groups.map(group=>{
  const old=prior.groups.find(g=>g.id===group.id)!;
  return {...group,previous:old.counts,primaryChange:comparable?group.counts.primary-old.counts.primary:null};
 });
 return {current:now,previous:prior,groups,comparable};
}
