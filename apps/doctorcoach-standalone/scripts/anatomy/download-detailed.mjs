import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {sourceUrl,sourceSha} from './detailed-asset.mjs';

const maxBytes=16*1024*1024;
const transientCodes=new Set(['ECONNRESET','ETIMEDOUT','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET']);

export async function downloadDetailedSource(fetchSource=fetch){
 // All requests, body reads and backoff share the original build deadline.
 const signal=AbortSignal.timeout(90000);
 for(let attempt=1;;attempt++){
  try{
   const response=await fetchSource(sourceUrl,{signal});
   if(!response.ok)throw Error('Unable to obtain pinned detailed anatomy asset (HTTP '+response.status+')');
   if(Number(response.headers.get('content-length'))>maxBytes)throw Error('Detailed source exceeds budget');
   const source=Buffer.from(await response.arrayBuffer());
   if(source.length>maxBytes)throw Error('Detailed source exceeds budget');
   if(createHash('sha256').update(source).digest('hex')!==sourceSha)throw Error('Detailed source checksum mismatch');
   return source;
  }catch(error){
   const code=error?.cause?.code??error?.code;
   if(signal.aborted||attempt>=3||!transientCodes.has(code))throw error;
   console.warn('Detailed anatomy download interrupted ('+code+'), retrying '+(attempt+1)+'/3');
   await delay(500*attempt,undefined,{signal});
  }
 }
}
