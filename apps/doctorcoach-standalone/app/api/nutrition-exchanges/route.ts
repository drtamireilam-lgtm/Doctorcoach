import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {nutritionExchangesStore} from '../../../lib/nutrition-exchanges-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
const store=()=>nutritionExchangesStore(getRawDb(),{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL});
export async function GET(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);const p=new URL(request.url).searchParams;return privateJson(await store().list(u,p.get('client')||u.userId,Number(p.get('offset')??0)));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);const p=new URL(request.url).searchParams;return privateJson(await store().change(u,p.get('client')||u.userId,await readPayload(request),Number(p.get('offset')??0)));}catch(e){return apiError(e);}}
