import test from 'node:test';
import assert from 'node:assert/strict';
import {staticFiles,checkCommunityIsolation} from '../scripts/initial-bundle-budget.mjs';
test('initial bundle budget includes only unique transitive static JS; excludes lazily loaded workspaces',()=>{
 const manifest={'app/page.tsx':{file:'home.js',imports:['shared','framework'],dynamicImports:['workout']},shared:{file:'shared.js',imports:['framework']},framework:{file:'react.js',imports:['shared']},workout:{file:'heavy.js',imports:['shared']}};
 assert.deepEqual(staticFiles(manifest),['home.js','react.js','shared.js']);
 assert.throws(()=>staticFiles({'app/page.tsx':{file:'home.js',imports:['missing']}}),/Missing manifest entry/);
});

test('community downloads cannot block hydration or a direct learning link through a shared import',()=>{
 const manifest={
  'app/page.tsx':{file:'home.js',dynamicImports:['components/learning-area.tsx','community']},
  'components/learning-area.tsx':{file:'learn.js',imports:['button']},
  button:{file:'button.js',dynamicImports:['community']},
  community:{name:'community-workspace',file:'community.js'}
 };
 checkCommunityIsolation(manifest);
 for(const key of ['app/page.tsx','button']){
  assert.throws(()=>checkCommunityIsolation({...manifest,[key]:{...manifest[key],imports:['community']}}),/blocks on the community/);
 }
});
