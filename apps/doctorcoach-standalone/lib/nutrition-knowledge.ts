export const knowledgeTopics=['general','food-literacy','appointments','condition-education','other'] as const;
export type KnowledgeTopic=typeof knowledgeTopics[number];
export const knowledgeTopicCopy:Record<KnowledgeTopic,{he:string;en:string}>={
 general:{he:'ידע כללי',en:'General education'},
 'food-literacy':{he:'אוריינות מזון',en:'Food literacy'},
 appointments:{he:'הכנה למפגש ומעקב',en:'Appointments and follow-up'},
 'condition-education':{he:'הדרכה בנושא מצבים רפואיים',en:'Condition education'},
 other:{he:'אחר',en:'Other'},
};
export type KnowledgeRole='physician'|'dietitian';
export type KnowledgeMaterial={id:string;title:string;topic:KnowledgeTopic;body:string;sources:string;publishedAt:string|null;authorRole:KnowledgeRole;reviewerRole:KnowledgeRole|null;reviewedAt:string|null};
export type KnowledgeDraft=KnowledgeMaterial&{state:'draft'|'approved'|'published'|'withdrawn';version:number;previousId:string|null;revised:boolean;updatedAt:string;publisherRole:KnowledgeRole|null;withdrawerRole:KnowledgeRole|null;withdrawnAt:string|null};
export type KnowledgeBundle={viewer:KnowledgeRole|'patient'|'unavailable';materials:KnowledgeMaterial[];drafts:KnowledgeDraft[]};
