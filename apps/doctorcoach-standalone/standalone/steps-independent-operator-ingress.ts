// Separate independently reviewed isolated LAB route Worker. Bind only
// StepsIndependentOperator, never expose signer/DO namespace or deploy with
// the general app. The private role service checks the configured operator.
import {stepsReviewIngress,ingressSettings,type ReviewIngressEnv,type Operator} from './steps-review-ingress.ts';
export default {fetch(request:Request,env:ReviewIngressEnv&{OPERATOR_REVIEW:Operator}){
 return stepsReviewIngress({...ingressSettings(env,'operator'),role:'operator',binding:env.OPERATOR_REVIEW})(request);
}};
