import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {coordinatedReferralStore} from '../../../lib/coordinated-care-referral-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
const store=()=>coordinatedReferralStore(getRawDb(),{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL});
export async function GET(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);return privateJson(await store().list(u,new URL(request.url).searchParams.get('client')||u.userId));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);return privateJson(await store().change(u,new URL(request.url).searchParams.get('client')||u.userId,await readPayload(request)));}catch(e){return apiError(e);}}
