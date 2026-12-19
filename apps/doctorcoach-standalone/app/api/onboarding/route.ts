import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {onboardingStore} from '../../../lib/onboarding-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {inputRecord} from '../../../lib/care';
import {TrainingError} from '../../../lib/training';
export async function GET(){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר לחשבון.',401);return privateJson(await onboardingStore(getRawDb(),careConfig()).get(u));}catch(e){return apiError(e);}}
export async function POST(request:Request){
 try{
  const u=await getChatGPTUser();
  if(!u)throw new TrainingError('יש להתחבר לחשבון.',401);
  const p=inputRecord(await readPayload(request));
  const s=onboardingStore(getRawDb(),careConfig());
  if(p.action==='review')return privateJson(await s.review(u,p));
  // Intake versions are scoped to one account. Check the original owner before
  // any profile, consent, team sharing or safety review writes.
  if(p.expectedOwnerId!==u.userId)throw new TrainingError('החשבון השתנה. יש לטעון מחדש את השאלון.',403);
  if(p.action==='tour')return privateJson(await s.tour(u));
  if(p.action==='consent')return privateJson(await s.optionalConsent(u,p));
  return privateJson(await s.save(u,p));
 }catch(e){return apiError(e);}
}
