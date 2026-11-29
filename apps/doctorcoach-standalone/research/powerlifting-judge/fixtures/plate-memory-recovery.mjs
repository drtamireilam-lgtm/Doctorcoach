// Generated plate with gradual nonrigid texture variation and an occlusion.
// The prefix includes a short stationary interval so a decoded seed is available.
import {AFFINE_FIXTURE,affineFrame} from './affine-recovery.mjs';
export const PLATE_MEMORY_FIXTURE=AFFINE_FIXTURE;
export function plateMemoryScenario(){const rows=[];for(let i=0;i<42;i++){const j=Math.max(0,i-4),visible=j<12||j>=21,variant=1+(j<12?j*.5:11*.5+1.5),x=84,y=110+j*2;rows.push({t:i/30,x,y,visible,rgba:affineFrame({x,y,visible,variant})});}return rows;}
