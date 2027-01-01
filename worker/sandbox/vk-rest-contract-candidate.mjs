// Synthetic-only adapter for the documented confidential VK Web REST contract.
// Not imported by the deployed Worker. No global fetch or live credential loader.
import {verifyVkMockIdentity} from './additional-provider-contracts.mjs';

const API='https://id.vk.ru/oauth2/';
const REDIRECT='https://star-catcher-sandbox-api.santacinema.workers.dev/auth/vk/callback';
const MAX_BYTES=32*1024;
const reject=()=>{throw new Error('vk_fixture_contract_rejected');};
const visible=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&/^[\x21-\x7e]+$/.test(s);
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);

async function postFixture(fetchFixture,path,fields){
  const url=API+path;
  const response=await fetchFixture(url,{
    method:'POST',redirect:'error',cache:'no-store',
    headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},
    body:new URLSearchParams(fields)
  });
  if(!response?.ok||response.redirected||(response.url&&response.url!==url)||
     !/^application\/json(?:\s*;|$)/i.test(response.headers?.get('content-type')||'')||
     !response.body?.getReader)reject();
  const length=response.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BYTES))reject();
  const reader=response.body.getReader();
  let bytes=0,text='';
  const decoder=new TextDecoder('utf-8',{fatal:true});
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>MAX_BYTES){await reader.cancel();reject();}
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
  }finally{reader.releaseLock();}
  const result=JSON.parse(text);
  if(!record(result)||Object.hasOwn(result,'error'))reject();
  return result;
}

// The fixture is a direct confidential exchange, not a public bearer-token login.
// Only the subject leaves this function. Future activation needs verified egress,
// a separately reviewed browser-bound transaction and real credential binding.
export async function verifyVkConfidentialFixture(input,{fetchFixture}={}){
  try{
    if(!record(input)||typeof fetchFixture!=='function')reject();
    const {clientId,redirectUri,serviceToken,code,deviceId,state,codeVerifier}=input;
    if(typeof clientId!=='string'||!/^([1-9][0-9]{0,15})$/.test(clientId)||
       !Number.isSafeInteger(Number(clientId))||redirectUri!==REDIRECT||
       !visible(serviceToken,4096)||!visible(code,4096)||!visible(deviceId,512)||
       typeof state!=='string'||!(/^[A-Za-z0-9_-]{16,256}$/).test(state)||
       typeof codeVerifier!=='string'||!(/^[A-Za-z0-9._~-]{43,128}$/).test(codeVerifier))reject();
    const token=await postFixture(fetchFixture,'auth',{
      grant_type:'authorization_code',code_verifier:codeVerifier,redirect_uri:redirectUri,
      code,client_id:clientId,device_id:deviceId,state,service_token:serviceToken
    });
    if(token.scope!=='vkid.personal_info')reject();
    return await verifyVkMockIdentity(token,{
      state,clientId,userInfo:({accessToken,clientId:app})=>
        postFixture(fetchFixture,'user_info',{client_id:app,access_token:accessToken})
    });
  }catch{reject();}
}
