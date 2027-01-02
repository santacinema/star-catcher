// Build an isolated, non-routable Cloudflare dry-run package. Does NOT deploy,
// create D1, register a provider, read credentials, or change any other files.
import {mkdir,stat,writeFile,readFile} from 'node:fs/promises';
import {resolve,relative,join,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildReleasePreview} from './build-release-preview.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
export const NAMES=Object.freeze({
  app:'star-catcher-release-preview',api:'star-catcher-release-api',database:'star-catcher-release-preview-db'
});
export const DRY_RUN_DB='00000000-0000-4000-8000-000000000000';
const common=Object.freeze({compatibility_date:'2027-01-02',workers_dev:false,preview_urls:false});
const portable=p=>p.split(sep).join('/');
export function stageConfigs({sourceDir=root,outDir}){
  if(typeof outDir!=='string'||!outDir)throw Error('Explicit new output directory required');
  const main=portable(relative(resolve(outDir),resolve(sourceDir,'worker/release/entry.mjs')));
  if(!main||main.includes(':'))throw Error('Stage directory must be on the same filesystem');
  return {
    preview:{name:NAMES.app,...common,assets:{directory:'./assets',html_handling:'force-trailing-slash',not_found_handling:'none'}},
    api:{name:NAMES.api,...common,main,
      vars:{RELEASE_ENABLED:'false',RELEASE_YANDEX_ENABLED:'false',RELEASE_GOOGLE_ENABLED:'false'},
      d1_databases:[{binding:'RELEASE_DB',database_name:NAMES.database,database_id:DRY_RUN_DB}]}
  };
}
export async function prepareReleaseStage({sourceDir=root,outDir}){
  const config=stageConfigs({sourceDir,outDir});
  outDir=resolve(outDir);sourceDir=resolve(sourceDir);
  try{await stat(outDir);throw Error('Output already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
  await stat(join(sourceDir,'worker/release/entry.mjs'));
  const sql=await readFile(join(sourceDir,'worker/release/schema.sql'),'utf8');
  if(!sql.includes("INSERT INTO release_identity VALUES ('star-catcher-release-preview-v1')"))throw Error('Release schema marker missing');
  await mkdir(outDir);
  await buildReleasePreview({sourceDir,outDir:join(outDir,'assets')});
  await writeFile(join(outDir,'assets','_headers'),`/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Cache-Control: no-store
  Content-Security-Policy: frame-ancestors 'none'; base-uri 'none'; object-src 'none'
  X-Robots-Tag: noindex, nofollow
`);
  for(const [name,value] of Object.entries(config))await writeFile(join(outDir,name+'.wrangler.json'),JSON.stringify(value,null,2)+'\n');
  await writeFile(join(outDir,'DO-NOT-DEPLOY.txt'),[
    'LOCAL DRY RUN ONLY. workers_dev and preview_urls are false.',
    'All account/provider flags are disabled. The D1 UUID is a dummy, NOT an actual database.',
    'Only run Wrangler with --dry-run. No remote migrations.',
    'For a real stage, independently confirm absent/exact Worker names and a new dedicated D1, use its verified UUID, and review routes and credentials separately.',
    'Never substitute an existing preview, production database or real OAuth credential.'
  ].join('\n')+'\n');
  return outDir;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv.length!==4||process.argv[2]!=='--out')throw Error('Usage: node scripts/prepare-release-stage.mjs --out NEW_DIRECTORY');
  console.log('Non-routable, disabled dry-run package:',await prepareReleaseStage({outDir:process.argv[3]}));
}
