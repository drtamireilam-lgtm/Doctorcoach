'use client';
import {lazy,Suspense,useState} from 'react';
import {MessageSquarePlus,X} from 'lucide-react';
import {Localize} from './language-provider';
import {Dialog,DialogContent,DialogTitle,DialogDescription,DialogClose} from './ui/dialog';
import {WorkspaceLoadBoundary,WorkspaceLoading} from './workspace-load-boundary';

export const FeedbackWorkspace=lazy(()=>import('./community-workspace').then(m=>({default:m.FeedbackWorkspace})));
export const StoriesWorkspace=lazy(()=>import('./community-workspace').then(m=>({default:m.StoriesWorkspace})));

export function HomeStories(){
 return <section className="home-stories">
  <WorkspaceLoadBoundary><Suspense fallback={<WorkspaceLoading/>}>
   <StoriesWorkspace preview/>
  </Suspense></WorkspaceLoadBoundary>
 </section>;
}

// Keep the trigger and close control usable even while the form is downloading.
export function FeedbackButton({context,displayContext,section,bodyRegion}:{context:string;displayContext?:string;section?:string;bodyRegion?:string}){
 const [open,setOpen]=useState(false);
 return <Localize><>
  <button className="button secondary contextual-feedback" onClick={()=>setOpen(true)}><MessageSquarePlus size={17}/>משהו לא ברור? הצעה לשיפור</button>
  <Dialog open={open} onOpenChange={setOpen}>
   <DialogContent className="dc-dialog feedback-dialog" dir="rtl" showCloseButton={false}>
    <DialogClose className="install-close" aria-label="סגירה"><X size={18}/></DialogClose>
    <DialogTitle>המשוב שלך עוזר לנו לשפר</DialogTitle>
    <DialogDescription>{displayContext??context}</DialogDescription>
    {open&&<WorkspaceLoadBoundary><Suspense fallback={<WorkspaceLoading/>}>
     <FeedbackWorkspace context={context} initialSection={section} initialRegion={bodyRegion} compact/>
    </Suspense></WorkspaceLoadBoundary>}
   </DialogContent>
  </Dialog>
 </></Localize>;
}
