import {readFile,mkdir,copyFile,writeFile,stat} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const required=['world-catalog.js','progression.js','favicon.svg',
  'src/cloud-save/release-account-client.mjs','src/cloud-save/release-profiles.mjs','src/cloud-save/safe-sync.mjs',
  'src/cloud-save/ui/account-ui.mjs','src/cloud-save/ui/bootstrap.mjs','src/cloud-save/ui/panel.css'];
const trigger='<button id="releaseAccountTrigger" type="button" aria-haspopup="dialog" hidden><span><strong>Профиль пилота</strong><small>Войти или продолжить без входа</small></span><b aria-hidden="true">→</b></button>';

// Pure transformation: existing production HTML is never rewritten by this build.
export function renderReleasePreview(source,panel){
  let html=source;
  const once=(from,to)=>{if(html.split(from).length!==2)throw Error('Release preview template changed: '+from);html=html.replace(from,to);};
  once('<html lang="ru">','<html lang="ru" data-release-accounts="preview">');
  once('</head>','<link rel="stylesheet" href="src/cloud-save/ui/panel.css">\n</head>');
  once('<div class="menu-wallet">',trigger+'\n<div class="menu-wallet">');
  once('</body>',panel+'\n<script type="module" src="src/cloud-save/ui/bootstrap.mjs"></script>\n</body>');
  // Disable existing session-only Titan test access in this preview build ONLY.
  once('const TEMPORARY_TITAN_TEST_UNLOCK=true;','const TEMPORARY_TITAN_TEST_UNLOCK=false;');
  if(/\/sandbox\/test-progress|\/sandbox\/orders|localCloudPanel|remotePreviewSession/.test(html))throw Error('Test-only cloud controls forbidden in release preview');
  return html;
}

export async function buildReleasePreview({sourceDir=root,outDir}={}){
  if(typeof outDir!=='string'||!outDir)throw Error('Explicit new output directory required');
  sourceDir=resolve(sourceDir);outDir=resolve(outDir);
  // Refuse existing output rather than ever clearing/replacing user files.
  try{await stat(outDir);throw Error('Output already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
  const source=await readFile(join(sourceDir,'index.html'),'utf8'),panel=await readFile(join(sourceDir,'src/cloud-save/ui/panel.html'),'utf8');
  const html=renderReleasePreview(source,panel);
  for(const p of required)if(!(await stat(join(sourceDir,p))).isFile())throw Error('Missing input: '+p);
  await mkdir(outDir);
  const app=join(outDir,'star-catcher');await mkdir(app);
  await writeFile(join(app,'index.html'),html,'utf8');
  for(const p of required){const dest=join(app,p);await mkdir(dirname(dest),{recursive:true});await copyFile(join(sourceDir,p),dest);}
  return app;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv.length!==4||process.argv[2]!=='--out')throw Error('Usage: node scripts/build-release-preview.mjs --out NEW_DIRECTORY');
  console.log('Isolated preview build:',await buildReleasePreview({outDir:process.argv[3]}));
}
