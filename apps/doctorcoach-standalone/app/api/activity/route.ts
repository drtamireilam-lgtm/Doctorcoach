import {issueShortcut,shortcutOrigin} from '../../../lib/shortcut-steps.ts';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {activityStore} from '../../../lib/activity-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
export async function GET(request:Request){const user=await getChatGPTUser();if(!user)return privateJson({error:'יש להתחבר לחשבון.'},{status:401});try{return privateJson(await activityStore(getRawDb()).foregroundFeed(user,new URL(request.url).searchParams.get('clientId')??user.userId));}catch(e){return apiError(e);}}
export async function POST(request:Request){const user=await getChatGPTUser();if(!user)return privateJson({error:'יש להתחבר לחשבון.'},{status:401});try{
 const body=await readPayload(request,64000);
 if(body&&typeof body==='object'&&'action' in body&&body.action==='pair-shortcut'){
  if(new URL(request.url).origin!==shortcutOrigin||request.headers.get('Origin')!==shortcutOrigin)return privateJson({error:'Pilot only'},{status:403});
  return privateJson(await issueShortcut(getRawDb(),user.userId,body));
 }
 return privateJson(await activityStore(getRawDb()).mutateForeground(user,body));
}catch(e){return apiError(e);}}
