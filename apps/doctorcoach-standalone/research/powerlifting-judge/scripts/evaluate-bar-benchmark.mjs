import {readFile,writeFile} from 'node:fs/promises';
import {evaluateBarBenchmark} from '../src/bar-benchmark.mjs';
const [referenceFile,traceFile,out]=process.argv.slice(2);if(!referenceFile||!traceFile||!out)throw Error('Usage: node scripts/evaluate-bar-benchmark.mjs reference.json trace.json local-report.json');
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const report=evaluateBarBenchmark(await read(referenceFile),await read(traceFile));
await writeFile(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({counts:report.counts,metrics:report.metrics,thresholds:report.thresholds},null,2));
