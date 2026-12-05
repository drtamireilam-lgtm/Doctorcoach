import test from 'node:test';
import assert from 'node:assert/strict';
import * as patterns from '../lib/pain-pattern-learning.ts';
import areas from '../lib/prepared/detailed-areas.json' with {type:'json'};
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
test('pain examples are manually selected, bilingual, sourced and represent all four conceptual pain types',()=>{
 assert.equal(patterns.patternExamples.length,8);
 assert.equal(new Set(patterns.patternExamples.map(x=>x.id)).size,8);
 assert.deepEqual(new Set(patterns.patternExamples.map(x=>x.kind)),new Set(patterns.painPatternTypes.map(x=>x[0])));
 for(const x of patterns.patternExamples){assert.ok(x.description.he&&x.description.en);assert.match(x.sourceUrl,/^https:\/\//);assert.ok(x.felt.length);if(x.root)assert.ok(patterns.rootLandmarks.some(r=>r[0]===x.root));if(x.nerve)assert.ok(patterns.peripheralLearning(x.nerve));}
});
test('only broad recognized body areas may suggest an educational region; no condition is inferred',()=>{
 for(const a of areas){const g=patterns.broadLearningGroup(a.id);if(g)assert.ok(patterns.groups.some(x=>x[0]===g));}
 assert.equal(patterns.broadLearningGroup('head'),undefined);assert.equal(patterns.broadLearningGroup('chest'),undefined);assert.equal(patterns.broadLearningGroup('unrecognized'),undefined);
 assert.equal(patterns.broadLearningGroup('forearm'),'upper');
});
test('all nine existing peripheral sensory territories have reference descriptions, not clinical boundaries',()=>{
 assert.equal(patterns.peripheralOptions.length,9);for(const n of patterns.peripheralOptions){assert.ok(n.description.he&&n.description.en&&n.roots.length);assert.ok(n.pathway);}
 assert.equal(patterns.peripheralLearning('unknown'),undefined);
 assert.equal(patterns.peripheralLearning('tibial').points.length,0);
 assert.equal(patterns.diagramX(140,'front','right'),60);assert.equal(patterns.diagramX(140,'front','left'),140);
 assert.equal(patterns.diagramX(140,'back','right'),140);assert.equal(patterns.diagramX(140,'back','left'),60);
});
test('area hint is opt-in, changes only broad example filter and never selects a diagnosis',()=>{
 const states=[];let cursor=0;const exports={};
 const source=readFileSync(new URL('../components/pain-pattern-learning.tsx',import.meta.url),'utf8');
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:k=>k==='react/jsx-runtime'?jsx:k==='../lib/pain-pattern-learning'?patterns:k==='react'?{useState(initial){const i=cursor++;if(!(i in states))states[i]=initial;return [states[i],v=>states[i]=v];}}:{}});
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 const render=()=>{cursor=0;return nodes(exports.PainPatternLearning({language:'en',locationArea:'back'}));};
 let tree=render();assert.equal(tree.find(n=>n.props?.['data-pattern-region']!==undefined).props.value,'all');
 assert.equal(tree.find(n=>n.props?.['data-pattern-example']!==undefined).props.value,'');
 tree.find(n=>n.props?.['data-pattern-area-hint']!==undefined).props.onClick();
 tree=render();assert.equal(tree.find(n=>n.props?.['data-pattern-region']!==undefined).props.value,'spine');
 assert.equal(tree.find(n=>n.props?.['data-pattern-example']!==undefined).props.value,'');
});
