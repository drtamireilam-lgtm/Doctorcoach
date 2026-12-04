/** Fetch may already decompress a .gz asset when a server sends Content-Encoding. */
const maxRawBytes=16*1024*1024,maxTransportBytes=13*1024*1024;
const isGlb=(bytes:ArrayBuffer)=>bytes.byteLength>=12&&new DataView(bytes).getUint32(0,true)===0x46546c67;
async function checksum(bytes:ArrayBuffer,expected:string){
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!==expected)throw Error('Neural asset checksum mismatch');
}
export async function decodeNeuroAsset(bytes:ArrayBuffer,manifest:{sha256:string;gzipSha256:string},signal?:AbortSignal):Promise<ArrayBuffer>{
 if(signal?.aborted)throw new DOMException('Aborted','AbortError');
 let decoded=bytes;
 if(!isGlb(bytes)){
  const header=new Uint8Array(bytes,0,Math.min(bytes.byteLength,2));
  if(header[0]!==0x1f||header[1]!==0x8b||bytes.byteLength>maxTransportBytes)throw Error('Invalid neural transport');
  await checksum(bytes,manifest.gzipSha256);
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks:Uint8Array[]=[];let size=0;
  try{while(true){if(signal?.aborted)throw new DOMException('Aborted','AbortError');const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxRawBytes)throw Error('Neural asset exceeds size limit');chunks.push(value);}}
  finally{await reader.cancel();reader.releaseLock();}
  const raw=new Uint8Array(size);let offset=0;for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.byteLength;}decoded=raw.buffer;
 }
 if(!isGlb(decoded)||decoded.byteLength>maxRawBytes||new DataView(decoded).getUint32(8,true)!==decoded.byteLength)throw Error('Invalid neural GLB');
 await checksum(decoded,manifest.sha256);
 if(signal?.aborted)throw new DOMException('Aborted','AbortError');
 return decoded;
}
