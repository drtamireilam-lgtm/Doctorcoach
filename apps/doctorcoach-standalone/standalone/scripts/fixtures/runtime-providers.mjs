import {syntheticAuthProvider} from './synthetic-auth-provider.mjs';

// Service-bound fixture only: no network fetch, real identity or real Calendar.
const auth=syntheticAuthProvider({code:()=> '123456',firstExpiry:1});
const events=new Map(),blocked=[];let failure=false,creates=0,wrongReceiptFor=null;
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(url.hostname==='runtime-fixture-control'){
  const {action,...body}=await req.json();
  if(action==='snapshot')return Response.json({auth:auth.snapshot(),events:[...events],blocked,failure,creates});
  if(action==='restore'){const state=body.state;auth.restore(state.auth);events.clear();for(const [id,event] of state.events)events.set(id,event);blocked.splice(0,blocked.length,...state.blocked);failure=state.failure;creates=state.creates;return Response.json({ok:true});}
  if(action==='identity')return Response.json({subject:auth.identities.get(body.email)?.subject??null});
  if(action==='wrongCancellationReceipt'){wrongReceiptFor=body.id;return Response.json({ok:true});}
  if(action==='calendarFailure'){failure=body.value;return Response.json({ok:true});}
  if(action==='state')return Response.json({creates,events:[...events],refreshCount:auth.refreshCount,blocked});
  return Response.json({error:'Unknown local fixture action'},{status:400});
 }
 if(url.origin==='https://auth.example.test')return auth.fetch(req);
 if(!['oauth2.googleapis.com','www.googleapis.com'].includes(url.hostname)){blocked.push(url.origin);return Response.json({error:'Blocked synthetic destination'},{status:403});}
 if(url.hostname==='oauth2.googleapis.com'){await req.text();return Response.json({access_token:'SYNTHETIC-GOOGLE-ACCESS',refresh_token:'SYNTHETIC-GOOGLE-REFRESH',scope:env.SYNTHETIC_CALENDAR_SCOPE});}
 if(url.pathname.endsWith('/userinfo'))return Response.json({email:'doctor@example.test',verified_email:true});
 if(failure==='inaccessible'){await req.text();return Response.json({error:'synthetic inaccessible calendar'},{status:404});}
 if(failure){await req.text();return Response.json({error:'synthetic provider failure'},{status:503});}
 if(req.method==='GET'&&url.pathname.endsWith('/events')&&url.searchParams.get('fields')==='kind,accessRole'&&url.searchParams.get('maxResults')==='1')
  return Response.json({kind:'calendar#events',accessRole:'owner'});
 const id=url.pathname.split('/').at(-1);
 if(req.method==='PATCH'){
  const body=await req.json(),current=events.get(id);
  if(!current)return Response.json({},{status:404});
  if(req.headers.get('If-Match')!==current.etag)return Response.json({},{status:412});
  events.set(id,{...current,...body,etag:'"synthetic"'});
  return Response.json({id});
 }
 if(req.method==='POST'){
  const body=await req.json();if(events.has(body.id))return Response.json({}, {status:409});creates++;
  events.set(body.id,{...body,etag:'"synthetic"'});return Response.json({id:body.id});
 }
 if(req.method==='DELETE'){events.delete(id);return new Response(null,{status:204});}
 if(req.method==='GET'&&id===wrongReceiptFor&&!events.has(id)){
  wrongReceiptFor=null;
  return Response.json({id:'another-synthetic-event',status:'cancelled'});
 }
 return events.has(id)?Response.json(events.get(id)):Response.json({}, {status:404});
}};
