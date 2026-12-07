'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {visibleTeamProfiles,photoMembers} from '../lib/team-profiles';
import type {TeamPhoto} from '../lib/team-photo-store';
import {useCareResource} from '../hooks/use-care';
import {useLanguage} from './language-provider';
export function TeamPortrait({photo,name,initials,fallback}:{photo?:TeamPhoto;name:string;initials:string;fallback?:ReactNode}){
 const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[photo?.url]);
 return photo?.url&&!failed?<img className="team-portrait" src={photo.url} alt={name} loading="lazy" onError={()=>setFailed(true)}/>:<div className="team-portrait team-portrait-placeholder" aria-hidden="true">{fallback??initials}</div>;
}
export function TeamProfiles(){
 const photos=useCareResource<{photos:TeamPhoto[]}>('/api/team-photos'),english=useLanguage().language==='en';
 return <section className="team-grid owner-profile-grid" aria-label={english?'DoctorCoach care team':'צוות DoctorCoach'}>{visibleTeamProfiles.map(member=><article className="team-card" key={member.id}>
  <TeamPortrait photo={photoMembers.includes(member.id)?photos.data?.photos.find(photo=>photo.memberId===member.id):undefined} name={english?member.nameEn:member.name} initials={member.id==='lior'?'LZ':'TE'}/>
  <div className="owner-profile-copy"><span>{english?member.titleEn:member.title}</span><h2>{english?member.nameEn:member.name}</h2><p>{english?member.bioEn:member.bio}</p><a className="button primary" href={member.id==='lior'?'#nutrition':'#consult'}>{member.id==='lior'?(english?'Nutrition care':'למרכז התזונה'):(english?'Book a consultation':'לתיאום ייעוץ')}</a></div>
 </article>)}</section>;
}
