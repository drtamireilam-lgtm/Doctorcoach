// Only the owner has a public profile. Historical identifiers and stored records remain supported.
export const teamProfiles=[
 {id:'tamir',visible:true,name:'ד״ר תמיר עילם',nameEn:'Dr. Tamir Eilam',title:'רפואה ותנועה',titleEn:'Medicine and movement',bio:'רופא ומאמן חדר כושר. התאמת פעילות גופנית סביב פציעות וחזרה הדרגתית לאימון.',bioEn:'Physician and fitness trainer. Individually adapted activity around injuries and a gradual return to training.',instagram:'dr.tamireilam'},
] as const;
export const visibleTeamProfiles=teamProfiles.filter(profile=>profile.visible);
export type PhotoMember='tamir'|'nadav'|'lior';
export const photoMembers:readonly PhotoMember[]=visibleTeamProfiles.map(profile=>profile.id);
