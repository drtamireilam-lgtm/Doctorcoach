import {sensoryPoints,peripheralSensory,examSource} from './neuro-learning.ts';
import {neuralRegions} from './neural-atlas.ts';
import {modelNerveName} from './neuro-3d-mapping.ts';
import {modelNervePathway} from './neuro-pathways.ts';
type Copy={he:string;en:string};
type Site=readonly [number,number];
type View='front'|'back';
type Group='upper'|'spine'|'lower';
const b=(he:string,en:string):Copy=>({he,en});
export const groups=[['upper','כתף ויד','Shoulder & arm'],['spine','צוואר וגב','Neck & back'],['lower','אגן ורגל','Hip & leg']] as const;
export const painPatternTypes=[['local','כאב מקומי','Local pain'],['referred','כאב מוקרן','Referred pain'],['root','כאב רדיקולרי','Radicular pain'],['peripheral','כאב ממקור עצב היקפי','Peripheral nerve pain']] as const;
export const painPatternDefinitions:Record<typeof painPatternTypes[number][0],Copy>={
 local:b('כאב מורגש בסביבת הרקמה המעורבת, למשל שריר או גיד. המיקום לא מזהה לבדו את הרקמה הפגועה.','Pain is felt near the involved tissue, for example a muscle or tendon. Location alone does not identify injured tissue.'),
 referred:b('כאב מורגש באזור אחר ממקורו, ללא הכרח לפגיעה בעצב.','Pain is felt away from its source without necessarily involving a nerve lesion.'),
 root:b('כאב הנובע מגירוי של שורש עצב או הגנגליון שלו עשוי להתפשט לגפה; אינו תמיד עוקב במדויק אחרי דרמטום.','Pain from irritation of a nerve root or its ganglion may extend into a limb; it need not precisely follow a dermatome.'),
 peripheral:b('פגיעה או מחלה בעצב היקפי עשויה לגרום לכאב או שינוי תחושה באזור העצבוב. נדרשת הערכה מקצועית.','Peripheral nerve injury or disease may cause pain or sensory changes in its distribution. Professional evaluation is needed.')
};
type Example={id:string;group:Group;kind:typeof painPatternTypes[number][0];name:Copy;description:Copy;view:View;source:Site;felt:readonly Site[];sourceUrl:string;root?:string;nerve?:string};
const niams='https://www.niams.nih.gov/health-topics/sports-injuries';
const cuff='https://www.orthoinfo.org/en/diseases--conditions/shoulder-impingementrotator-cuff-tendinitis/';
const disc='https://www.orthoinfo.org/en/diseases--conditions/herniated-disk-in-the-lower-back/';
const carpal='https://www.orthoinfo.org/en/diseases--conditions/carpal-tunnel-syndrome/';
export const patternExamples:readonly Example[]=[
 {id:'shoulder-local',group:'upper',kind:'local',name:b('דוגמה: כאב מקומי בכתף','Example: local shoulder pain'),description:b('כאב סביב הכתף יכול להיות מקומי. הסימון אינו קובע אם המקור שריר, גיד או מפרק.','Pain around the shoulder may be local. The marker does not determine whether its source is muscle, tendon or joint.'),view:'front',source:[143,80],felt:[[143,80]],sourceUrl:cuff},
 {id:'shoulder-referred',group:'upper',kind:'referred',name:b('דוגמה: כתף וזרוע עליונה','Example: shoulder & upper arm'),description:b('כאב שמקורו באזור הכתף יכול להיות מורגש גם בזרוע העליונה. אין בכך הוכחה לפגיעה עצבית.','Shoulder-origin pain can also be felt in the upper arm. That alone is not evidence of a nerve lesion.'),view:'front',source:[143,80],felt:[[151,105],[155,122]],sourceUrl:cuff},
 {id:'median-example',group:'upper',kind:'peripheral',name:b('דוגמה: תעלה קרפלית','Example: carpal tunnel'),description:b('בדוגמה לימודית העצב התיכון באזור שורש כף היד קשור לתחושה באצבעות מסוימות. לא כל כאב שם נובע מהעצב.','In this example the median nerve at the wrist is associated with sensation in certain fingers. Not all pain there is nerve-related.'),view:'front',source:[173,194],felt:[[173,207],[180,216]],nerve:'median',sourceUrl:carpal},
 {id:'back-local',group:'spine',kind:'local',name:b('דוגמה: כאב גב מקומי','Example: local back pain'),description:b('כאב עשוי להישאר באזור הגב התחתון. אי אפשר להצביע על מקור ספציפי מתוך הסימון לבדו.','Pain may remain in the lower back. The marker alone cannot identify a specific source.'),view:'back',source:[105,156],felt:[[105,156]],sourceUrl:niams},
 {id:'lumbar-root',group:'spine',kind:'root',name:b('דוגמה: שורש מותני וגפה תחתונה','Example: lumbar root & leg'),description:b('כאב רדיקולרי יכול להתפשט מהגב לגפה. נקודות אלה מייצגות דוגמה בלבד ולא מסלול סיבי העצב או גבול דרמטום.','Radicular pain can extend from the back into the leg. These points are an example, not an actual nerve course or dermatome boundary.'),view:'back',source:[105,156],felt:[[124,206],[129,256],[130,325]],root:'L5',sourceUrl:disc},
 {id:'quad-local',group:'lower',kind:'local',name:b('דוגמה: כאב באזור שריר הירך','Example: thigh muscle region'),description:b('כאב מקומי באזור שריר הירך יכול להופיע במאמץ; המיקום אינו מוכיח קרע או סוג פגיעה.','Local pain in the thigh muscle region can occur with exertion; location does not establish a tear or injury type.'),view:'front',source:[123,236],felt:[[123,236]],sourceUrl:niams},
 {id:'achilles-local',group:'lower',kind:'local',name:b('דוגמה: כאב באזור גיד אכילס','Example: Achilles region pain'),description:b('כאב שמורגש מאחורי הקרסול עשוי להיות מקומי באזור הגיד. כאב באזור זה אינו מספיק לאבחון גיד פגוע.','Pain behind the ankle may be local to the tendon region. This location is not sufficient to diagnose tendon injury.'),view:'back',source:[126,353],felt:[[126,353]],sourceUrl:'https://www.orthoinfo.org/en/diseases--conditions/achilles-tendinitis/'},
 {id:'sural-example',group:'lower',kind:'peripheral',name:b('דוגמה: פיזור תחושה סוראלי','Example: sural sensory territory'),description:b('העצב הסוראלי קשור לתחושה בצד האחורי־צדי של השוק ובצד כף הרגל; הסימון מציג אזורי תחושה לדוגמה בלבד.','The sural nerve is associated with sensation over the posterolateral lower leg and lateral foot. Markers are representative sensory sites only.'),view:'back',source:[133,325],felt:[[134,337],[137,365]],nerve:'sural',sourceUrl:'https://www.ncbi.nlm.nih.gov/books/NBK546638/'}
];
export const rootLandmarks=sensoryPoints;
export const painReferences={terminology:'https://www.iasp-pain.org/resources/terminology/',sensory:examSource,safety:'https://www.mayoclinic.org/symptom-checker/low-back-pain-in-adults-adult/related-factors/itt-20009075',sports:niams};
export function broadLearningGroup(area:string|undefined):Group|undefined{
 if(['shoulder','arm','forearm','hand','wrist'].includes(area??''))return 'upper';
 if(['neck','back'].includes(area??''))return 'spine';
 if(['pelvis','thigh','knee','lowerleg','foot','ankle'].includes(area??''))return 'lower';
 return undefined;
}
// These are gross schematic landmarks, not skin polygons or a nerve tracing.
const peripheralSites:Record<string,{view:View;points:readonly Site[]}>={
 median:{view:'front',points:[[171,204],[177,213],[184,215]]},ulnar:{view:'front',points:[[188,208],[192,207]]},radial:{view:'back',points:[[174,204]]},
 'lateral-femoral-cutaneous':{view:'front',points:[[133,220],[137,248]]},saphenous:{view:'front',points:[[111,308],[112,350]]},
 'superficial-fibular':{view:'front',points:[[127,367],[132,372]]},'deep-fibular':{view:'front',points:[[122,375]]},tibial:{view:'back',points:[]},sural:{view:'back',points:[[135,337],[137,365]]}
};
export function peripheralLearning(id:string){
 const pair=peripheralSensory.find(x=>x[1]===id),sites=peripheralSites[id];if(!pair||!sites)return undefined;
 const n=neuralRegions.find(x=>x.id===pair[0])?.nerves.find(x=>x.id===id);if(!n)return undefined;
 const model=modelNerveName(pair[0],id);
 return {id,region:pair[0],name:n.name,roots:n.roots,description:b(pair[2],pair[3]),pathway:model?modelNervePathway(model):undefined,...sites};
}
export const peripheralOptions=peripheralSensory.map(x=>peripheralLearning(x[1])!);
export function diagramX(x:number,view:View,side:'right'|'left'){return (view==='front'&&side==='right'||view==='back'&&side==='left')?200-x:x;}
