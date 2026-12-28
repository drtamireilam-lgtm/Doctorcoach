import type {ProgramAuthorConfig} from '../lib/program-author.ts';
import {userManagement} from './user-management.ts';
import {returnWithLanguage} from '../lib/auth-language.ts';
import {authStore,type AuthSettings} from './auth-store.ts';
import {AuthFailure,type AuthProvider} from './provider.ts';
import {authPage,oauthCompletion} from './page.ts';
import {signLink,random,digest} from './crypto.ts';
import {oauthFlow,oauthCookie,oauthCookieValue,isSocialProvider} from './oauth.ts';
export const sessionCookie='__Host-dc_session',challengeCookie='__Host-dc_challenge';
export function cookie(request:Request,name:string){const matches=(request.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(name+'='));return matches.length===1?matches[0].slice(name.length+1):'';}
export function safeReturn(value:string|null){if(!value||!value.startsWith('/')||value.startsWith('//'))return '/';try{const u=new URL(value,'https://app.local');if(u.origin!=='https://app.local'||/^\/(auth(?:\/|$)|sign(?:in|out)-with-chatgpt|callback)/.test(u.pathname))return '/';return u.pathname+u.search+u.hash;}catch{return '/';}}
export function sanitize(request:Request){const h=new Headers(request.headers);for(const key of Array.from(h.keys()))if(key.toLowerCase().startsWith('oai-authenticated-')||key.toLowerCase().startsWith('x-dc-identity-'))h.delete(key);return new Request(request,{headers:h});}
function setCookie(name:string,value:string,maxAge:number){return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;}
export function authGateway(db:D1Database,provider:AuthProvider,settings:AuthSettings&{externalPrivateKey?:JsonWebKey;legacyLinkUrl?:string;isolatedStaging?:boolean;userManagementEnabled?:boolean;managementConfig?:ProgramAuthorConfig}){
 const store=authStore(db,provider,settings),origin=new URL(settings.origin).origin;
 const flow=oauthFlow(settings.encryptionKey,origin,settings.now??Date.now);
 const linkUrl=settings.legacyLinkUrl?new URL(settings.legacyLinkUrl):null;
 if(linkUrl&&(linkUrl.protocol!=='https:'||linkUrl.username||linkUrl.password||linkUrl.search||linkUrl.hash||linkUrl.origin===origin))throw new Error('Invalid legacy bridge URL');
 const capabilities={canRegister:settings.allowNewAccounts,linkingReady:!!(linkUrl&&settings.externalPrivateKey&&settings.legacyPublicKey)};
 // The session cookie is shared across tabs. Bind an enrollment offer to its
 // original session without exposing the cookie or its database lookup hash.
 const registrationContext=(session:string)=>digest('dc-register-v1:'+session);
 // Bind the confirmation to all three cookies that sign-out would clear.
 const logoutContext=(req:Request)=>digest('dc-logout-v1:'+JSON.stringify([
  cookie(req,sessionCookie),cookie(req,challengeCookie),cookie(req,oauthCookie)
 ]));
 const requireEnrollmentSession=async(sid:string,context:unknown)=>{
  if(!sid)throw new AuthFailure(401);
  if(context!==await registrationContext(sid))throw new AuthFailure(412);
 };
 // The tab may retain a read-only marker across reloads. It cannot
 // authorize registration, linking or logout in place of the enrollment context.
 const accountViewId=(session:string)=>digest('dc-account-view-v1:'+session);
 // A newer send in a different tab replaces the shared challenge cookie.
 // Match the form before touching attempts, the provider or an active session.
 const challengeContext=(challenge:string)=>digest('dc-email-form-v1:'+challenge);
 const callbackContext=(pending:string,code:string)=>digest('dc-provider-return-v1:'+JSON.stringify([pending,code]));
 // This tab marker cannot be used as a verification or resend context.
 const resumeId=(challenge:string)=>digest('dc-email-resume-v1:'+challenge);
 const requireCurrentChallenge=async(req:Request,context:unknown)=>{
  const challenge=cookie(req,challengeCookie);
  if(!challenge||context!==await challengeContext(challenge))throw new AuthFailure(412);
  return challenge;
 };
 const registrationOffer=async(session:string,linked:boolean,email:string)=>
  !linked?{registrationContext:await registrationContext(session),accountViewId:await accountViewId(session),...(capabilities.canRegister?{email}:{})}:{};
 const reply=(status:number,value:unknown,cookies:string[]=[])=>{const h=new Headers({'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});cookies.forEach(c=>h.append('Set-Cookie',c));return new Response(JSON.stringify(value),{status,headers:h});};
 // The client must discard a stale workspace even if the body is interrupted.
 // Ordinary action-specific denials (such as a coached target edit) stay local.
 const workspaceDenied=(error:string)=>{
  const response=reply(403,{error});
  response.headers.set('X-DC-Workspace-Restricted','1');
  return response;
 };
 return {store,async handle(input:Request,next:(request:Request)=>Promise<Response>){const req=sanitize(input),url=new URL(req.url),sid=cookie(req,sessionCookie),at=settings.now??Date.now;
  if(url.origin!==origin)return reply(421,{error:'Wrong application origin'});
  if(url.pathname.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.get('origin')!==origin)return reply(403,{error:'Same-origin mutation required'});
  if(url.pathname==='/mcp')return reply(503,{error:'Standalone MCP OAuth is not configured'});
  if(['/signin-with-chatgpt','/signout-with-chatgpt'].includes(url.pathname)){const target=url.pathname.startsWith('/signout')?'/auth/signout':'/auth/signin',lang=url.searchParams.get('lang'),validLang=lang==='en'||lang==='he',returnTo=safeReturn(url.searchParams.get('return_to'));return Response.redirect(origin+target+'?'+(validLang?'lang='+lang+'&':'')+'return_to='+encodeURIComponent(validLang?returnWithLanguage(returnTo,lang):returnTo),303);}
  if(req.method==='GET'&&['/auth/signin','/auth/signout'].includes(url.pathname)){
   const signout=url.pathname==='/auth/signout';
   return authPage({signout,logoutContext:signout?await logoutContext(req):undefined,
    returnTo:['en','he'].includes(url.searchParams.get('lang')??'')?returnWithLanguage(safeReturn(url.searchParams.get('return_to')),url.searchParams.get('lang')==='en'?'en':'he'):safeReturn(url.searchParams.get('return_to')),english:url.searchParams.get('lang')==='en',isolatedStaging:settings.isolatedStaging});
  }
  if(url.pathname==='/auth/oauth/callback'){
   if(req.method!=='GET')return reply(405,{error:'GET required'});
   const pendingOAuth=cookie(req,oauthCookie);
   let target='/',english=false,problem=pendingOAuth?'failed':'missing';
   try{
    const state=await flow.read(pendingOAuth);target=safeReturn(state.returnTo);english=state.english;
    if(url.searchParams.has('error')){if(url.searchParams.get('error')==='access_denied')problem='cancelled';throw new AuthFailure(401);}
    const codes=url.searchParams.getAll('code');if(codes.length!==1||!codes[0]||!provider.oauth)throw new AuthFailure(401);
    // Navigation responses can arrive after another tab has signed in.
    // Recheck the flow under the browser's cookie lock before exchanging.
    return oauthCompletion(await callbackContext(pendingOAuth,codes[0]),target,english);
   }catch{
    const headers=new Headers({Location:origin+'/auth/signin?lang='+(english?'en':'he')+'&return_to='+encodeURIComponent(target)+'&oauth_error='+problem,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
    if(pendingOAuth)headers.append('Set-Cookie',oauthCookieValue('',0));
    return new Response(null,{status:303,headers});
   }
  }
  if(url.pathname.startsWith('/auth/')){
   if(req.method!=='POST'||req.headers.get('origin')!==origin||req.headers.get('sec-fetch-site')==='cross-site')return reply(403,{error:'Same-origin POST required'});
   try{if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')??''))throw new AuthFailure(400);const raw=await req.text();if(raw.length>12000)throw new AuthFailure(413);const payload=JSON.parse(raw) as Record<string,unknown>;if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new AuthFailure(400);
    if(url.pathname==='/auth/pending'){
     const challenge=cookie(req,challengeCookie);
     if(!challenge)return reply(200,{pending:false});
     const marker=await resumeId(challenge);
     if(Object.hasOwn(payload,'resumeId')&&payload.resumeId!==marker)return reply(200,{pending:false});
     const pending=await store.pending(challenge);
     if(pending.pending&&Object.hasOwn(payload,'email')&&payload.email!==pending.email)return reply(200,{pending:false});
     if(!pending.pending)return reply(200,pending);
     const resendAfterMs=Math.max(0,Math.min(60000,pending.resendAt-at()));
     return reply(200,{...pending,resendAfterMs,resumeId:marker,challengeContext:await challengeContext(challenge)});
    }
    if(url.pathname==='/auth/providers')return reply(200,provider.oauth?await provider.oauth.enabled():{google:false,apple:false});
    if(url.pathname==='/auth/oauth/complete'){
     const pending=cookie(req,oauthCookie),code=payload.code;
     if(!pending||typeof code!=='string'||!code||!provider.oauth||
        payload.context!==await callbackContext(pending,code))throw new AuthFailure(412);
     const state=await flow.read(pending);
     // Unlike the cross-site navigation, this same-origin POST includes
     // the Strict session cookie. Do not replace a different session.
     if(state.previousSid!==sid)throw new AuthFailure(412);
     const tokens=await provider.oauth.exchange(code,state.verifier);
     const r=await store.acceptOAuth(tokens);
     if(sid)await store.logout(sid);
     const target=safeReturn(state.returnTo);
     const destination=r.user?target:'/auth/signin?lang='+(state.english?'en':'he')+'&return_to='+encodeURIComponent(target);
     return reply(200,{destination},[setCookie(sessionCookie,r.sid,43200),oauthCookieValue('',0),setCookie(challengeCookie,'',0)]);
    }
    if(url.pathname==='/auth/oauth/start'){
     if(!isSocialProvider(payload.provider))throw new AuthFailure(400);
     await store.limitOAuth(req.headers.get('cf-connecting-ip')??'unknown');
     if(!provider.oauth||!(await provider.oauth.enabled())[payload.provider])throw new AuthFailure(503);
     const state=await flow.start(payload.provider,safeReturn(typeof payload.returnTo==='string'?payload.returnTo:null),payload.english===true,sid);
     return reply(200,{url:provider.oauth.authorizationUrl(payload.provider,origin+'/auth/oauth/callback',state.challenge)},[oauthCookieValue(state.value)]);
    }
    if(url.pathname==='/auth/send'){
     // A fresh address starts a new request. A resend belongs to the displayed code form.
     if(Object.hasOwn(payload,'challengeContext'))await requireCurrentChallenge(req,payload.challengeContext);
     const r=await store.send(String(payload.email??''),req.headers.get('cf-connecting-ip')??'unknown');
     return reply(200,{sent:true,resumeId:await resumeId(r.challenge),challengeContext:await challengeContext(r.challenge)},[setCookie(challengeCookie,r.challenge,600)]);
    }
    if(url.pathname==='/auth/verify'){
     const challenge=await requireCurrentChallenge(req,payload.challengeContext);
     const r=await store.verify(challenge,String(payload.code??''));
     if(sid)await store.logout(sid);
     const cookies=[setCookie(sessionCookie,r.sid,43200),setCookie(challengeCookie,'',0)];
     // A provider tab opened before this login may still return with a valid
     // grant. Retire its verifier only once the email login has succeeded.
     if(cookie(req,oauthCookie))cookies.push(oauthCookieValue('',0));
     return reply(200,{authenticated:true,linked:!!r.user,...capabilities,...await registrationOffer(r.sid,!!r.user,r.email)},cookies);
    }
    if(url.pathname==='/auth/status'||url.pathname==='/auth/refresh'){
     const status=url.pathname==='/auth/status';
     // A registration receipt can be lost after the identity was linked.
     // Match the original offer before returning any account details.
     const viewing=status&&Object.hasOwn(payload,'accountViewId');
     if(viewing){
      if(!sid)throw new AuthFailure(401);
      if(payload.accountViewId!==await accountViewId(sid))throw new AuthFailure(412);
     }
     const recovery=status&&Object.hasOwn(payload,'registrationContext');
     if(recovery)await requireEnrollmentSession(sid,payload.registrationContext);
     const r=await store.current(sid);
     return reply(200,{authenticated:true,linked:!!r.user,email:r.email,...capabilities,
      ...(viewing&&r.user?{accountViewId:payload.accountViewId}:{}),
      ...(recovery?{registrationMatched:true}:{}),
      ...(status?await registrationOffer(sid,!!r.user,r.email):{})});
    }
    if(url.pathname==='/auth/register'){
     if(payload.confirmed!==true)throw new AuthFailure(400);
     await requireEnrollmentSession(sid,payload.registrationContext);
     await store.register(sid);
     return reply(200,{linked:true});
    }
    if(url.pathname==='/auth/link/start'){
     if(!settings.externalPrivateKey)throw new AuthFailure(503,'Account linking not configured');
     await requireEnrollmentSession(sid,payload.registrationContext);
     const r=await store.current(sid);
     if(r.user)throw new AuthFailure(409);
     if(at()-r.authenticatedAt>10*60000)throw new AuthFailure(401);
     const proof=await signLink({iss:origin,aud:settings.legacyIssuer,sub:r.subject,target:r.subject,email:r.email,nonce:random(),iat:at(),exp:at()+5*60000},settings.externalPrivateKey);
     return reply(200,{proof,...(capabilities.linkingReady?{handoffUrl:linkUrl!.href+'#request='+encodeURIComponent(proof)}:{})});
    }
    if(url.pathname==='/auth/link/inspect')return reply(200,await store.inspectLink(sid,String(payload.proof??'')));
    if(url.pathname==='/auth/link'){await store.link(sid,String(payload.proof??''),payload.confirmed===true);return reply(200,{linked:true});}
    if(url.pathname==='/auth/revoke-session'){
     // Storage exhaustion can prevent taking the cross-tab cookie lock.
     // Revoke only the displayed session. Never clear a later login's cookies.
     if(!sid||payload.logoutContext!==await logoutContext(req))throw new AuthFailure(412);
     // A pending login would survive server-only revocation.
     if(cookie(req,challengeCookie)||cookie(req,oauthCookie))throw new AuthFailure(409);
     await store.logout(sid);
     return reply(200,{signedOut:true});
    }
    if(url.pathname==='/auth/logout'){
     if(Object.hasOwn(payload,'logoutContext')){
      if(Object.hasOwn(payload,'registrationContext'))throw new AuthFailure(412);
      // The first reply may have cleared the cookies before the page lost it.
      if(!sid&&!cookie(req,challengeCookie)&&!cookie(req,oauthCookie))return reply(200,{signedOut:true});
      if(payload.logoutContext!==await logoutContext(req))throw new AuthFailure(412);
     }
     // The email switch belongs to a particular account panel. A delayed
     // response must not erase newer cookies set in a different tab.
     if(Object.hasOwn(payload,'registrationContext')){
      if(!sid||payload.registrationContext!==await registrationContext(sid))throw new AuthFailure(412);
      await store.logout(sid);
      return reply(200,{signedOut:true});
     }
     await store.logout(sid);
     return reply(200,{signedOut:true},[setCookie(sessionCookie,'',0),setCookie(challengeCookie,'',0),oauthCookieValue('',0)]);
    }
    return reply(404,{error:'Not found'});
   }catch(e){const status=e instanceof AuthFailure?e.status:(e as {status?:number}).status??401;return reply(status>=400&&status<=599?status:401,{error:status===429?'Too many attempts. Try later.':status===409?'Existing account needs ownership verification.':status===503?'Sign-in configuration is incomplete.':'Sign-in failed. Check the code or sign in again.'});}
  }
  let user=null;try{if(sid){user=(await store.current(sid)).user;if(!user&&url.pathname.startsWith('/api/'))console.warn('DC_AUTH_DIAG account_unmapped');}}catch(e){if(url.pathname.startsWith('/api/'))console.warn('DC_AUTH_DIAG session_validation_denied');if((e as {status?:number}).status===503&&url.pathname.startsWith('/api/'))return reply(503,{error:'Sign-in service temporarily unavailable. Try again.'});/* Invalid sessions never fall back to browser headers. */}
  if(settings.userManagementEnabled){
   const management=userManagement(db,settings.managementConfig);
   const managementPath=url.pathname==='/api/user-management';
   try{
    if(user){await management.assertActive(user);}
    if(managementPath){
     if(!user)return reply(401,{error:'Sign in required'});
     if(req.method==='GET'){
      if(url.searchParams.has('history'))return reply(200,await management.history(user,url.searchParams.get('history')!,Number(url.searchParams.get('page')??0)));
      return reply(200,await management.list(user,{search:url.searchParams.get('search')??'',filter:url.searchParams.get('filter')??'all',page:url.searchParams.get('page')??0}));
     }
     if(req.method!=='POST')return reply(405,{error:'GET or POST required'});
     if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')??''))return reply(400,{error:'JSON required'});
     const raw=await req.text();if(raw.length>8000)return reply(413,{error:'Request too large'});
     let payload;try{payload=JSON.parse(raw);}catch{return reply(400,{error:'Invalid JSON'});}
     const {action,...change}=payload??{};
     if(action==='search'||action==='history')return reply(200,await management.read(user,action,change));
     if(action==='update')return reply(200,await management.update(user,change));
     if(action==='secretary')return reply(200,await management.grant(user,change));
     return reply(400,{error:'Unknown action'});
    }
    if(user&&url.pathname.startsWith('/api/')){
     const grant=await management.permission(user);
     // Administrative delegation never implies clinical access, even if the
     // secretary also has a physician label or legacy email allowlist entry.
     if(grant==='secretary'&&url.pathname!=='/api/appointments')return workspaceDenied('Administrative account: use user management');
     const protectedAdmin=['/api/admin/','/api/google-calendar','/api/nutrition-credentials'];
     if(grant!=='owner'&&protectedAdmin.some(p=>url.pathname.startsWith(p)))return reply(403,{error:'Owner permission required'});
     if(req.method==='POST'&&['/api/care/team','/api/care'].includes(url.pathname)){
      const raw=await req.clone().text();if(raw.length>64000)return reply(413,{error:'Request too large'});
      let body;try{body=JSON.parse(raw);}catch{return reply(400,{error:'Invalid JSON'});}
      if(body?.action==='staff'||body?.action==='teamAssignment')return reply(403,{error:'Use confirmed user management'});
     }
    }
   }catch(e){
    const status=(e as {status?:number}).status??503;
    // Outside management actions a thrown 403 here comes from the active-account check.
    if(status===403&&!managementPath)return workspaceDenied((e as Error).message);
    return reply(status,{error:status===503?'Management service unavailable':(e as Error).message});
   }
  }else if(url.pathname==='/api/user-management')return reply(503,{error:'User management is awaiting approved activation'});
  // This is the ONLY public Worker entrypoint. All request identity headers are
  // stripped above; the existing 51 APIs consume this server-verified principal.
  if(user){const h=new Headers(req.headers);if(settings.userManagementEnabled){h.set('x-dc-identity-management-mode','uid');h.set('x-dc-identity-management-permission',(await userManagement(db,settings.managementConfig).permission(user))??'none');}h.set('oai-authenticated-user-id',user.userId);h.set('oai-authenticated-user-email',user.email);h.set('oai-authenticated-user-full-name',encodeURIComponent(user.displayName));h.set('oai-authenticated-user-full-name-encoding','percent-encoded-utf-8');return next(new Request(req,{headers:h}));}
  return next(req);
 }};
}
