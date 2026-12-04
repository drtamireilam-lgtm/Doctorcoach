export type NutritionWorklistRow={id:string;name:string;assessmentRecorded:boolean;planRecorded:boolean;pendingReviews:number;lastWeekly:string|null;communicationPending?:number;communicationReplies?:number;journalPending?:number;lastJournal?:string|null;personalPlanDraft?:boolean;personalPlanActive?:boolean;planFollowupPending?:number;planFollowupDue?:boolean};
export type NutritionWorklist={state:'ready'|'verification-required';clients:NutritionWorklistRow[];limited:boolean};
export type NutritionWorklistFilter='all'|'awaiting-review'|'assessment-missing'|'plan-missing'|'communication'|'journal'|'plan-draft'|'plan-followup';
export function filterNutritionWorklist(rows:NutritionWorklistRow[],query:string,filter:NutritionWorklistFilter){
 const q=query.trim().toLocaleLowerCase();
 return rows.filter(r=>r.name.toLocaleLowerCase().includes(q)&&(
  filter==='all'||filter==='plan-followup'&&((r.planFollowupPending??0)>0||r.planFollowupDue)||filter==='plan-draft'&&r.personalPlanDraft||filter==='journal'&&(r.journalPending??0)>0||filter==='communication'&&(r.communicationPending??0)+(r.communicationReplies??0)>0||filter==='awaiting-review'&&r.pendingReviews>0||filter==='assessment-missing'&&!r.assessmentRecorded||filter==='plan-missing'&&!r.planRecorded));
}
