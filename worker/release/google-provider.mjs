// Isolated release-preview adapter; provider flag and stage marker gate live use.
// The caller must enforce the release marker, flag, rate limits, atomic state
// consumption and browser-bound ticket exchange BEFORE/AFTER this adapter.
import {createRemoteJWKSet,customFetch,jwtVerify} from 'jose';
export const GOOGLE_CALLBACK='https://star-catcher-release-api.santacinema.workers.dev/auth/google/callback';
const AUTHORIZE='https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN='https://oauth2.googleapis.com/token';
const JWKS='https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS=['https://accounts.google.com','accounts.google.com'];
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const verifierFormat=v=>typeof v==='string'&&/^[A-Za-z0-9._~-]{43,128}$/.test(v);
const s256Format=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const ascii=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&/^[\x21-\x7e]+$/.test(v);
const invalid=()=>new Error('Google provider proof rejected');
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
async function readJson(response,limit){
 if(!response.ok||response.redirected||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')||!response.body)throw invalid();
 const size=response.headers.get('content-length');
 if(size!==null&&(!/^\d+$/.test(size)||Number(size)>limit)){await response.body.cancel();throw invalid();}
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let count=0,text='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>limit){await reader.cancel();throw invalid();}text+=decoder.decode(value,{stream:true});}
  const parsed=JSON.parse(text+decoder.decode());
  if(!record(parsed)||Object.hasOwn(parsed,'error'))throw invalid();
  return parsed;
 }finally{reader.releaseLock();}
}

export function createGoogleProvider({clientId,clientSecret,redirectUri=GOOGLE_CALLBACK,fetchImpl=globalThis.fetch,now=()=>Date.now()}={}){
 if(typeof clientId!=='string'||!/^([A-Za-z0-9._-]{1,200})\.apps\.googleusercontent\.com$/.test(clientId)||
    !ascii(clientSecret,512)||redirectUri!==GOOGLE_CALLBACK||typeof fetchImpl!=='function')throw invalid();
 // The only allowed JWKS destination is pinned from the official discovery
 // metadata. No header-directed jku/jwk, redirects, or arbitrary issuer URLs.
 const keySet=createRemoteJWKSet(new URL(JWKS),{
  timeoutDuration:8000,cacheMaxAge:300000,cooldownDuration:30000,
  [customFetch]:async (url,options)=>{
   if(String(url)!==JWKS)throw invalid();
   const r=await fetchImpl(JWKS,{method:'GET',headers:{Accept:'application/json'},redirect:'error',cache:'no-store',signal:options.signal});
   const data=await readJson(r,65536);
   if(!Array.isArray(data.keys)||data.keys.length<1||data.keys.length>32||
      data.keys.some(k=>!record(k)||k.kty!=='RSA'||!ascii(k.kid,128)||Object.hasOwn(k,'d'))||
      new Set(data.keys.map(k=>k.kid)).size!==data.keys.length)throw invalid();
   return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
  }
 });
 return Object.freeze({
  authorizeUrl({state,nonce,codeChallenge}={}){
   if(!hex(state)||!hex(nonce)||!s256Format(codeChallenge))throw invalid();
   const u=new URL(AUTHORIZE);
   u.search=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:'openid',
    state,nonce,code_challenge:codeChallenge,code_challenge_method:'S256',prompt:'select_account'}).toString();
   return u.toString();
  },
  async exchangeAndVerify({code,codeVerifier,nonce}={}){
   // State and cookie are validated/consumed by the caller before exchange.
   // Return only an immutable subject, never Google tokens or profile/email.
   try{
    if(!ascii(code,4096)||!verifierFormat(codeVerifier)||!hex(nonce))throw invalid();
    const res=await fetchImpl(TOKEN,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
     headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
     body:new URLSearchParams({code,code_verifier:codeVerifier,client_id:clientId,client_secret:clientSecret,
      redirect_uri:redirectUri,grant_type:'authorization_code'}).toString()});
    const tokens=await readJson(res,32768);
    if(!ascii(tokens.id_token,12000)||typeof tokens.token_type!=='string'||tokens.token_type.toLowerCase()!=='bearer')throw invalid();
    const time=now();if(!Number.isFinite(time))throw invalid();
    const {payload:c,protectedHeader:h}=await jwtVerify(tokens.id_token,async header=>{
     if(header.alg!=='RS256'||!ascii(header.kid,128)||['jku','jwk','x5u','x5c','crit','b64'].some(k=>Object.hasOwn(header,k)))throw invalid();
     return keySet(header);
    },{algorithms:['RS256'],issuer:ISSUERS,audience:clientId,requiredClaims:['sub','iss','aud','exp','iat','nonce'],
     currentDate:new Date(time),maxTokenAge:'10m',clockTolerance:30});
    const seconds=Math.floor(time/1000);
    if(h.alg!=='RS256'||c.aud!==clientId||(c.azp!==undefined&&c.azp!==clientId)||c.nonce!==nonce||
       !ascii(c.sub,255)||!Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.iat)||c.exp<=seconds||c.exp<=c.iat||
       c.iat>seconds+30||c.iat<seconds-600||(c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>seconds)))throw invalid();
    return c.sub;
   }catch{throw invalid();}
  }
 });
}
