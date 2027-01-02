import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {createGoogleProvider,GOOGLE_CALLBACK} from './google-provider.mjs';
const id='fixture-client.apps.googleusercontent.com',secret='fixture-only-not-real-secret',nonce='a'.repeat(64),state='b'.repeat(64);
const verifier='c'.repeat(43),challenge='d'.repeat(43),now=1700000000000,sec=now/1000;
const {privateKey,publicKey}=await generateKeyPair('RS256',{extractable:true}),other=await generateKeyPair('RS256',{extractable:true});
const key={...await exportJWK(publicKey),kid:'fixture',alg:'RS256',use:'sig'};
const base={iss:'https://accounts.google.com',aud:id,sub:'verified-subject',nonce,iat:sec-1,exp:sec+300,email:'ignored@example.invalid'};
const sign=(patch={},header={},priv=privateKey)=>new SignJWT({...base,...patch}).setProtectedHeader({alg:'RS256',kid:'fixture',...header}).sign(priv);
const config={clientId:id,clientSecret:secret,now:()=>now};
const tokenUrl='https://oauth2.googleapis.com/token',jwksUrl='https://www.googleapis.com/oauth2/v3/certs';
function fixture(jwt,{tokenOverride={},keys=[key],status=200}={}){
 const calls=[];
 const provider=createGoogleProvider({...config,fetchImpl:async(url,opts)=>{
  calls.push({url,opts});assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');
  if(url===tokenUrl){assert.equal(opts.method,'POST');assert.ok(opts.signal instanceof AbortSignal);
   const p=new URLSearchParams(opts.body);
   assert.deepEqual(Object.fromEntries(p),{code:'fixture-code',code_verifier:verifier,client_id:id,client_secret:secret,redirect_uri:GOOGLE_CALLBACK,grant_type:'authorization_code'});
   return Response.json({id_token:jwt,token_type:'Bearer',access_token:'discard',refresh_token:'discard',...tokenOverride},{status});}
  assert.equal(url,jwksUrl);assert.equal(opts.method,'GET');assert.ok(opts.signal instanceof AbortSignal);return Response.json({keys});
 }});
 return {provider,calls};
}
const proof={code:'fixture-code',codeVerifier:verifier,nonce};
test('fixed authorization endpoint, client, callback and minimal scopes; no credentials in URL',()=>{
 assert.equal(GOOGLE_CALLBACK,'https://star-catcher-release-api.santacinema.workers.dev/auth/google/callback');
 const p=createGoogleProvider(config),u=new URL(p.authorizeUrl({state,nonce,codeChallenge:challenge}));
 assert.equal(u.origin+u.pathname,'https://accounts.google.com/o/oauth2/v2/auth');
 assert.deepEqual(Object.fromEntries(u.searchParams),{client_id:id,redirect_uri:GOOGLE_CALLBACK,response_type:'code',scope:'openid',state,nonce,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'});
 assert.ok(!u.toString().includes(secret));
 assert.throws(()=>createGoogleProvider({...config,redirectUri:'https://example.invalid/callback'}));
 assert.throws(()=>createGoogleProvider({...config,clientId:'invalid'}));
 assert.throws(()=>p.authorizeUrl({state:'invalid',nonce,codeChallenge:challenge}));
});
test('real JOSE verifies RSA and returns only sub; trusted keys cached',async()=>{
 const {provider,calls}=fixture(await sign());
 assert.equal(await provider.exchangeAndVerify(proof),'verified-subject');
 assert.equal(await provider.exchangeAndVerify(proof),'verified-subject');
 assert.deepEqual(calls.map(c=>c.url),[tokenUrl,jwksUrl,tokenUrl]);
});
test('reject invalid signature, claims, untrusted header keys, malformed keyset and provider error',async()=>{
 for(const patch of [{nonce:'wrong'},{iss:'https://evil.invalid'},{aud:'wrong'},{aud:[id,'other']},{azp:'other'},{exp:sec},{iat:sec-601},{iat:sec+31},{nbf:sec+1},{sub:''},{sub:'x'.repeat(256)}]){
  const {provider}=fixture(await sign(patch));await assert.rejects(provider.exchangeAndVerify(proof),{message:'Google provider proof rejected'},JSON.stringify(patch));
 }
 for(const jwt of [await sign({}, {},other.privateKey),await sign({}, {kid:'untrusted'}),await sign({}, {jku:'https://evil.invalid'})]){
  await assert.rejects(fixture(jwt).provider.exchangeAndVerify(proof));
 }
 for(const opt of [{status:400},{tokenOverride:{error:'invalid_grant'}},{tokenOverride:{token_type:'invalid'}},{keys:[key,key]},{keys:[{...key,d:'private'}]}]){
  await assert.rejects(fixture(await sign(),opt).provider.exchangeAndVerify(proof));
 }
 const {provider,calls}=fixture(await sign());await assert.rejects(provider.exchangeAndVerify({...proof,nonce:'wrong'}));assert.equal(calls.length,0);
});
test('transport errors redacted; oversized responses and redirect failures rejected',async()=>{
 for(const fetchImpl of [async()=>{throw Error('sensitive raw response '+secret)},async()=>Response.json({id_token:'x'.repeat(33000),token_type:'Bearer'}),async()=>new Response(null,{status:302,headers:{Location:'https://evil.invalid'}})]){
  const p=createGoogleProvider({...config,fetchImpl});
  await assert.rejects(p.exchangeAndVerify(proof),{message:'Google provider proof rejected'});
 }
});
