import type {JointRole,JointConsent} from './joint-care-plan.ts';
export const conditions=['diabetes','crohn','ulcerative-colitis','pku','homocystinuria','other'] as const;
export type Condition=typeof conditions[number];
// Reporting prompts only. No diagnosis, thresholds, dosage, diets or automated advice.
export const conditionCopy:Record<Condition,{he:string;en:string;promptHe:string;promptEn:string}>={
 diabetes:{he:'סוכרת',en:'Diabetes',promptHe:'תצפיות אישיות ותוצאות סוכר שכבר נמדדו, אם קיימות (תאריך ויחידות)',promptEn:'Personal observations and already measured glucose results, if available (date and units)'},
 crohn:{he:'קרוהן',en:'Crohn’s disease',promptHe:'תיאור אישי של תחושת העיכול, סבילות למזון ושינויים שנצפו',promptEn:'Personal observations about digestion, food tolerance and changes noticed'},
 'ulcerative-colitis':{he:'קוליטיס כיבית',en:'Ulcerative colitis',promptHe:'תיאור אישי של תסמיני עיכול ושינויים מאז המעקב הקודם',promptEn:'Personal description of digestive symptoms and changes since the last review'},
 pku:{he:'פנילקטונוריה (PKU)',en:'Phenylketonuria (PKU)',promptHe:'תצפיות ותוצאות שכבר התקבלו מהצוות המטבולי המטפל, אם קיימות',promptEn:'Observations and results already obtained from the treating metabolic team, if available'},
 homocystinuria:{he:'הומוציסטינוריה',en:'Homocystinuria',promptHe:'תצפיות ותוצאות שכבר התקבלו מהצוות המטבולי המטפל, אם קיימות',promptEn:'Observations and results already obtained from the treating metabolic team, if available'},
 other:{he:'מצב רפואי אחר',en:'Other medical condition',promptHe:'תצפיות אישיות בהתאם לנושא שסוכם עם הצוות',promptEn:'Personal observations about the topic discussed with the care team'},
};
export type ConditionCheckin={id:string;observations:string;questions:string;context:string;state:'shared'|'withdrawn';version:number;createdAt:string;updatedAt:string};
export type ConditionPathway={id:string;condition:Condition;author:Exclude<JointRole,'patient'>;focus:string;dueDay:string|null;consent:JointConsent;version:number;createdAt:string;updatedAt:string;checkins:ConditionCheckin[]};
export type ConditionBundle={viewer:JointRole|'setup-pending';canCreate:boolean;pathways:ConditionPathway[]};
