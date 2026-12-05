import type {AnatomyModel} from './anatomy-models.ts';
import type {JointSide} from './anatomy-joint-movements.ts';
export const jointRoles=['primary','assist','stabilize'] as const;
export type JointMuscleRole=typeof jointRoles[number];
export type JointRoleFilter='all'|JointMuscleRole;
type Copy={he:string;en:string};
export const jointRoleLabels:Record<JointMuscleRole,Copy>={primary:{he:'שרירים עיקריים',en:'Prime movers'},assist:{he:'שרירי עזר',en:'Synergists'},stabilize:{he:'מייצבים בהקשר',en:'Contextual stabilizers'}};
export const jointRoleColors:Record<JointMuscleRole,number>={primary:0xffb347,assist:0x49d2bb,stabilize:0x89adff};
type Entry={slug:string;role:JointMuscleRole;part?:Copy};
type Profile={entries:readonly Entry[];view:'front'|'back';note?:Copy;source:string};
const list=(s:string,role:JointMuscleRole)=>s.split(' ').filter(Boolean).map(slug=>({slug,role}));
const b=(he:string,en:string):Copy=>({he,en});
const upper='https://openstax.org/books/anatomy-and-physiology/pages/11-5-muscles-of-the-pectoral-girdle-and-upper-limbs';
const lower='https://openstax.org/books/anatomy-and-physiology-2e/pages/11-6-appendicular-muscles-of-the-pelvic-girdle-and-lower-limbs';
const cuff='supraspinatus infraspinatus teres-minor subscapularis';
const cuffRef='https://www.ncbi.nlm.nih.gov/books/NBK441844/';
const make=(primary:string,assist:string,stabilize:string,view:'front'|'back',source:string,note?:Copy,parts:Record<string,Copy>={}):Profile=>{
 const entries=[...list(primary,'primary'),...list(assist,'assist'),...list(stabilize,'stabilize')].filter((e,i,a)=>a.findIndex(x=>x.slug===e.slug)===i).map(e=>({...e,...parts[e.slug]?{part:parts[e.slug]}:{}}));
 return {entries,view,source,note};
};
const shoulderNote=b('בתנועות אלה השרוול המסובב מסייע גם לייצוב ראש הזרוע. התפקידים תלויים בזווית; תנועת השכמה אינה מונפשת במודל.','The cuff also contributes to humeral-head stability. Roles depend on angle; scapular motion is not animated.');
const wristNote=b('כאשר שורש כף היד מוחזק יציב, שרירי האמה עשויים לסייע לייצוב. אין כאן חישוב כיווץ או פעילות.','When the wrist is held steady, forearm muscles may help stabilize it. No contraction or activity is calculated.');
const hipNote=b('התפקידים תלויים במנח הירך ובנשיאת משקל; זו דוגמת תנועה מבודדת.','Roles depend on hip position and weight-bearing; this is an isolated-motion example.');
const anterior={deltoid:b('סיבים קדמיים; המודל מציג את השריר השלם.','Anterior fibres; the mesh shows the whole muscle.')};
const posterior={deltoid:b('סיבים אחוריים; המודל מציג את השריר השלם.','Posterior fibres; the mesh shows the whole muscle.')};
const gluteAnterior={'gluteus-medius':b('סיבים קדמיים; המודל מציג את השריר השלם.','Anterior fibres; the mesh shows the whole muscle.'),'gluteus-minimus':b('תרומה תלויה בזווית; המודל מציג את השריר השלם.','Angle-dependent contribution; whole-muscle mesh.')};
const ham='biceps-femoris-long-head biceps-femoris-short-head semitendinosus semimembranosus';
const quad='rectus-femoris vastus-medialis vastus-lateralis vastus-intermedius';
const wristExt='extensor-carpi-radialis-longus extensor-carpi-radialis-brevis extensor-carpi-ulnaris';
/** Qualitative anatomy of the named action, not phase-dependent EMG, force,
 * a complete recruitment list or a validated muscle-deformation model. */
export const jointMuscleProfiles:Readonly<Record<string,Profile>>={
 'shoulder-flexion':make('deltoid','pectoralis-major coracobrachialis',cuff,'front',cuffRef,shoulderNote,{...anterior,'pectoralis-major':b('החלק הבריחי תורם לכפיפה; מודל שריר שלם.','Clavicular portion contributes; whole-muscle mesh.')}),
 'shoulder-extension':make('latissimus-dorsi deltoid','teres-major triceps-brachii',cuff,'back',cuffRef,shoulderNote,{...posterior,'triceps-brachii':b('הראש הארוך בלבד תורם בכתף; מודל שריר שלם.','Long head contributes at shoulder; whole-muscle mesh.')}),
 'shoulder-abduction':make('deltoid supraspinatus','','infraspinatus teres-minor subscapularis serratus-anterior trapezius','front',cuffRef,shoulderNote,{deltoid:b('בעיקר סיבים אמצעיים; מודל שריר שלם.','Mainly middle fibres; whole-muscle mesh.'),'serratus-anterior':b('תמיכה בתנועת השכמה; לא מניע ישיר של מפרק הזרוע.','Supports scapular mechanics, not a direct glenohumeral mover.'),trapezius:b('תמיכה בתנועת השכמה; לא מניע ישיר של מפרק הזרוע.','Supports scapular mechanics, not a direct glenohumeral mover.')}),
 'shoulder-adduction':make('pectoralis-major latissimus-dorsi teres-major','coracobrachialis',cuff,'front',upper,shoulderNote),
 'shoulder-internal-rotation':make('subscapularis','pectoralis-major latissimus-dorsi teres-major deltoid','supraspinatus infraspinatus teres-minor','front',cuffRef,shoulderNote,anterior),
 'shoulder-external-rotation':make('infraspinatus teres-minor','deltoid','subscapularis supraspinatus','back',cuffRef,shoulderNote,posterior),
 'elbow-flexion':make('brachialis biceps-brachii','brachioradialis','','front',upper,b('תרומת הבייספס תלויה במנח האמה.','Biceps contribution depends on forearm position.')),
 'elbow-extension':make('triceps-brachii','anconeus','','back',upper),
 'forearm-pronation':make('pronator-teres pronator-quadratus','','','front',upper),
 'forearm-supination':make('supinator biceps-brachii','','','front',upper,b('תרומת הבייספס תלויה בזווית המרפק ובעומס.','Biceps contribution depends on elbow angle and load.')),
 'wrist-flexion':make('flexor-carpi-radialis flexor-carpi-ulnaris','palmaris-longus flexor-digitorum-superficialis flexor-digitorum-profundus','','front',upper),
 'wrist-extension':make(wristExt,'extensor-digitorum','','back',upper),
 'wrist-radial-deviation':make('flexor-carpi-radialis extensor-carpi-radialis-longus extensor-carpi-radialis-brevis','abductor-pollicis-longus','','front',upper),
 'wrist-ulnar-deviation':make('flexor-carpi-ulnaris extensor-carpi-ulnaris','','','front',upper),
 'fingers-flexion':make('flexor-digitorum-superficialis flexor-digitorum-profundus','lumbricals-of-hand dorsal-interossei palmar-interossei',wristExt,'front',upper,wristNote,{'lumbricals-of-hand':b('כפיפת MCP, לא כפיפת מפרקי IP.','MCP flexion, not IP flexion.'),'dorsal-interossei':b('כפיפת MCP בלבד בהקשר זה.','MCP flexion only in this context.'),'palmar-interossei':b('כפיפת MCP בלבד בהקשר זה.','MCP flexion only in this context.')}),
 'fingers-extension':make('extensor-digitorum','lumbricals-of-hand dorsal-interossei palmar-interossei','','back',upper,b('השרירים הפנימיים מסייעים ליישור IP דרך מנגנון היישור.','Intrinsic muscles assist IP extension through the extensor mechanism.')),
 'fingers-abduction':make('dorsal-interossei abductor-digiti-minimi','','','back',upper),
 'fingers-adduction':make('palmar-interossei','','','front',upper),
 'hip-flexion':make('iliacus psoas-major','rectus-femoris sartorius tensor-fasciae-latae','','front',lower,hipNote),
 'hip-extension':make('gluteus-maximus','biceps-femoris-long-head semitendinosus semimembranosus','','back',lower,hipNote),
 'hip-abduction':make('gluteus-medius gluteus-minimus','tensor-fasciae-latae','','back',lower,hipNote),
 'hip-adduction':make('adductor-longus adductor-brevis adductor-magnus','gracilis pectineus','','front',lower,hipNote),
 'hip-internal-rotation':make('gluteus-medius gluteus-minimus','tensor-fasciae-latae','','front',lower,hipNote,gluteAnterior),
 'hip-external-rotation':make('gluteus-maximus piriformis obturator-internus obturator-externus quadratus-femoris','superior-gemellus inferior-gemellus','','back',lower,hipNote),
 'knee-flexion':make(ham,'gastrocnemius sartorius gracilis','popliteus','back',lower,b('הפופליטאוס משתתף גם בתחילת כפיפה וביציבות אחורית־צידית.','Popliteus also contributes to unlocking and posterolateral stability.')),
 'knee-extension':make(quad,'','','front',lower),
 'ankle-dorsiflexion':make('tibialis-anterior','extensor-digitorum-longus extensor-hallucis-longus fibularis-tertius','','front',lower),
 'ankle-plantarflexion':make('gastrocnemius soleus','tibialis-posterior flexor-digitorum-longus flexor-hallucis-longus fibularis-longus fibularis-brevis','','back',lower),
 'toes-flexion':make('flexor-digitorum-longus flexor-hallucis-longus','flexor-digitorum-brevis flexor-hallucis-brevis','','front',lower),
 'toes-extension':make('extensor-digitorum-longus extensor-hallucis-longus','extensor-digitorum-brevis extensor-hallucis-brevis','','front',lower)
};
export function muscleRoleMap(model:AnatomyModel,id:string,side:JointSide){
 const entries=jointMuscleProfiles[id]?.entries??[],roles=new Map<string,JointMuscleRole>();
 for(const s of model.structures){if(s.layer!=='muscle'||side!=='both'&&s.side!==side)continue;const entry=entries.find(e=>e.slug===s.learningId);if(entry)roles.set(s.id,entry.role);}
 return roles;
}
export function jointRoleCoverage(model:AnatomyModel,id:string,side:JointSide){
 const roles=muscleRoleMap(model,id,side);
 return (jointMuscleProfiles[id]?.entries??[]).map(entry=>({...entry,represented:model.structures.some(s=>s.learningId===entry.slug&&roles.has(s.id))}));
}
export function roleVisibleIds(roles:ReadonlyMap<string,JointMuscleRole>,filter:JointRoleFilter){return [...roles].filter(([,role])=>filter==='all'||role===filter).map(([id])=>id);}
