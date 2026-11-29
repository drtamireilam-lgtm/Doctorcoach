// Invoke with a local JSON manifest containing locally exported references/traces.
import {readFile,writeFile} from 'node:fs/promises';
import {evaluateReleaseSuite} from '../src/release-evaluation.mjs';
const [input,out]=process.argv.slice(2);if(!out)throw Error('Usage: node scripts/evaluate-release-suite.mjs MANIFEST REPORT');
const report=evaluateReleaseSuite(JSON.parse(await readFile(input,'utf8')));
await writeFile(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({development:report.development,heldOut:report.heldOut,gates:report.gates,trackingAndCycleGatesPassed:report.trackingAndCycleGatesPassed,releaseReady:report.releaseReady},null,2));
