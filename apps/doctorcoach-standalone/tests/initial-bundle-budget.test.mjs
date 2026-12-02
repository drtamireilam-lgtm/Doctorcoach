import test from 'node:test';
import assert from 'node:assert/strict';
import {staticFiles} from '../scripts/initial-bundle-budget.mjs';
test('initial bundle budget includes only unique transitive static JS; excludes lazily loaded workspaces',()=>{
 const manifest={'app/page.tsx':{file:'home.js',imports:['shared','framework'],dynamicImports:['workout']},shared:{file:'shared.js',imports:['framework']},framework:{file:'react.js',imports:['shared']},workout:{file:'heavy.js',imports:['shared']}};
 assert.deepEqual(staticFiles(manifest),['home.js','react.js','shared.js']);
 assert.throws(()=>staticFiles({'app/page.tsx':{file:'home.js',imports:['missing']}}),/Missing manifest entry/);
});
