import type {TaskState} from './team-tasks.ts';
export type MedicalFollowup={id:string;appointmentId:string;clientId:string;clientName:string;dueDay:string;state:TaskState;version:number;coordination:'open'|'in_progress'|'completed'|'unavailable'};
export type MedicalFollowups={items:MedicalFollowup[];limited:boolean;today:string};
export const SHIRA_COORDINATOR_EMAIL='shira12g@gmail.com';
export function followupBucket(day:string,today:string){return day<today?'overdue' as const:day===today?'today' as const:'upcoming' as const;}
