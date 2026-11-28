import test from 'node:test';import assert from 'node:assert/strict';
import {exercises} from '../lib/content.ts';import {exerciseAnatomyLinks,muscleExerciseLinks} from '../lib/anatomy-exercises.ts';import * as training from '../lib/anatomy-training.ts';import {anatomyModels} from '../lib/anatomy-models.ts';
const detailed=anatomyModels.find(m=>m.id==='detailed');
test('chest pressing includes chest primary, anterior shoulder and triceps assistance across explicit variants',()=>{for(const id of ['bench','barbell-bench','incline-db','machine-chest-press','incline-barbell-bench','movement-chest-press','incline-machine-chest-press','paused-bench']){const links=exerciseAnatomyLinks(id);assert.ok(links.some(l=>l.slug==='pectoralis-major'&&l.role==='primary'),id);assert.ok(links.some(l=>l.slug==='triceps-brachii'&&l.role==='secondary'),id);assert.ok(links.some(l=>l.slug==='deltoid'&&l.part==='anterior'&&l.role==='secondary'),id);}});
test('explicit regular catalog variants all have a mapping; unknown custom IDs never inherit by name',()=>{for(const e of exercises.filter(e=>e.kind==='רגיל'))assert.ok(exerciseAnatomyLinks(e.id).length,e.id);assert.deepEqual(exerciseAnatomyLinks('custom-chest-press'),[]);});
test('anterior role reaches only clavicular source deltoid meshes and incomplete regional geometry stays honest',()=>{const roles=training.exerciseStructureRoles(detailed,'bench');for(const s of detailed.structures.filter(s=>s.learningId==='deltoid'))assert.equal(roles.get(s.id),s.id.includes('-clavicular-part-')?'secondary':undefined,s.id);const shoulder=anatomyModels.find(m=>m.id==='shoulder');assert.equal(training.exerciseStructureRoles(shoulder,'bench').get('deltoid'),undefined);assert.ok(training.exerciseCoverage(shoulder,'bench').missing.some(l=>l.slug==='deltoid'&&l.part==='anterior'));});
test('all explicit new exercise links are reachable in inverse muscle navigation without duplicate exercise IDs',()=>{for(const id of ['machine-chest-press','cable-curl','front-squat'])for(const link of exerciseAnatomyLinks(id))assert.ok(muscleExerciseLinks(link.slug).some(l=>l.id===id&&l.role===link.role),id+link.slug);for(const slug of ['deltoid','pectoralis-major']){const links=muscleExerciseLinks(slug);assert.equal(new Set(links.map(l=>l.id)).size,links.length);}});
test('fly is not inferred to be an elbow-extension press; stretch roles stay separate and aliases resolve',()=>{assert.ok(!exerciseAnatomyLinks('cable-fly').some(l=>l.slug==='triceps-brachii'));assert.deepEqual(exerciseAnatomyLinks('bench-press'),exerciseAnatomyLinks('barbell-bench'));assert.ok(exerciseAnatomyLinks('stretch-doorway-chest').some(l=>l.role==='stretch'));});
test('selection retains category colour while overlay-off restores ordinary selection colour',()=>{assert.equal(training.exerciseMaterialRole('secondary',true).emissive,training.anatomyRoleColors.secondary);assert.equal(training.exerciseMaterialRole('primary',true).emissive,training.anatomyRoleColors.primary);assert.equal(training.exerciseMaterialRole(undefined,true).emissive,'#145d65');assert.equal(training.exerciseMaterialRole(undefined,false).emissive,'#000000');});
test('every new explicit relationship resolves a known muscle label and has a unique anatomical scope',async()=>{const {muscleFor}=await import('../lib/anatomy-catalog.ts');for(const e of exercises){const links=exerciseAnatomyLinks(e.id),keys=links.map(l=>l.slug+':'+(l.part??''));assert.equal(new Set(keys).size,keys.length,e.id);for(const link of links)assert.ok(muscleFor(link.slug),e.id+':'+link.slug);}});
test('explicit authored roles are not downgraded in common base movements',()=>{for(const slug of ['gluteus-maximus','biceps-femoris-long-head','semitendinosus','semimembranosus'])assert.ok(exerciseAnatomyLinks('deadlift').some(l=>l.slug===slug&&l.role==='primary'));assert.ok(exerciseAnatomyLinks('chinup').some(l=>l.slug==='biceps-brachii'&&l.role==='primary'));assert.ok(exerciseAnatomyLinks('straight-arm-pulldown').some(l=>l.slug==='triceps-brachii'&&l.role==='secondary'));assert.ok(exerciseAnatomyLinks('ab-wheel').some(l=>l.slug==='latissimus-dorsi'&&l.role==='secondary'));for(const id of ['lateral-raise','chest-fly','db-fly'])assert.ok(exerciseAnatomyLinks(id).some(l=>l.slug==='deltoid'&&l.part===(id==='lateral-raise'?'lateral':'anterior')));});
test('exercise focus uses only visible role geometry including bone isolation',()=>{const roles=training.exerciseStructureRoles(detailed,'bench'),layers=new Set(['bone','muscle']),bone=detailed.structures.find(s=>s.layer==='bone');assert.deepEqual(training.exerciseVisibleRoleIds(detailed,roles,layers,bone.id,new Set()),[]);const muscle=[...roles.keys()][0];assert.deepEqual(training.exerciseVisibleRoleIds(detailed,roles,layers,muscle,new Set()),[muscle]);assert.equal(training.exerciseVisibleRoleIds(detailed,roles,new Set(['bone']),null,new Set()).length,0);});
test('a role-coloured regional muscle never receives the cyan selected base colour',()=>{assert.equal(training.exerciseMaterialRole('primary',true).selectedBase,false);assert.equal(training.exerciseMaterialRole('secondary',true).selectedBase,false);assert.equal(training.exerciseMaterialRole(undefined,true).selectedBase,true);});

test('every inverse role agrees with the effective exercise profile', async () => {
 const {muscles} = await import('../lib/anatomy-catalog.ts');
 for (const muscle of muscles) {
  for (const link of muscleExerciseLinks(muscle.slug)) {
   assert.ok(exerciseAnatomyLinks(link.id).some(item => item.slug === muscle.slug && item.role === link.role), link.id + '/' + muscle.slug);
  }
 }
});

test('all 185 catalog exercises have explicit educational roles or an honest mobility note',async()=>{
 const {exerciseMappingNote}=await import('../lib/anatomy-exercises.ts');
 assert.equal(exercises.length,185);
 const unmapped=exercises.filter(e=>!exerciseAnatomyLinks(e.id).length);
 assert.deepEqual(unmapped.map(e=>e.id),['thoracic-extension-bench']);
 assert.match(exerciseMappingNote(unmapped[0].id,'en'),/no isolated target/);
 assert.match(exerciseMappingNote(unmapped[0].id,'he'),/לא הוגדר/);
 assert.equal(exerciseMappingNote('custom-movement','en'),undefined);
 for(const e of exercises)for(const link of exerciseAnatomyLinks(e.id))assert.ok(muscleExerciseLinks(link.slug).some(x=>x.id===e.id&&x.role===link.role),e.id+'/'+link.slug);
});

test('upper trapezius stretch colors only descending source subdivisions and thumb flexor has exact geometry',()=>{
 const upper=training.exerciseStructureRoles(detailed,'stretch-upper-trapezius-standing');
 assert.deepEqual([...upper.keys()].sort(),['detail-descending-part-of-left-trapezius','detail-descending-part-of-right-trapezius']);
 assert.ok([...upper.values()].every(role=>role==='stretch'));
 assert.equal(training.exerciseCoverage(detailed,'grip-isometric').missing.length,0);
 assert.equal(detailed.structures.filter(s=>s.learningId==='flexor-pollicis-brevis').length,2);
});
