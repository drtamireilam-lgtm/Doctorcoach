/** Resolve only canonical library IDs; hash data never changes permissions or programs. */
export function readExerciseSelection(hash:string,ids:ReadonlySet<string>):string|null{
 const [section,query]=hash.replace(/^#/,'').split('?');
 if(section!=='library')return null;
 const id=new URLSearchParams(query??'').get('exercise');
 return id&&ids.has(id)?id:null;
}

/** Only public catalog IDs may cross the sign-in boundary. */
export function exerciseReturnPath(section:string,selected:string|null,catalog:readonly {id:string}[]):string{
 if(section==='library'&&selected&&catalog.some(entry=>entry.id===selected)){
  return '/#library?exercise='+encodeURIComponent(selected);
 }
 return '/#'+section;
}
