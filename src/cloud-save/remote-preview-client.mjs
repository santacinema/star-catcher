// HTTPS preview only. Tokens are never persisted; no production URL or OAuth fallback.
export function createRemotePreviewSession({origin=globalThis.location?.origin,fetchImpl=globalThis.fetch,now=Date.now}={}) {
 if(origin!=='https://star-catcher-preview.santacinema.workers.dev')throw new Error('Isolated HTTPS preview required');
 const api='https://star-catcher-sandbox-api.santacinema.workers.dev';
 const routes=new Set(['/api/me','/api/save','/api/logout','/sandbox/test-progress']);
 const verifierKey='star-catcher-preview-oauth-verifier-v1',googleVerifierKey='star-catcher-preview-google-verifier-v1';
 let token=null,account=null,generation=0,expires=0;
 function clear(){token=null;account=null;expires=0;generation++;}
 function active(){if(token&&expires&&now()>=expires)clear();return Boolean(token);}
 const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 async function request(path,options={}){
  if(!routes.has(path)||!active())throw new Error('Test session required');
  const current=generation,headers=new Headers(options.headers);
  headers.set('Authorization','Bearer '+token);
  const response=await fetchImpl(api+path,{...options,headers,cache:'no-store',credentials:'omit',redirect:'error'});
  if(current!==generation)throw new Error('Session superseded');
  if(response.status===401)clear();
  return response;
 }
 async function login(code){
  clear();if(!/^[a-f0-9]{64}$/.test(code))throw new Error('Invalid test code');
  token=code;const current=generation;
  try{const response=await request('/api/me',{method:'GET'});if(!response.ok)throw new Error('Test login failed');
   const data=await response.json();if(current!==generation)throw new Error('Session superseded');
   if(data.ok!==true||!/^remote-(?:smoke|preview)-[a-f0-9]{16}-[ab]$/.test(data.user?.id??''))throw new Error('Invalid test account');
   account=data.user.id;return account;
  }catch(e){if(current===generation)clear();throw e;}
 }
 async function providerAvailability(){
  const r=await fetchImpl(api+'/api/auth/providers',{cache:'no-store',credentials:'omit',redirect:'error'});
  if(!r.ok)return {yandex:false,google:false};
  const data=await r.json();return {yandex:data.yandex===true,google:data.google===true};
 }
 async function providers(){return (await providerAvailability()).yandex;}
 async function startYandex(win=globalThis.window,{choose=false}={}){
  clear();
  const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);
  const verifier=hex(bytes),challenge=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  // This is a one-time transaction proof, NOT an access token. It is necessary
  // across the top-level provider redirect and removed before ticket exchange.
  win.sessionStorage.removeItem?.(googleVerifierKey);
  win.sessionStorage.setItem(verifierKey,verifier);
  win.location.assign(api+'/auth/yandex/start?challenge='+challenge+(choose===true?'&choose=1':''));
 }
 async function startGoogle(win=globalThis.window){
  clear();
  const verifier=hex(crypto.getRandomValues(new Uint8Array(32)));
  const challenge=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  win.sessionStorage.removeItem(verifierKey);
  win.sessionStorage.setItem(googleVerifierKey,verifier);
  win.location.assign(api+'/auth/google/start?challenge='+challenge);
 }
 async function exchangeFromLocation(win=globalThis.window){
  const u=new URL(win.location.href);
  if(u.origin!==origin||u.pathname!=='/')throw Error('Invalid callback');
  const params=new URLSearchParams(u.hash.slice(1));
  if(!params.has('auth_ticket')&&!params.has('google_ticket')&&!params.has('login_error'))return false;
  const isGoogle=params.has('google_ticket'),ticketKey=isGoogle?'google_ticket':'auth_ticket';
  win.history.replaceState(win.history.state,'','/');
  const verifier=win.sessionStorage.getItem(isGoogle?googleVerifierKey:verifierKey);
  win.sessionStorage.removeItem(verifierKey);win.sessionStorage.removeItem(googleVerifierKey);
  clear();const current=generation;
  if(params.has('login_error')||(params.has('auth_ticket')&&isGoogle)||params.getAll(ticketKey).length!==1||!/^([a-f0-9]{64})$/.test(params.get(ticketKey)??'')||!/^([a-f0-9]{64})$/.test(verifier??''))throw Error('Invalid or cancelled login');
  try{
   const r=await fetchImpl(api+(isGoogle?'/api/auth/google/exchange':'/api/auth/exchange'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:params.get(ticketKey),verifier}),cache:'no-store',credentials:'omit',redirect:'error'});
   if(!r.ok)throw Error('Ticket exchange failed');
   const data=await r.json();
   if(generation!==current||data.ok!==true||data.tokenType!=='Bearer'||!/^[a-f0-9]{64}$/.test(data.accessToken??'')||!Number.isSafeInteger(data.expiresAt)||data.expiresAt*1000<=now())throw Error('Invalid session');
   token=data.accessToken;expires=data.expiresAt*1000;
   const profile=await request('/api/me',{method:'GET'});
   if(!profile.ok)throw Error('Profile unavailable');
   const me=await profile.json();
   if(generation!==current||me.ok!==true||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(me.user?.id??''))throw Error('Invalid account');
   account=me.user.id;return true;
  }catch(e){if(current===generation)clear();throw e;}
 }
 async function logout(){const current=generation;try{if(active())await request('/api/logout',{method:'POST'});}finally{if(current===generation)clear();}}
 return Object.freeze({login,logout,request,clear,account:()=>active()?account:null,expiresAt:()=>active()&&expires?expires:null,providers,providerAvailability,startYandex,startGoogle,exchangeFromLocation});
}
