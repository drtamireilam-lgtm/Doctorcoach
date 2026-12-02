'use client';
import {useEffect,useState} from 'react';
import {Localize} from './language-provider';
export function LaunchSplash(){const [visible,setVisible]=useState(false);useEffect(()=>{try{if(sessionStorage.getItem('doctorcoach-launch-v2'))return;sessionStorage.setItem('doctorcoach-launch-v2','1');}catch{}setVisible(true);const timer=setTimeout(()=>setVisible(false),window.matchMedia('(prefers-reduced-motion: reduce)').matches?200:1800);return()=>clearTimeout(timer);},[]);return visible?<Localize>{<div className="dc-splash" aria-hidden="true"><img src="/branding/doctorcoach-drc-v1.webp" alt=""/><svg viewBox="0 0 300 50"><path d="M0 26H85L97 17L107 35L121 3L137 47L148 26H300"/></svg><span>רפואה. אימון. התקדמות.</span></div>}</Localize>:null;}
