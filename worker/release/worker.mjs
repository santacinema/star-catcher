// Release-preview only. No configuration or route points to the live Worker.
import {RELEASE_PROFILES} from '../../src/cloud-save/release-profiles.mjs';
import {validateSafeSave} from '../../src/cloud-save/safe-sync.mjs';
const {app:APP,api:API}=RELEASE_PROFILES.preview,ORIGIN=new URL(APP).origin;
const PROVIDERS=['yandex','google'],MARKER='star-catcher-release-preview-v1';
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Access-Control-Allow-Origin':ORIGIN,
  'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS','Vary':'Origin'};
const json=(body,status=200,extra={})=>Response.json(body,{status,headers:{...headers,...extra}});
const error=(reason,status)=>json({error:reason},status);
const redirect=(location,extra={})=>new Response(null,{status:302,headers:{...headers,Location:location,...extra}});
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const ascii=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&/^[\x21-\x7e]+$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const digest=async v=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
const hash=async v=>Array.from(await digest(v),x=>x.toString(16).padStart(2,'0')).join('');
const s256=async v=>btoa(String.fromCharCode(...await digest(v))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const cookieName=(p,state)=>'__Host-sc_release_'+p+'_'+state.slice(0,16);
const cookie=(p,state,v,age)=>cookieName(p,state)+'='+v+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
const one=(params,k)=>params.getAll(k).length===1?params.get(k):null;
const readCookie=(r,name)=>{const a=(r.headers.get('Cookie')??'').split(';').map(s=>s.trim()).filter(v=>v.startsWith(name+'='));return a.length===1?a[0].slice(name.length+1):null;};
const returnError=(reason,extra={})=>redirect(APP+'#login_error='+reason,extra);
const routeProvider=path=>PROVIDERS.find(p=>path==='/auth/'+p+'/start'||path==='/auth/'+p+'/callback'||path===(p==='yandex'?'/api/auth/exchange':'/api/auth/google/exchange'));
const tokenHash=async req=>{const a=req.headers.get('Authorization')??'';return a.startsWith('Bearer ')&&hex(a.slice(7))?hash(a.slice(7)):null;};
async function readBody(req,max=2048){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')??'')||!req.body)throw Error('body');
  const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,text='';
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;
    if(bytes>max){await reader.cancel();throw Error('body');}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}
  finally{reader.releaseLock();}
}
async function limited(req,db,scope,max,t){
  const window=Math.floor(t/600)*600,key=await hash(scope+'\n'+(req.headers.get('CF-Connecting-IP')??'unknown'));
  const r=await db.prepare(`INSERT INTO release_rate_limits VALUES(?,?,?,1)
    ON CONFLICT(scope,key_hash) DO UPDATE SET window_start=excluded.window_start,request_count=CASE
    WHEN release_rate_limits.window_start=excluded.window_start THEN release_rate_limits.request_count+1 ELSE 1 END RETURNING request_count`).bind(scope,key,window).first();
  if(!Number.isSafeInteger(r?.request_count))throw Error('rate');
  return r.request_count>max?json({error:'rate_limited'},429,{'Retry-After':String(window+600-t)}):null;
}
async function cleanup(db,t){
  await db.batch([db.prepare('DELETE FROM release_oauth_states WHERE expires_at<=?').bind(t),
    db.prepare('DELETE FROM release_login_tickets WHERE expires_at<=?').bind(t),
    db.prepare('DELETE FROM release_sessions WHERE expires_at<=? OR revoked_at IS NOT NULL').bind(t),
    db.prepare('DELETE FROM release_rate_limits WHERE window_start<?').bind(t-86400)]);
}
async function findUser(db,p,subject){
  const lookup=()=>db.prepare('SELECT user_id FROM release_identities WHERE provider=? AND subject=?').bind(p,subject).first();
  const old=await lookup();if(old)return old.user_id;
  const id=crypto.randomUUID();
  try{await db.batch([db.prepare('INSERT INTO release_users(id) VALUES (?)').bind(id),
    db.prepare('INSERT INTO release_identities VALUES(?,?,?)').bind(p,subject,id)]);return id;}
  catch(e){const raced=await lookup();if(raced)return raced.user_id;throw e;}
}
async function session(db,th,t){
  return th?db.prepare('SELECT u.id,u.created_at FROM release_users u JOIN release_sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>? AND s.revoked_at IS NULL').bind(th,t).first():null;
}
export function createReleaseWorker({providerFactories={},now=()=>Math.floor(Date.now()/1000),economyCandidateFactory=null}={}){
  const cache=new Map();
  async function ready(env,url){
    if(url.origin!==API||env.RELEASE_ENABLED!=='true'||!env.RELEASE_DB||Object.hasOwn(env,'DB')||Object.hasOwn(env,'SANDBOX_DB'))return null;
    try{
      const db=env.RELEASE_DB;
      const marker=await db.prepare('SELECT marker FROM release_identity WHERE marker=?').bind(MARKER).first();
      return marker?.marker===MARKER?db:null;
    }catch{return null;}
  }
  function provider(env,p){
    const prefix='RELEASE_'+p.toUpperCase()+'_',clientId=env[prefix+'CLIENT_ID'],clientSecret=env[prefix+'CLIENT_SECRET'];
    if(env[prefix+'ENABLED']!=='true'||!ascii(clientId,255)||!ascii(clientSecret,512)||typeof providerFactories[p]!=='function'){cache.delete(p);return null;}
    try{
      let c=cache.get(p);if(c?.clientId!==clientId||c?.clientSecret!==clientSecret){
        c={clientId,clientSecret,adapter:providerFactories[p]({clientId,clientSecret})};cache.set(p,c);
      }return c;
    }catch{cache.delete(p);return null;}
  }
  return {async fetch(req,env={}){
    const url=new URL(req.url),path=url.pathname,origin=req.headers.get('Origin');
    // Flag/host check before accessing any DB; origin check before accessing data.
    if(url.origin!==API||env.RELEASE_ENABLED!=='true'||!env.RELEASE_DB||Object.hasOwn(env,'DB')||Object.hasOwn(env,'SANDBOX_DB'))return error('not_found',404);
    const p=routeProvider(path),nav=Boolean(p&&path.startsWith('/auth/'));
    if(origin!==ORIGIN&&!(nav&&origin===null))return error('origin_not_allowed',403);
    const economyEnabled=typeof economyCandidateFactory==='function'&&env.RELEASE_EARNED_ECONOMY_ENABLED==='true';
    const replayRoute=economyEnabled&&env.RELEASE_EARNED_REPLAY_ENABLED==='true'&&['/api/earned-economy/run/start','/api/earned-economy/run/finish','/api/earned-economy/profile'].includes(path);
    const economyRoute=economyEnabled&&(['/api/earned-economy','/api/earned-economy/command'].includes(path)||replayRoute);
    const safe=economyRoute||['/api/auth/providers','/api/me','/api/save','/api/logout'].includes(path);
    if(!p&&!safe)return error('not_found',404);
    const db=await ready(env,url);if(!db)return error('not_found',404);
    const time=now();
    try{
      if(path==='/api/auth/providers'&&req.method==='GET')return json({yandex:!!provider(env,'yandex'),google:!!provider(env,'google')});
      const c=p?provider(env,p):null;
      if(p&&!c)return error('not_found',404);
      if(req.method==='OPTIONS'&&!nav)return new Response(null,{status:204,headers});
      if(nav&&req.method!=='GET')return error('method_not_allowed',405);
      if(p&&path.endsWith('/start')){
        const challenge=one(url.searchParams,'challenge'),choose=url.searchParams.getAll('choose');
        if(!hex(challenge)||[...url.searchParams.keys()].some(k=>k!=='challenge'&&!(p==='yandex'&&k==='choose'))||
           (choose.length>0&&(p!=='yandex'||choose.length!==1||choose[0]!=='1')))return error('invalid_challenge',400);
        const rate=await limited(req,db,p+'_start',10,time);if(rate)return rate;
        await cleanup(db,time);
        const state=random(),browser=random(),nonce=random(),verifier=random();
        const target=c.adapter.authorizeUrl({state,nonce,codeChallenge:await s256(verifier),choose:choose[0]==='1'});
        await db.prepare('INSERT INTO release_oauth_states VALUES(?,?,?,?,?,?,?,?)').bind(await hash(state),p,c.clientId,await hash(browser),challenge,nonce,verifier,time+600).run();
        return redirect(target,{'Set-Cookie':cookie(p,state,browser,600)});
      }
      if(p&&path.endsWith('/callback')){
        const state=one(url.searchParams,'state');if(!hex(state))return returnError('invalid_state');
        const browser=readCookie(req,cookieName(p,state));if(!hex(browser))return returnError('invalid_state');
        const rate=await limited(req,db,p+'_callback',20,time);if(rate)return rate;
        const tx=await db.prepare('DELETE FROM release_oauth_states WHERE state_hash=? AND provider=? AND client_id=? AND cookie_hash=? AND expires_at>? RETURNING *')
          .bind(await hash(state),p,c.clientId,await hash(browser),time).first();
        const clear={'Set-Cookie':cookie(p,state,'',0)};
        if(!tx)return returnError('invalid_state',clear);
        // Consume a valid state once even for a rejected response. Never exchange
        // a mixed/duplicate success and error callback, or an unexpected issuer.
        const codes=url.searchParams.getAll('code'),errors=url.searchParams.getAll('error'),issuer=url.searchParams.getAll('iss');
        const issuerOK=issuer.length===0||(p==='google'&&issuer.length===1&&['accounts.google.com','https://accounts.google.com'].includes(issuer[0]));
        if(!issuerOK||codes.length>1||errors.length>1||(codes.length&&errors.length))return returnError('invalid_callback',clear);
        if(errors.length===1)return returnError(ascii(errors[0],256)?'provider_denied':'invalid_callback',clear);
        const code=codes[0];
        if(!ascii(code,4096))return returnError('invalid_callback',clear);
        let subject;try{subject=await c.adapter.exchangeAndVerify({code,codeVerifier:tx.pkce_verifier,nonce:tx.nonce});}catch{return returnError('invalid_provider_proof',clear);}
        if(!ascii(subject,255)||now()>=tx.expires_at)return returnError('invalid_provider_proof',clear);
        const ticket=random();
        await db.prepare('INSERT INTO release_login_tickets VALUES(?,?,?,?,?)').bind(await hash(ticket+':'+tx.browser_challenge),p,c.clientId,subject,now()+90).run();
        return redirect(APP+'#'+(p==='google'?'google_ticket':'auth_ticket')+'='+ticket,clear);
      }
      if(p){
        if(req.method!=='POST')return error('method_not_allowed',405);
        const rate=await limited(req,db,p+'_exchange',30,time);if(rate)return rate;
        let b;try{b=await readBody(req);}catch{return error('invalid_body',400);}
        if(!exact(b,['ticket','verifier'])||!hex(b.ticket)||!hex(b.verifier))return error('invalid_login_proof',400);
        const tx=await db.prepare('DELETE FROM release_login_tickets WHERE ticket_hash=? AND provider=? AND client_id=? AND expires_at>? RETURNING subject')
          .bind(await hash(b.ticket+':'+await hash(b.verifier)),p,c.clientId,time).first();
        if(!tx)return error('invalid_login_proof',401);
        const id=await findUser(db,p,tx.subject),token=random(),expiresAt=now()+900;
        await db.prepare('INSERT INTO release_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(await hash(token),id,expiresAt).run();
        return json({ok:true,accessToken:token,tokenType:'Bearer',expiresAt});
      }
      if(!economyRoute&&!['/api/me','/api/save','/api/logout'].includes(path))return error('method_not_allowed',405);
      if((path==='/api/me'&&req.method!=='GET')||(path==='/api/logout'&&req.method!=='POST')||
        (path==='/api/save'&&!['GET','PUT'].includes(req.method)))return error('method_not_allowed',405);
      const th=await tokenHash(req);if(!th)return error('unauthorized',401);
      const user=await session(db,th,time);if(!user)return error('unauthorized',401);
      // Only a test-injected factory plus an explicit extra flag can enter
      // the isolated candidate. entry.mjs deliberately supplies neither.
      if(economyRoute){
        const isRead=path==='/api/earned-economy'||path==='/api/earned-economy/profile',isFinish=path==='/api/earned-economy/run/finish',isStart=path==='/api/earned-economy/run/start';
        if(req.method!==(isRead?'GET':'POST'))return error('method_not_allowed',405);
        const rate=await limited(req,db,isRead?'earned_read':replayRoute?'earned_replay':'earned_write',isRead?120:60,time);if(rate)return rate;
        const mark=await db.prepare("SELECT marker FROM release_earned_economy_marker WHERE marker='star-catcher-earned-economy-candidate-v1'").first().catch(()=>null);
        if(!mark)return error('not_found',404);
        let b;if(!isRead){try{b=await readBody(req,isFinish?32768:2048);}catch{return error('invalid_body',400);}}
        if(!await session(db,th,now()))return error('unauthorized',401);
        const e=economyCandidateFactory(db,{sessionHash:th,now,replayRuns:replayRoute});
        try{
          if(path==='/api/earned-economy/profile')return json({ok:true,...await e.readVerifiedProfile(user.id)});
          if(isRead)return json({ok:true,state:await e.read(user.id)});
          const result=isStart?await e.issueReplayRun(user.id,b):isFinish?await e.finishReplayRun(user.id,b):await e.apply(user.id,b);
          return json(result,result.conflict?409:200);
        }catch(e){
          const code=e?.message;
          if(code==='unauthorized')return error(code,401);
          if(['invalid_command','invalid_action','invalid_run_request','invalid_stage','invalid_run_proof','invalid_frame_count','invalid_input','incomplete_run','extra_input_after_terminal'].includes(code))return error(code,400);
          if(code==='unknown_run'||code==='unknown_previous_run')return error(code,404);
          if(code==='replay_disabled')return error('not_found',404);
          if(['ship_unavailable','max_tier','insufficient_funds','capacity','operation_id_reused','version_exhausted','stage_locked','run_already_active','invalid_continuation','run_expired','run_too_fast'].includes(code))return error(code,409);
          return error('release_unavailable',503);
        }
      }
      if(path==='/api/me')return json({ok:true,user:{id:user.id,createdAt:user.created_at}});
      if(path==='/api/logout'){
        await db.prepare('UPDATE release_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL').bind(now(),th).run();
        return json({ok:true});
      }
      const rate=await limited(req,db,req.method==='GET'?'save_read':'save_write',req.method==='GET'?120:60,time);if(rate)return rate;
      if(req.method==='GET'){
        // Verify session in the very same query as the read.
        const row=await db.prepare('SELECT s.save_json,s.version,s.updated_at FROM release_sessions a LEFT JOIN release_saves s ON s.user_id=a.user_id WHERE a.token_hash=? AND a.expires_at>? AND a.revoked_at IS NULL').bind(th,now()).first();
        if(!row)return error('unauthorized',401);
        if(row.version===null)return json({ok:true,save:null,version:0,updatedAt:null});
        const save=validateSafeSave(JSON.parse(row.save_json));return json({ok:true,save,version:row.version,updatedAt:row.updated_at});
      }
      let b;try{b=await readBody(req,8192);
        if(!exact(b,['schemaVersion','baseVersion','clientSaveId','save'])||b.schemaVersion!==1||!Number.isSafeInteger(b.baseVersion)||b.baseVersion<0||
          b.baseVersion>=Number.MAX_SAFE_INTEGER||typeof b.clientSaveId!=='string'||!/^[A-Za-z0-9._:-]{1,64}$/.test(b.clientSaveId))throw Error('body');
        validateSafeSave(b.save);
      }catch{return error('invalid_save',400);}
      const save=JSON.stringify(b.save);
      // A revoked/expired session cannot complete an in-flight write after body parsing.
      const row=b.baseVersion===0?
        await db.prepare('INSERT INTO release_saves(user_id,save_json,version) SELECT user_id,?,1 FROM release_sessions WHERE token_hash=? AND expires_at>? AND revoked_at IS NULL ON CONFLICT(user_id) DO NOTHING RETURNING version,updated_at').bind(save,th,now()).first():
        await db.prepare('UPDATE release_saves SET save_json=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE version=? AND (json_extract(save_json,\'$.schemaVersion\')=1 OR ?=2) AND user_id=(SELECT user_id FROM release_sessions WHERE token_hash=? AND expires_at>? AND revoked_at IS NULL) RETURNING version,updated_at').bind(save,b.baseVersion,b.save.schemaVersion,th,now()).first();
      if(row)return json({ok:true,version:row.version,updatedAt:row.updated_at,clientSaveId:b.clientSaveId});
      const current=await db.prepare('SELECT s.version,s.updated_at FROM release_sessions a LEFT JOIN release_saves s ON s.user_id=a.user_id WHERE a.token_hash=? AND a.expires_at>? AND a.revoked_at IS NULL').bind(th,now()).first();
      return current?json({code:'SAVE_VERSION_CONFLICT',version:current.version??0,updatedAt:current.updated_at??null},409):error('unauthorized',401);
    }catch{return error('release_unavailable',503);}
  }};
}
