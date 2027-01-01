import {base64url} from '../../sandbox/additional-provider-contracts.mjs';
const utf8=new TextEncoder();
export async function makeMockIssuer(kid='fixture-rsa'){
 const {privateKey,publicKey}=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',publicKey),kid,alg:'RS256',use:'sig'};
 return {jwks:{keys:[jwk]},async sign(claims,header={alg:'RS256',typ:'JWT',kid}){
  const payload=base64url(utf8.encode(JSON.stringify(header)))+'.'+base64url(utf8.encode(JSON.stringify(claims)));
  return payload+'.'+base64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,utf8.encode(payload)));
 }};
}
