// Dedicated synthetic staging only. Never enable this policy on the pilot.
export const STAGING_PROJECT='https://jbfkzkzcznfacsjdawmf.supabase.co';
// Existing pilot identity, recorded in standalone/supabase/STAGING-CHECKPOINT.md.
// Explicit defense in depth; a new configured identity still requires independent ownership review.
const PILOT_PROJECT='https://nlnyvrbejaqzdbekwlgi.supabase.co';
// Proposed dedicated steps-only LAB; the hostname is a pinned target, not
// evidence that a Worker/account/database has been provisioned. The shared LAB
// must never acquire native background routes merely by flipping one flag.
export const STEPS_LAB_ORIGIN='https://doctorcoach-steps-lab.dr-tamireilam.workers.dev';
export function isStepsLabTarget(env:Cloudflare.Env){
 return env.DC_DEPLOYMENT_ENV==='isolated-staging'&&env.DC_STEPS_LAB_ONLY==='true'&&env.DC_AUTH_ORIGIN===STEPS_LAB_ORIGIN;
}
function stepsIdentityOrigin(env:Cloudflare.Env):string{
 const project=env.DC_STEPS_LAB_IDENTITY_ORIGIN;
 if(!project||!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(project)||(project===STAGING_PROJECT||project===PILOT_PROJECT)||env.DC_SUPABASE_URL!==project)throw new Error('Dedicated steps identity project required');
 return project;
}
const authPaths=new Set(['/auth/v1/otp','/auth/v1/verify','/auth/v1/user','/auth/v1/token','/auth/v1/settings','/auth/v1/logout','/rest/v1/rpc/doctorcoach_staging_session_active']);
export function validateStaging(env:Cloudflare.Env){
 if(env.DC_STEPS_LAB_ONLY==='true'&&!isStepsLabTarget(env))throw new Error('Dedicated steps LAB target required');
 if(env.DC_DEPLOYMENT_ENV!=='isolated-staging')return;
 const stepsLab=isStepsLabTarget(env);
 const origin=new URL(env.DC_AUTH_ORIGIN??'');
 if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.search||origin.hash||origin.username||origin.password||origin.origin!==(stepsLab?STEPS_LAB_ORIGIN:'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev'))throw new Error('Dedicated HTTPS staging origin required');
 if(env.DC_SUPABASE_URL!==(stepsLab?stepsIdentityOrigin(env):STAGING_PROJECT)||!/^sb_publishable_[\w-]+$/.test(env.DC_SUPABASE_PUBLIC_KEY??''))throw new Error('Staging identity project required');
 if(env.DC_LEGACY_ISSUER!==(stepsLab?'doctorcoach:steps-lab':'doctorcoach:isolated-staging')||env.DC_LEGACY_BRIDGE_ENABLED!=='false'||env.DC_LEGACY_ORIGIN||env.DC_LEGACY_PUBLIC_JWK||env.DC_LINK_PRIVATE_JWK)throw new Error('Legacy imports disabled in staging');
 const calendarConfigured=env.DOCTORCOACH_CALENDAR_CLIENT_ID||env.DOCTORCOACH_CALENDAR_ENCRYPTION_KEY||env.DOCTORCOACH_CALENDAR_OWNER_EMAIL||env.DOCTORCOACH_CALENDAR_ID||env.DOCTORCOACH_CALENDAR_TEST_APPOINTMENT_ID;
 if(stepsLab&&(env.DC_NEW_ACCOUNTS_ENABLED!=='false'||calendarConfigured||env.DOCTORCOACH_CALENDAR_TEST_ENABLED||env.DOCTORCOACH_CALENDAR_TEST_APPOINTMENT_ID||env.DOCTORCOACH_PUSH_SUBJECT))throw new Error('Steps LAB requires closed enrollment and no external integrations');
 if(calendarConfigured&&(env.DOCTORCOACH_CALENDAR_TEST_ENABLED!=='true'||!env.DOCTORCOACH_CALENDAR_CLIENT_ID||!env.DOCTORCOACH_CALENDAR_ENCRYPTION_KEY||!env.DOCTORCOACH_CALENDAR_OWNER_EMAIL||!/^[A-Za-z0-9_-]+@group\.calendar\.google\.com$/.test(env.DOCTORCOACH_CALENDAR_ID??'')))throw new Error('LAB Calendar requires explicit secondary test calendar');
 if(env.DOCTORCOACH_CALENDAR_TEST_APPOINTMENT_ID&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(env.DOCTORCOACH_CALENDAR_TEST_APPOINTMENT_ID))throw new Error('LAB Calendar requires exact synthetic appointment ID');
 if(env.DOCTORCOACH_PUSH_PRIVATE_JWK||env.DOCTORCOACH_PUSH_PUBLIC_KEY||env.DOCTORCOACH_BILLING_MODE!=='manual')throw new Error('External integrations disabled in staging');
}
// Public gateway uses this after validating the deployment. Plain shared LAB
// and all other deployments stay disabled even if the background flag is set.
export function stepsBackgroundRoutesEnabled(env:Cloudflare.Env){
 if(!isStepsLabTarget(env)||env.DC_STEPS_BACKGROUND_API_ENABLED!=='true')return false;
 try{validateStaging(env);return true;}catch{return false;}
}
function restrictedAuthFetch(project:string,request:typeof fetch):typeof fetch{
 return async(input,init)=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  if(url.origin!==project||url.username||url.password||!authPaths.has(url.pathname))throw new Error('Staging identity egress denied');
  return request(input,{...init,redirect:'manual'});
 };
}
export function stagingAuthFetch(request:typeof fetch=fetch):typeof fetch{
 return restrictedAuthFetch(STAGING_PROJECT,request);
}
// This restricts egress to the separately configured exact origin. It does not
// prove resource ownership or that a supplied project is independently managed.
export function stepsLabAuthFetch(env:Cloudflare.Env,request:typeof fetch=fetch):typeof fetch{
 if(!isStepsLabTarget(env))throw new Error('Dedicated steps LAB target required');
 validateStaging(env);
 return restrictedAuthFetch(stepsIdentityOrigin(env),request);
}
