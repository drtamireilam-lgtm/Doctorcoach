// Offline artifact check only. Never invokes Wrangler deploy or a remote API.
// The intentionally unusable values below are NOT the provisioned LAB IDs.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';

const offlineName='doctorcoach-steps-lab-offline';
const zeroId='00000000-0000-4000-8000-000000000000';
const expectedVars={
 DC_DEPLOYMENT_ENV:'isolated-staging',DC_STEPS_LAB_ONLY:'true',
 DC_AUTH_ORIGIN:'https://doctorcoach-steps-lab.dr-tamireilam.workers.dev',
 DC_LEGACY_ISSUER:'doctorcoach:steps-lab',DC_NEW_ACCOUNTS_ENABLED:'false',DC_LEGACY_BRIDGE_ENABLED:'false',
 DC_STEPS_BACKGROUND_API_ENABLED:'false',DC_STEPS_LAB_ROUTER_ENABLED:'false',
 DC_STEPS_OPERATOR_SERVICE_ENABLED:'false',DC_STEPS_REVIEW_INGRESS_ENABLED:'false',DC_STEPS_REVIEW_UI_ENABLED:'false',
 DOCTORCOACH_BILLING_MODE:'manual'
};
export function verifyStepsOfflineConfig(c,{built=false}={}){
 assert.equal(c.name,'doctorcoach-steps-lab-app-offline');
 assert.equal(c.compatibility_date,'2026-10-14');
 assert.deepEqual(c.compatibility_flags,['nodejs_compat']);
 assert.equal(c.workers_dev,false);
 assert.equal(c.preview_urls,false);
 assert.ok(!c.keep_vars&&!c.route&&!c.routes?.length&&!c.account_id&&!Object.keys(c.env??{}).length&&!c.definedEnvironments?.length);
 assert.deepEqual(c.vars,expectedVars,'Offline build must contain no identity, key, or enabled gates');
 assert.deepEqual(c.d1_databases,[{binding:'DB',database_name:offlineName,database_id:zeroId}]);
 assert.deepEqual(c.r2_buckets,[{binding:'BUCKET',bucket_name:offlineName}]);
 for(const key of ['services','kv_namespaces','hyperdrive','send_email','analytics_engine_datasets','vectorize','ai_search_namespaces','ai_search','workflows','secrets_store_secrets','artifacts','ratelimits','worker_loaders','dispatch_namespaces','mtls_certificates','pipelines','vpc_services','vpc_networks','tail_consumers','unsafe_hello_world','flagship']){
  assert.ok(!c[key]?.length,'Unexpected binding: '+key);
 }
 assert.ok(!c.durable_objects?.bindings?.length&&!c.queues?.producers?.length&&!c.queues?.consumers?.length);
 assert.ok(!c.triggers?.crons?.length&&!c.unsafe?.bindings?.length&&!c.ai&&!c.browser&&!c.images&&!c.logfwdr?.bindings?.length);
 if(built){
  assert.equal(c.main,'index.js');
  assert.equal(c.no_bundle,true);
  assert.deepEqual(c.assets,{directory:'../client'});
 }else{
  assert.equal(c.main,'./worker.ts');
  assert.equal(c.assets,undefined);
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const file=resolve(process.argv[2]??'dist/server/wrangler.json'),server=dirname(file),client=resolve(server,'../client');
 verifyStepsOfflineConfig(JSON.parse(readFileSync(file,'utf8')),{built:true});
 for(const path of [resolve(server,'index.js'),resolve(client,'manifest.webmanifest'),resolve(client,'sw.js'),resolve(client,'icons/icon-192-drc-v1.png')])assert.ok(existsSync(path),'Missing built file: '+path);
 assert.ok(!existsSync(resolve(client,'lab-motion')),'Steps offline must not package the Judge research application');
 console.log('PASS: dedicated Steps offline bundle configuration and static files; no live storage, identity, or route.');
}
