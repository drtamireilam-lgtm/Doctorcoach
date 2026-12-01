export const consultationFields=[
 {key:'reason',he:'סיבת הפנייה',en:'Reason for consultation'},
 {key:'findings',he:'ממצאים והערכה רפואית',en:'Findings and medical assessment'},
 {key:'recommendations',he:'המלצות להמשך',en:'Follow-up recommendations'},
 {key:'trainingLimitations',he:'מגבלות והתאמות באימונים',en:'Training restrictions and adaptations'},
 {key:'tests',he:'בדיקות להשלמה',en:'Investigations to complete'},
] as const;
export type ConsultationTextKey=typeof consultationFields[number]['key'];
export type ConsultationAction={id:string;title:string;dueDay?:string};
export type ConsultationContent=Record<ConsultationTextKey,string>&{followupDate:string;actions?:ConsultationAction[]};
export const emptyConsultation=():ConsultationContent=>({reason:'',findings:'',recommendations:'',trainingLimitations:'',tests:'',followupDate:''});
export type ConsultationSnapshot={version:number;state:'draft'|'shared';content:ConsultationContent;authorName:string;createdAt:string};
export type ConsultationSummary={clientId:string;appointment:{id:string;title:string;clientName:string;state:string;startsAt:string|null};canEdit:boolean;canShare:boolean;editor?:{version:number;latest:ConsultationSnapshot|null};shared:ConsultationSnapshot|null};
export function consultationFilled(c:ConsultationContent){return consultationFields.some(f=>!!c[f.key].trim())||!!c.followupDate||!!c.actions?.length;}
export const consultationDraftStates=['scheduled','completed','followup'] as const;
export const consultationShareStates=['completed','followup'] as const;
export function canDraftConsultation(state:string){return (consultationDraftStates as readonly string[]).includes(state);}
export function canShareConsultation(state:string){return (consultationShareStates as readonly string[]).includes(state);}

