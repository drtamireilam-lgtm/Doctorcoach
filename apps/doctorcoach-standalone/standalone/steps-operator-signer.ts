// Isolated LAB-only signer boundary. This is NOT an HTTP handler or an
// externally reachable signing API. Configure the binding ONLY between the
// supervised ceremony and a separately controlled, private signer service.
// Neither the trainee, WebView, native bridge nor general gateway can select
// a binding, trust key, audience or provide signing bytes to this adapter.
type Trust=Readonly<{isolatedLab:boolean;enabled:boolean;origin:string;publicKey:JsonWebKey}>;
export type StepsOperatorSignerBinding=Readonly<{signApproval(bytes:Uint8Array):Promise<string>}>;
type Signer=(bytes:Uint8Array,signal:AbortSignal)=>Promise<string>;
const unavailable=()=>new Error('Steps operator signer unavailable');
const hex64=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const signaturePattern=/^[a-f0-9]{128}$/;
const coordinate=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(v);
const identifier=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v&&!/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(v);
const integer=(v:unknown,low:number,high:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=low&&v<=high;
const encode=new TextEncoder();
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const rawSignature=(value:string)=>Uint8Array.from(value.match(/../g)!,x=>parseInt(x,16));
const maxBytes=4096,maxDeadline=60000,maxPinLifetime=900000;
const maxSeen=64,maxInFlight=8;

// Copy before any await and require the exact, canonical, domain-separated
// approval payload from stepsOperatorReview. No arbitrary message signing,
// caller-selected scheme, extra JSON fields, unpacked context or health data.
function decision(input:Uint8Array,origin:string,now:number){
 if(!(input instanceof Uint8Array)||input.byteLength===0||input.byteLength>maxBytes)throw unavailable();
 const bytes=new Uint8Array(input);
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
 const value:unknown=JSON.parse(text);
 if(!Array.isArray(value)||value.length!==14||JSON.stringify(value)!==text)throw unavailable();
 const [domain,audience,owner,session,sessionVersion,consent,platform,connection,generation,version,revision,fingerprint,expiresAt,deadline]=value;
 if(domain!=='doctorcoach/native-steps/operator-approval/v1'||audience!==origin||
    !identifier(owner)||!hex64(session)||!integer(sessionVersion,0,Number.MAX_SAFE_INTEGER)||
    consent!=='steps-background-v1'||(platform!=='healthkit'&&platform!=='health_connect')||
    !identifier(connection)||!identifier(generation)||!integer(version,1,2147483646)||!integer(revision,0,2147483646)||
    !hex64(fingerprint)||!integer(expiresAt,now+1,now+maxPinLifetime)||
    !integer(deadline,now+1,Math.min(expiresAt,now+maxDeadline)))throw unavailable();
 return {bytes,deadline};
}
async function verifier(config:Trust){
 if(config?.isolatedLab!==true||config?.enabled!==true||
    typeof config.origin!=='string'||!config.origin.startsWith('https://')||new URL(config.origin).origin!==config.origin)throw unavailable();
 const origin=config.origin,k=config.publicKey;
 if(!k||k.kty!=='EC'||k.crv!=='P-256'||k.d!==undefined||(k.alg!==undefined&&k.alg!=='ES256')||
    !coordinate(k.x)||!coordinate(k.y))throw unavailable();
 // Re-import only the configured canonical public coordinates, never a key
 // or key metadata received with a request.
 const publicKey=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:k.x,y:k.y,ext:true},
  {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 return {origin,publicKey};
}
async function verifiedSignature(publicKey:CryptoKey,bytes:Uint8Array<ArrayBuffer>,value:unknown){
 if(typeof value!=='string'||!signaturePattern.test(value)||
    !await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,rawSignature(value),bytes))throw unavailable();
 return value;
}

// Caller side: the ceremony supplies its canonical bytes and abort signal.
// There is no ambient fetch fallback or URL. The injected private service
// capability is the transport; control of that capability is indispensable.
// Cancellation stops accepting results even if remote computation continues.
export async function createStepsOperatorSigner(config:Trust&{binding?:StepsOperatorSignerBinding}):Promise<Signer>{
 try{
  const binding=config?.binding;
  if(!binding||typeof binding.signApproval!=='function')throw unavailable();
  // Keep the RPC capability itself; Function.bind on a workerd RPC
  // proxy would instead serialize the service stub as a remote argument.
  const invoke=(bytes:Uint8Array)=>binding.signApproval(bytes);
  const {origin,publicKey}=await verifier(config);
  return async(input,signal)=>{
   let timer:ReturnType<typeof setTimeout>|undefined,abort:()=>void=()=>{};
   try{
    if(!signal||signal.aborted)throw unavailable();
    const {bytes,deadline}=decision(input,origin,Date.now());
    const interrupted=new Promise<never>((_,reject)=>{
     abort=()=>reject(unavailable());
     signal.addEventListener('abort',abort,{once:true});timer=setTimeout(abort,Math.max(0,deadline-Date.now()));
    });
    const value=await Promise.race([interrupted,Promise.resolve().then(()=>{
     if(signal.aborted||Date.now()>=deadline)throw unavailable();
     return invoke(bytes.slice());
    })]);
    const signature=await Promise.race([interrupted,verifiedSignature(publicKey,bytes,value)]);
    if(signal.aborted||Date.now()>=deadline)throw unavailable();
    return signature;
   }catch{throw unavailable();}finally{if(timer!==undefined)clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  };
 }catch{throw unavailable();}
}

// Private service implementation, callable only over the independently
// provisioned internal binding. Do NOT add a public fetch/route, expose this
// object to browser code or construct it inside the trainee's request.
// The private key is supplied by the independent operator runtime as a
// non-extractable, sign-only P-256 key. No key loading/export/storage here.
// Non-extractable WebCrypto is not proof of HSM or hardware protection.
// Replay limits are conservative process-local protection, NOT a distributed
// nonce store or substitute for the ceremony's atomic enrollment guard.
export async function privateStepsOperatorSigner(config:Trust&{privateKey:CryptoKey}):Promise<StepsOperatorSignerBinding>{
 try{
  const key=config?.privateKey;
  if(!key||key.type!=='private'||key.extractable!==false||key.algorithm.name!=='ECDSA'||
     (key.algorithm as {namedCurve?:string}).namedCurve!=='P-256'||key.usages.length!==1||key.usages[0]!=='sign')throw unavailable();
  const {origin,publicKey}=await verifier(config);
  const seen=new Map<string,number>();
  let inFlight=0;
  return Object.freeze({async signApproval(input:Uint8Array){
   let acquired=false;
   try{
    const {bytes,deadline}=decision(input,origin,Date.now());
    if(inFlight>=maxInFlight)throw unavailable();
    inFlight++;acquired=true;
    const digest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
    const now=Date.now();
    for(const [hash,expiry] of seen)if(expiry<=now)seen.delete(hash);
    if(now>=deadline||seen.has(digest)||seen.size>=maxSeen)throw unavailable();
    // Consume before signing; a failed or ambiguous operation is not retried
    // with identical bytes. New operator review requires a new decision.
    seen.set(digest,deadline);
    const signature=hex(new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,bytes)));
    await verifiedSignature(publicKey,bytes,signature);
    if(Date.now()>=deadline)throw unavailable();
    return signature;
   }catch{throw unavailable();}finally{if(acquired)inFlight--;}
  }});
 }catch{throw unavailable();}
}
