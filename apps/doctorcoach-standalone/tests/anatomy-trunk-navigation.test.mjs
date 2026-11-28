import test from 'node:test';
import assert from 'node:assert/strict';
import {detailedMuscleSelection,anatomyModels} from '../lib/anatomy-models.ts';
const ids=['rectus-abdominis','external-oblique','internal-oblique','transversus-abdominis','quadratus-lumborum'];
test('trunk atlas selects each exact bilateral source structure, without guessing a side or subgroup',()=>{
 const model=anatomyModels.find(m=>m.id==='detailed');
 for(const id of ids){for(const side of ['left','right']){
  const mesh=detailedMuscleSelection(id,side);
  assert.equal(mesh,'detail-'+side+'-'+id);
  const source=model.structures.find(s=>s.id===mesh);
  assert.equal(source.learningId,id);assert.equal(source.side,side);
 }assert.equal(detailedMuscleSelection(id,'both'),undefined);}
 assert.equal(detailedMuscleSelection('trapezius','left'),undefined);
 assert.equal(detailedMuscleSelection('unknown','right'),undefined);
});
