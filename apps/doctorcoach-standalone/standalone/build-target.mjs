// Steps LAB has an offline-only artifact, distinct from the shared staging
// build and its motion research assets. Conflicting switches fail closed.
export function resolveStandaloneBuildTarget(env=process.env){
 const steps=env.DC_STEPS_LAB_OFFLINE_BUILD==='true';
 const staging=env.DC_ISOLATED_STAGING_BUILD==='true';
 if(steps&&staging)throw Error('Steps offline and shared staging builds are mutually exclusive');
 return steps?'steps-offline':staging?'isolated-staging':'default';
}
