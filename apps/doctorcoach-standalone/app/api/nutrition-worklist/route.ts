import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {getRawDb} from '../../../db/raw';
import {careConfig} from '../../../lib/care-server';
import {nutritionWorklist} from '../../../lib/nutrition-worklist-store';
import {apiError} from '../../../lib/api-helpers';
import {privateJson} from '../../../lib/private-json';
import {TrainingError} from '../../../lib/training';
export async function GET(){try{const u=await getChatGPTUser();if(!u)throw new TrainingError('יש להתחבר לחשבון צוות.',401);return privateJson(await nutritionWorklist(getRawDb(),u,{...careConfig(),liorEmail:env.DOCTORCOACH_LIOR_EMAIL}));}catch(e){return apiError(e);}}
