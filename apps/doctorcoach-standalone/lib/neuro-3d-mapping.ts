/** Canonical anatomical links are independent of the geometry inventory. Never infer a
 * motor innervation from mesh proximity or claim that a model contains every branch. */
import {neuralRegions,type NeuralRegion} from './neural-atlas.ts';
import {nerveMuscles} from './neural-atlas-graph.ts';
export const modelNerves=[['brachial','median','Median nerve'],['brachial','ulnar','Ulnar nerve'],['brachial','radial','Radial nerve'],['brachial','axillary','Axillary nerve'],['brachial','musculocutaneous','Musculocutaneous nerve'],['brachial','suprascapular','Suprascapular nerve'],['brachial','long-thoracic','Long thoracic nerve'],['lumbar','femoral','Femoral nerve'],['lumbar','obturator','Obturator nerve'],['lumbar','saphenous','Saphenous nerve'],['lumbar','lateral-femoral-cutaneous','Lateral femoral cutaneous nerve'],['sacral','sciatic','Sciatic nerve'],['sacral','tibial','Tibial nerve'],['sacral','common-fibular','Common fibular nerve'],['sacral','superficial-fibular','Superficial fibular nerve'],['sacral','deep-fibular','Deep fibular nerve'],['sacral','sural','Sural nerve'],['thoracic','intercostal-1','Intercostal nerves']] as const;
const sourceMuscles:Record<string,string> = {
 'Long head of biceps brachii':'biceps-brachii','Short head of biceps brachii':'biceps-brachii',
 'Long head of triceps brachii':'triceps-brachii','Lateral head of triceps brachii':'triceps-brachii','Medial head of triceps brachii':'triceps-brachii',
 'Acromial part of deltoid muscle':'deltoid','Clavicular part of deltoid muscle':'deltoid','Scapular spinal part of deltoid muscle':'deltoid',
 'Teres minor muscle':'teres-minor','Coracobrachialis muscle':'coracobrachialis','Brachialis muscle':'brachialis',
 'Supraspinatus muscle':'supraspinatus','Infraspinatus muscle':'infraspinatus','Serratus anterior muscle':'serratus-anterior','Brachioradialis muscle':'brachioradialis',
 'Superficial head of pronator teres':'pronator-teres','Deep head of pronator teres':'pronator-teres','Flexor carpi radialis':'flexor-carpi-radialis',
 'Humeral head of flexor carpi ulnaris':'flexor-carpi-ulnaris','Ulnar head of flexor carpi ulnaris':'flexor-carpi-ulnaris',
 'Extensor carpi radialis longus':'extensor-carpi-radialis-longus','Extensor carpi radialis brevis':'extensor-carpi-radialis-brevis','Extensor digitorum':'extensor-digitorum',
 'Humeral head of extensor carpi ulnaris':'extensor-carpi-ulnaris','Ulnar head of extensor carpi ulnaris':'extensor-carpi-ulnaris',
 'Gluteus maximus muscle':'gluteus-maximus','Rectus femoris muscle':'rectus-femoris','Sartorius muscle':'sartorius','Iliacus muscle':'iliacus','Pectineus muscle':'pectineus',
 'Vastus medialis muscle':'vastus-medialis','Vastus lateralis muscle':'vastus-lateralis','Vastus intermedius muscle':'vastus-intermedius',
 'Long head of biceps femoris':'biceps-femoris-long-head','Short head of biceps femoris':'biceps-femoris-short-head','Semitendinosus muscle':'semitendinosus','Semimembranosus muscle':'semimembranosus',
 'Adductor longus':'adductor-longus','Adductor brevis':'adductor-brevis','Adductor magnus':'adductor-magnus','Gracilis muscle':'gracilis',
 'Tibialis anterior muscle':'tibialis-anterior','Medial head of gastrocnemius':'gastrocnemius','Lateral head of gastrocnemius':'gastrocnemius','Soleus muscle':'soleus',
 'Fibularis longus muscle':'fibularis-longus','Fibularis brevis muscle':'fibularis-brevis','Extensor digitorum longus':'extensor-digitorum-longus','Flexor digitorum longus':'flexor-digitorum-longus'
};
export const meshBase=(name:string)=>name.replace(/\.[rl]$/,'');
export const modelMuscleSlug=(name:string)=>sourceMuscles[meshBase(name)];
export function modelNerveInfo(name:string){
 const model=modelNerves.find(x=>x[2]===name);if(!model)return null;
 const region=neuralRegions.find(x=>x.id===model[0])!,nerve=region.nerves.find(x=>x.id===model[1])!;
 const nerves=model[0]==='thoracic'?region.nerves.filter(n=>n.id.startsWith('intercostal-')):[nerve];
 const supply=nerves.flatMap(n=>nerveMuscles(region,n));
 return {model,region,nerve,supply};
}
export function modelNerveName(region:NeuralRegion,id:string){
 const r=neuralRegions.find(x=>x.id===region);let n=r?.nerves.find(x=>x.id===id);
 while(n){const model=modelNerves.find(x=>x[0]===region&&(x[1]===n!.id||region==='thoracic'&&n!.id.startsWith('intercostal-')));if(model)return model[2];n=r?.nerves.find(x=>x.id===n!.parent);}
 return '';
}
export function neuralModelHref(region?:NeuralRegion,id?:string,side:'both'|'left'|'right'='both',muscle?:string){
 const q=new URLSearchParams({neural:'1',module:'3d',side});
 if(region&&id){const model=modelNerveName(region,id);if(model){q.set('modelNerve',model);if(muscle&&hasModelMuscle(muscle)&&modelNerveInfo(model)?.supply.some(p=>p.supply.slug===muscle))q.set('modelMuscle',muscle);}}
 return '#learn?'+q.toString();
}
export function initialModelSelection(hash:string){
 const q=new URLSearchParams(hash.split('?')[1]??''),name=q.get('modelNerve')??'',side=q.get('side');
 const selected=modelNerves.some(x=>x[2]===name)?name:'',muscle=q.get('modelMuscle')??'';
 return {selected,selectedMuscle:muscle&&hasModelMuscle(muscle)&&modelNerveInfo(selected)?.supply.some(p=>p.supply.slug===muscle)?muscle:'',side:side==='left'||side==='right'?side:'both'} as {selected:string;selectedMuscle:string;side:'both'|'left'|'right'};
}
/** Distinguish complete canonical links from partial/variant supply. The latter
 * is marked separately on the full source mesh; it is not a localized subregion. */
export function modelMuscleSupply(name:string,selected:string):'full'|'partial'|null{
 const info=modelNerveInfo(selected),slug=modelMuscleSlug(name);
 if(!info||!slug)return null;
 const paths=info.supply.filter(p=>p.supply.slug===slug);
 if(!paths.length)return null;
 return paths.some(p=>!p.supply.note)?'full':'partial';
}
export const hasModelMuscle=(slug:string)=>Object.values(sourceMuscles).includes(slug);

export function linkedNeuralMuscles(nerve:string){const paths=modelNerveInfo(nerve)?.supply??[];const map=new Map<string,'full'|'partial'>();for(const {supply} of paths){if(!supply.note||!map.has(supply.slug))map.set(supply.slug,supply.note?'partial':'full');}return map;}
/** Resolve directly documented innervation first; an ancestor mesh is a visual
 * context only when the supplying branch has no independent source geometry. */
export function muscleNerveChoices(slug:string){
 const rows=neuralRegions.flatMap(region=>region.nerves.flatMap(nerve=>nerve.muscles.filter(s=>s.slug===slug).map(supply=>({region,nerve,supply}))));
 return rows.map(({region,nerve,supply})=>({id:region.id+':'+nerve.id,label:nerve.name,roots:nerve.roots,modelName:modelNerveName(region.id,nerve.id),exact:modelNerves.some(x=>x[0]===region.id&&x[1]===nerve.id),note:supply.note}));
}
