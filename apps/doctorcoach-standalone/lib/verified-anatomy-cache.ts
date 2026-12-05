/** Page-memory cache for immutable, validated public anatomy assets only.
 * Separate copies prevent a renderer from changing the retained bytes. No GPU
 * objects, account data, storage, or promises shared across abort boundaries. */
export function createVerifiedAnatomyCache<Key extends object>(maxBytes:number,maxEntries=2){
 const entries=new Map<Key,ArrayBuffer>();let total=0;
 function remove(key:Key){const existing=entries.get(key);if(existing){total-=existing.byteLength;entries.delete(key);}}
 function check(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Aborted','AbortError');}
 return {
  async load(key:Key,signal:AbortSignal,produce:()=>Promise<ArrayBuffer>){
   check(signal);
   const retained=entries.get(key);
   if(retained){entries.delete(key);entries.set(key,retained);return {bytes:retained.slice(0),hit:true};}
   const bytes=await produce();check(signal);
   if(bytes.byteLength<=maxBytes&&maxEntries>0){
    remove(key);
    while(entries.size&&(total+bytes.byteLength>maxBytes||entries.size>=maxEntries))remove(entries.keys().next().value!);
    entries.set(key,bytes.slice(0));total+=bytes.byteLength;
   }
   return {bytes,hit:false};
  },
  stats(){return {entries:entries.size,bytes:total};}
 };
}
