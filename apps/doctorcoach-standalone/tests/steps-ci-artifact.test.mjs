// The shared isolated-staging artifact is not a deployment target for steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const workflow=readFileSync(new URL('../../../.github/workflows/ci.yml',import.meta.url),'utf8');
const step=name=>{
 const prefix='      - name: '+name+'\n';
 const start=workflow.indexOf(prefix);
 assert.ok(start>=0,'Missing workflow step: '+name);
 const end=workflow.indexOf('\n      - name:',start+prefix.length);
 return workflow.slice(start,end<0?undefined:end);
};
test('steps-only branch never emits the generic shared LAB candidate',()=>{
 assert.match(workflow,/^      STEPS_ONLY: \$\{\{ github\.ref_name == 'lab\/automatic-steps-background' \|\| github\.head_ref == 'lab\/automatic-steps-background' \}\}$/m);
 for(const name of ['Package verified isolated LAB candidate','Save verified LAB candidate without deployment']){
  assert.match(step(name),/^        if: env\.STEPS_ONLY != 'true' && \(.+\)$/m);
 }
});
test('steps branch preserves local rehearsal and uploads only enumerated evidence files',()=>{
 const collect=step('Collect automatic steps offline evidence (no deployment candidate)');
 assert.match(collect,/^        if: env\.STEPS_ONLY == 'true'$/m);
 assert.match(collect,/sha256sum drizzle\/010\*_steps_\*\.sql/);
 assert.match(collect,/sha256sum drizzle\/010\*_steps_\*\.sql standalone\/steps-review-rate\/0001_rate_only\.sql/);
 assert.match(collect,/cardio-migration-preflight\.mjs rehearse/);
 assert.match(collect,/No deployable archive included/);
 assert.doesNotMatch(collect,/\btar\s|wrangler\s+deploy|\bcp\s+dist/);
 const upload=step('Save automatic steps offline evidence only');
 assert.match(upload,/^        if: env\.STEPS_ONLY == 'true'$/m);
 assert.match(upload,/^          name: automatic-steps-offline-evidence-/m);
 const files=upload.split('\n').filter(line=>line.startsWith('            apps/')).map(line=>line.trim());
 assert.deepEqual(files,['tested-commit.txt','steps-migration-source-sha256.txt','cardio-local-rehearsal.json','README.txt','SHA256SUMS'].map(f=>'apps/doctorcoach-standalone/.sites-runtime/steps-ci-evidence/'+f));
});
