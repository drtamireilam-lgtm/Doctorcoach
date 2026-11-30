export type TourStep={section:string;target:string;title:string;text:string};
export const fullTourSteps:TourStep[]=[
 {section:'home',target:'',title:'בית',text:'כאן נמצאים האימון הבא שלך, סיכום התקדמות והודעות מהצוות. בטלפון: בית, אימונים, התקדמות, ספרייה וכל הכלים. מידע על הצוות וסיפורי ההתקדמות זמינים במסך ההיכרות הציבורי.'},
 {section:'care',target:'',title:'התיק שלי',text:'בחרו נושא בתיק: פרטים ושאלונים, פציעות, מסמכים, שיקום, התקדמות, הצוות או דיווחים. כל נושא נפתח בנפרד; כפתור החזרה מחזיר לרשימת הנושאים. מנוי ופרטיות נמצאים בהגדרות וחשבון דרך הכפתור הקבוע בראש המסך.'},
 {section:'plan',target:'',title:'התוכנית שלי',text:'התוכנית שנדב הקצה לך ופתיחת האימון נמצאות כאן. בנייה עצמאית זמינה רק במנוי אישי פעיל. אפשר לעדכן מוכנות לפני שמתחילים.'},
 {section:'history',target:'',title:'התקדמות',text:'פתחו את לשונית ההתקדמות בתפריט הראשי. אימונים, ביצועים ו־e1RM, ובאותו אזור גם תזונה ומדידות ודיווחי כאב וטווח תנועה. בחרו את הנושא בשורת הניווט העליונה.'},
 {section:'library',target:'',title:'ספריית תרגילים',text:'פתחו את לשונית הספרייה. חיפוש תרגילים, דגשי ביצוע וסרטוני הדרכה. הוספה עצמאית לתוכנית תלויה במסלול ובהרשאה שלך.'},
 {section:'learn',target:'body-map',title:'אנטומיה ולמידה',text:'בספרייה בחרו אנטומיה ולמידה. בחרו אזור במפת הגוף, פתחו שריר ולמדו על התפקוד והתנועה. אפשר להשתמש גם בכפתורי האזורים שמתחת למפה.'},
 {section:'contact',target:'',title:'יצירת קשר',text:'הודעות לצוות, תורים, משוב וקישורי האינסטגרם מרוכזים כאן. בכל הכלים או בכפתור החיפוש אפשר למצוא כל אזור לפי שמו או פעולה.'},
];
export function navigationTourSteps(_simpleMobile:boolean,_activeWorkout:boolean):TourStep[]{return fullTourSteps;}

export type TourPreference='patient'|'independent'|'unsure'|'review'|'general';
export type IllustratedTourStep=TourStep&{titleEn:string;textEn:string;cover:string};
const illustrated:Record<string,IllustratedTourStep>={
 home:{section:'home',target:'',title:'הבית שלך',titleEn:'Your home',text:'כאן מופיע הצעד הבא שמתאים למצב החשבון שלך. הלוגו תמיד מחזיר לכאן.',textEn:'Your next step reflects your account status. The logo always takes you back here.',cover:'support'},
 care:{section:'care',target:'',title:'התיק האישי',titleEn:'Your personal file',text:'כאן נמצאים השאלון, הדיווחים והמידע האישי. גישה של הצוות תלויה בהרשאות השיתוף שלך.',textEn:'Find your questionnaire, reports and personal information. Team access depends on your sharing permissions.',cover:'consult'},
 contact:{section:'contact',target:'',title:'הצוות והליווי',titleEn:'Your team and support',text:'כאן מרוכזים התורים, ההודעות ודרכי יצירת הקשר עם הצוות.',textEn:'Find appointments, messages and ways to contact the team here.',cover:'support'},
 plan:{section:'plan',target:'',title:'האימונים שלי',titleEn:'My training',text:'תוכנית זמינה לפי ההרשאה שלך. אם אין תוכנית פעילה, אפשר לבדוק מסלול או לפנות לצוות דרך החשבון.',textEn:'Program access depends on your account. If no program is available, check your membership or contact the team.',cover:'training'},
 history:{section:'history',target:'',title:'ההתקדמות שלי',titleEn:'My progress',text:'כאן אפשר לעקוב אחר האימונים ששמרת והמדדים האישיים שלך.',textEn:'Track your saved workouts and personal metrics here.',cover:'progress'},
 library:{section:'library',target:'',title:'ספריית התרגילים',titleEn:'Exercise library',text:'חפשו תרגילים, סרטונים ודגשי ביצוע. תוכן לימודי אינו תוכנית אישית או אישור לאימון.',textEn:'Find exercises, videos and technique guidance. Educational content is not a personal program or exercise clearance.',cover:'exercises'},
 learn:{section:'learn',target:'body-map',title:'אנטומיה ולמידה',titleEn:'Anatomy and learning',text:'בחרו אזור במפת הגוף ולמדו על השרירים והתנועה.',textEn:'Choose an area of the body map to learn about muscles and movement.',cover:'anatomy'},
 messages:{section:'messages',target:'',title:'הודעות לצוות',titleEn:'Team messages',text:'בקשת הבדיקה ממתינה למענה. אין להמתין להודעה באפליקציה במצב חירום. אפשר להמשיך לעיין בתוכן.',textEn:'Your review is pending. In an emergency, do not wait for an app message. You can still explore educational content.',cover:'consult'},
};
export function tourPreference(input:{path:unknown;completed:boolean;blocked:boolean;personal:boolean}):TourPreference{
 if(!input.personal)return 'general';
 if(input.blocked)return 'review';
 if(!input.completed)return 'general';
 return input.path==='patient'||input.path==='independent'||input.path==='unsure'?input.path:'general';
}
export function illustratedTourSteps(preference:TourPreference):IllustratedTourStep[]{
 const sections=preference==='review'?['messages','care','library','home']:preference==='patient'?['home','care','contact','library']:preference==='independent'?['home','plan','library','history']:preference==='unsure'?['home','library','learn','contact']:[];
 return sections.map(section=>illustrated[section]);
}
