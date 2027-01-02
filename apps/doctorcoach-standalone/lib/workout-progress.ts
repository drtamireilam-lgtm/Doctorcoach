import type {PlanItem,TrainingSession} from './training.ts';
/** Completion units are performed strength sets and explicitly completed cardio activities. */
export function workoutProgress(session:Pick<TrainingSession,'plannedSets'|'completedSets'|'items'>){
 const cardio=session.items.filter(i=>i.cardio),cardioPlanned=cardio.length,cardioCompleted=cardio.filter(i=>i.cardioResult?.status==='completed').length;
 const planned=session.plannedSets+cardioPlanned,completed=session.completedSets+cardioCompleted;
 return {percentage:planned?Math.min(100,Math.round(completed/planned*100)):0,allComplete:planned>0&&completed===planned,cardioPlanned,cardioCompleted};
}

// Cardio prescriptions use a placeholder set. The session store counts
// them as separate activities, including on days with no strength work.
export function cardioPlanLabel(items:readonly PlanItem[],language:'he'|'en'){
 let sets=0,activities=0;
 for(const item of items){
  if(item.cardio)activities++;
  else sets+=item.sets;
 }
 if(!activities)return null;
 const en=language==='en';
 const cardio=en?(activities===1?'1 cardio activity':activities+' cardio activities')
  :(activities===1?'פעילות אירובית אחת':activities+' פעילויות אירובי');
 if(!sets)return cardio;
 const strength=en?(sets===1?'1 set':sets+' sets'):(sets===1?'סט אחד':sets+' סטים');
 return strength+' · '+cardio;
}

export function cardioProgressLabel({cardioCompleted,cardioPlanned}:Pick<ReturnType<typeof workoutProgress>,'cardioCompleted'|'cardioPlanned'>,language:'he'|'en'){
 return (language==='en'?'Cardio completed':'פעילויות אירובי שהושלמו')+' · '+cardioCompleted+'/'+cardioPlanned;
}
