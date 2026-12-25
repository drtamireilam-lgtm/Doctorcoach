'use client';
import {AnatomyQualityControl} from './anatomy-quality-control';
import type {AnatomyRenderQuality} from '../lib/anatomy-render-budget';
import {anatomyLoadFailure,anatomyLoadFailureMessage} from '../lib/anatomy-load-status';
import {readAnatomyView,writeAnatomyView} from '../lib/anatomy-view-storage';
import type {ExerciseMuscleLink} from '../lib/anatomy-exercise-profiles';
import type {AnatomyExerciseRole} from '../lib/anatomy-exercises';
import {ExerciseMuscleSummary} from './exercise-muscle-summary';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import type {createAnatomyCanvas,AnatomyCamera} from '../lib/anatomy-canvas';
import {modelForRegion,detailModelForStructure,readCameraState,type AnatomyModel,type AtlasLayer,type CameraState} from '../lib/anatomy-models';
import {learningCard,anatomyLabels} from '../lib/anatomy-learning';
import {positionAnnotation} from '../lib/anatomy-annotations';
import {AnatomyLearningPreview} from './anatomy-learning-preview';
import {matchesAnatomyLearningStructure} from '../lib/anatomy-inline-learning';
import {NeuralMuscleLinks} from './neural-atlas';
import {MuscleExercises} from './anatomy-exercises';
import './anatomy-4.css';
import {sportTendons,tendonTarget,type TendonSide} from '../lib/sport-tendons';
import {contextCardPlacement} from '../lib/neuro-context-card';
import './sport-tendons.css';
import {DetailedNeuralControls,DetailedNeuralCard,type NerveTab} from './anatomy-neural-controls';
import {linkedNeuralMuscles,muscleNerveChoices} from '../lib/neuro-3d-mapping';
import type {NeuralLayerOptions} from '../lib/anatomy-neural-layer';
import type {NeuroAnchor} from '../lib/neuro-context-card';
import {anatomyNavigationAreas,navigationHidden} from '../lib/anatomy-navigation';
import {structureRolesForLinks,exerciseStructureRoles,exerciseCoverage,anatomyRoleColors,exerciseMuscleName,exerciseDisplayName,exerciseVisibleRoleIds} from '../lib/anatomy-training';
import {anatomyHiddenStructures,type MuscleDepth} from '../lib/anatomy-depth';

/** One owned scene at a time. Only validated bundled assets; no remote URLs or uploads. */
export function AnatomyModelViewer({model,language,onExercise,onMuscle,onRegion,initialSelection,exerciseId,muscleLinks,overlayTitle,onSelectStructure,persistView=true,autoOpen=false}:{model:AnatomyModel;language:'he'|'en';onExercise:(id:string,opener?:HTMLElement)=>void;onMuscle:(slug:string,opener?:HTMLElement)=>void;onRegion?:(id:string)=>void;initialSelection?:string;exerciseId?:string;muscleLinks?:readonly ExerciseMuscleLink[];overlayTitle?:string;onSelectStructure?:(id:string|null)=>void;persistView?:boolean;autoOpen?:boolean}){
 const he=language==='he',t=anatomyLabels[language],key='dc-'+model.id+'-view';
 const layers=[...new Set(model.structures.map(s=>s.layer))];
 const host=useRef<HTMLDivElement|null>(null),controller=useRef<Awaited<ReturnType<typeof createAnatomyCanvas>>|null>(null),camera=useRef<CameraState|null>(null);
 const [hydrated,setHydrated]=useState(false),[started,start]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState<'renderer'|'model'|null>(null),[attempt,retry]=useState(0);
 const [quality,setQuality]=useState<AnatomyRenderQuality>('auto');
 useEffect(()=>{if(loaded)controller.current?.setRenderQuality(quality);},[loaded,quality]);
 const [selection,setSelection]=useState<string|null>(null),[visible,setVisible]=useState<Set<AtlasLayer>>(new Set(layers)),[isolated,isolate]=useState(false);
 const onSelection=useRef(onSelectStructure);onSelection.current=onSelectStructure;
 function select(id:string|null){if(revealRef.current&&revealRef.current!==id){setRevealedMuscle(null);setNeural(previous=>({...previous,enabled:false,selected:'',selectedMuscle:'',context:'none',isolate:false}));setNeuralCard(false);}setSelection(id);onSelection.current?.(id);}
 const [hidden,setHidden]=useState<Set<string>>(new Set()),[query,setQuery]=useState('');
 const [depths,setDepths]=useState<Set<MuscleDepth>>(new Set(['superficial','deep'])),[bodySide,setBodySide]=useState<'both'|'left'|'right'>('both'),[hideHistory,setHideHistory]=useState<string[]>([]);
 const [navigationArea,setNavigationArea]=useState('all');
 const [overlay,setOverlay]=useState(true);const roles=muscleLinks?structureRolesForLinks(model,muscleLinks):exerciseId?exerciseStructureRoles(model,exerciseId):new Map<string,AnatomyExerciseRole>();const missingRoles=exerciseId?exerciseCoverage(model,exerciseId).missing:[];
 const effectiveHidden=anatomyHiddenStructures(model.structures,hidden,depths,bodySide);
 const visibleRoles=exerciseVisibleRoleIds(model,roles,visible,isolated?selection:null,effectiveHidden);
 const listedHidden=navigationHidden(model.structures,effectiveHidden,navigationArea);
 const [tendonMode,setTendonMode]=useState(false),[tendonId,setTendonId]=useState<string|null>(null),[tendonSide,setTendonSide]=useState<'both'|TendonSide>('both'),[tendonMuscles,setTendonMuscles]=useState(true),[tendonCard,setTendonCard]=useState(false),[tendonTab,setTendonTab]=useState<'anatomy'|'load'|'injury'>('anatomy');
 const canTendons=model.id==='detailed'&&!exerciseId&&!muscleLinks;
 const selectedTendon=canTendons&&tendonId?tendonTarget(tendonId):undefined;
 const [layerView,setLayerView]=useState<'model'|'muscles'|'bones'|'tendons'|'nerves'>('model');
 const [revealedMuscle,setRevealedMuscle]=useState<string|null>(null),revealRef=useRef<string|null>(null);revealRef.current=revealedMuscle;
 const [neural,setNeural]=useState<NeuralLayerOptions>({enabled:false,selected:'',side:'both',origins:true,nerves:true,isolate:false,xray:true,context:'none',selectedMuscle:''});
 const [neuralStatus,setNeuralStatus]=useState<'idle'|'loading'|'ready'|'error'>('idle'),[neuralRetry,setNeuralRetry]=useState(0),[neuralCard,setNeuralCard]=useState(false),[neuralTab,setNeuralTab]=useState<NerveTab>('origin'),[neuralAnchor,setNeuralAnchor]=useState<NeuroAnchor>({x:.5,y:.5,width:0,height:0,visible:false});
 const updateNeural=(patch:Partial<NeuralLayerOptions>)=>setNeural(previous=>({...previous,...patch}));
 const chooseNerve=(name:string,side?:'left'|'right')=>{setNeural(previous=>({...previous,selected:name,selectedMuscle:revealRef.current&&name?previous.selectedMuscle:'',nerves:true,...(side?{side}:{}),...(!name?{side:'both',origins:true,isolate:false,context:previous.context==='related'?'none':previous.context}:{})}));setNeuralCard(!!name);setNeuralTab('origin');if(name)setTendonCard(false);};
 function showLayer(view:'model'|'muscles'|'bones'|'tendons'|'nerves'){
  setLayerView(view);setRevealedMuscle(null);setNeuralCard(false);setTendonCard(false);setTendonId(null);setAnchor(null);select(null);setHover(null);isolate(false);setTendonMode(view==='tendons');
  setNeural({enabled:view==='nerves',selected:'',side:'both',origins:true,nerves:true,isolate:false,xray:true,context:'none',selectedMuscle:''});
  if(view==='model'||view==='muscles'||view==='bones'){setDepths(new Set(['superficial','deep']));setVisible(new Set(view==='muscles'?['muscle']:view==='bones'?['bone']:layers));}
  start(true);
 }
 function revealNerve(structure:AnatomyModel['structures'][number],name:string){
  const slug=structure.learningId??structure.id;
  if(!name||!muscleNerveChoices(slug).some(c=>c.modelName===name))return;
  const side=structure.side==='left'||structure.side==='right'?structure.side:'both';
  setRevealedMuscle(structure.id);setTendonMode(false);setNeuralCard(false);setTendonCard(false);setNeural({enabled:true,selected:name,selectedMuscle:slug,side,origins:false,nerves:true,isolate:true,xray:true,context:'related'});start(true);
 }
 function hideRevealedNerve(){setRevealedMuscle(null);setNeural(previous=>({...previous,enabled:false,selected:'',selectedMuscle:'',isolate:false,context:'none'}));setNeuralCard(false);}
 const chooseTendon=(id:string|null)=>{setTendonId(id);setTendonCard(!!id);setTendonTab('anatomy');if(id)setNeuralCard(false);};
 const [hover,setHover]=useState<string|null>(null),[detailsOpen,setDetailsOpen]=useState(false);
 const detailsId=useId();
 const detailsHeading=useRef<HTMLHeadingElement>(null);
 const detailsOpener=useRef<HTMLButtonElement>(null);
 const toolbarButton=useRef<HTMLButtonElement>(null);
 function toggleDetails(button:HTMLButtonElement){
  detailsOpener.current=detailsOpen?null:button;
  setDetailsOpen(!detailsOpen);
 }
 useLayoutEffect(()=>{
  if(!detailsOpen)return;
  detailsHeading.current?.focus({preventScroll:true});
  detailsHeading.current?.scrollIntoView({block:'center',behavior:'instant'});
 },[detailsOpen]);
 function returnToModel(){
  const target=detailsOpener.current?.isConnected?detailsOpener.current:toolbarButton.current;
  setDetailsOpen(false);
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'center',behavior:'instant'});
 }
 useEffect(()=>{if(!canTendons)return;const openIntegrated=()=>{const q=new URLSearchParams(window.location.hash.split('?')[1]??'');if(q.get('atlas')==='detailed'&&q.get('nerves')==='1'){setLayerView('nerves');setNeural(previous=>({...previous,enabled:true,context:'none',selected:'',selectedMuscle:'',isolate:false}));start(true);}};openIntegrated();window.addEventListener('hashchange',openIntegrated);return()=>window.removeEventListener('hashchange',openIntegrated);},[canTendons]);

 const [anchor,setAnchor]=useState<{x:number;y:number;width:number;height:number;obscured:boolean}|null>(null);
 const annotationRef=useRef<HTMLDivElement|null>(null);
 const [labelSize,setLabelSize]=useState({width:216,height:124});
 useEffect(()=>{if(!annotationRef.current)return;const observer=new ResizeObserver(()=>{const bounds=annotationRef.current?.getBoundingClientRect();if(bounds)setLabelSize({width:Math.ceil(bounds.width),height:Math.ceil(bounds.height)});});observer.observe(annotationRef.current);return()=>observer.disconnect();},[selection,hover,loaded,language,!!anchor]);
 useEffect(()=>{setDetailsOpen(false);},[selection]);
 const state=useRef({started,selection,visible:[...visible],isolated,navigationArea,hidden:[...hidden]});state.current={started,selection,visible:[...visible],isolated,navigationArea,hidden:[...hidden]};
 const persist=useRef(()=>{});persist.current=()=>{writeAnatomyView(key,{...state.current,camera:camera.current},persistView)};
 useEffect(()=>{
  try{const saved=readAnatomyView(key,persistView);if(saved?.started)start(true);if(model.structures.some(s=>s.id===saved?.selection))setSelection(saved.selection);if(Array.isArray(saved?.visible)){const stored=layers.filter(l=>saved.visible.includes(l));setVisible(new Set(stored));if(canTendons&&stored.length===1&&new URLSearchParams(window.location.hash.split('?')[1]??'').get('nerves')!=='1')setLayerView(stored[0]==='muscle'?'muscles':stored[0]==='bone'?'bones':'model');}isolate(saved?.isolated===true);camera.current=readCameraState(saved?.camera);}catch{}
  try{const saved=readAnatomyView(key,persistView);if(Array.isArray(saved?.hidden))setHidden(new Set(model.structures.filter(s=>saved.hidden.includes(s.id)).map(s=>s.id)));}catch{}
  if(model.id==='detailed')try{const saved=readAnatomyView(key,persistView);if(anatomyNavigationAreas.some(a=>a.id===saved?.navigationArea))setNavigationArea(saved.navigationArea);}catch{}
  if(autoOpen)start(true);setHydrated(true);
 },[key]); // Each model is keyed by its catalog ID in the parent.
 const requestedSelection=useRef(initialSelection);
 useEffect(()=>{
  const newlyRequested=requestedSelection.current!==initialSelection;requestedSelection.current=initialSelection;
  if(initialSelection&&model.structures.some(s=>s.id===initialSelection)){
   // A reload preserves deliberate hiding; a new navigation request reveals its target.
   let savedHidden=false;try{savedHidden=readAnatomyView(key,persistView)?.hidden?.includes(initialSelection)===true;}catch{}
   if(!newlyRequested&&savedHidden){setSelection(null);isolate(false);return;}
   setSelection(initialSelection);start(true);setVisible(new Set(layers));isolate(false);
   setHidden(previous=>{const next=new Set(previous);next.delete(initialSelection);return next;});
  }else if(initialSelection){setSelection(null);isolate(false);}
 },[initialSelection,model,key]);
 useEffect(()=>{if(hydrated)persist.current();},[started,selection,visible,isolated,hidden,navigationArea,hydrated]);
 const selected=model.structures.find(s=>s.id===selection),learningId=selected?.learningId??selection,card=learningId&&!model.overview?learningCard(learningId):undefined;
 const combined=model.id==='musculoskeletal'||model.id==='detailed';
 const detailedRegion=(model.id==='skeleton'||combined)&&selected?detailModelForStructure(selected):undefined;
 const innervationSource=typeof card?.innervationReference==='string'?card.innervationReference:card?.innervationReference?.source;
 useEffect(()=>{
  if(!started)return;const abort=new AbortController();setLoaded(false);setError(null);setNeuralStatus('idle');
  import('../lib/anatomy-canvas').then(async module=>{
   if(!host.current||abort.signal.aborted)return;
   const scene=await module.createAnatomyCanvas(host.current,id=>select(id),abort.signal,{model,camera:camera.current,onAnchor:setAnchor,onHover:setHover,onTendonPick:canTendons?chooseTendon:undefined,onNervePick:canTendons?(name,side)=>{if(!revealRef.current)setLayerView('nerves');chooseNerve(name,side);}:undefined,onNerveAnchor:canTendons?setNeuralAnchor:undefined,onCameraChange:value=>{camera.current=value;persist.current();}});
   if(abort.signal.aborted){scene.dispose();return;}controller.current=scene;setLoaded(true);
  }).catch(cause=>{if(!abort.signal.aborted)setError(anatomyLoadFailure(cause));});
  return()=>{if(controller.current){camera.current=controller.current.snapshot();persist.current();}abort.abort();controller.current?.dispose();controller.current=null;};
 },[started,attempt,model]);
 useEffect(()=>{if(!canTendons||!neural.enabled||!loaded)return;const scene=controller.current;if(!scene)return;let canceled=false;setNeuralStatus('loading');scene.loadNeuralLayer().then(()=>{if(!canceled)setNeuralStatus('ready');}).catch(()=>{if(!canceled)setNeuralStatus('error');});return()=>{canceled=true;};},[canTendons,neural.enabled,loaded,neuralRetry]);
 useEffect(()=>{const scene=controller.current;if(!scene)return;if(tendonMode&&canTendons){scene.updateTendonMode(tendonId,tendonSide,tendonMuscles);}else{scene.update(selection??hover,visible,isolated?selection:null,effectiveHidden,overlay?roles:new Map());}if(canTendons&&neuralStatus==='ready')scene.updateNeuralLayer(neural,neural.enabled?linkedNeuralMuscles(neural.selected):new Map());},[selection,hover,visible,isolated,hidden,depths,bodySide,navigationArea,loaded,exerciseId,muscleLinks,overlay,tendonMode,tendonId,tendonSide,tendonMuscles,canTendons,neural,neuralStatus]);
 function focusNavigationArea(area:string,side=bodySide){
  controller.current?.setView(area==='back'?'back':'front',false);
  if(area!=='all')controller.current?.focusStructures(model.structures.filter(s=>s.navigationArea===area&&(side==='both'||s.side===side||s.side==='midline')).map(s=>s.id));
 }
 function navigateArea(area:string){setNavigationArea(area);select(null);isolate(false);setQuery('');focusNavigationArea(area);}

 function openExercise(id:string,opener?:HTMLElement){
  if(window.location.hash.startsWith('#learn')){const query=new URLSearchParams(window.location.hash.split('?')[1]??'');query.set('exercise',id);window.history.replaceState(null,'','#learn?'+query.toString());}
  // Replace the current learning entry before leaving, so back navigation reflects the latest mesh selection.
  if(!combined&&selected?.layer==='muscle'&&window.location.hash.startsWith('#learn')){
   const query=new URLSearchParams(window.location.hash.split('?')[1]??'');const region=query.get('region');query.set('region',region&&model.regions.includes(region)?region:model.regions[0]);query.set('muscle',selected.id);query.delete('atlas');
   window.history.replaceState(null,'','#learn?'+query.toString());
  }
  onExercise(id,opener);
 }
 function view(value:AnatomyCamera){controller.current?.setView(value,tendonMode||neural.enabled||model.id==='detailed'&&navigationArea!=='all');}
 function toggle(layer:AtlasLayer){if(canTendons)setLayerView('model');setVisible(previous=>{const next=new Set(previous);next.has(layer)?next.delete(layer):next.add(layer);return next;});if(selected?.layer===layer){select(null);isolate(false);}}
 function showGroup(){if(!selected)return;setHideHistory([]);const region=selected.regionId??learningCard(selected.learningId??selected.id)?.region??model.regions[0];if(!region)return;setVisible(new Set(layers));isolate(false);setHidden(new Set(model.structures.filter(s=>s.layer!=='muscle'||(s.regionId??learningCard(s.learningId??s.id)?.region??model.regions[0])!==region).map(s=>s.id)));}
 const annotated=tendonMode||layerView==='nerves'||neural.enabled&&neuralCard?undefined:selected??model.structures.find(s=>s.id===hover);
 const nerveChoices=canTendons&&selected?.layer==='muscle'?muscleNerveChoices(selected.learningId??selected.id):[];
 const annotation=anchor?positionAnnotation(anchor,{width:anchor.width,height:anchor.height},labelSize,he?'rtl':'ltr'):null;
 const regionNote=model.id==='detailed'?(he?'מודל לימודי משולב: Écorché / BodyParts3D / Z-Anatomy. סקירה קלינית ממתינה.':'Combined educational model: Écorché / BodyParts3D / Z-Anatomy. Clinical review pending.'):model.overview?(he?'מעטפת גוף מקורית לניווט. האזורים משוערים ואינם גבולות שרירים.':'Original body surface for navigation. Regions are approximate, not muscle boundaries.'):(he?'מודל לימודי מ־BodyParts3D. סקירה קלינית של המודל והתוכן טרם הושלמה.':'Educational BodyParts3D model. Clinical review of this model and content is pending.');
 return <section className="panel care-stack anatomy-model-viewer" dir={he?'rtl':'ltr'} aria-label={model[language]} data-model-id={model.id} data-tendon-mode={tendonMode?'true':undefined} data-atlas-layer={canTendons?layerView:undefined} data-navigation-area={navigationArea} data-no-translate>
  <div className="section-heading"><h2>{model[language]}</h2>{!model.overview&&<small>{model.sideNote?.[language]??(he?'צד ימין':'Right side')}</small>}</div>
  <p className="care-muted">{regionNote}</p>
  {model.coverageNote&&<p role="note">{model.coverageNote[language]}</p>}
  {initialSelection&&!model.structures.some(s=>s.id===initialSelection)&&<p role="status">{he?'לשריר שנבחר אין גאומטריה במודל הזה. כרטיס הלמידה שלו מופיע בהמשך.':'The selected muscle has no geometry in this model. Its learning card is available below.'}</p>}
  {canTendons&&<div className="atlas-simple-layer-bar" role="group" aria-label={he?'מה להציג במודל':'Choose what to see'}>
   <button type="button" data-atlas-preset="model" aria-pressed={layerView==='model'} onClick={()=>showLayer('model')}>{he?'גוף מלא':'Full body'}</button>
   <button type="button" data-atlas-preset="muscles" aria-pressed={layerView==='muscles'} onClick={()=>showLayer('muscles')}>{he?'שרירים':'Muscles'}</button>
   <button type="button" data-atlas-preset="bones" aria-pressed={layerView==='bones'} onClick={()=>showLayer('bones')}>{he?'שלד':'Skeleton'}</button>
   <button type="button" data-tendon-toggle data-atlas-preset="tendons" aria-pressed={layerView==='tendons'} onClick={()=>showLayer(layerView==='tendons'?'model':'tendons')}>{he?'גידים':'Tendons'}</button>
   <button type="button" data-detailed-neural-toggle data-atlas-preset="nerves" aria-pressed={layerView==='nerves'} onClick={()=>showLayer(layerView==='nerves'?'model':'nerves')}>{he?'עצבים':'Nerves'}</button>
  </div>}
  {canTendons&&(layerView==='model'||layerView==='muscles')&&<div className="anatomy-region-list atlas-peel-actions"><button type="button" data-peel-superficial aria-pressed={!depths.has('superficial')} onClick={()=>{hideRevealedNerve();setDepths(previous=>{const next=new Set(previous);next.has('superficial')?next.delete('superficial'):next.add('superficial');return next;});select(null);isolate(false);}}>{depths.has('superficial')?(he?'הסר שכבה שטחית':'Remove outer layer'):(he?'החזר שכבה שטחית':'Restore outer layer')}</button>{hidden.size>0&&<button type="button" onClick={()=>{setHidden(new Set());setHideHistory([]);}}>{he?'החזר את המבנים שהוסתרו':'Restore hidden structures'}</button>}{hideHistory.length>0&&<button type="button" onClick={()=>{const id=hideHistory.at(-1);if(id)setHidden(previous=>{const next=new Set(previous);next.delete(id);return next;});setHideHistory(previous=>previous.slice(0,-1));}}>{he?'ביטול ההסתרה האחרונה':'Undo last hide'}</button>}</div>}
  {canTendons&&(layerView==='model'||layerView==='muscles')&&!depths.has('superficial')&&<div className="anatomy-region-list atlas-peel-actions"><button type="button" data-peel-deep aria-pressed={!depths.has('deep')} onClick={()=>{hideRevealedNerve();setDepths(previous=>{const next=new Set(previous);next.has('deep')?next.delete('deep'):next.add('deep');return next;});select(null);isolate(false);}}>{depths.has('deep')?(he?'הסר גם שכבה עמוקה':'Remove deep layer too'):(he?'החזר שכבה עמוקה':'Restore deep layer')}</button>{!depths.has('deep')&&<small>{he?'אפשר לבחור כעת עצבים בתפריט למעלה.':'Choose Nerves above when you are ready.'}</small>}</div>}
  {canTendons&&layerView!=='nerves'&&!tendonMode&&<p className="care-muted atlas-simple-hint">{he?'בחרו שריר כדי ללמוד עליו ולראות את העצב שלו. העצבים מוסתרים עד שתבחרו להציג אותם.':'Tap a muscle to learn about it and reveal its nerve. Nerves stay hidden until you choose them.'}</p>}
  {canTendons&&layerView==='nerves'&&neural.enabled&&<DetailedNeuralControls language={language} value={neural} status={error?'error':neuralStatus} onChange={updateNeural} onPick={chooseNerve} onFocus={()=>controller.current?.focusNeural()} onRetry={()=>{if(error)retry(n=>n+1);else setNeuralRetry(n=>n+1);}} onOnly={()=>{setTendonMode(false);chooseTendon(null);updateNeural({context:'none',nerves:true,origins:true});}} onOpen={()=>{setNeuralCard(true);setTendonCard(false);}}/>}
  {canTendons&&neural.enabled&&neuralCard&&neural.selected&&(neuralStatus!=='ready'||error)&&<DetailedNeuralCard inline language={language} value={neural} tab={neuralTab} onTab={setNeuralTab} onClose={()=>{setNeuralCard(false);if(revealedMuscle)updateNeural({context:'related',selectedMuscle:selected?.learningId??'',isolate:true,origins:false});}} onChange={updateNeural} model={model} anchor={neuralAnchor} onFocusPath={()=>controller.current?.focusNeural(true)}/>}
  {canTendons&&revealedMuscle&&neuralStatus==='loading'&&<p role="status">{he?'טוען את העצב שנבחר…':'Loading the selected nerve…'}</p>}
  {canTendons&&revealedMuscle&&(neuralStatus==='error'||error)&&<p role="alert">{he?'לא ניתן לטעון את העצב בתלת־ממד במכשיר זה.':'The nerve cannot be shown in 3D on this device.'} <button type="button" onClick={hideRevealedNerve}>{he?'חזרה לשריר':'Back to muscle'}</button></p>}
  {canTendons&&tendonMode&&<section className="care-stack tendon-toolbar" data-tendon-toolbar>
   <p>{he?'בחרו נקודת אחיזה מוזהבת או את גיד אכילס במודל. הסימונים הם אזורי אחיזה משוערים על העצמות, לא גאומטריה של גידים. גידי אכילס בלבד מיוצגים כאן גם כרקמה נפרדת.':'Select a gold attachment marker or the Achilles tendon on the model. Markers are approximate regions on bones, not segmented tendon geometry. Only the Achilles tendons have separate source meshes.'}</p>
   <label>{he?'בחירת גיד':'Choose tendon'}<select data-tendon-select value={tendonId??''} onChange={e=>{chooseTendon(e.target.value||null);if(e.target.value){const t=tendonTarget(e.target.value);if(t&&tendonSide!=='both'&&tendonSide!==t.side)setTendonSide(t.side);}}}><option value="">{he?'כל נקודות האחיזה':'All attachment landmarks'}</option>{sportTendons.flatMap(t=>(['right','left'] as const).map(side=><option key={t.id+':'+side} value={t.id+':'+side}>{t.name[language]} · {he?(side==='right'?'ימין':'שמאל'):side}</option>))}</select></label>
   <div className="anatomy-region-list"><label>{he?'צד':'Side'}<select value={tendonSide} onChange={e=>{const side=e.target.value as 'both'|TendonSide;setTendonSide(side);if(selectedTendon&&side!=='both'&&selectedTendon.side!==side)chooseTendon(null);}}><option value="both">{he?'שניהם':'Both'}</option><option value="right">{he?'ימין':'Right'}</option><option value="left">{he?'שמאל':'Left'}</option></select></label><button type="button" aria-pressed={tendonMuscles} onClick={()=>setTendonMuscles(v=>!v)}>{he?'הצג שרירים מקושרים':'Show related muscles'}</button><button type="button" disabled={!loaded||!tendonId} onClick={()=>tendonId&&controller.current?.focusTendon(tendonId)}>{he?'התמקד באזור האחיזה':'Focus attachment'}</button></div>
  </section>}
  {!started?<button className="primary-button" disabled={!hydrated} onClick={()=>start(true)}>{model.id==='shoulder'?(he?'פתיחת מודל הכתף':'Open shoulder model'):(he?'פתיחת המודל':'Open model')}</button>:<>
   {!loaded&&!error&&<p role="status">{he?'טוען מודל…':'Loading model…'}</p>}
   {error&&<div role="alert"><p>{anatomyLoadFailureMessage(error,language)}</p><button onClick={()=>retry(n=>n+1)}>{he?'ניסיון נוסף':'Retry'}</button></div>}
   <AnatomyQualityControl language={language} value={quality} onChange={setQuality} disabled={!loaded||!!error}/>
   <div className="anatomy-viewer-stage anatomy-studio-stage" onPointerLeave={()=>setHover(null)} style={{display:error?'none':'block'}}>
    <div ref={host} className="anatomy-model-canvas" />
    {canTendons&&neural.enabled&&neuralStatus==='ready'&&neuralCard&&neural.selected&&<DetailedNeuralCard language={language} value={neural} tab={neuralTab} onTab={setNeuralTab} onClose={()=>{setNeuralCard(false);if(revealedMuscle)updateNeural({context:'related',selectedMuscle:selected?.learningId??'',isolate:true,origins:false});}} onChange={updateNeural} model={model} anchor={neuralAnchor} onFocusPath={()=>controller.current?.focusNeural(true)}/>}
    {canTendons&&tendonMode&&selectedTendon&&tendonCard&&<article className="tendon-context-card" data-tendon-context role="region" aria-label={he?'מידע על הגיד':'Tendon information'} dir={he?'rtl':'ltr'} style={anchor?{...contextCardPlacement({x:anchor.x/anchor.width,y:anchor.y/anchor.height,width:anchor.width,height:anchor.height,visible:!anchor.obscured&&anchor.x>=0&&anchor.x<=anchor.width&&anchor.y>=0&&anchor.y<=anchor.height},Math.min(290,anchor.height*.65)),right:'auto'}:undefined} onKeyDown={e=>{if(e.key==='Escape')setTendonCard(false);}}>
     <header><div><strong>{selectedTendon.tendon.name[language]}</strong><small>{selectedTendon.geometry?(he?'גאומטריית מקור + סימון אחיזה משוער':'Source mesh + approximate landmark'):(he?'סימון אזור אחיזה משוער':'Approximate attachment marker')}</small></div><button type="button" aria-label={he?'סגור כרטיס גיד':'Close tendon card'} onClick={()=>setTendonCard(false)}>×</button></header>
     <div className="tendon-context-tabs">{([['anatomy',he?'אנטומיה':'Anatomy'],['load',he?'עומסים':'Loading'],['injury',he?'פגיעה ושיקום':'Injury & rehab']] as const).map(([id,label])=><button key={id} type="button" data-tendon-tab={id} aria-pressed={tendonTab===id} onClick={()=>setTendonTab(id)}>{label}</button>)}</div>
     <div className="tendon-context-body">{tendonTab==='anatomy'?<><strong>{he?'שרירים':'Muscles'}</strong><p>{selectedTendon.tendon.muscles[language]}</p><strong>{he?'נקודת אחיזה':'Attachment'}</strong><p>{selectedTendon.tendon.attachment[language]}</p><strong>{he?'תפקיד':'Function'}</strong><p>{selectedTendon.tendon.function[language]}</p></>:tendonTab==='load'?<><strong>{he?'דוגמאות לעומס באימון':'Examples of loading in training'}</strong><p>{selectedTendon.tendon.load[language]}</p><small>{he?'דוגמאות לימודיות, לא המלצת אימון בעת פציעה.':'Educational examples, not training advice during injury.'}</small></>:<><p>{selectedTendon.tendon.injury[language]}</p><strong>{he?'עקרונות שיקום':'Rehabilitation principles'}</strong><p>{selectedTendon.tendon.rehab[language]}</p><small>{he?'מידע לימודי, לא אבחון או תוכנית טיפול.':'Educational, not a diagnosis or treatment plan.'}</small><a target="_blank" rel="noreferrer" href={selectedTendon.tendon.source}>AAOS OrthoInfo</a></>}</div>
    </article>}
    {tendonMode&&selectedTendon&&!tendonCard&&<button type="button" className="tendon-reopen" onClick={()=>setTendonCard(true)}>{he?'מידע על הגיד':'Tendon information'}</button>}
    {annotated&&annotation&&<><svg className="anatomy-annotation-lines" aria-hidden="true" width="100%" height="100%"><line x1={annotation.anchor.x} y1={annotation.anchor.y} x2={annotation.end.x} y2={annotation.end.y} stroke="currentColor" strokeWidth="1.5" strokeDasharray={anchor?.obscured?'4 4':undefined}/><circle cx={annotation.anchor.x} cy={annotation.anchor.y} r="4" fill="currentColor"/></svg><div ref={annotationRef} className="anatomy-annotation-card" data-selected-structure={annotated.id} style={{left:annotation.left,top:annotation.top,width:216,maxWidth:'calc(100% - 24px)'}}>
     <strong>{annotated[language]}</strong>{(exerciseId||muscleLinks)&&roles.has(annotated.id)&&<small className="anatomy-selected-role" style={{borderInlineStart:'4px solid '+anatomyRoleColors[roles.get(annotated.id)!],paddingInlineStart:6}}>{roles.get(annotated.id)==='stretch'?(he?'שריר מטרה למתיחה':'Stretch target'):t[roles.get(annotated.id) as 'primary'|'secondary'|'stabilizer']}</small>}
     {(anchor?.obscured||annotation.offscreen)&&<small>{he?'מוסתר חלקית · להתמקדות':'Partly obscured · Focus to inspect'}</small>}
     {selection&&annotated.layer==='muscle'&&canTendons&&nerveChoices.length>0&&<div className="atlas-muscle-nerve" data-muscle-nerve-options>
      <strong>{he?'איזה עצב מפעיל אותו?':'Which nerve supplies it?'}</strong>
      {nerveChoices.map(choice=><div key={choice.id}><small>{choice.label[language]} {choice.roots.length?'· '+choice.roots.join('–'):''}</small>{choice.modelName?<button type="button" data-muscle-nerve={choice.modelName} aria-pressed={revealedMuscle===annotated.id&&neural.selected===choice.modelName} onClick={()=>revealNerve(annotated,choice.modelName)}>{he?'הצג את העצב':'Show nerve'}{!choice.exact?(he?' (עצב־אב)':' (parent nerve)'):''}</button>:<small>{he?'מידע לימודי בלבד':'Learning only — no 3D mesh'}</small>}</div>)}
      {revealedMuscle===annotated.id&&<><button type="button" data-muscle-nerve-path onClick={()=>{setNeuralTab('origin');setNeuralCard(true);}}>{he?'מסלול ותפקיד העצב':'Nerve pathway & function'}</button><button type="button" data-hide-muscle-nerve onClick={hideRevealedNerve}>{he?'הסתר עצב · חזרה לשריר':'Hide nerve · back to muscle'}</button></>}
     </div>}
     {selection&&annotated.layer==='muscle'&&<AnatomyLearningPreview key={annotated.id} slug={annotated.learningId??annotated.id} language={language} parentScope={annotated.learningScope==='parent'} onExercise={openExercise}/>}
     {selection&&canTendons&&<button type="button" data-local-hide-structure onClick={()=>{setHidden(previous=>new Set([...previous,selection]));setHideHistory(previous=>[...previous,selection]);select(null);isolate(false);}}>{he?'הסתר מבנה זה':'Hide this structure'}</button>}
     {selection?<><button type="button" onClick={e=>toggleDetails(e.currentTarget)} aria-controls={detailsOpen?detailsId:undefined} aria-expanded={detailsOpen}>{he?'מידע ותרגילים':'Explore & exercises'} <span aria-hidden="true">→</span></button><button type="button" onClick={()=>controller.current?.focus(selection)}>{he?'התמקדות':'Focus'}</button></>:<button type="button" onClick={()=>select(annotated.id)}>{he?'בחירת המבנה':'Select structure'}</button>}
    </div></>}
   </div>
   {(exerciseId||muscleLinks)&&<div className="panel care-stack" data-no-translate><h3>{overlayTitle??(exerciseId?exerciseDisplayName(exerciseId,language):'')}</h3><p>{he?'הצבעים מסמנים תפקיד בתנועה, ולא מדידה של מידת הפעלת השריר. חלוקה לחלק קדמי, אמצעי או אחורי מוצגת רק כאשר היא קיימת במיפוי ובגאומטריה.':'Colours indicate movement roles, not measured activation. Anterior/lateral/posterior parts are shown only where both mapping and geometry support them.'}</p><button type="button" aria-pressed={overlay} onClick={()=>setOverlay(v=>!v)}>{he?'הדגשת שרירי התרגיל':'Highlight exercise muscles'}</button>{!overlay&&<p role="status">{he?'צביעת שרירי התרגיל כבויה.':'Exercise muscle colouring is off.'}</p>}<button type="button" disabled={!loaded||!visibleRoles.length} onClick={()=>controller.current?.focusStructures(visibleRoles)}>{he?'התמקדות בשרירי התרגיל':'Focus exercise muscles'}</button>{exerciseId&&<ExerciseMuscleSummary exerciseId={exerciseId} language={language}/>}{!!missingRoles.length&&<p className="anatomy-coverage-note">{he?'מיפויים שאינם מיוצגים בגאומטריה הזו: ':'Mappings not represented in this geometry: '}{missingRoles.map(link=>exerciseMuscleName(link,language)).join(', ')}</p>}{!roles.size&&<p>{he?'אין למודל זה מיפוי שרירים לתרגיל שנבחר.':'No muscle mapping is available on this model for this exercise.'}</p>}</div>}
   {!tendonMode&&model.id==='detailed'&&<div className="anatomy-quick-regions" role="group" aria-label={he?'ניווט מהיר לפי אזור':'Quick body regions'}><button type="button" aria-pressed={navigationArea==='all'} disabled={!loaded} onClick={()=>navigateArea('all')}>{he?'כל הגוף':'Whole body'}</button>{anatomyNavigationAreas.map(area=><button type="button" key={area.id} aria-pressed={navigationArea===area.id} disabled={!loaded} onClick={()=>navigateArea(area.id)}>{area[language]}</button>)}</div>}
   <p className="care-muted">{he?'גרירה לסיבוב • צביטה להגדלה • גלילה אנכית להמשך העמוד':'Drag to rotate • Pinch to zoom • Swipe vertically to scroll'}</p>
   <div className="anatomy-region-list anatomy-viewer-toolbar" aria-label={he?'מצלמה':'Camera'}>{[['front',t.front],['back',t.back],['right',he?'מבט מימין':'Right view'],['left',he?'מבט משמאל':'Left view']].map(([orbit,label])=><button disabled={!loaded} key={orbit} onClick={()=>view(orbit as AnatomyCamera)}>{label}</button>)}<button disabled={!loaded} onClick={()=>{controller.current?.setView(model.initialView??'front',false);setNavigationArea('all');if(canTendons)showLayer('model');else{chooseTendon(null);chooseNerve('');updateNeural({side:'both',context:'none',isolate:false,enabled:false});}setTendonSide('both');select(null);isolate(false);setVisible(new Set(layers));setHidden(new Set());setHideHistory([]);setDepths(new Set(['superficial','deep']));setBodySide('both');setQuery('');}}>{t.reset}</button><button onClick={()=>{if(neural.enabled)chooseNerve('');if(tendonMode)chooseTendon(null);else{select(null);isolate(false);}}}>{he?'ניקוי הבחירה':'Clear selection'}</button></div>
   <div className="anatomy-region-list" role="group" aria-label={he?'הזזת המודל':'Pan model'}>{([[-1,0,'←'],[1,0,'→'],[0,1,'↑'],[0,-1,'↓']] as const).map(([x,y,label])=><button key={label} disabled={!loaded} aria-label={(he?'הזזת המודל ':'Pan model ')+label} onClick={()=>controller.current?.pan(x,y)}>{label}</button>)}</div>
   {!tendonMode&&!canTendons&&layerView!=='nerves'&&!model.overview&&<div className="anatomy-region-list"><button disabled={!selection||!loaded} onClick={()=>{if(selection){setHidden(previous=>new Set([...previous,selection]));setHideHistory(previous=>[...previous,selection]);}select(null);isolate(false);}}>{he?'הסתרת המבנה':'Hide structure'}</button><button disabled={!hidden.size} onClick={()=>{setHidden(new Set());setHideHistory([]);}}>{he?'החזרת מבנים מוסתרים':'Restore hidden structures'} ({hidden.size})</button><button type="button" disabled={!hideHistory.length} onClick={()=>{const id=hideHistory.at(-1);if(id)setHidden(previous=>{const next=new Set(previous);next.delete(id);return next;});setHideHistory(previous=>previous.slice(0,-1));}}>{he?'ביטול ההסתרה האחרונה':'Undo last hide'}</button></div>}
   <div className="anatomy-viewer-toolbar" aria-label={he?'הגדלה':'Zoom'}><button type="button" disabled={!loaded} onClick={()=>controller.current?.zoom(.8)} aria-label={he?'הגדלה':'Zoom in'}>+</button><button type="button" disabled={!loaded} onClick={()=>controller.current?.zoom(1.25)} aria-label={he?'הקטנה':'Zoom out'}>−</button><button type="button" ref={toolbarButton} disabled={tendonMode||!selection} onClick={e=>toggleDetails(e.currentTarget)} aria-controls={detailsOpen?detailsId:undefined} aria-expanded={detailsOpen}>{he?'מידע ותרגילים':'Explore & exercises'}</button></div>
   {!tendonMode&&layerView!=='nerves'&&!model.overview&&<button type="button" disabled={!selected||selected.layer!=='muscle'||!(selected.regionId??card?.region??model.regions[0])} onClick={showGroup}>{he?'הצגת קבוצת השריר':'Show muscle group'}</button>}
   {!tendonMode&&layerView!=='nerves'&&<>{model.structures.some(s=>s.depth)&&<div className="anatomy-viewer-depth care-stack"><div className="anatomy-region-list" role="group" aria-label={he?'עומק השרירים':'Muscle depth'}>{(['superficial','deep'] as const).map(depth=><button type="button" key={depth} aria-pressed={depths.has(depth)} onClick={()=>{setDepths(previous=>{const next=new Set(previous);next.has(depth)?next.delete(depth):next.add(depth);return next;});select(null);isolate(false);}}>{depth==='superficial'?(he?'שכבה שטחית':'Superficial layer'):(he?'שכבה עמוקה':'Deep layer')}</button>)}</div><label>{he?'צד לתצוגה':'Visible side'}<select value={bodySide} onChange={e=>{const side=e.target.value as 'both'|'left'|'right';setBodySide(side);select(null);isolate(false);if(navigationArea!=='all')focusNavigationArea(navigationArea,side);}}><option value="both">{he?'שני הצדדים':'Both sides'}</option><option value="left">{he?'שמאל':'Left'}</option><option value="right">{he?'ימין':'Right'}</option></select></label><small>{he?'אפשר להסתיר את השכבה השטחית, לבחור שריר עמוק ולהחזיר כל מבנה בלחיצה.':'Hide the superficial layer, select deeper structures and undo each hide.'}</small></div>}
   <label>{he?'חיפוש מבנה במודל':'Search structures in model'}<input type="search" value={query} onChange={e=>setQuery(e.target.value)} /></label>
   {!model.overview&&<><div className="anatomy-region-list" aria-label={he?'שכבות':'Layers'}>{layers.map(layer=><button key={layer} aria-pressed={visible.has(layer)} onClick={()=>toggle(layer)}>{layer==='bone'?(model.id==='detailed'?(he?'עצמות ושיניים':'Bones & teeth'):(he?'עצמות':'Bones')):layer==='cartilage'?(model.id==='detailed'?(he?'סחוס ודיסקים':'Cartilage & discs'):(he?'סחוסי צלעות':'Costal cartilage')):layer==='surface'?(he?'מבנים נוספים':'Other structures'):(canTendons?(he?'שכבת שרירים':'Muscle layer'):(he?'שרירים':'Muscles'))}</button>)}<button disabled={!selection||!loaded} onClick={()=>{if(selection)controller.current?.focus(selection);}}>{he?'התמקדות במבנה':'Focus structure'}</button><button disabled={!selection} aria-pressed={isolated} onClick={()=>isolate(!isolated)}>{isolated?(he?'הצגת כל המבנים':'Show all structures'):(he?'בידוד המבנה':'Isolate structure')}</button></div></>}
   <label>{model.overview?(he?'בחירת אזור בגוף':'Select body region'):(he?'בחירת מבנה':'Select structure')}<select data-atlas-structure-select value={selection??''} onChange={e=>select(e.target.value||null)} style={{display:'block',width:'100%',minHeight:44}}><option value="">{he?'בחרו מהרשימה':'Choose from the list'}</option>{model.structures.filter(s=>visible.has(s.layer)&&!effectiveHidden.has(s.id)&&(s.id===selection||!listedHidden.has(s.id)&&matchesAnatomyLearningStructure(s,query))).map(s=><option key={s.id} value={s.id}>{s[language]}</option>)}</select></label>
   {canTendons&&error&&selected?.layer==='muscle'&&nerveChoices.length>0&&<div className="atlas-muscle-nerve"><strong>{he?'העצב שמעצבב את השריר':'Muscle innervation'}</strong>{nerveChoices.map(c=><small key={c.id}>{c.label[language]} · {c.roots.join('–')}</small>)}</div>}
   {selected&&detailsOpen&&<article id={detailsId} className="care-stack anatomy-selection-details">
    <h3 ref={detailsHeading} tabIndex={-1}>{selected[language]}</h3>
    <button type="button" className="back-link" onClick={returnToModel}>{he?'חזרה למודל':'Back to model'}</button>
    {model.overview?<>{selected.regionId?<><p>{modelForRegion(selected.regionId)?(he?'מודל תלת־ממדי מפורט זמין':'Detailed 3D model available'):(he?'תוכן לימודי זמין; המודל המפורט עדיין חסר':'Learning content available; detailed model pending')}</p><button className="button primary" onClick={()=>onRegion?.(selected.regionId!)}>{he?'פתיחת האזור':'Open region'}</button></>:<p>{he?'הראש מוצג להתמצאות בלבד. מודול מפורט טרם זמין.':'The head is shown for context. A detailed module is not available yet.'}</p>}</>:<><p dir={he?'ltr':'rtl'} lang={he?'en':'he'}>{selected[he?'en':'he']}</p><small>{selected.side==='midline'?(he?'קו האמצע':'Midline'):selected.side==='left'?(he?'צד שמאל':'Left side'):(he?'צד ימין':'Right side')}</small>{card?<>{selected.learningScope==='parent'&&<p role="note" className="anatomy-parent-context">{he?'המידע, התרגילים והמתיחות הבאים מתייחסים לשריר השלם. הם אינם שיוך פעילות ייחודי לתת־החלק שנבחר.':'The following learning, exercises and stretches refer to the whole muscle, not activation specific to the selected subdivision.'}</p>}<dl className="atlas-definitions">{(['location','action','training'] as const).map(field=><div key={field}><dt>{t[field]}</dt><dd>{card[field][language]}</dd></div>)}</dl><details><summary>{he?'אנטומיה מתקדמת':'Advanced anatomy'}</summary><dl className="atlas-definitions">{(['origin','insertion','joints'] as const).map(field=><div key={field}><dt>{t[field]}</dt><dd>{card[field][language]}</dd></div>)}</dl><p><strong>{he?'עצבוב: ':'Innervation: '}</strong>{card.innervation?.[language]??(he?'טרם נבדק':'Not yet checked')}</p>{innervationSource&&innervationSource!==card.source&&<a href={innervationSource} target="_blank" rel="noopener noreferrer">{he?'מקור לעצבוב ולשונות אנטומית':'Innervation and anatomical variation reference'}</a>}</details>{!canTendons&&<NeuralMuscleLinks slug={learningId!} side={selected.side==='right'?'right':selected.side==='left'?'left':'both'} language={language}/>}<MuscleExercises language={language} key={learningId} slug={learningId!} onExercise={openExercise}/><a href={card.source} target="_blank" rel="noopener noreferrer">{t.source}</a></>:<p>{he?'מידע מפורט למבנה זה טרם הושלם.':'Detailed information for this structure is not yet complete.'}</p>}{model.id!=='detailed'&&(model.id==='skeleton'||combined)&&(detailedRegion?<button className="button primary" onClick={()=>onRegion?.(selected.regionId!)}>{he?'פתיחת האזור':'Open region'}</button>:<p>{he?'מודל אזורי מפורט למבנה ולצד זה עדיין אינו זמין.':'A detailed regional model for this structure and side is not available yet.'}</p>)}{selected.layer==='muscle'&&(!combined||detailedRegion||model.id==='detailed'&&card)&&<button onClick={event=>onMuscle(selected.learningId??selected.id,event.currentTarget)}>{he?'פתיחת כרטיס השריר':'Open muscle learning card'}</button>}</>}</article>}
   </>}
  </>}
  <details><summary>{he?'מקור ומבנים חסרים':'Source and unavailable structures'}</summary><p>{model.asset.attribution}</p>{model.availabilityNote&&<p>{model.availabilityNote[language]}</p>}<a href={model.asset.licenseEvidence} target="_blank" rel="noopener noreferrer">{model.id==='detailed'?'Écorché · CC BY-SA 4.0':'BodyParts3D · CC BY 4.0'}</a>{model.id==='detailed'&&<a href="/anatomy/detailed-attribution.md">{he?'ייחוס ושינויים במקור':'Attribution and upstream modifications'}</a>}<p>{model.overview?(he?'זו מעטפת לניווט בלבד. שרירים ועצמות מפורטים נטענים בנפרד באזורים הזמינים.':'This is a navigation surface only. Detailed muscles and bones load separately in available regions.'):model.id==='detailed'?(he?'גידי אכילס כוללים גאומטריית מקור נפרדת; שאר נקודות האחיזה הן סמנים לימודיים משוערים.':'Achilles tendons have separate source meshes; other attachment landmarks are approximate educational markers.'):(he?'רק המבנים שבתפריט כלולים. גאומטריה נפרדת של מפרקים, גידים, רצועות ועצבים אינה כלולה. יתר שרירי האזור עשויים להיות חסרים.':'Only the listed structures are included. Separate joint, tendon, ligament and nerve geometry is unavailable. Other regional muscles may be absent.')} {he?'הסקירה הקלינית ממתינה.':'Clinical review is pending.'}</p><a href={'/anatomy/'+(model.id==='shoulder'?'source-and-license.json':model.id+'-source-and-license.json')}>{he?'פרטי מקור ועיבוד':'Source and conversion metadata'}</a></details>
 </section>;
}
