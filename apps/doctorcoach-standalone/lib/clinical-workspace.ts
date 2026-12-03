export type JointWorkspaceRole='physician'|'dietitian'|'patient';
export type NutritionAppointmentSummary={id:string;title:string;state:string;startsAt:string|null;endsAt:string|null;duration:number;version:number};
export type JointPeriodReport={openGoals:number;openTasks:number;reviewRequests:number;activePathways:number;completedItems:number;completedReferrals:number;sharedCheckins:number;updatedItems:number;nextDueDay:string|null};
export type ClinicalWorkspaceBundle={viewer:JointWorkspaceRole|'unavailable';today:string;from:string;to:string;canManageAppointments:boolean;report:JointPeriodReport|null;appointments:NutritionAppointmentSummary[];limited:boolean};
