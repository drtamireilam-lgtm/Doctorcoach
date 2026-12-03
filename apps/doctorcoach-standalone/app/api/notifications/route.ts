import {env} from 'cloudflare:workers';
import {pushConfig} from '../../../lib/push-config';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {notificationsStore} from '../../../lib/notifications-store';
import {notificationPreferencesStore} from '../../../lib/notification-preferences';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError,isRecord} from '../../../lib/training';
export async function GET(request:Request){try{
 const user=await getChatGPTUser();
 if(!user)throw new TrainingError('יש להתחבר.',401);
 if(new URL(request.url).searchParams.get('settings')==='1')return privateJson({...await notificationPreferencesStore(getRawDb()).get(user.userId),pushSupported:!!pushConfig(env)});
 return privateJson({...await notificationsStore(getRawDb(),{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL},{inAppJointCare:true}).list(user),ownerId:user.userId});
}catch(error){return apiError(error);}}

export async function POST(request:Request){try{const user=await getChatGPTUser();if(!user)throw new TrainingError('יש להתחבר.',401);const payload=await readPayload(request);if(!isRecord(payload))throw new TrainingError('הבקשה אינה תקינה.');if(payload.expectedOwnerId!==undefined&&payload.expectedOwnerId!==user.userId)throw new TrainingError('החשבון השתנה. רעננו את ההתראות.',409);const store=notificationPreferencesStore(getRawDb());return privateJson(payload.action==='dismiss'?await store.dismiss(user.userId,payload):await store.save(user.userId,payload));}catch(error){return apiError(error);}}
