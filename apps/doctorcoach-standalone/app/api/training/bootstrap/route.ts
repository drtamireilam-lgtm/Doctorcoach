import {getChatGPTUser} from '../../../chatgpt-auth';
import {getRawDb} from '../../../../db/raw';
import {careConfig} from '../../../../lib/care-server';
import {privateJson,privateTrainingJson} from '../../../../lib/private-json';
import {apiError} from '../../../../lib/api-helpers';
import {readTrainingBootstrap} from '../../../../lib/training-bootstrap';
export async function GET(){
 const started=performance.now();
 try{
  const user=await getChatGPTUser();
  if(!user)return privateJson({error:'יש להתחבר כדי לטעון אימונים.'},{status:401});
  const authorized=performance.now();
  // No client-supplied owner, no shared cache, no mutation.
  const value=await readTrainingBootstrap(getRawDb(),user.userId,careConfig());
  const completed=performance.now();
  return privateTrainingJson(user.userId,value,{'Server-Timing':`dc-auth;dur=${(authorized-started).toFixed(1)}, dc-training-read;dur=${(completed-authorized).toFixed(1)}`});
 }catch(error){return apiError(error);}
}
