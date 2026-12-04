import registration from './prepared/neural-detailed-registration.json' with {type:'json'};
/** Smooth, bounded coordinate registration between two independently sourced poses.
 * Bone centres are the fitting anchors, NOT nerve attachment or fascicle landmarks. */
export const neuralDetailedRegistration=registration;
export function registerNeuralPoint(x:number,y:number,z:number,out:Float64Array|number[]=[0,0,0]){
 const {shift,anchors,sigma}=registration;const denom=2*sigma*sigma;
 let dx=shift[0],dy=shift[1],dz=shift[2];
 for(const a of anchors){const ax=x-a.from[0],ay=y-a.from[1],az=z-a.from[2],k=Math.exp(-(ax*ax+ay*ay+az*az)/denom);dx+=k*a.weight[0];dy+=k*a.weight[1];dz+=k*a.weight[2];}
 out[0]=x+dx;out[1]=y+dy;out[2]=z+dz;return out;
}
