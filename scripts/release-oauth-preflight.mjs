// Read-only verification for the exact isolated stage. No secret values are
// requested, printed, saved or accepted as CLI arguments.
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {RELEASE_PROFILES} from '../src/cloud-save/release-profiles.mjs';
import {NAMES,DRY_RUN_DB} from './prepare-release-stage.mjs';
const ROOT=fileURLToPath(new URL('../',import.meta.url));
const P=RELEASE_PROFILES.preview,ORIGIN=new URL(P.app).origin;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const keys=(obj,expected)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===expected.length&&expected.every(k=>Object.hasOwn(obj,k));
export const SECRET_NAMES=Object.freeze({
  google:Object.freeze(['RELEASE_GOOGLE_CLIENT_ID','RELEASE_GOOGLE_CLIENT_SECRET']),
  yandex:Object.freeze(['RELEASE_YANDEX_CLIENT_ID','RELEASE_YANDEX_CLIENT_SECRET'])
});
export function validateOAuthStageConfig(config,{configPath,sourceDir=ROOT}={}){
  if(!configPath||!keys(config,['name','compatibility_date','workers_dev','preview_urls','main','vars','d1_databases'])||
    config.name!==NAMES.api||config.compatibility_date!=='2027-01-02'||config.workers_dev!==true||config.preview_urls!==false||
    typeof config.main!=='string'||resolve(dirname(resolve(configPath)),config.main)!==resolve(sourceDir,'worker/release/entry.mjs')||
    !keys(config.vars,['RELEASE_ENABLED','RELEASE_YANDEX_ENABLED','RELEASE_GOOGLE_ENABLED'])||
    config.vars.RELEASE_ENABLED!=='true'||config.vars.RELEASE_YANDEX_ENABLED!=='false'||config.vars.RELEASE_GOOGLE_ENABLED!=='false'||
    !Array.isArray(config.d1_databases)||config.d1_databases.length!==1)throw Error('Stage OAuth configuration rejected');
  const db=config.d1_databases[0];
  if(!keys(db,['binding','database_name','database_id'])||db.binding!=='RELEASE_DB'||db.database_name!==NAMES.database||
    typeof db.database_id!=='string'||!UUID.test(db.database_id)||db.database_id.toLowerCase()===DRY_RUN_DB)throw Error('Stage database configuration rejected');
  return db.database_id;
}
export function checkDbIdentity(list,dbId){
  if(!Array.isArray(list))throw Error('D1 identity check failed');
  const match=list.filter(d=>d.name===NAMES.database);
  if(match.length!==1||match[0].uuid!==dbId||list.filter(d=>d.uuid===dbId).length!==1)throw Error('D1 identity check failed');
}
export function checkSecretNames(list,provider,installed=false){
  if(!Object.hasOwn(SECRET_NAMES,provider)||!Array.isArray(list)||list.some(s=>!s||typeof s.name!=='string'||s.type!=='secret_text'))throw Error('Invalid stage secret metadata');
  const names=list.map(s=>s.name),known=Object.values(SECRET_NAMES).flat();
  if(new Set(names).size!==names.length||names.some(n=>!known.includes(n)))throw Error('Unexpected stage secret names');
  for(const [p,pair] of Object.entries(SECRET_NAMES)){
    const count=pair.filter(n=>names.includes(n)).length;
    if(p===provider){if(count!==(installed?2:0))throw Error('Target pair is not in the expected state; no overwrite');}
    else if(count!==0&&count!==2)throw Error('Other provider pair incomplete');
  }
  return names.length;
}
function cliJson(wrangler,config,args){
  if(!existsSync(wrangler))throw Error('Wrangler executable not found');
  const result=spawnSync(process.execPath,[wrangler,...args,'--config',config],{
    encoding:'utf8',timeout:30000,maxBuffer:1024*1024,env:{...process.env,WRANGLER_SEND_METRICS:'false'},windowsHide:true
  });
  // No raw CLI response is printed even on failure. Only parse public metadata.
  if(result.status!==0)throw Error('Read-only Wrangler check failed');
  try{return JSON.parse(result.stdout);}catch{throw Error('Unexpected Wrangler metadata');}
}
export async function preflight({configPath,wrangler,provider,installed=false}){
  const cfg=resolve(configPath);
  const dbId=validateOAuthStageConfig(JSON.parse(readFileSync(cfg,'utf8')),{configPath:cfg});
  checkDbIdentity(cliJson(resolve(wrangler),cfg,['d1','list','--json']),dbId);
  const count=checkSecretNames(cliJson(resolve(wrangler),cfg,['secret','list','--name',NAMES.api]),provider,installed);
  const r=await fetch(P.api+'/api/auth/providers',{headers:{Origin:ORIGIN},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  const status=await r.json();
  if(r.status!==200||r.headers.get('access-control-allow-origin')!==ORIGIN||
    !keys(status,['yandex','google'])||status.google!==false||status.yandex!==false)throw Error('Live stage providers are not both disabled');
  return {ok:true,provider,installed,secretNames:count,providersDisabled:true};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2),allowed=new Set(['--config','--wrangler','--provider','--expect-installed']),values={};
    for(let i=0;i<args.length;i++){
      const arg=args[i];if(!allowed.has(arg)||Object.hasOwn(values,arg))throw Error('Invalid arguments');
      values[arg]=arg==='--expect-installed'?true:args[++i];
    }
    if(!values['--config']||!values['--wrangler']||!Object.hasOwn(SECRET_NAMES,values['--provider']))throw Error('Provide --config, --wrangler and --provider google|yandex');
    const result=await preflight({configPath:values['--config'],wrangler:values['--wrangler'],provider:values['--provider'],installed:values['--expect-installed']===true});
    console.log('STAGE_OAUTH_PREFLIGHT_OK',JSON.stringify(result));
  }catch{console.error('STAGE_OAUTH_PREFLIGHT_FAILED: no secrets changed. Check stage identity, disabled flags, and existing secret names.');process.exitCode=1;}
}
