// Deterministic bundle for the dashboard's single-module editor. Explicit dependency graph only.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const read=path=>readFileSync(resolve(root,path),'utf8').replace(/\r\n/g,'\n');
const once=(source,from,to)=>{if(source.split(from).length!==2)throw Error('Module layout changed: '+from);return source.replace(from,()=>to);};
const wrap=(name,body)=>{if(/^\s*(import |export )/m.test(body))throw Error('Unexpected module declaration: '+name);return `const ${name}=(()=>{\n${body}\n})();\n`;};
const auth=wrap('authWorker',once(read('worker/worker-auth-no-domain-candidate.js'),'export default {','return {'));
const orders=wrap('createSandboxOrderApi',once(read('worker/payments/sandbox-order-api.mjs'),'export function createSandboxOrderApi','return function createSandboxOrderApi'));
const progressSchema=wrap('progressSchema',read('src/cloud-save/save-schema.mjs').replace(/\bexport /g,'')+'\nreturn {serializeLocalStorage,deserializeCloudSave,LOCAL_SAVE_KEYS};');
let testProgress=read('src/cloud-save/test-progress.mjs');testProgress=once(testProgress,"import {serializeLocalStorage,deserializeCloudSave,LOCAL_SAVE_KEYS} from './save-schema.mjs';",'const {serializeLocalStorage,deserializeCloudSave,LOCAL_SAVE_KEYS}=progressSchema;');
const progress=wrap('testProgress',testProgress.replace(/\bexport /g,'')+'\nreturn {validateTestProgress};');
let progressApi=read('worker/sandbox/test-progress-api.mjs');progressApi=once(progressApi,"import {validateTestProgress} from '../../src/cloud-save/test-progress.mjs';",'const {validateTestProgress}=testProgress;');progressApi=wrap('testProgressApi',once(progressApi,'export async function testProgressApi','return async function testProgressApi'));
let sandbox=read('worker/sandbox-worker.mjs');sandbox=once(sandbox,'import {testProgressApi} from "./sandbox/test-progress-api.mjs";','');sandbox=once(sandbox,'import authWorker from "./worker-auth-no-domain-candidate.js";','');sandbox=once(sandbox,'import {createSandboxOrderApi} from "./payments/sandbox-order-api.mjs";','');sandbox=wrap('sandbox',once(sandbox,'export default {','return {'));
const health=wrap('health',once(read('worker/sandbox/remote-health.mjs'),'export default {','return {'));
let entry=read('worker/sandbox/entry.mjs');entry=once(entry,"import sandbox from '../sandbox-worker.mjs';",'');entry=once(entry,"import health from './remote-health.mjs';",'');
if(/^\s*import /m.test(entry))throw Error('Unexpected entry import');
const output='// Dashboard bundle from isolated sandbox modules; do not deploy to production.\n'+auth+orders+progressSchema+progress+progressApi+sandbox+health+entry;
writeFileSync(resolve(process.argv[2]||'sandbox-dashboard-worker.mjs'),output);
