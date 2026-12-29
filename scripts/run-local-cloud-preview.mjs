// Loopback-only developer harness with ephemeral D1 and synthetic accounts.
import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {Miniflare} from 'miniflare';
import worker from '../worker/sandbox/entry.mjs';
const root=resolve(import.meta.dirname,'..');
const routes=new Set(['/api/me','/api/save','/api/logout']);
const seedFiles=['worker/sandbox/bootstrap-auth.sql','worker/migrations/0002_auth_rate_limits.sql','worker/migrations/0003_player_saves.sql','worker/migrations/0004_payment_sandbox.sql','worker/sandbox/identity.sql','worker/sandbox/seed-catalog.sql'];
const common={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
function reject(res,status){res.writeHead(status,{...common,'Content-Type':'application/json'});res.end(JSON.stringify({error:'local_preview_rejected'}));}
async function boundedBody(req){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>32768)throw Error('Body too large');chunks.push(chunk);}return Buffer.concat(chunks);}
export async function createLocalCloudPreview(){
 const temp=mkdtempSync(join(tmpdir(),'star-catcher-cloud-preview-'));let mf,server;
 try{
  const htmlPath=join(temp,'preview.html');execFileSync(process.execPath,[join(root,'scripts/build-portable-preview.mjs'),htmlPath,'--local-cloud']);const html=readFileSync(htmlPath);
  mf=new Miniflare({host:'127.0.0.1',port:0,telemetry:{enabled:false},enableDevRegistry:false,workers:[{config:{name:'star-catcher-local-preview',compatibilityDate:'2025-12-01',manifest:{mainModule:'test.mjs',modules:{'test.mjs':{type:'esm',contents:'export default { fetch(){return new Response("developer-only")} };'}}},env:{DB:{type:'d1',id:'star-catcher-preview-ephemeral'}}}}]});
  const db=await mf.getD1Database('DB');
  for(const file of seedFiles){const statements=readFileSync(join(root,file),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);await db.batch(statements.map(s=>db.prepare(s)));}
  await db.prepare('INSERT INTO users(id) VALUES (?), (?)').bind('preview-player-a','preview-player-b').run();
  const codes={pc:randomBytes(32).toString('hex'),phone:randomBytes(32).toString('hex'),other:randomBytes(32).toString('hex')};
  for(const [name,code] of Object.entries(codes))await db.prepare('INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES (?,?,?,?)').bind('local-'+name,name==='other'?'preview-player-b':'preview-player-a',createHash('sha256').update(code).digest('hex'),Math.floor(Date.now()/1000)+1800).run();
  const env={SANDBOX_ENABLED:'true',SANDBOX_DB:db};let origin;
  server=createServer(async(req,res)=>{try{
   if(req.headers.host!==new URL(origin).host||(req.headers.origin&&req.headers.origin!==origin))return reject(res,403);
   const path=req.url;
   if(req.method==='GET'&&path==='/'){res.writeHead(200,{...common,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});return res.end(html);}
   if(!routes.has(path))return reject(res,404);
   // A foreign website cannot send this custom header without a successful CORS preflight.
   if(req.headers['x-star-catcher-preview']!=='1'||!['GET','POST','PUT'].includes(req.method))return reject(res,403);
   const headers={Origin:'https://santacinema.github.io',Authorization:req.headers.authorization??''};if(typeof req.headers['content-type']==='string')headers['Content-Type']=req.headers['content-type'];
   const body=req.method==='GET'?undefined:await boundedBody(req);
   const response=await worker.fetch(new Request('https://local-test.invalid'+path,{method:req.method,headers,body}),env);
   res.writeHead(response.status,{...common,'Content-Type':'application/json; charset=utf-8'});res.end(Buffer.from(await response.arrayBuffer()));
  }catch{if(!res.headersSent)reject(res,400);else res.end();}});
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});origin='http://127.0.0.1:'+server.address().port;
  return {origin,codes,close:async()=>{await new Promise(ok=>server.close(ok));await mf.dispose();rmSync(temp,{recursive:true,force:true});}};
 }catch(e){if(server?.listening)await new Promise(ok=>server.close(ok));if(mf)await mf.dispose();rmSync(temp,{recursive:true,force:true});throw e;}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const preview=await createLocalCloudPreview();console.log('Local preview:',preview.origin);console.log('Synthetic test codes (expire in 30 minutes; local only):',preview.codes);console.log('Close with Ctrl+C. The test database is discarded when stopped.');
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await preview.close();process.exit(0)});
}
