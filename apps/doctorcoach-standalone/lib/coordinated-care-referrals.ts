export type ReferralState='awaiting-consent'|'shared'|'completed'|'declined'|'revoked';
export type ReferralDirection='physician-to-dietitian'|'dietitian-to-physician';
export const referralCategories=['general','sports-nutrition','medical-nutrition','food-tolerance','follow-up'] as const;
export type ReferralCategory=typeof referralCategories[number];
export type CareReferral={id:string;direction:ReferralDirection;category:ReferralCategory;summary:string;question:string;state:ReferralState;version:number;createdAt:string;updatedAt:string;consentAt:string|null;viewer:'patient'|'sender'|'recipient'};
export type ReferralBundle={mode:'patient'|'staff'|'setup-pending';canCreate:boolean;referrals:CareReferral[]};
