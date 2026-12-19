'use client';
import {useState,useMemo,useEffect,type MouseEvent} from 'react';
import {createPortal} from 'react-dom';
import {contextCardPlacement,nerveInjuryEffects,type NeuroAnchor} from '../lib/neuro-context-card';
import {useLanguage} from './language-provider';
import {neuralRegions,neuralRegion,nervesForMuscle,nerveAtlasHref,readNeuralHash,type AtlasRegion,type Nerve} from '../lib/neural-atlas';
import {neuralGraph,traceNeuralGraph,nerveMuscles,branchAnchor} from '../lib/neural-atlas-graph';
import {muscles,regions,regionMuscles} from '../lib/anatomy';
import {learningCard,anatomyHash,anatomyMatches,type AnatomySide} from '../lib/anatomy-learning';
import './neural-atlas.css';
import {modelNerveName,neuralModelHref} from '../lib/neuro-3d-mapping';
const bySlug=new Map(muscles.map(x=>[x.slug,x]));
const regionFor=(slug:string)=>learningCard(slug)?.region??regions.find(r=>regionMuscles(r.id).some(m=>m.slug===slug))?.id??'shoulder';
const muscleHref=(slug:string,side:AnatomySide)=>anatomyHash({region:regionFor(slug),muscle:slug,side,view:learningCard(slug)?.view??'front'});
const kindColor={motor:'#f3ad43',sensory:'#67d7ed',mixed:'#b6a0ff',context:'#b5c5cf'};
export function NeuralMuscleLinks({slug,side='both',language}:{slug:string;side?:AnatomySide;language:'he'|'en'}){
 const paths=nervesForMuscle(slug);if(!paths.length)return null;
 return <section className="neural-muscle-links" data-neural-muscle-links><h4>{language==='he'?'מסלולי העצבוב באטלס העצבי':'Innervation pathways in the nerve atlas'}</h4>{paths.map(({region,nerve,supply})=><a className="neural-path-link" href={nerveAtlasHref(region.id,nerve.id,slug,side)} key={region.id+nerve.id}><span><strong>{nerve.name[language]}</strong> · {region.name[language]}{supply.note&&<small>{supply.note[language]}</small>}</span><span dir="ltr">{nerve.roots.join(' · ')||'CN XI'}</span></a>)}{paths.filter(({region,nerve})=>modelNerveName(region.id,nerve.id)).slice(0,1).map(({region,nerve})=><a key={'model:'+region.id+nerve.id} className="button secondary" href={neuralModelHref(region.id,nerve.id,side,slug)}>{language==='he'?'ראה במודל עצבים ושרירים בתלת־ממד':'View in 3D nerve & muscle model'}</a>)}</section>;
}
function BranchTree({region,nerve,language,onNerve}:{region:AtlasRegion;nerve:Nerve;language:'he'|'en';onNerve:(id:string,element?:Element)=>void}){
 const top=branchAnchor(region,nerve),hasChildren=region.nerves.some(n=>n.parent===top.id);
 if(!hasChildren)return null;
 const node=(n:Nerve)=>{const children=region.nerves.filter(x=>x.parent===n.id);return <li key={n.id}><button type="button" aria-pressed={n.id===nerve.id} onClick={e=>onNerve(n.id,e.currentTarget)}>{n.name[language]} <small dir="ltr">{n.roots.join(' · ')}</small></button>{children.length>0&&<ul>{children.map(node)}</ul>}</li>};
 return <div className="neural-branch-tree"><h3>{language==='he'?'הסתעפות העצב':'Nerve branch tree'}</h3><ul>{node(top)}</ul></div>;
}
function Graph({region,nerve,root,language,onNerve,onRoot}:{region:AtlasRegion;nerve:string;root:string;language:'he'|'en';onNerve:(s:string,element?:Element)=>void;onRoot:(s:string)=>void}){
 const g=useMemo(()=>neuralGraph(region),[region]),active=traceNeuralGraph(region,nerve,root),he=language==='he',selected=region.nerves.find(n=>n.id===nerve),target=selected&&!selected.outside?branchAnchor(region,selected).id:'';
 const width=g.columns===5?1160:780,rowCounts=Array.from({length:g.columns},(_,i)=>g.nodes.filter(n=>n.column===i).length),height=Math.max(310,...rowCounts.map(n=>n*42+80)),xs=g.columns===5?[56,222,420,620,855]:[66,440],boxWidths=g.columns===5?[60,142,162,135,290]:[80,315];
 const position=(n:typeof g.nodes[number])=>({x:xs[n.column],y:70+(n.row+.5)*(height-92)/rowCounts[n.column],w:boxWidths[n.column]});
 const nodeBy=new Map(g.nodes.map(n=>[n.id,n]));
 const hot=new Set([...active].flatMap(e=>e.split('>')));
 const headings=g.columns===5?['Roots','Trunks','Divisions','Cords','Branches']:['Spinal levels','Nerve branches'];
 return <div className="neural-diagram" tabIndex={0} aria-label={he?'תרשים מסלולי עצב אינטראקטיבי; אפשר לגלול אופקית':'Interactive nerve pathway diagram; scroll horizontally'} dir="ltr">
 <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="group" aria-label={region.name[language]} data-neural-graph={region.id}>
 {headings.map((h,i)=><text key={h} x={xs[i]+boxWidths[i]/2} y="35" textAnchor="middle" className="neural-graph-heading">{h}</text>)}
 {g.edges.map(e=>{const a=position(nodeBy.get(e.from)!),z=position(nodeBy.get(e.to)!),x=a.x+a.w,y=a.y,dx=(z.x-x)*.46,hit=active.has(e.from+'>'+e.to),skip=nodeBy.get(e.to)!.column-nodeBy.get(e.from)!.column>1;return <path key={e.from+'>'+e.to} d={`M ${x} ${y} C ${x+dx} ${y}, ${z.x-dx} ${z.y}, ${z.x} ${z.y}`} fill="none" stroke={hit?'#edb959':'#50636f'} strokeWidth={hit?2.6:1.2} strokeDasharray={skip?'5 5':undefined} opacity={hit?.95:.28}/>;})}
 {g.nodes.map(node=>{const p=position(node),n=region.nerves.find(n=>n.id===node.nerve),click=node.kind==='root'?()=>onRoot(node.label):n?(element?:Element)=>onNerve(n.id,element):undefined,on=hot.has(node.id)||target===node.id||root===node.label,color=n?kindColor[n.kind]:'#edb959';
 return <g key={node.id} role={click?'button':undefined} tabIndex={click?0:undefined} aria-label={n?n.name[language]:node.label} aria-pressed={click?node.kind==='root'?root===node.label:target===node.id:undefined} onClick={click?e=>click(e.currentTarget):undefined} onKeyDown={click?e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();click(e.currentTarget);}}:undefined} className={click?'neural-svg-button':''}>
 <rect x={p.x} y={p.y-15} width={p.w} height="30" rx="7" fill={on?'#293a47':'#162630'} stroke={on?color:'#435662'} strokeWidth={on?1.8:1}/>
 <text x={p.x+p.w/2} y={p.y+4.5} textAnchor="middle" className="neural-graph-label" style={{fill:on?'#f6f6f0':'#b4c3cd'}}>{node.label.length>37?node.label.slice(0,36)+'…':node.label}</text><title>{n?n.name[language]+' · '+n.roots.join(', '):node.label}</title></g>})}
 </svg></div>;
}
export function NeuralAtlas({selection}:{selection:ReturnType<typeof readNeuralHash>}){
 const {language}=useLanguage(),he=language==='he',t=(h:string,e:string)=>he?h:e;
 const region=neuralRegion(selection.region)??neuralRegions[0],selectedMuscle=bySlug.get(selection.muscle);
 const [selectedId,setSelectedId]=useState(selection.nerve);
 useEffect(()=>{setSelectedId(selection.nerve);setContext(null);},[selection.region,selection.nerve]);
 const selected=region.nerves.find(n=>n.id===selectedId);
 const [root,setRoot]=useState(''),[query,setQuery]=useState(''),[showOutside,setShowOutside]=useState(false);
 const side=selection.side;
 const [context,setContext]=useState<{id:string;anchor:NeuroAnchor;element:Element}|null>(null),[contextTab,setContextTab]=useState<'muscle'|'origin'|'injury'>('muscle');
 const getAnchor=(element:Element):NeuroAnchor=>{const r=element.getBoundingClientRect(),width=window.innerWidth,height=window.innerHeight,x=(r.left+r.width/2)/width,y=(r.top+r.height/2)/height;return {x,y,width,height,visible:x>=0&&x<=1&&y>=0&&y<=1};};
 useEffect(()=>{if(!context)return;const element=context.element;const reposition=()=>{if(!element.isConnected){setContext(null);return;}const anchor=getAnchor(element);setContext(c=>c&&c.element===element?{...c,anchor}:c);};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setContext(null);};window.addEventListener('scroll',reposition,{passive:true,capture:true});window.addEventListener('resize',reposition);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('scroll',reposition,true);window.removeEventListener('resize',reposition);window.removeEventListener('keydown',escape);};},[context?.element]);
 const choose=(id:string,element?:Element)=>{setRoot('');setSelectedId(id);if(element){setContext({id,element,anchor:getAnchor(element)});setContextTab('muscle');}};
 // Keep taps local. Only update the return entry when following a related link in this tab.
 const rememberNerve=(event:MouseEvent<HTMLAnchorElement>)=>{
  if(!selected||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const [route,params]=window.location.hash.split('?');
  const query=new URLSearchParams(params);
  if(route!=='#learn'||query.get('neural')!=='1'||query.get('nerve')===selected.id)return;
  query.set('nerve',selected.id);
  window.history.replaceState(window.history.state,'',route+'?'+query.toString());
 };
 const pickRoot=(id:string)=>{setRoot(r=>r===id?'':id);setSelectedId('');setContext(null);};
 const kind=(n:Nerve)=>({motor:t('מוטורי','Motor'),sensory:t('תחושתי','Sensory'),mixed:t('מעורב','Mixed'),context:t('הקשר','Context')})[n.kind];
 const filter=(n:Nerve)=>{if(root&&!n.roots.includes(root))return false;const q=query.trim().toLocaleLowerCase();return !q||(n.name.he+' '+n.name.en+' '+n.roots.join(' ')).toLocaleLowerCase().includes(q)||nerveMuscles(region,n).some(x=>{const m=bySlug.get(x.supply.slug);return m&&anatomyMatches(m,q);});};
 const gym=selected?nerveMuscles(region,selected):[];
 const selectedIn=selectedMuscle?nervesForMuscle(selectedMuscle.slug):[];
 return <section className="panel care-stack neural-atlas" data-neural-atlas data-no-translate dir={he?'rtl':'ltr'}>
 <div className="neural-title"><span className="eyebrow">DoctorCoach · {t('אנטומיה עצבית','Neuroanatomy')}</span><h1>{t('אטלס העצבים והמקלעות','Nerve & plexus atlas')}</h1><p>{t('בחרו מסלול עצבי, רמת שורש או שריר. עברו מהמסלול אל כרטיס השריר במפת הגוף ולהפך.','Select a nerve, spinal level or muscle. Navigate between the pathway and the existing body atlas.')}</p><a className="button secondary" href="#learn">{t('חזרה למפת הגוף','Return to body atlas')}</a></div>
 <nav className="neural-regions" aria-label={t('חמשת אזורי העצבים','Five neural regions')}>{neuralRegions.map(p=><a href={nerveAtlasHref(p.id,undefined,undefined,side)} data-neural-region={p.id} key={p.id} aria-current={p.id===region.id?'page':undefined}><strong>{p.name[language]}</strong><span dir="ltr">{p.levels}</span></a>)}</nav>
 <div className="neural-region-head"><h2>{region.name[language]}</h2><strong dir="ltr">{region.levels}</strong><p>{region.description[language]}</p></div>
 <div className="care-actions"><label>{t('צד להמחשה במפת השרירים','Side for muscle-atlas navigation')}<select value={side} onChange={e=>{window.location.hash=nerveAtlasHref(region.id,selected?.id,selectedMuscle?.slug,e.target.value as AnatomySide);}}><option value="both">{t('שני הצדדים','Both sides')}</option><option value="right">{t('ימין','Right')}</option><option value="left">{t('שמאל','Left')}</option></select></label></div>
 <div className="neural-legend">{(['motor','sensory','mixed','context'] as const).map(k=><span key={k}><i style={{background:kindColor[k]}}/>{kind({kind:k} as Nerve)}</span>)}</div>
 <h3>{t('רמות שורש','Spinal levels')}</h3><div className="anatomy-region-list neural-roots" dir="ltr">{region.roots.map(r=><button type="button" key={r} aria-pressed={root===r} onClick={()=>pickRoot(r)}>{r}</button>)}<button type="button" aria-pressed={!root&&!selected} onClick={()=>{setRoot('');setSelectedId('');setContext(null);}}>{t('הכול','All')}</button></div>
 <Graph region={region} nerve={selectedId} root={root} language={language} onNerve={choose} onRoot={pickRoot}/>
 {region.id==='brachial'&&<p className="care-muted">{t('קווים מקווקווים: ענפים שיוצאים משורש או מגזע לפני המיתרים.','Dashed lines: branches leaving a root or trunk before the cords.')}</p>}
 <p className="care-muted">{t('תרשים קשרים סכמטי, לא חתך אנטומי בקנה מידה. הקווים מציינים חיבורי רמות ומסלולים טיפוסיים; אין ייצוג מדויק של סיבים בודדים או גאומטריית עצבים בתלת־ממד.','Schematic connections, not a scaled anatomical cross-section. Lines represent typical level and pathway relationships; they do not depict individual fascicles or 3D nerve geometry.')}</p>
 {selectedMuscle&&<div className="neural-context"><strong>{t('שריר שנבחר','Selected muscle')}: {he?selectedMuscle.name:selectedMuscle.en}</strong><div className="care-actions">{selectedIn.map(({region:r,nerve:n})=><a className="button secondary" href={nerveAtlasHref(r.id,n.id,selectedMuscle.slug,side)} key={r.id+n.id}>{n.name[language]}</a>)}</div><a onClick={rememberNerve} href={muscleHref(selectedMuscle.slug,side)}>{t('חזרה לשריר במפה','Back to muscle in atlas')}</a></div>}
 <div className="neural-layout"><div className="care-stack"><label className="care-field">{t('חיפוש עצב, רמת שורש או שריר','Find nerve, level or muscle')}<input type="search" maxLength={120} value={query} onChange={e=>setQuery(e.target.value)} placeholder={t('למשל Median, C6, בייספס','e.g. Median, C6, biceps')}/></label>
 <div className="neural-list" data-neural-branch-list>{region.nerves.filter(n=>!n.outside&&filter(n)).map(n=><button type="button" key={n.id} data-neural-nerve={n.id} aria-pressed={selected?.id===n.id} onClick={e=>choose(n.id,e.currentTarget)} style={{borderInlineStartColor:kindColor[n.kind]}}><span><strong>{n.name[language]}</strong><small>{he?n.name.en:kind(n)}{n.parent?' · '+t('ענף משנה','Branch'):''}</small></span><span dir="ltr">{n.roots.join(' · ')}</span></button>)}</div>
 {region.nerves.some(n=>n.outside)&&<><button type="button" className="button secondary" aria-expanded={showOutside} onClick={()=>setShowOutside(v=>!v)}>{t('מסלולים קשורים שאינם חלק מהמקלעת','Related non-plexus pathways')}</button>{(showOutside||selected?.outside)&&<div className="neural-list">{region.nerves.filter(n=>n.outside&&filter(n)).map(n=><button type="button" key={n.id} data-neural-nerve={n.id} aria-pressed={selected?.id===n.id} onClick={e=>choose(n.id,e.currentTarget)}><strong>{n.name[language]}</strong><span dir="ltr">{n.roots.join(' · ')||'XI'}</span></button>)}</div>}</>}
 </div><article tabIndex={-1} className="neural-selected care-stack" data-neural-detail>
 {selected?<><span className="eyebrow" style={{color:kindColor[selected.kind]}}>{kind(selected)}</span><h2>{selected.name[language]}</h2>{he&&<p dir="ltr">{selected.name.en}</p>}<strong dir="ltr">{selected.roots.join(' · ')||'CN XI'}</strong>{modelNerveName(region.id,selected.id)&&<a className="button secondary" onClick={rememberNerve} href={neuralModelHref(region.id,selected.id,side)}>{t('הצג במודל גוף תלת־ממדי','View in 3D body model')}</a>}{selected.parent&&<p>{t('ענף של','Branch of')}: <a href={nerveAtlasHref(region.id,selected.parent,selectedMuscle?.slug,side)}>{region.nerves.find(n=>n.id===selected.parent)?.name[language]}</a></p>}
 <p>{selected.description[language]}</p><BranchTree region={region} nerve={selected} language={language} onNerve={choose}/><h3>{t('שרירים במפה המקושרים למסלול','Muscles linked in the atlas')}</h3><p className="care-muted">{t('הטווח ליד העצב מציין רמות התורמות לעצב כולו, לא בהכרח לכל שריר בנפרד. עצבוב כפול ושונות מסומנים כשידוע.','Levels refer to the nerve as a whole, not necessarily every individual muscle. Dual supply and variation are indicated where known.')}</p>
 {gym.length?<div className="neural-muscles">{gym.map(({nerve:n,supply:s})=>{const m=bySlug.get(s.slug);return m?<a key={n.id+':'+s.slug} data-neural-muscle={s.slug} onClick={rememberNerve} href={muscleHref(s.slug,side)} className={s.slug===selectedMuscle?.slug?'neural-muscle-chosen':''}><strong>{he?m.name:m.en}</strong><small>{n.name[language]}{s.note?' · '+s.note[language]:''}</small><span>{t('פתיחת שריר במפה','Open muscle in atlas')} ↗</span></a>:null;})}</div>:<p>{selected.kind==='sensory'?t('עצב תחושתי: אין עצבוב מוטורי של שרירי שלד במסלול זה.','Sensory nerve: no skeletal muscle motor supply in this pathway.'):t('אין כרגע שריר מקושר בספריית המודל למסלול זה; ראו את התיאור.','No modeled muscle is currently linked to this pathway; see the description.')}</p>}
 {selected.source&&<a href={selected.source} target="_blank" rel="noopener noreferrer">{t('מקור ענף','Branch reference')}</a>}</>:<><h3>{t('בחרו עצב בתרשים או ברשימה','Choose a nerve in the diagram or list')}</h3><p>{t('לאחר הבחירה יוצגו מסלולו, הרמות התורמות והשרירים המקושרים.','Selection reveals its pathway, contributing levels and linked muscles.')}</p></>}
 </article></div>
 <div className="neural-education"><h3>{t('הבחנה לימודית: שורש לעומת עצב היקפי','Educational distinction: root versus peripheral nerve')}</h3><p>{t('שורש יכול לתרום לכמה עצבים היקפיים; עצב היקפי יכול לקבל סיבים מכמה שורשים. אזור תחושה של עצב היקפי אינו זהה לדרמטום. מיקום כאב לבדו אינו קובע היכן קיימת בעיה; נדרשים אנמנזה, בדיקה נוירולוגית ובהתאם להערכה מקצועית בדיקות נוספות.','A spinal level can contribute to several peripheral nerves; a peripheral nerve can contain fibres from several levels. A peripheral sensory territory is not identical to a dermatome. Pain location alone does not identify the lesion; history, neurological examination and professional assessment are required.')}</p><p className="note">{t('מידע לימודי והמחשה למטופל, לא כלי אבחון. המיפוי הוא ראשוני, מקורות נבדקו והסקירה הקלינית הסופית ממתינה.','Educational patient illustration, not a diagnostic tool. Initial source-checked mapping; final clinical review is pending.')}</p></div>
 {context&&selected&&context.id===selected.id&&typeof document!=='undefined'&&createPortal(<article className="neuro-context-card neuro-atlas-context" role="region" aria-label={t('מידע על העצב הנבחר','Selected nerve information')} data-neural-context-card dir={he?'rtl':'ltr'} style={contextCardPlacement(context.anchor,Math.min(265,context.anchor.height*.5))}>
 <header className="neuro-context-header"><div><strong>{selected.name[language]}</strong><small dir="ltr">{selected.roots.join(' · ')||'CN XI'}</small></div><button type="button" className="neuro-context-close" aria-label={t('סגור כרטיס עצב','Close nerve card')} onClick={()=>setContext(null)}>×</button></header>
 <div className="neuro-context-tabs">{([['muscle',t('שרירים','Muscles')],['origin',t('מקור','Origin')],['injury',t('פגיעה','Injury')]] as const).map(([id,label])=><button type="button" key={id} data-neuro-context-tab={id} aria-pressed={contextTab===id} onClick={()=>setContextTab(id)}>{label}</button>)}</div>
 <div className="neuro-context-body">{contextTab==='muscle'?gym.length?<div className="neuro-context-muscles">{gym.map(({nerve,supply})=><div key={nerve.id+':'+supply.slug} className="neuro-context-muscle"><div><strong>{he?bySlug.get(supply.slug)?.name??supply.slug:bySlug.get(supply.slug)?.en??supply.slug}</strong>{supply.note&&<small>{supply.note[language]}</small>}</div></div>)}</div>:<p>{t('אין שרירים מקושרים במיפוי זה.','No muscles mapped for this pathway.')}</p>:contextTab==='origin'?<><strong>{region.name[language]}</strong><p>{selected.description[language]}</p>{selected.parent&&<small>{t('ענף של','Branch of')}: {region.nerves.find(n=>n.id===selected.parent)?.name[language]}</small>}</>:<><p>{nerveInjuryEffects[selected.id]?.[language]??t('התפקוד המוטורי או התחושתי עשוי להשתנות לפי סוג העצב והיקף הפגיעה.','Motor or sensory function may change depending on nerve type and extent of injury.')}</p><small>{t('המחשה לימודית, לא אבחון.','Educational illustration, not diagnosis.')}</small></>}</div>
 </article>,document.body)}
 <details><summary>{t('מקורות מקצועיים','Professional references')}</summary><ul>{region.sources.map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a></li>)}</ul></details>
 </section>;
}
