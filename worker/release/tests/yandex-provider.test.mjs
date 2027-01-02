import test from 'node:test';
import assert from 'node:assert/strict';
import {createYandexProvider,YANDEX_CALLBACK} from '../yandex-provider.mjs';
const config={clientId:'fixture-client',clientSecret:'fixture-secret'},proof={code:'fixture-code',codeVerifier:'a'.repeat(64)};
const fixture=({token={access_token:'fixture-token',token_type:'bearer'},profile={id:'123456789',client_id:config.clientId,default_email:'unused@example.invalid'},status=200}={})=>{
  const calls=[];
  const provider=createYandexProvider({...config,fetchImpl:async(url,opts)=>{
    calls.push(url);assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');
    if(url==='https://oauth.yandex.ru/token'){assert.equal(opts.method,'POST');assert.equal(opts.body.get('code_verifier'),proof.codeVerifier);assert.equal(opts.body.get('client_secret'),config.clientSecret);return Response.json(token,{status});}
    assert.equal(url,'https://login.yandex.ru/info?format=json');assert.equal(opts.headers.Authorization,'OAuth fixture-token');return Response.json(profile);
  }});
  return {provider,calls};
};
test('fixed Yandex callback and S256, explicit chooser, no secret in authorize URL',()=>{
  const {provider}=fixture();
  const url=new URL(provider.authorizeUrl({state:'b'.repeat(64),codeChallenge:'a'.repeat(43),choose:true}));
  assert.equal(url.origin+url.pathname,'https://oauth.yandex.ru/authorize');
  assert.equal(url.searchParams.get('redirect_uri'),YANDEX_CALLBACK);
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.equal(url.searchParams.get('force_confirm'),'yes');
  assert.ok(!url.href.includes(config.clientSecret));assert.throws(()=>provider.authorizeUrl({state:'bad'}));
});
test('only verified provider subject; rejects wrong client, invalid identity and malformed token',async()=>{
  const {provider,calls}=fixture();assert.equal(await provider.exchangeAndVerify(proof),'123456789');assert.equal(calls.length,2);
  for(const opt of [{profile:{id:'123',client_id:'other'}},{profile:{id:'',client_id:config.clientId}},{profile:{id:123,client_id:config.clientId}},
    {token:{access_token:'x',token_type:'other'}},{token:{error:'invalid_grant'}},{status:403}]){
    await assert.rejects(fixture(opt).provider.exchangeAndVerify(proof),/proof rejected/);
  }
  await assert.rejects(createYandexProvider({...config,fetchImpl:async()=>Response.json({access_token:'x'.repeat(33000),token_type:'bearer'})}).exchangeAndVerify(proof),/proof rejected/);
});
