// Test-only TLS loopback bridge to disposable Worker handlers; no live network.
// A real browser HTTP exchange preserves native WebKit cookie processing.
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';

export async function localPilotTransport(runtime,onError=()=>{}){
 const folder=await mkdtemp(join(tmpdir(),'dc-pilot-tls-'));let server;
 try{
  const keyFile=join(folder,'key.pem'),certFile=join(folder,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-keyout',keyFile,'-out',certFile,'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
  const [key,cert]=await Promise.all([readFile(keyFile),readFile(certFile)]);
  const workerOrigin=runtime.origin;let origin;
  server=createServer({key,cert},async(req,res)=>{
   try{
    const incoming=new URL(req.url,origin);
    if(incoming.origin!==origin||req.headers.host!==new URL(origin).host){res.writeHead(421);res.end();return;}
    const toWorker=new URL(incoming.pathname+incoming.search,workerOrigin);
    if(toWorker.origin!==workerOrigin){res.writeHead(421);res.end();return;}
    const headers=new Headers();
    for(const [name,value] of Object.entries(req.headers)){
     if(value===undefined||['host','connection','content-length','transfer-encoding'].includes(name))continue;
     for(const v of Array.isArray(value)?value:[value]){
      // Map only the precise synthetic loopback origin, leaving other origins
      // intact so the real Worker's origin validation still applies.
      const mapped=name==='origin'&&v===origin?workerOrigin:name==='referer'&&v.startsWith(origin+'/')?workerOrigin+v.slice(origin.length):v;
      headers.append(name,mapped);
     }
    }
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const response=await runtime.fetch(new Request(toWorker,{method:req.method,headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})}));
    // Node emits separate Set-Cookie headers without altering cookie attributes.
    const responseHeaders=Object.fromEntries([...response.headers].filter(([name])=>!['set-cookie','content-length','content-encoding','transfer-encoding','connection'].includes(name)));
    const cookies=response.headers.getSetCookie();if(cookies.length)responseHeaders['set-cookie']=cookies;
    if(responseHeaders.location?.startsWith(workerOrigin+'/'))responseHeaders.location=origin+responseHeaders.location.slice(workerOrigin.length);
    const body=Buffer.from(await response.arrayBuffer());
    res.writeHead(response.status,responseHeaders);res.end(body);
   }catch(error){onError(String(error));if(!res.headersSent)res.writeHead(502);res.end();}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');origin='https://127.0.0.1:'+server.address().port;
  return {origin,async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(folder,{recursive:true,force:true});}};
 }catch(error){server?.close();await rm(folder,{recursive:true,force:true});throw error;}
}
