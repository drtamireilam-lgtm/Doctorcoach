// Separate future isolated LAB route Worker. Bind only StepsParticipantReview.
// Not registered or deployed; must not be added to the app gateway.
import {stepsReviewIngress,ingressSettings,type ReviewIngressEnv,type Participant} from './steps-review-ingress.ts';
export default {fetch(request:Request,env:ReviewIngressEnv&{PARTICIPANT_REVIEW:Participant}){
 return stepsReviewIngress({...ingressSettings(env,'participant'),role:'participant',binding:env.PARTICIPANT_REVIEW})(request);
}};
