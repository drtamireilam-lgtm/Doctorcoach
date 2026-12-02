'use client';
import {useState,lazy,Suspense} from 'react';
import {Play} from 'lucide-react';
import {Localize} from './language-provider';
import {WorkspaceLoadBoundary,WorkspaceLoading} from './workspace-load-boundary';
import type {WorkspaceProps} from './training-workspace';
const StartDialog=lazy(()=>import('./training-workspace').then(m=>({default:m.StartDialog})));
export function StartButton({controller,go,wide=false,initialDay}:WorkspaceProps&{wide?:boolean;initialDay?:string}) {
  const [open,setOpen]=useState(false);
  const active=controller.feed.active;
  return <Localize>{<><button className={`button primary ${wide?'wide':''}`} disabled={controller.busy||controller.auth!=='ready'||(!active&&(!controller.plan.length||!controller.access?.canStart))} onClick={async()=>{if(active){go('workout');return;}if(await controller.refresh())setOpen(true);}}><Play size={18}/>{active?'המשך האימון הפעיל':'התחלת אימון'}</button>{open&&<WorkspaceLoadBoundary><Suspense fallback={<WorkspaceLoading/>}><StartDialog controller={controller} go={go} initialDay={initialDay} onClose={()=>setOpen(false)}/></Suspense></WorkspaceLoadBoundary>}</>}</Localize>;
}
