import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {serverCare,careConfig} from '../../../lib/care-server';
import {wellnessStore} from '../../../lib/wellness-store';
import {inputRecord,textField} from '../../../lib/care';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import type {WellnessBundle} from '../../../lib/wellness';

function viewerResponse(bundle:WellnessBundle,viewerId:string){
 return privateJson({...bundle,viewerId,ownerId:bundle.self?viewerId:undefined});
}

export async function GET(request:Request){
 const user=await getChatGPTUser();
 if(!user)return privateJson({error:'יש להתחבר לחשבון.'},{status:401});
 try{
  const target=new URL(request.url).searchParams.get('client')??user.userId;
  const store=wellnessStore(getRawDb(),{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL});
  return viewerResponse(await store.bundle(user,target),user.userId);
 }catch(e){return apiError(e);}
}

export async function POST(request:Request){
 const user=await getChatGPTUser();
 if(!user)return privateJson({error:'יש להתחבר לחשבון.'},{status:401});
 try{
  const p=inputRecord(await readPayload(request));
  // A staff member can edit a different patient's file. Bind the author separately.
  if(p.expectedViewerId!==user.userId)
   return privateJson({error:'טענו מחדש ובדקו באיזה חשבון אתם מחוברים.'},{status:401});
  const target=p.clientId?textField(p.clientId,'מתאמן',200,1):user.userId;
  await serverCare().authorize(user,target);
  const store=wellnessStore(getRawDb(),{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL});
  return viewerResponse(await store.save(user,target,p),user.userId);
 }catch(e){return apiError(e);}
}
