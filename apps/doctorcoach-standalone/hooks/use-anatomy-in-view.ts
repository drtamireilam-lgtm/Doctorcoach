'use client';
import {useEffect,useState,type RefObject} from 'react';
/** Keep playback state while a viewer is off screen, but stop its frame loop. */
export function useAnatomyInView<T extends HTMLElement>(ref:RefObject<T|null>,ready:boolean){
 const [inView,setInView]=useState(true);
 useEffect(()=>{
  setInView(true);
  if(!ready||!ref.current||typeof IntersectionObserver==='undefined')return;
  const node=ref.current,observer=new IntersectionObserver(entries=>{
   const entry=entries.find(x=>x.target===node);if(entry)setInView(entry.isIntersecting);
  },{rootMargin:'120px 0px'});
  observer.observe(node);return()=>observer.disconnect();
 },[ref,ready]);
 return inView;
}
