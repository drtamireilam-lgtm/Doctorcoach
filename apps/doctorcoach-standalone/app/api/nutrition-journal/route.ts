import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {nutritionJournalStore} from '../../../lib/nutrition-journal-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
const store=()=>nutritionJournalStore(getRawDb(),{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL});
export async function GET(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);const p=new URL(request.url).searchParams;return privateJson(await store().list(u,p.get('client')||u.userId,p.get('from')??undefined,p.get('to')??undefined));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);const p=new URL(request.url).searchParams;return privateJson(await store().review(u,p.get('client')||u.userId,await readPayload(request),p.get('from')??undefined,p.get('to')??undefined));}catch(e){return apiError(e);}}
