import type {WellnessBundle,WellnessRecord} from './wellness.ts';
export const nutritionAssessmentFields=['diagnoses','medications','supplements','accessNeeds','labContext','careQuestions'] as const;
export const nutritionReviewFields=['followUp'] as const;
export const nutritionDiaryFields=['mealDescription','toleranceNotes','hydrationContext','mealTiming','appetiteContext','appetiteDaily'] as const;
export const nutritionWeeklyFields=['appetite','tolerance','access'] as const;
export const nutritionWeeklyOptions={
 appetite:['not-reported','usual','reduced','increased','variable'],
 tolerance:['not-reported','no-issues','some-issues','prefer-discussion'],
 access:['not-reported','available','difficult','prefer-discussion'],
} as const;
/** A documentation status only, not a diagnosis, priority score or treatment decision. */
export function nutritionCareOverview(bundle:WellnessBundle,week:string){
 if(!bundle.canNutrition)return null;
 const records=bundle.records,assessment=records.find(r=>r.kind==='assessment'),plan=records.find(r=>r.kind==='plan');
 const latest=(kind:WellnessRecord['kind'])=>records.filter(r=>r.kind===kind).sort((a,b)=>b.day.localeCompare(a.day)||b.updatedAt.localeCompare(a.updatedAt))[0];
 const reviews=new Map(records.filter(r=>r.kind==='weeklyReview').map(r=>[r.slot,r]));
 const pending=records.filter(r=>r.kind==='weekly'&&(!reviews.has(r.slot)||reviews.get(r.slot)!.updatedAt<r.updatedAt)).sort((a,b)=>b.day.localeCompare(a.day));
 const current=records.find(r=>r.kind==='weekly'&&r.slot===week);
 return {assessmentRecorded:!!assessment,planRecorded:!!plan||bundle.personalPlanRecorded===true,weeklyRecorded:!!current,pendingReviewCount:pending.length,latestWeekly:latest('weekly')?.day??null,planUpdatedAt:plan?.updatedAt??null};
}
