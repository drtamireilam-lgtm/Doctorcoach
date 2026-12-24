import vinext from 'vinext';
import {resolveStandaloneBuildTarget} from './build-target.mjs';
export async function standaloneVite(){
 process.env.CLOUDFLARE_CF_FETCH_ENABLED??='false';process.env.WRANGLER_SEND_METRICS??='false';process.env.WRANGLER_WRITE_LOGS??='false';
 const target=resolveStandaloneBuildTarget();
 const {cloudflare}=await import('@cloudflare/vite-plugin');
 return {define:{'process.env.NEXT_PUBLIC_DC_ANATOMY_TARGET':JSON.stringify(target==='isolated-staging'?'isolated-staging':'disabled')},plugins:[vinext(),cloudflare({viteEnvironment:{name:'rsc',childEnvironments:['ssr']},inspectorPort:false,configPath:target==='steps-offline'?'./standalone/wrangler.steps-offline.json':target==='isolated-staging'?'./standalone/wrangler.isolated-staging.json':'./standalone/wrangler.json'})]};
}
