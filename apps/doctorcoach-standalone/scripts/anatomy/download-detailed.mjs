import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {sourceUrl,sourceSha,sourceRevision} from './detailed-asset.mjs';

const contentsUrl=`https://api.github.com/repos/Charleeh/ecorche/contents/model/ecorche.glb?ref=${sourceRevision}`;
const maxBytes=16*1024*1024;
const transientCodes=new Set(['ECONNRESET','ETIMEDOUT','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET']);

const transientStatuses=new Set([502,503,504]);
function retryAfterMs(value){
 if(!value)return 0;
 if(/^\d+$/.test(value))return Number(value)*1000;
 const until=Date.parse(value);
 return Number.isFinite(until)?Math.max(0,until-Date.now()):0;
}

export async function downloadDetailedSource(fetchSource=fetch,wait=delay){
 // All requests, body reads and backoff share the original build deadline.
 const budgetMs=90000;
 const deadline=Date.now()+budgetMs;
 const signal=AbortSignal.timeout(budgetMs);
 let gatewayFailures=0;
 for(let attempt=1;;attempt++){
  let retryStatus,requestedDelay=0;
  try{
   // If the raw host failed twice, spend the last attempt on GitHub's
   // contents endpoint for the same file and revision. Verify both alike.
   const response=gatewayFailures===2
    ?await fetchSource(contentsUrl,{signal,headers:{Accept:'application/vnd.github.raw+json'}})
    :await fetchSource(sourceUrl,{signal});
   if(!response.ok){
    void response.body?.cancel().catch(()=>{});
    if(transientStatuses.has(response.status)){
     gatewayFailures++;
     requestedDelay=retryAfterMs(response.headers.get('retry-after'));
     retryStatus='HTTP '+response.status;
    }
    throw Error('Unable to obtain pinned detailed anatomy asset (HTTP '+response.status+')');
   }
   if(Number(response.headers.get('content-length'))>maxBytes)throw Error('Detailed source exceeds budget');
   const source=Buffer.from(await response.arrayBuffer());
   if(source.length>maxBytes)throw Error('Detailed source exceeds budget');
   if(createHash('sha256').update(source).digest('hex')!==sourceSha)throw Error('Detailed source checksum mismatch');
   return source;
  }catch(error){
   const code=error?.cause?.code??error?.code;
   // A gateway can stay unavailable across several parallel builds.
   // Space HTTP retries over 7.5 seconds while keeping fast socket retries.
   const backoff=retryStatus?2500*2**(attempt-1):500*attempt;
   const waitMs=Math.max(backoff,requestedDelay);
   if(signal.aborted||attempt>=3||(!retryStatus&&!transientCodes.has(code))||Date.now()+waitMs>=deadline)throw error;
   const route=gatewayFailures===2?' via GitHub Contents':'';
   console.warn('Detailed anatomy download interrupted ('+(retryStatus??code)+'), retrying '+(attempt+1)+'/3'+route);
   await wait(waitMs,undefined,{signal});
  }
 }
}
