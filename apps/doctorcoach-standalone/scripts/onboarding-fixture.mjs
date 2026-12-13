import {realpath} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {fixtureSocket,listenFixture} from './training-fixture-server.mjs';

export async function startOnboardingServer(root,preferredPort=37868) {
  const server=await createServer({
    configFile:false,root,cacheDir:join(root,'cache'),publicDir:resolve('public'),
    plugins:[react()],resolve:{alias:{'@':resolve('.')}},
    server:{
      ...fixtureSocket(preferredPort),watch:null,
      fs:{allow:[resolve('.'),await realpath('node_modules')]},
    },
  });
  try {
    return {server,origin:await listenFixture(server)};
  } catch(error) {
    await server.close();
    throw error;
  }
}
