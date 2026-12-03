import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {nutritionKnowledgeStore} from '../../../lib/nutrition-knowledge-store';
import {apiError,readPayload} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
const store=()=>nutritionKnowledgeStore(getRawDb(),{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL});
export async function GET(){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);return privateJson(await store().list(u));}catch(e){return apiError(e);}}
export async function POST(request:Request){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר.',401);return privateJson(await store().change(u,await readPayload(request,64000)));}catch(e){return apiError(e);}}
