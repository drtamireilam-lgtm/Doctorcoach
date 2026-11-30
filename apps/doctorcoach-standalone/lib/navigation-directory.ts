// Task-oriented navigation, independent of access enforcement. Search indexes
// only public route names and the authorized staff destinations supplied by the shell.
export type NavigationLanguage='he'|'en';
export type DirectoryGroup='training'|'progress'|'learning'|'personal'|'team'|'account'|'staff';
export type DirectoryEntry={id:string;group:DirectoryGroup;he:string;en:string;detailHe:string;detailEn:string;keywords:string;icon:string};
export const directoryGroups:{id:DirectoryGroup;he:string;en:string}[]=[
 {id:'training',he:'כלי אימון',en:'Training tools'},
 {id:'progress',he:'כלי מעקב והתקדמות',en:'Progress tools'},
 {id:'learning',he:'כלי תרגול ולמידה',en:'Learning tools'},
 {id:'personal',he:'כלי בריאות ותיק אישי',en:'Personal health tools'},
 {id:'team',he:'כלי קשר ותיאום עם הצוות',en:'Team & appointment tools'},
 {id:'account',he:'כלי חשבון ועזרה',en:'Account & help tools'},
 {id:'staff',he:'כלים לצוות',en:'Staff tools'},
];
export const navigationDirectory:readonly DirectoryEntry[]=[
 {id:'home',group:'training',he:'בית',en:'Home',detailHe:'הצעד הבא שלך ועדכונים',detailEn:'Your next step and updates',keywords:'מסך ראשי ראשית התחלה dashboard',icon:'home'},
 {id:'plan',group:'training',he:'התוכנית שלי',en:'My program',detailHe:'בחירת אימון, תרגילים ובניית תוכנית',detailEn:'Choose a workout, exercises and program builder',keywords:'אימון אימונים תכנית תוכנית סטים משקל rpe workout start training split',icon:'training'},
 {id:'workout',group:'training',he:'המשך אימון פעיל',en:'Resume workout',detailHe:'חזרה לאימון שפתחת',detailEn:'Return to your active workout',keywords:'סט חזרה log session active sets',icon:'play'},
 {id:'judge',group:'training',he:'Powerlifting Judge',en:'Powerlifting Judge',detailHe:'ניתוח סרטוני הרמה ותרגול פקודות שיפוט · ניסיוני ב־LAB',detailEn:'Lift video review and command practice · experimental LAB',keywords:'פאוורליפטינג פאורליפטינג פאוורליפטינג ג׳אדג׳ שופט שיפוט מוט בנץ סקוואט דדליפט powerlifting judge video technique barbell',icon:'judge'},
 {id:'readiness',group:'training',he:'מוכנות לאימון',en:'Workout readiness',detailHe:'בדיקת מוכנות לפני האימון',detailEn:'Check readiness before training',keywords:'אנרגיה עייפות שינה fatigue energy readiness',icon:'readiness'},
 {id:'history',group:'progress',he:'ההתקדמות שלי',en:'My progress',detailHe:'היסטוריית אימונים, גרפים, משקלים ופעילות',detailEn:'Workout history, charts, weights and activity',keywords:'גרף גרפים שיא משקלים תוצאות אירובי צעדים שעון apple health cardio history stats e1rm pr',icon:'progress'},
 {id:'nutrition',group:'progress',he:'תזונה ומדידות',en:'Nutrition & measurements',detailHe:'מדדים אישיים ומעקב תזונה',detailEn:'Personal measurements and nutrition tracking',keywords:'אוכל קלוריות מאקרו תפריט גוף משקל nutrition food measurements',icon:'nutrition'},
 {id:'recovery',group:'progress',he:'שיקום ומעקב כאב',en:'Recovery & pain tracking',detailHe:'דיווחים, כאב וטווחי תנועה',detailEn:'Reports, pain and range of motion',keywords:'כאבים כאב שיקום טווח תנועה פיזיותרפיה rehabilitation pain range rom',icon:'heart'},
 {id:'library',group:'learning',he:'ספריית תרגילים',en:'Exercise library',detailHe:'חיפוש תרגילים ומתיחות לפי אזור וציוד',detailEn:'Find exercises and stretches by area and equipment',keywords:'תרגיל תרגילים מתיחה מתיחות סקוואט בנץ דדליפט squat bench deadlift exercise stretch demonstration',icon:'book'},
 {id:'learn',group:'learning',he:'אנטומיה ולמידה',en:'Anatomy & learning',detailHe:'מפת הגוף, שרירים ותנועה',detailEn:'Body map, muscles and movement',keywords:'שריר שרירים גוף אנטומי מפה מפרק ביומכניקה muscle muscles anatomy body map joint',icon:'anatomy'},
 {id:'videos',group:'learning',he:'סרטוני הדרכה',en:'Instruction videos',detailHe:'הדגמות והסברי ביצוע',detailEn:'Exercise demonstrations and technique explanations',keywords:'וידאו סרטון סרטונים הדגמה טכניקה technique video tutorial',icon:'video'},
 {id:'care',group:'personal',he:'התיק שלי',en:'My file',detailHe:'פרטים אישיים, מסמכים רפואיים והצוות שלי',detailEn:'Personal details, medical documents and my care team',keywords:'תיק פרופיל מסמך מסמכים רפואי בריאות בדיקות medical records file profile',icon:'file'},
 {id:'onboarding',group:'personal',he:'פרטים ושאלון',en:'Details & questionnaire',detailHe:'עדכון פרטים אישיים ושאלון בריאות',detailEn:'Update your details and health questionnaire',keywords:'הרשמה היכרות שאלונים פרופיל intake onboarding registration',icon:'clipboard'},
 {id:'injuries',group:'personal',he:'אימון סביב פציעה',en:'Injury adaptations',detailHe:'תרגילים מותאמים לפי פציעה',detailEn:'Exercise adaptations around an injury',keywords:'פציעות פציעה התאמות החלפה injury modifications',icon:'heart'},
 {id:'messages',group:'team',he:'הודעות לצוות',en:'Team messages',detailHe:'פתיחת ההתכתבות עם הצוות',detailEn:'Open your conversations with the team',keywords:'צאט צ׳אט הודעה הודעות נדב תמיר שירה chat message coach',icon:'messages'},
 {id:'appointments',group:'team',he:'התורים שלי',en:'My appointments',detailHe:'תורים ומפגשים שנקבעו',detailEn:'Scheduled appointments and meetings',keywords:'תור פגישה יומן calendar appointment booking',icon:'calendar'},
 {id:'consult',group:'team',he:'ייעוץ וליווי',en:'Consultation & coaching',detailHe:'ייעוץ רפואי עם ד״ר תמיר עילם וליווי מקצועי',detailEn:'Medical consultation with Dr. Tamir Eilam and coaching',keywords:'רופא נדב תמיר תזונאי ליווי מאמן מחיר consultation doctor coaching',icon:'consult'},
 {id:'contact',group:'team',he:'יצירת קשר',en:'Contact us',detailHe:'כל דרכי הקשר עם DoctorCoach',detailEn:'All ways to contact DoctorCoach',keywords:'טלפון וואטסאפ אינסטגרם whatsapp contact phone',icon:'contact'},
 {id:'pro',group:'team',he:'הכירו את הצוות',en:'Meet the team',detailHe:'נדב, ד״ר תמיר ואנשי הצוות',detailEn:'Nadav, Dr. Tamir and the team',keywords:'אנשי מקצוע מאמנים רופאים professionals team',icon:'users'},
 {id:'stories',group:'team',he:'סיפורי התקדמות',en:'Progress stories',detailHe:'סיפורים שאושרו לשיתוף',detailEn:'Stories approved for sharing',keywords:'סיפורים הצלחה testimonials stories',icon:'progress'},
 {id:'settings',group:'account',he:'הגדרות וחשבון',en:'Settings & account',detailHe:'שפה, תצוגה, התקנה וחשבון',detailEn:'Language, appearance, installation and account',keywords:'יציאה להתנתק כניסה אנגלית עברית מצב כהה צבעים theme language dark light logout settings',icon:'settings'},
 {id:'membership',group:'account',he:'מסלול ומנוי',en:'Membership & plan',detailHe:'מידע על המסלול והמנוי שלך',detailEn:'Your membership and access plan',keywords:'מנוי תשלום חיוב מחיר membership subscription billing',icon:'shield'},
 {id:'privacy',group:'account',he:'פרטיות והסכמות',en:'Privacy & consents',detailHe:'הרשאות, הסכמות ונתונים אישיים',detailEn:'Permissions, consents and personal data',keywords:'מחיקה נתונים פרטיות privacy data consent permissions',icon:'shield'},
 {id:'feedback',group:'account',he:'עזרה ומשוב',en:'Help & feedback',detailHe:'דיווח על תקלה, הצעות ושאלות',detailEn:'Report an issue, make a suggestion or ask for help',keywords:'באג בעיה תמיכה פידבק תקלה support bug feedback help',icon:'help'},
 {id:'team',group:'staff',he:'ניהול מתאמנים',en:'Manage trainees',detailHe:'תיקי מתאמנים, תוכניות ודיווחים',detailEn:'Trainee files, programs and reports',keywords:'לקוחות מטופלים מתאמן clients trainees users coach',icon:'users'},
 {id:'dashboard',group:'staff',he:'לוח הצוות',en:'Team dashboard',detailHe:'משימות ופעילות הצוות',detailEn:'Team tasks and activity',keywords:'משימות צוות staff dashboard queue tasks',icon:'clipboard'},
 {id:'users',group:'staff',he:'ניהול משתמשים והרשאות',en:'Manage users & permissions',detailHe:'משתמשים והרשאות ניהול',detailEn:'Users and management permissions',keywords:'משתמשים הרשאות admin users role',icon:'permissions'},
 {id:'admin',group:'staff',he:'ניהול שירותים',en:'Manage services',detailHe:'הגדרות שירותים וייעוצים',detailEn:'Service and consultation configuration',keywords:'שירותים ניהול admin services',icon:'settings'},
];
const norm=(value:string)=>value.normalize('NFKD').replace(/[\u0591-\u05C7\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function visibleDirectory({staffIds=[],activeWorkout=false,judgeAvailable=false}:{staffIds?:readonly string[];activeWorkout?:boolean;judgeAvailable?:boolean}={}){
 return navigationDirectory.filter(entry=>(entry.group!=='staff'||staffIds.includes(entry.id))&&(entry.id!=='workout'||activeWorkout)&&(entry.id!=='judge'||judgeAvailable));
}
export function searchDirectory(query:string,entries:readonly DirectoryEntry[]){
 const words=norm(query).split(' ').filter(Boolean);if(!words.length)return [...entries];
 return entries.flatMap((entry,index)=>{
  const names=norm(entry.he+' '+entry.en),details=norm(entry.detailHe+' '+entry.detailEn),keywords=norm(entry.keywords);
  const score=words.reduce((n,word)=>n+(names.includes(word)?5:details.includes(word)?3:keywords.includes(word)?1:-100),0);
  return words.every(w=>names.includes(w)||details.includes(w)||keywords.includes(w))?[{entry,score,index}]:[];
 }).sort((a,b)=>b.score-a.score||a.index-b.index).map(x=>x.entry);
}
export function directoryLabel(id:string,language:NavigationLanguage){const entry=navigationDirectory.find(e=>e.id===id);return entry?.[language]??(id==='more'?(language==='he'?'כל הכלים':'All tools'):undefined);}
