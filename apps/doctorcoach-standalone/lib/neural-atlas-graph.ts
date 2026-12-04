import {descendants,type AtlasRegion,type Nerve} from './neural-atlas.ts';
export type GraphNode={id:string;label:string;column:number;row:number;kind:'root'|'relay'|'branch';nerve?:string};
export type GraphEdge={from:string;to:string};
const rootId=(r:string)=>'root-'+r;
const primary=(region:AtlasRegion)=>region.nerves.filter(n=>!n.parent&&!n.outside);
export const branchAnchor=(region:AtlasRegion,n:Nerve):Nerve=>{let x=n;const seen=new Set<string>();while(x.parent&&!seen.has(x.id)){seen.add(x.id);const p=region.nerves.find(y=>y.id===x.parent);if(!p)break;x=p;}return x;};
export function neuralGraph(region:AtlasRegion){
 const nodes:GraphNode[]=region.roots.map((r,i)=>({id:rootId(r),label:r,column:0,row:i,kind:'root'})),edges:GraphEdge[]=[];
 const add=(from:string,to:string)=>edges.push({from,to});
 const branches=primary(region);
 if(region.id==='brachial'){
  const relays=[['upper','Upper trunk',1,0],['middle','Middle trunk',1,1],['lower','Lower trunk',1,2],['ua','Upper anterior',2,0],['up','Upper posterior',2,1],['ma','Middle anterior',2,2],['mp','Middle posterior',2,3],['la','Lower anterior',2,4],['lp','Lower posterior',2,5],['lateral','Lateral cord',3,0],['posterior','Posterior cord',3,1],['medial','Medial cord',3,2]] as const;
  for(const [id,label,column,row] of relays)nodes.push({id,label,column,row,kind:'relay'});
  for(const [r,trunk] of [['C5','upper'],['C6','upper'],['C7','middle'],['C8','lower'],['T1','lower']])add(rootId(r),trunk);
  for(const [trunk,a,p] of [['upper','ua','up'],['middle','ma','mp'],['lower','la','lp']]){add(trunk,a);add(trunk,p);}
  for(const [div,cord] of [['ua','lateral'],['ma','lateral'],['up','posterior'],['mp','posterior'],['lp','posterior'],['la','medial']])add(div,cord);
  const origins:Record<string,string[]>={
   'dorsal-scapular':[rootId('C5')],'long-thoracic':['C5','C6','C7'].map(rootId),'suprascapular':['upper'],'subclavian':['upper'],
   'lateral-pectoral':['lateral'],'medial-pectoral':['medial'],'upper-subscapular':['posterior'],'lower-subscapular':['posterior'],'thoracodorsal':['posterior'],'medial-cutaneous-arm':['medial'],'medial-cutaneous-forearm':['medial'],'musculocutaneous':['lateral'],'axillary':['posterior'],'radial':['posterior'],'median':['lateral','medial'],'ulnar':['medial']
  };
  branches.forEach((n,row)=>{nodes.push({id:n.id,label:n.name.en,column:4,row,kind:'branch',nerve:n.id});for(const from of origins[n.id]??[])add(from,n.id);});
 }else{
  branches.forEach((n,row)=>{nodes.push({id:n.id,label:n.name.en,column:1,row,kind:'branch',nerve:n.id});for(const level of n.roots)if(region.roots.includes(level))add(rootId(level),n.id);});
 }
 return {nodes,edges,columns:region.id==='brachial'?5:2};
}
// Trace only actual graph connections from usual contributing root levels to the selected
// top-level nerve. The graph represents gross connectivity, not individual fascicles.
export function traceNeuralGraph(region:AtlasRegion,nerveId:string,root:string){
 const g=neuralGraph(region),selected=region.nerves.find(n=>n.id===nerveId);
 if(!selected&&!root)return new Set(g.edges.map(e=>e.from+'>'+e.to));
 const targets=(selected?[selected]:region.nerves.filter(n=>n.roots.includes(root))).filter(n=>!n.outside);
 const edges=new Set<string>();
 function path(from:string,target:string,seen:Set<string>):boolean{
  if(from===target)return true;if(seen.has(from))return false;
  const next=new Set(seen).add(from);let found=false;for(const e of g.edges.filter(e=>e.from===from))if(path(e.to,target,next)){edges.add(e.from+'>'+e.to);found=true;}return found;
 }
 for(const n of targets){const top=branchAnchor(region,n);for(const r of n.roots.filter(r=>!root||root===r))path(rootId(r),top.id,new Set());}
 return edges;
}
export function nerveMuscles(region:AtlasRegion,n:Nerve){return [n,...descendants(region,n.id)].flatMap(nerve=>nerve.muscles.map(supply=>({nerve,supply})));}
