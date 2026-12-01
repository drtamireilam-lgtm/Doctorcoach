import {consents,CONSENT_REVISION,type OnboardingData} from './intake.ts';
import type {TrainingAccess} from './training-access.ts';
export type TraineeNextStep='profile'|'medical'|'care'|'program'|'build'|'waiting'|'access'|'start'|'resume'|'ready';
export function onboardingProfileComplete(onboarding:OnboardingData|null){return !!onboarding?.intake?.completed&&onboarding.consentRevision===CONSENT_REVISION&&consents.every(c=>!c.required||onboarding.consents[c.id]);}
export function traineeNextStep(input:{onboarding:OnboardingData;access:TrainingAccess;planCount:number;active:boolean;completedWorkouts:number;pendingProgram?:boolean}){
 const {onboarding,access}=input;
 const profile=onboardingProfileComplete(onboarding);
 const program=access.canStart&&input.planCount>0;
 const firstWorkout=input.completedWorkouts>0;
 // A medical hold always wins, including when an older session remains open.
 const next:TraineeNextStep=onboarding.trainingBlocked?'medical':!profile?'profile':input.active?'resume':!program?input.pendingProgram&&access.mode==='coached'?'program':onboarding.intake?.answers?.care_path==='patient'&&onboarding.firstWeek?.careConnected?'care':access.canBuild?'build':(access.mode==='self'||onboarding.intake?.answers?.care_path==='independent'&&!access.programId&&!access.canStart)?'access':'waiting':firstWorkout?'ready':'start';
 return {next,profile,program,firstWorkout};
}
