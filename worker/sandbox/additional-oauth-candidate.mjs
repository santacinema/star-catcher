// Not imported by the deployed Worker or dashboard builder. Synthetic-only route candidate.
import {base64url,s256,verifyGoogleMockIdToken,verifyVkMockIdentity} from './additional-provider-contracts.mjs';
const API='https://star-catcher-sandbox-api.santacinema.workers.dev';
const PREVIEW='https://star-catcher-preview.santacinema.workers.dev';
const HEX=/^[a-f0-9]{64}$/;
const hex=v=>typeof v==='string'&&HEX.test(v);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Access-Control-Allow-Origin':PREVIEW,'Vary':'Origin'};
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
const redirect=(location,extra={})=>new Response(null,{status:302,headers:{...headers,Location:location,...extra}});
const reject=(error,status)=>json({error},status);
const cookieName=(provider,state)=>'__Host-sc_mock_'+provider+'_'+state.slice(0,16);
const cookie=(provider,state,value,age)=>cookieName(provider,state)+'='+value+'; Path=/; Max-Age='+age+'; HttpOnly; Secure; SameSite=Lax';
function readCookie(request,name){
 const entries=(request.headers.get('Cookie')??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
 return entries.length===1?entries[0].slice(name.length+1):null;
}
const callbackPath=p=>'/auth/'+p+'/callback';
function one(params,key){const v=params.getAll(key);return v.length===1?v[0]:null;}
function bodyObject(x,keys){return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
async function body(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')??'')||!req.body)throw Error('invalid body');
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();throw Error('body too large');}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}
 finally{reader.releaseLock();}
}
async function session(request,db,now){
 const authorization=request.headers.get('Authorization')??'';
 if(!authorization.startsWith('Bearer ')||!hex(authorization.slice(7)))return null;
 const tokenHash=await hash(authorization.slice(7));
 const row=await db.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>? AND revoked_at IS NULL').bind(tokenHash,now).first();
 return row?{user:row.user_id,hash:tokenHash}:null;
}
async function findIdentity(db,provider,subject){
 return await db.prepare('SELECT user_id FROM auth_identities WHERE provider=? AND provider_subject=?').bind(provider,subject).first();
}
async function loginUser(db,provider,subject){
 const found=await findIdentity(db,provider,subject);if(found)return found.user_id;
 const id=crypto.randomUUID();
 try{
  await db.batch([db.prepare('INSERT INTO users(id) VALUES (?)').bind(id),
   db.prepare('INSERT INTO auth_identities(id,user_id,provider,provider_subject,email) VALUES (?,?,?,?,NULL)').bind(crypto.randomUUID(),id,provider,subject)]);
  return id;
 }catch(e){const raced=await findIdentity(db,provider,subject);if(raced)return raced.user_id;throw e;}
}
function appResult(key,value,extra){return redirect(PREVIEW+'/#'+key+'='+encodeURIComponent(value),extra);}
function mockConfig(provider,env,adapters,configs){
 const c=Object.hasOwn(configs,provider)?configs[provider]:null,a=Object.hasOwn(adapters,provider)?adapters[provider]:null;
 if(env['SANDBOX_'+provider.toUpperCase()+'_MOCK_ENABLED']!=='true'||!c||!a||
    c.clientId!=='mock-'+provider+'-client'||c.redirectUri!==API+callbackPath(provider)||
    typeof a.exchange!=='function'||(provider==='google'?typeof a.jwks!=='function':typeof a.userInfo!=='function'))return null;
 return {clientId:c.clientId,redirectUri:c.redirectUri,adapter:a};
}

// The factory accepts injected mock functions; it has no default adapter, fetch
// to a provider, real client ID, shared secret, or deployable configuration.
export function createAdditionalOAuthCandidate({mockOnly=false,adapters={},configs={},now=()=>Math.floor(Date.now()/1000)}={}){
 return {async fetch(request,env={}){
  const u=new URL(request.url),db=env.SANDBOX_DB,origin=request.headers.get('Origin');
  if(mockOnly!==true||env.SANDBOX_ADDITIONAL_OAUTH_MOCK_ENABLED!=='true'||env.SANDBOX_ENABLED!=='true'||
    env.SANDBOX_PREVIEW_ENABLED!=='true'||u.origin!==API||!db)return reject('not_found',404);
  if(origin!==null&&origin!==PREVIEW)return reject('origin_not_allowed',403);
  const match=/^\/auth\/(google|vk)\/(start|callback|link\/start|link\/complete)$/.exec(u.pathname);
  const isExchange=u.pathname==='/api/auth/exchange';
  if(!match&&!isExchange)return reject('not_found',404);
  try{
   const marker=await db.prepare('SELECT marker FROM sandbox_identity WHERE marker=?').bind('star-catcher-sandbox-v1').first();
   if(marker?.marker!=='star-catcher-sandbox-v1')return reject('sandbox_identity_missing',503);
   const fixture=await db.prepare("SELECT marker FROM additional_oauth_fixture WHERE marker='local-mock-only-v1'").first();
   if(fixture?.marker!=='local-mock-only-v1')return reject('sandbox_identity_missing',503);
   if(isExchange){
    const enabled=['google','vk'].filter(p=>mockConfig(p,env,adapters,configs));
    if(!enabled.length)return reject('not_found',404);
    if(request.method!=='POST'||origin!==PREVIEW)return reject('invalid_exchange',403);
    let b;try{b=await body(request);}catch{return reject('invalid_body',400);}
    if(!bodyObject(b,['ticket','verifier'])||!hex(b.ticket)||!hex(b.verifier))return reject('invalid_login_proof',400);
    const time=now(),proof=await hash(b.ticket+':'+await hash(b.verifier));
    // Same browser proof, TTL and session schema as the existing Yandex exchange,
    // but separate tickets cannot be redeemed through any deployed endpoint.
    const claimed=await db.prepare('DELETE FROM additional_oauth_login_tickets WHERE ticket_hash=? AND expires_at>? AND provider IN (?,?) RETURNING user_id')
      .bind(proof,time,enabled[0],enabled[1]??enabled[0]).first();
    if(!claimed)return reject('invalid_login_proof',401);
    const token=random();
    await db.prepare('INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES (?,?,?,?)')
      .bind(crypto.randomUUID(),claimed.user_id,await hash(token),time+900).run();
    return json({ok:true,accessToken:token,tokenType:'Bearer',expiresAt:time+900});
   }
   const [,provider,action]=match,c=mockConfig(provider,env,adapters,configs);
   if(!c)return reject('not_found',404);
   const time=now();if(!Number.isSafeInteger(time))throw Error('clock');
   if(action==='start'||action==='link/start'){
    const linking=action==='link/start';
    if(request.method!==(linking?'POST':'GET')||linking&&origin!==PREVIEW)return reject('invalid_start',405);
    let challenge,link=null;
    if(linking){
     link=await session(request,db,time);if(!link)return reject('unauthorized',401);
     let b;try{b=await body(request);}catch{return reject('invalid_body',400);}
     if(!bodyObject(b,['challenge']))return reject('invalid_body',400);
     challenge=b.challenge;
    }else{
     challenge=one(u.searchParams,'challenge');if([...u.searchParams.keys()].some(k=>k!=='challenge'))return reject('invalid_challenge',400);
    }
    if(!hex(challenge))return reject('invalid_challenge',400);
    await db.batch([db.prepare('DELETE FROM additional_oauth_states WHERE expires_at<=?').bind(time),
      db.prepare('DELETE FROM additional_oauth_link_tickets WHERE expires_at<=?').bind(time),
      db.prepare('DELETE FROM additional_oauth_login_tickets WHERE expires_at<=?').bind(time)]);
    const state=random(),browserCookie=random(),verifier=base64url(crypto.getRandomValues(new Uint8Array(32))),nonce=random();
    await db.prepare('INSERT INTO additional_oauth_states VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(
     await hash(state),provider,await hash(browserCookie),challenge,verifier,nonce,c.clientId,c.redirectUri,link?.user??null,link?.hash??null,time+600).run();
    const target=new URL('https://oauth-mock.invalid/'+provider+'/authorize');
    const params={client_id:c.clientId,redirect_uri:c.redirectUri,response_type:'code',state,code_challenge:await s256(verifier),code_challenge_method:'S256'};
    if(provider==='google')Object.assign(params,{scope:'openid',nonce});
    target.search=new URLSearchParams(params).toString();
    const set={'Set-Cookie':cookie(provider,state,browserCookie,600)};
    return linking?json({authorizeUrl:target.toString()},200,set):redirect(target.toString(),set);
   }
   if(action==='callback'){
    if(request.method!=='GET')return reject('method_not_allowed',405);
    const state=one(u.searchParams,'state'),code=one(u.searchParams,'code');
    if(!hex(state))return reject('invalid_state',400);
    const browserCookie=readCookie(request,cookieName(provider,state));
    if(!hex(browserCookie))return reject('invalid_state',400);
    const tx=await db.prepare('DELETE FROM additional_oauth_states WHERE state_hash=? AND provider=? AND cookie_hash=? AND expires_at>? RETURNING *')
      .bind(await hash(state),provider,await hash(browserCookie),time).first();
    if(!tx)return reject('invalid_state',400);
    const clear={'Set-Cookie':cookie(provider,state,'',0)};
    if(u.searchParams.has('error'))return appResult('login_error','provider_denied',clear);
    const device=provider==='vk'?one(u.searchParams,'device_id'):null;
    const validCode=typeof code==='string'&&code.length<=4096&&/^[\x21-\x7e]+$/.test(code);
    const validDevice=typeof device==='string'&&device.length<=512&&/^[\x21-\x7e]+$/.test(device);
    if(!validCode||(provider==='vk'&&!validDevice)||tx.client_id!==c.clientId||tx.redirect_uri!==c.redirectUri)return appResult('login_error','invalid_callback',clear);
    let subject;
    try{
     const tokens=await c.adapter.exchange({code,state,clientId:c.clientId,redirectUri:c.redirectUri,codeVerifier:tx.pkce_verifier,...(provider==='vk'?{deviceId:device}:{})});
     if(!tokens||Object.hasOwn(tokens,'error'))throw Error('provider exchange rejected');
     subject=provider==='google'?await verifyGoogleMockIdToken(tokens?.id_token,{clientId:c.clientId,nonce:tx.nonce,jwks:await c.adapter.jwks(),now:now()}):
       await verifyVkMockIdentity(tokens,{state,clientId:c.clientId,userInfo:c.adapter.userInfo});
    }catch{return appResult('login_error','invalid_provider_proof',clear);}
    const ticket=random(),ticketHash=await hash(ticket+':'+tx.browser_challenge);
    if(tx.link_user_id){
     const active=await db.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>? AND revoked_at IS NULL')
       .bind(tx.link_session_hash,tx.link_user_id,now()).first();
     if(!active)return appResult('login_error','link_session_expired',clear);
     await db.prepare('INSERT INTO additional_oauth_link_tickets VALUES (?,?,?,?,?,?)')
       .bind(ticketHash,provider,subject,tx.link_user_id,tx.link_session_hash,now()+90).run();
     return appResult('link_ticket',ticket,clear);
    }
    const user=await loginUser(db,provider,subject);
    await db.prepare('INSERT INTO additional_oauth_login_tickets(ticket_hash,provider,user_id,expires_at) VALUES (?,?,?,?)').bind(ticketHash,provider,user,now()+90).run();
    return appResult('auth_ticket',ticket,clear);
   }
   if(request.method!=='POST'||origin!==PREVIEW)return reject('invalid_link',403);
   const active=await session(request,db,time);if(!active)return reject('unauthorized',401);
   let b;try{b=await body(request);}catch{return reject('invalid_body',400);}
   if(!bodyObject(b,['ticket','verifier'])||!hex(b.ticket)||!hex(b.verifier))return reject('invalid_link_proof',400);
   const proof=await hash(b.ticket+':'+await hash(b.verifier));
   const link=await db.prepare('DELETE FROM additional_oauth_link_tickets WHERE ticket_hash=? AND provider=? AND user_id=? AND session_hash=? AND expires_at>? RETURNING subject')
    .bind(proof,provider,active.user,active.hash,time).first();
   if(!link)return reject('invalid_link_proof',401);
   // No update/reassignment of an existing provider subject. The unique index
   // and conditional insert protect competing link requests and revoked sessions.
   const inserted=await db.prepare(`INSERT INTO auth_identities(id,user_id,provider,provider_subject,email)
     SELECT ?,?,?,?,NULL WHERE EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>? AND revoked_at IS NULL)
     ON CONFLICT(provider,provider_subject) DO NOTHING RETURNING user_id`)
    .bind(crypto.randomUUID(),active.user,provider,link.subject,active.hash,active.user,now()).first();
   if(inserted)return json({ok:true});
   const stillActive=await session(request,db,now());if(!stillActive)return reject('unauthorized',401);
   const existing=await findIdentity(db,provider,link.subject);
   return existing?.user_id===active.user?json({ok:true}):reject('identity_already_linked',409);
  }catch{return reject('mock_oauth_unavailable',503);}
 }};
}
