import type {ReportMetric,ReportRow,SmartReport} from './smart-reports.ts';
export type ReportLanguage='he'|'en';
const titles:Record<ReportMetric,[string,string]>={attendance:['התמדה ותכנון','Consistency & scheduling'],strength:['ביצועי כוח','Strength performance'],cardio:['סיבולת','Endurance'],recovery:['התאוששות מדווחת','Reported recovery'],goals:['יעדים והישגים','Goals & achievements'],rehab:['מדידות שיקום','Recovery measurements']};
export const reportSectionTitle=(m:ReportMetric,l:ReportLanguage)=>titles[m][l==='en'?1:0];
export const reportTitle=(r:SmartReport,l:ReportLanguage)=>r.kind==='rehab'?l==='en'?'Rehabilitation progress report':'דוח התקדמות בשיקום':l==='en'?'Training progress report':'דוח התקדמות באימונים';
export const reportNum=(v:number|null,l:ReportLanguage)=>v===null?'—':new Intl.NumberFormat(l==='en'?'en-GB':'he-IL',{maximumFractionDigits:2}).format(v);
const unit=(u:string,l:ReportLanguage)=>({kg:l==='en'?'kg':'ק״ג',min:l==='en'?'min':'דק׳',m:l==='en'?'m':'מ׳',h:l==='en'?'h':'שעות',score:'/10',deg:'°',count:''}[u]??'');
export function reportValue(v:number|null,row:ReportRow,l:ReportLanguage,count?:number){
 const n=reportNum(v,l),u=unit(row.unit,l);
 return v===null?n:n+(u?(row.unit==='score'||row.unit==='deg'?u:' '+u):'')+(count!==undefined?' ('+count+' '+(l==='en'?'obs.':'מדידות')+')':'');
}
export function reportNotes(r:SmartReport,l:ReportLanguage){
 const t=(h:string,e:string)=>l==='en'?e:h,notes=[t('נתונים מתועדים בלבד. ערך חסר אינו אפס. הדוח אינו קביעה רפואית, אישור לפעילות או המלצה לשינוי תוכנית.','Recorded data only. Missing values are not zero. This report is not a medical assessment, clearance or prescription.')];
 if(r.scope==='coached')notes.push(t('דוח מאמן: רק התוכנית הפעילה ששויכה על ידך; אימונים עצמאיים, אירובי ונתונים רפואיים אינם כלולים.','Coach report: only your current assigned program; private sessions, cardio and medical information excluded.'));
 if(r.metrics.includes('attendance'))notes.push(t('התכנון נספר לפי מועדים שחלפו; אין בכך הוכחה שאימון לא בוצע.','Scheduled days are counted after they elapse; missing records do not prove a missed workout.'));
 if(r.metrics.includes('strength'))notes.push(t('משקל מרבי מתועד בסט שבוצע, לא e1RM. הגרף מציג נקודות שנשמרו בלבד.','Best recorded load in a completed set, not e1RM. The chart shows recorded observations only.'));
 if(r.metrics.includes('goals'))notes.push(t('יעדים: לפי הגדרות יעד פעילות שנשמרו ולא שונו אחרי סוף התקופה. לא שחזור גרסאות היסטורי.','Goals use active saved definitions not modified after the end of the period, not historical versions.'));
 if(r.kind==='rehab')notes.push(t('ממוצעי מדידות מוצגים בנפרד לפי אירוע מעקב, תנועה, צד ומועד ביחס לאימון.','Measurement means are separated by episode, movement, side and timing relative to exercise.'));
 if(r.current.days!==r.previous.days)notes.push(t('התקופות אינן שוות באורכן; לא מוצג הפרש ישיר.','Periods have different lengths; direct differences are withheld.'));
 if(r.sections.some(s=>s.partial))notes.push(t('חלק מהנתונים חורגים ממגבלות הדוח. אין להסיק מנתונים חלקיים על כלל התקופה.','Some data exceed report limits. Partial values do not describe the entire period.'));
 return notes;
}
