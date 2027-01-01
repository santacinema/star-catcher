// Isolated preview wrapper. The underlying Yandex and save routes are delegated unchanged.
const API='https://star-catcher-sandbox-api.santacinema.workers.dev',ORIGIN='https://star-catcher-preview.santacinema.workers.dev';
const routes=new Set(['/auth/google/start','/auth/google/callback','/api/auth/google/exchange']);
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Access-Control-Allow-Origin':ORIGIN,
 'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Vary':'Origin'};
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
const redirect=(location,extra={})=>new Response(null,{status:302,headers:{...headers,Location:location,...extra}});
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const digest=async v=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
const hash=async v=>Array.from(await digest(v),x=>x.toString(16).padStart(2,'0')).join('');
const s256=async v=>btoa(String.fromCharCode(...await digest(v))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const cookieName=state=>'__Host-sc_google_'+state.slice(0,16);
const cookie=(state,value,age)=>cookieName(state)+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
const one=(params,k)=>params.getAll(k).length===1?params.get(k):null;
const ascii=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&/^[\x21-\x7e]+$/.test(v);
function readCookie(request,name){
 const entries=(request.headers.get('Cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(name+'='));
 return entries.length===1?entries[0].slice(name.length+1):null;
}
const error=(reason,status)=>json({error:reason},status);
const returnError=(reason,clear={})=>redirect(ORIGIN+'/#login_error='+reason,clear);
async function readBody(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')??'')||!req.body)throw Error('body');
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;
  if(size>2048){await reader.cancel();throw Error('body');}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}
 finally{reader.releaseLock();}
}
async function limited(req,db,scope,max,time){
 const window=Math.floor(time/600)*600;
 const key=await hash(scope+'\n'+(req.headers.get('CF-Connecting-IP')??'unknown'));
 const row=await db.prepare(`INSERT INTO auth_rate_limits(scope,key_hash,window_start,request_count) VALUES(?,?,?,1)
 ON CONFLICT(scope,key_hash) DO UPDATE SET window_start=excluded.window_start, request_count=CASE WHEN
 auth_rate_limits.window_start=excluded.window_start THEN auth_rate_limits.request_count+1 ELSE 1 END,
 updated_at=CURRENT_TIMESTAMP RETURNING request_count`).bind(scope,key,window).first();
 if(!row||!Number.isSafeInteger(row.request_count))throw Error('rate');
 return row.request_count>max?json({error:'rate_limited'},429,{'Retry-After':String(window+600-time)}):null;
}
async function findUser(db,subject){
 const query=()=>db.prepare("SELECT user_id FROM auth_identities WHERE provider='google' AND provider_subject=?").bind(subject).first();
 const previous=await query();if(previous)return previous.user_id;
 const id=crypto.randomUUID();
 try{await db.batch([db.prepare('INSERT INTO users (id) VALUES (?)').bind(id),
  db.prepare("INSERT INTO auth_identities(id,user_id,provider,provider_subject,email) VALUES (?,?,'google',?,NULL)").bind(crypto.randomUUID(),id,subject)]);
  return id;
 }catch(e){const raced=await query();if(raced)return raced.user_id;throw e;}
}
export function createGoogleSandboxEntry({baseWorker,providerFactory,now=()=>Math.floor(Date.now()/1000)}){
 // Cache trusted provider/JWKS resolver within an isolate only for matching configuration.
 let cached=null;
 async function ready(env,url){
  if(env.SANDBOX_ENABLED!=='true'||env.SANDBOX_PREVIEW_ENABLED!=='true'||env.SANDBOX_GOOGLE_ENABLED!=='true'||
     url.origin!==API||!env.SANDBOX_DB||Object.hasOwn(env,'DB')||
     !ascii(env.SANDBOX_GOOGLE_CLIENT_ID,255)||!ascii(env.SANDBOX_GOOGLE_CLIENT_SECRET,512))return null;
  try{
   const db=env.SANDBOX_DB,marker=await db.prepare("SELECT marker FROM sandbox_identity WHERE marker='star-catcher-sandbox-v1'").first();
   if(marker?.marker!=='star-catcher-sandbox-v1')return null;
   const schema=await db.prepare("SELECT marker FROM google_oauth_identity WHERE marker='star-catcher-google-oauth-v1'").first();
   if(schema?.marker!=='star-catcher-google-oauth-v1')return null;
   // Check both tables without exposing or reading any account/credential data.
   await db.prepare('SELECT 1 FROM google_oauth_states LIMIT 0').all();
   await db.prepare('SELECT 1 FROM google_login_tickets LIMIT 0').all();
   const clientId=env.SANDBOX_GOOGLE_CLIENT_ID,secret=env.SANDBOX_GOOGLE_CLIENT_SECRET;
   if(cached?.clientId!==clientId||cached?.secret!==secret)cached={clientId,secret,provider:providerFactory({clientId,clientSecret:secret})};
   return {db,clientId,provider:cached.provider};
  }catch{return null;}
 }
 return {async fetch(request,env={}){
  const u=new URL(request.url),path=u.pathname,origin=request.headers.get('Origin');
  if(path==='/api/auth/providers'){
   const response=await baseWorker.fetch(request,env);
   if(!response.ok||request.method!=='GET'||origin!==ORIGIN)return response;
   if(!await ready(env,u))return response;
   return json({...await response.json(),google:true});
  }
  if(!routes.has(path))return baseWorker.fetch(request,env);
  if(u.origin!==API||Object.hasOwn(env,'DB'))return error('not_found',404);
  if(path==='/api/auth/google/exchange'?origin!==ORIGIN:origin!==null&&origin!==ORIGIN)return error('origin_not_allowed',403);
  const c=await ready(env,u);if(!c)return error('not_found',404);
  const {db,clientId,provider}=c,time=now();
  try{
   if(path==='/auth/google/start'){
    if(request.method!=='GET')return error('method_not_allowed',405);
    const challenge=one(u.searchParams,'challenge');
    if(!hex(challenge)||[...u.searchParams.keys()].some(k=>k!=='challenge'))return error('invalid_challenge',400);
    const rate=await limited(request,db,'google_start',10,time);if(rate)return rate;
    await db.batch([db.prepare('DELETE FROM google_oauth_states WHERE expires_at<=?').bind(time),
      db.prepare('DELETE FROM google_login_tickets WHERE expires_at<=?').bind(time)]);
    const state=random(),browser=random(),nonce=random(),verifier=random();
    const target=provider.authorizeUrl({state,nonce,codeChallenge:await s256(verifier)});
    await db.prepare('INSERT INTO google_oauth_states VALUES (?,?,?,?,?,?,?)').bind(
     await hash(state),await hash(browser),challenge,nonce,verifier,clientId,time+600).run();
    return redirect(target,{'Set-Cookie':cookie(state,browser,600)});
   }
   if(path==='/auth/google/callback'){
    if(request.method!=='GET')return error('method_not_allowed',405);
    const state=one(u.searchParams,'state');
    if(!hex(state))return returnError('invalid_google_state');
    const browser=readCookie(request,cookieName(state));
    if(!hex(browser))return returnError('invalid_google_state');
    const rate=await limited(request,db,'google_callback',20,time);if(rate)return rate;
    const tx=await db.prepare('DELETE FROM google_oauth_states WHERE state_hash=? AND cookie_hash=? AND client_id=? AND expires_at>? RETURNING *')
      .bind(await hash(state),await hash(browser),clientId,time).first();
    const clear={'Set-Cookie':cookie(state,'',0)};
    if(!tx)return returnError('invalid_google_state',clear);
    if(u.searchParams.has('error'))return returnError('google_denied',clear);
    const code=one(u.searchParams,'code'),issuer=u.searchParams.getAll('iss');
    if(!ascii(code,4096)||issuer.length>1||(issuer.length===1&&!['accounts.google.com','https://accounts.google.com'].includes(issuer[0])))return returnError('invalid_google_callback',clear);
    let subject;try{subject=await provider.exchangeAndVerify({code,codeVerifier:tx.pkce_verifier,nonce:tx.nonce});}catch{return returnError('invalid_google_proof',clear);}
    if(!ascii(subject,255)||now()>=tx.expires_at)return returnError('invalid_google_proof',clear);
    const ticket=random();
    await db.prepare('INSERT INTO google_login_tickets VALUES (?,?,?,?)').bind(await hash(ticket+':'+tx.browser_challenge),subject,clientId,now()+90).run();
    return redirect(ORIGIN+'/#google_ticket='+ticket,clear);
   }
   if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
   if(request.method!=='POST')return error('method_not_allowed',405);
   const rate=await limited(request,db,'google_exchange',30,time);if(rate)return rate;
   let b;try{b=await readBody(request);}catch{return error('invalid_body',400);}
   if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==2||!hex(b.ticket)||!hex(b.verifier))return error('invalid_login_proof',400);
   const ticket=await db.prepare('DELETE FROM google_login_tickets WHERE ticket_hash=? AND client_id=? AND expires_at>? RETURNING subject')
    .bind(await hash(b.ticket+':'+await hash(b.verifier)),clientId,time).first();
   if(!ticket)return error('invalid_login_proof',401);
   const user=await findUser(db,ticket.subject),token=random(),expiresAt=now()+900;
   await db.prepare('INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES (?,?,?,?)').bind(crypto.randomUUID(),user,await hash(token),expiresAt).run();
   return json({ok:true,accessToken:token,tokenType:'Bearer',expiresAt});
  }catch{return error('google_oauth_unavailable',503);}
 }};
}
