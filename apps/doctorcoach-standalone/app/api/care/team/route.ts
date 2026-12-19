import {parseDecisionPage} from '../../../../lib/coach-training-decisions';
import {PROGRAM_PAYLOAD_LIMIT} from '../../../../lib/program-payload';
import {getChatGPTUser} from '../../../chatgpt-auth';
import {serverCare} from '../../../../lib/care-server';
import {apiError,readPayload} from '../../../../lib/api-helpers';
import {inputRecord,textField} from '../../../../lib/care';
import {TrainingError} from '../../../../lib/training';
import {privateJson} from '../../../../lib/private-json';
const unauthorized=()=>privateJson({error:'יש להתחבר לחשבון הצוות.'},{status:401});
export async function GET(request:Request){const user=await getChatGPTUser();if(!user)return unauthorized();try{const store=serverCare();await store.requireStaff(user);const q=new URL(request.url).searchParams;const client=q.get('client');if(q.get('trainingDecisions')==='1'){const page=parseDecisionPage(q.get('page'));if(page===null||client)throw new TrainingError('בקשת לוח החלטות לא תקינה.');return privateJson(await store.trainingDecisions(user,page));}const data=client?await store.bundle(user,client):await store.teamOverview(user);
 return privateJson({...data,viewerId:user.userId});}catch(e){return apiError(e);}}
export async function POST(request:Request){const user=await getChatGPTUser();if(!user)return unauthorized();try{const store=serverCare();await store.requireStaff(user);const p=inputRecord(await readPayload(request,PROGRAM_PAYLOAD_LIMIT));if(p.action==='invite')return privateJson(await store.createInvite(user,p));if(p.action==='staff')return privateJson({staff:await store.saveStaff(user,p)});const client=textField(p.clientId,'מתאמן',200,1);
 // Two staff members can be authorized for the same file. A draft belongs
 // to the account that opened it, even if the session changed in another tab.
 if((p.action==='note'||p.action==='reviewCheckin')&&p.expectedViewerId!==user.userId)throw new TrainingError('טענו מחדש את התיק ובדקו באיזה חשבון אתם מחוברים.',403);
 switch(p.action){
 case 'note':await store.addNote(user,client,p);break;
 case 'assign':await store.assign(user,client,p);break;case 'reviewCheckin':await store.reviewCheckin(user,client,p);break;default:throw new TrainingError('פעולה לא מוכרת.');}return privateJson(await store.bundle(user,client));}catch(e){return apiError(e);}}
