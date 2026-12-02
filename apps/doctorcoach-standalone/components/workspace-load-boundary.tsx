'use client';
import {Component,type ReactNode} from 'react';
import {useLanguage} from './language-provider';
export function WorkspaceLoading(){
 const en=useLanguage().language==='en';
 return <div className="panel care-empty dc-workspace-loading" role="status" aria-live="polite" data-no-translate>{en?'Loading workspace…':'טוענים את סביבת העבודה…'}</div>;
}
class LoadBoundary extends Component<{children:ReactNode;english:boolean},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){if(!this.state.failed)return this.props.children;const en=this.props.english;
  return <div className="panel care-empty" role="alert" data-no-translate><h2>{en?'This workspace could not load':'לא ניתן לטעון את סביבת העבודה'}</h2><p>{en?'Check your connection. You can navigate to another section, or reload after saving any local edits.':'בדקו את החיבור. אפשר לעבור למסך אחר, או לרענן לאחר שמירת העריכות המקומיות.'}</p><button className="button secondary" type="button" onClick={()=>window.location.reload()}>{en?'Reload application':'רענון האפליקציה'}</button></div>;
 }
}
export function WorkspaceLoadBoundary({children}:{children:ReactNode}){return <LoadBoundary english={useLanguage().language==='en'}>{children}</LoadBoundary>;}
