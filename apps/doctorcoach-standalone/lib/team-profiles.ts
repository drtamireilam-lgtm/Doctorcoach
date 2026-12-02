// Public team profiles are independent of staff grants and photo publication.
export const teamProfiles=[
 {id:'tamir',visible:true,name:'ד״ר תמיר עילם',nameEn:'Dr. Tamir Eilam',title:'רפואה ותנועה',titleEn:'Medicine and movement',bio:'רופא ומאמן חדר כושר. התאמת פעילות גופנית סביב פציעות וחזרה הדרגתית לאימון.',bioEn:'Physician and fitness trainer. Individually adapted activity around injuries and a gradual return to training.',instagram:'dr.tamireilam'},
 {id:'lior',visible:true,name:'ליאור זליקסון',nameEn:'Lior Zelikson',title:'דיאטן קליני מוסמך',titleEn:'Clinical dietitian',bio:'שותף בצוות DoctorCoach לתזונה קלינית, הערכה תזונתית, מעקב והתאמה אישית בתיאום עם הצוות המטפל. פתיחת ליווי אישי מותנית בהשלמת אימות מקצועי, הרשאה והסכמה.',bioEn:'DoctorCoach clinical nutrition team member, focused on nutritional assessment, follow-up and individualized care in coordination with the care team. Personal care is subject to professional verification, access approval and consent.',instagram:''},
] as const;
export const visibleTeamProfiles=teamProfiles.filter(profile=>profile.visible);
export type PhotoMember='tamir'|'nadav'|'lior';
export const photoMembers:readonly PhotoMember[]=['tamir']; // Do not republish a historical portrait without separate photo approval.
