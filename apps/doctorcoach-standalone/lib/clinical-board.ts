export const boardFilters=['all','my-work','referrals','tasks','review','due','consent','appointments','pathways','summaries'] as const;
export type BoardFilter=typeof boardFilters[number];
export type ClinicalBoardRow={id:string;name:string;openReferrals:number;incomingReferrals:number;openGoals:number;openTasks:number;myOpenItems:number;reviewRequests:number;dueSoon:number;overdue:number;nextDueDay:string|null;awaitingPatientApproval:number;activeNutritionAppointments:number;nextNutritionAt:string|null;activePathways:number;summaryReviewPending:number;summaryConsentPending:number};
export type ClinicalBoard={state:'ready'|'setup-pending'|'verification-required'|'team-unavailable';viewer:'physician'|'dietitian';today:string;clients:ClinicalBoardRow[];limited:boolean};
