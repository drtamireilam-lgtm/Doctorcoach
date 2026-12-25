import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveStandaloneBuildTarget} from '../standalone/build-target.mjs';
import {verifyStepsOfflineConfig} from '../standalone/scripts/verify-steps-offline-build.mjs';
import {validateStaging} from '../standalone/staging-policy.ts';

const config=JSON.parse(readFileSync(new URL('../standalone/wrangler.steps-offline.json',import.meta.url),'utf8'));
const workflow=readFileSync(new URL('../../../.github/workflows/ci.yml',import.meta.url),'utf8');
test('Steps offline is an explicit, mutually exclusive build selection, not the shared LAB target',()=>{
 assert.equal(resolveStandaloneBuildTarget({}),'default');
 assert.equal(resolveStandaloneBuildTarget({DC_ISOLATED_STAGING_BUILD:'true'}),'isolated-staging');
 assert.equal(resolveStandaloneBuildTarget({DC_STEPS_LAB_OFFLINE_BUILD:'true'}),'steps-offline');
 assert.throws(()=>resolveStandaloneBuildTarget({DC_STEPS_LAB_OFFLINE_BUILD:'true',DC_ISOLATED_STAGING_BUILD:'true'}));
});
test('offline source config has no usable identity, live storage, public routes or active background gates',()=>{
 verifyStepsOfflineConfig(config);
 assert.throws(()=>validateStaging(config.vars));
 const built={...config,main:'index.js',assets:{directory:'../client'},no_bundle:true};
 verifyStepsOfflineConfig(built,{built:true});
});
test('offline config verifier rejects shared/live binding, role RPC, public routing, secrets and activation drift',()=>{
 for(const patch of [
  {name:'doctorcoach-steps-lab-app'}, {workers_dev:true}, {preview_urls:true}, {keep_vars:true},
  {routes:[{pattern:'doctorcoach.example.test/*'}]}, {env:{preview:{}}}, {definedEnvironments:['preview']},
  {compatibility_date:'2026-05-15'}, {compatibility_flags:['nodejs_compat','unsafe']},
  {d1_databases:[{...config.d1_databases[0],database_id:'0f4b3d05-d708-4fcc-9756-cec5d22cbab3'}]},
  {r2_buckets:[{...config.r2_buckets[0],bucket_name:'doctorcoach-steps-lab'}]},
  {services:[{binding:'OPERATOR_REVIEW',service:'existing'}]}, {durable_objects:{bindings:[{name:'BROKER'}]}},
  {queues:{producers:[{binding:'QUEUE',queue:'live'}]}}, {triggers:{crons:['* * * * *']}},
  {vars:{...config.vars,DC_STEPS_BACKGROUND_API_ENABLED:'true'}},
  {vars:{...config.vars,DC_SUPABASE_URL:'https://syntheticstepslababc.supabase.co'}},
  {vars:{...config.vars,DC_SESSION_KEY:'synthetic-not-a-real-secret'}},
 ]){
  assert.throws(()=>verifyStepsOfflineConfig({...config,...patch}),JSON.stringify(patch));
 }
 assert.throws(()=>verifyStepsOfflineConfig({...config,main:'index.js',assets:{directory:'../shared-client'},no_bundle:true},{built:true}));
});
test('CI picks only the Steps offline config on the dedicated branch and keeps deployable archives blocked',()=>{
 assert.match(workflow,/DC_STEPS_LAB_OFFLINE_BUILD: \$\{\{ env\.STEPS_ONLY == 'true' \}\}/);
 assert.match(workflow,/DC_ISOLATED_STAGING_BUILD: \$\{\{ env\.STEPS_ONLY != 'true' \}\}/);
 assert.match(workflow,/Verify Steps-only offline build and routed assets\n        if: env\.STEPS_ONLY == 'true'/);
 assert.match(workflow,/Verify isolated LAB deployment target\n        if: env\.STEPS_ONLY != 'true'/);
});
