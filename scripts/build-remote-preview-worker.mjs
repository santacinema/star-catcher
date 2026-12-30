// Static-only Worker for a distinct HTTPS preview origin; NO database binding.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
const dir=mkdtempSync(join(tmpdir(),'star-catcher-https-preview-'));
try{
 const file=join(dir,'index.html');
 execFileSync(process.execPath,[resolve(import.meta.dirname,'build-portable-preview.mjs'),file,'--remote-cloud']);
 const html=readFileSync(file,'utf8');
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
 if(scripts.length!==7)throw Error('Review preview scripts');
 const hashes=scripts.map(s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'");
 const csp=["default-src 'none'","script-src "+hashes.join(' '),"style-src 'unsafe-inline'","img-src data: blob:","font-src data:","media-src data: blob:","connect-src https://star-catcher-sandbox-api.santacinema.workers.dev","base-uri 'none'","form-action 'none'","frame-ancestors 'none'","object-src 'none'"].join('; ');
 const headers={'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':csp,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
 const source=`// Isolated test frontend; never deploy to production.
const html=${JSON.stringify(html)};
const headers=${JSON.stringify(headers)};
export default {fetch(request){
 const url=new URL(request.url);
 if(url.origin!=='https://star-catcher-preview.santacinema.workers.dev'||url.pathname!=='/'||!['GET','HEAD'].includes(request.method))return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
 if(url.search==='?utm_source=chatgpt.com')return new Response(null,{status:302,headers:{'Location':url.origin+'/','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 if(url.search)return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
 return new Response(request.method==='HEAD'?null:html,{headers});
}};
`;
 writeFileSync(resolve(process.argv[2]||'remote-preview-worker.mjs'),source);
}finally{rmSync(dir,{recursive:true,force:true});}
