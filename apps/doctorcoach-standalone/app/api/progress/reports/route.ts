import {getChatGPTUser} from '../../../chatgpt-auth';
import {getRawDb} from '../../../../db/raw';
import {careConfig} from '../../../../lib/care-server';
import {smartReportStore} from '../../../../lib/smart-report-store';
import {privateJson} from '../../../../lib/private-json';
import {apiError} from '../../../../lib/api-helpers';
export async function GET(request:Request){const u=await getChatGPTUser();if(!u)return privateJson({error:'יש להתחבר.'},{status:401});try{const q=new URL(request.url).searchParams;return privateJson(await smartReportStore(getRawDb(),careConfig()).report(u,{clientId:q.get('client')??undefined,workspaceId:q.get('workspace')??undefined,period:q.get('period'),anchor:q.get('anchor'),kind:q.get('kind'),metrics:q.get('metrics')}));}catch(e){return apiError(e);}}
