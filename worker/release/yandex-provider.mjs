// Pinned OAuth exchange and profile lookup, using PKCE S256 (official Yandex ID docs).
import {RELEASE_PROFILES} from '../../src/cloud-save/release-profiles.mjs';
export const YANDEX_CALLBACK=RELEASE_PROFILES.preview.api+'/auth/yandex/callback';
export const YANDEX_SCOPE='login:info'; // minimum selected identity permission; no implicit default scopes
const AUTHORIZE='https://oauth.yandex.ru/authorize',TOKEN='https://oauth.yandex.ru/token',PROFILE='https://login.yandex.ru/info?format=json';
const ascii=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&/^[\x21-\x7e]+$/.test(v);
const invalid=()=>new Error('Yandex provider proof rejected');
async function bounded(response,max){
  if(!response.ok||response.redirected||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')||!response.body)throw invalid();
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,text='';
  try{
    while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;
      if(bytes>max){await reader.cancel();throw invalid();}text+=decoder.decode(value,{stream:true});}
    const data=JSON.parse(text+decoder.decode());
    if(!data||typeof data!=='object'||Array.isArray(data)||Object.hasOwn(data,'error'))throw invalid();
    return data;
  }finally{reader.releaseLock();}
}
export function createYandexProvider({clientId,clientSecret,fetchImpl=globalThis.fetch}={}){
  if(!ascii(clientId,255)||!ascii(clientSecret,512)||typeof fetchImpl!=='function')throw invalid();
  return Object.freeze({
    authorizeUrl({state,codeChallenge,choose=false}={}){
      if(!/^[a-f0-9]{64}$/.test(state??'')||!/^[A-Za-z0-9_-]{43}$/.test(codeChallenge??''))throw invalid();
      const url=new URL(AUTHORIZE);
      url.search=new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:YANDEX_CALLBACK,state,
        code_challenge:codeChallenge,code_challenge_method:'S256',scope:YANDEX_SCOPE}).toString();
      if(choose===true)url.searchParams.set('force_confirm','yes');
      return url.toString();
    },
    async exchangeAndVerify({code,codeVerifier}={}){
      try{
        if(!ascii(code,4096)||!/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier??''))throw invalid();
        const token=await bounded(await fetchImpl(TOKEN,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
          headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
          body:new URLSearchParams({grant_type:'authorization_code',code,code_verifier:codeVerifier,client_id:clientId,client_secret:clientSecret})}),32768);
        if(!ascii(token.access_token,8192)||typeof token.token_type!=='string'||token.token_type.toLowerCase()!=='bearer')throw invalid();
        // Yandex may omit scope when the requested rights were granted verbatim.
        // If it supplies scope, refuse any unexpected or empty grant.
        if(Object.hasOwn(token,'scope')&&token.scope!==YANDEX_SCOPE)throw invalid();
        const profile=await bounded(await fetchImpl(PROFILE,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
          headers:{Authorization:'OAuth '+token.access_token,Accept:'application/json'}}),32768);
        if(!ascii(profile.id,255)||profile.client_id!==clientId)throw invalid();
        return profile.id; // Never return e-mail, names or provider tokens.
      }catch{throw invalid();}
    }
  });
}
