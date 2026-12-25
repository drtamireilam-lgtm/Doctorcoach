import test from 'node:test';
import assert from 'node:assert/strict';
import {validateStaging,stagingAuthFetch,STAGING_PROJECT} from '../standalone/staging-policy.ts';
const config={DC_DEPLOYMENT_ENV:'isolated-staging',DC_AUTH_ORIGIN:'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev',DC_SUPABASE_URL:STAGING_PROJECT,DC_SUPABASE_PUBLIC_KEY:'sb_publishable_test',DC_LEGACY_ISSUER:'doctorcoach:isolated-staging',DC_LEGACY_BRIDGE_ENABLED:'false',DOCTORCOACH_BILLING_MODE:'manual'};
test('isolated staging fails closed on wrong project, bridge or live integrations',()=>{
 validateStaging(config);
 for(const patch of [{DC_AUTH_ORIGIN:'https://doctorcoach-standalone-staging.dr-tamireilam.workers.dev'},{DC_AUTH_ORIGIN:'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev:8443'},{DC_SUPABASE_URL:'https://production.supabase.co'},{DC_SUPABASE_PUBLIC_KEY:'sb_secret_test'},{DC_AUTH_ORIGIN:'https://pilot.drtamireilam.com'},{DC_LEGACY_BRIDGE_ENABLED:'true'},{DC_LEGACY_PUBLIC_JWK:'{}'},{DOCTORCOACH_CALENDAR_CLIENT_ID:'live'},{DOCTORCOACH_PUSH_PUBLIC_KEY:'live'},{DOCTORCOACH_BILLING_MODE:'live'}])assert.throws(()=>validateStaging({...config,...patch}));
});
test('staging identity transport denies other origins and endpoints before making requests',async()=>{
 const calls=[];const f=stagingAuthFetch(async(input,init)=>{calls.push({input,init});return new Response('{}');});
 for(const u of ['https://production.supabase.co/auth/v1/user',STAGING_PROJECT+'/rest/v1/patients',STAGING_PROJECT+'/auth/v1/admin/users'])await assert.rejects(()=>f(u));
 assert.equal(calls.length,0);await f(STAGING_PROJECT+'/auth/v1/user');assert.equal(calls[0].init.redirect,'manual');
});

test('LAB Calendar requires explicit opt-in and secondary calendar; primary is always denied',()=>{
 const calendar={DOCTORCOACH_CALENDAR_TEST_ENABLED:'true',DOCTORCOACH_CALENDAR_CLIENT_ID:'test-client',DOCTORCOACH_CALENDAR_ENCRYPTION_KEY:'test-encryption',DOCTORCOACH_CALENDAR_OWNER_EMAIL:'test@example.test',DOCTORCOACH_CALENDAR_ID:'synthetic@group.calendar.google.com'};
 validateStaging({...config,...calendar});
 validateStaging({...config,...calendar,DOCTORCOACH_CALENDAR_TEST_APPOINTMENT_ID:'11111111-1111-4111-8111-111111111111'});
 assert.throws(()=>validateStaging({...config,...calendar,DOCTORCOACH_CALENDAR_TEST_APPOINTMENT_ID:'*'}));
 assert.throws(()=>validateStaging({...config,DOCTORCOACH_CALENDAR_TEST_APPOINTMENT_ID:'11111111-1111-4111-8111-111111111111'}));
 for(const patch of [{DOCTORCOACH_CALENDAR_TEST_ENABLED:'false'},{DOCTORCOACH_CALENDAR_ID:'primary'},{DOCTORCOACH_CALENDAR_ID:'dr.tamireilam@gmail.com'},{DOCTORCOACH_CALENDAR_OWNER_EMAIL:undefined}])assert.throws(()=>validateStaging({...config,...calendar,...patch}));
});

test('automatic steps requires a distinct explicit LAB target and pinned non-shared identity project',async()=>{
 const {isStepsLabTarget,stepsLabAuthFetch,stepsBackgroundRoutesEnabled,STEPS_LAB_ORIGIN}=await import('../standalone/staging-policy.ts');
 assert.equal(STEPS_LAB_ORIGIN,'https://doctorcoach-steps-lab.dr-tamireilam.workers.dev');
 const project='https://syntheticstepslababc.supabase.co';
 const lab={...config,DC_STEPS_LAB_ONLY:'true',DC_AUTH_ORIGIN:STEPS_LAB_ORIGIN,
  DC_SUPABASE_URL:project,DC_STEPS_LAB_IDENTITY_ORIGIN:project,DC_LEGACY_ISSUER:'doctorcoach:steps-lab',
  DC_NEW_ACCOUNTS_ENABLED:'false'};
 assert.equal(isStepsLabTarget(config),false);
 assert.equal(isStepsLabTarget({...config,DC_STEPS_LAB_ONLY:'true'}),false);
 assert.equal(isStepsLabTarget({...lab,DC_DEPLOYMENT_ENV:'production'}),false);
 assert.equal(isStepsLabTarget({...lab,DC_STEPS_LAB_ONLY:undefined}),false);
 assert.equal(isStepsLabTarget(lab),true);
 validateStaging(lab);
 assert.equal(stepsBackgroundRoutesEnabled(lab),false);
 assert.equal(stepsBackgroundRoutesEnabled({...config,DC_STEPS_BACKGROUND_API_ENABLED:'true'}),false);
 assert.equal(stepsBackgroundRoutesEnabled({...lab,DC_STEPS_BACKGROUND_API_ENABLED:'true'}),true);
 for(const patch of [
  {DC_STEPS_LAB_ONLY:undefined},{DC_DEPLOYMENT_ENV:'production'},
  {DC_AUTH_ORIGIN:config.DC_AUTH_ORIGIN},{DC_AUTH_ORIGIN:STEPS_LAB_ORIGIN+'/'},
  {DC_AUTH_ORIGIN:STEPS_LAB_ORIGIN+':8443'},
  {DC_SUPABASE_URL:STAGING_PROJECT,DC_STEPS_LAB_IDENTITY_ORIGIN:STAGING_PROJECT},
  {DC_SUPABASE_URL:'https://nlnyvrbejaqzdbekwlgi.supabase.co',DC_STEPS_LAB_IDENTITY_ORIGIN:'https://nlnyvrbejaqzdbekwlgi.supabase.co'},
  {DC_STEPS_LAB_IDENTITY_ORIGIN:undefined},{DC_SUPABASE_URL:STAGING_PROJECT},
  {DC_SUPABASE_URL:project+'/auth',DC_STEPS_LAB_IDENTITY_ORIGIN:project+'/auth'},
  {DC_SUPABASE_URL:'https://fake.example',DC_STEPS_LAB_IDENTITY_ORIGIN:'https://fake.example'},
  {DC_LEGACY_ISSUER:config.DC_LEGACY_ISSUER},{DC_NEW_ACCOUNTS_ENABLED:'true'},
  {DOCTORCOACH_CALENDAR_TEST_ENABLED:'true'},{DOCTORCOACH_CALENDAR_CLIENT_ID:'synthetic'},
  {DOCTORCOACH_PUSH_SUBJECT:'synthetic'},{DOCTORCOACH_BILLING_MODE:'live'}
 ]){
  assert.throws(()=>validateStaging({...lab,...patch}),JSON.stringify(patch));
  assert.equal(stepsBackgroundRoutesEnabled({...lab,DC_STEPS_BACKGROUND_API_ENABLED:'true',...patch}),false);
 }
 const calls=[],f=stepsLabAuthFetch(lab,async(input,init)=>{calls.push({input,init});return new Response('{}');});
 for(const url of [STAGING_PROJECT+'/auth/v1/user',project+'/auth/v1/admin/users',project+'/rest/v1/patients'])
  await assert.rejects(()=>f(url));
 assert.throws(()=>stepsLabAuthFetch(config,async()=>new Response('{}')));
 assert.equal(calls.length,0);
 await f(project+'/auth/v1/user',{redirect:'follow'});
 assert.equal(calls.length,1);assert.equal(calls[0].init.redirect,'manual');
});
