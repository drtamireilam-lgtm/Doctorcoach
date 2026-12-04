import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {pickNearbyNerve} from '../lib/nerve-picking.ts';
test('thin peripheral meshes can be tapped near their real projected position without inventing a global hit',()=>{
 const camera=new THREE.PerspectiveCamera(45,1,.01,100);camera.position.z=5;camera.updateMatrixWorld(true);
 const rect={left:0,top:0,width:400,height:400};
 const geometry=new THREE.SphereGeometry(.006,16,16),material=new THREE.MeshBasicMaterial(),mesh=new THREE.Mesh(geometry,material);mesh.updateMatrixWorld(true);
 const getHit=ray=>ray.intersectObject(mesh,false)[0]??null;
 assert.ok(pickNearbyNerve(camera,rect,200,200,'touch',getHit));
 assert.equal(pickNearbyNerve(camera,rect,204,200,'touch',getHit,false),null);
 assert.ok(pickNearbyNerve(camera,rect,204,200,'touch',getHit));
 assert.equal(pickNearbyNerve(camera,rect,220,200,'touch',getHit),null);
 geometry.dispose();material.dispose();
});
