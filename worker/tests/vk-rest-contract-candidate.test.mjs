import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyVkConfidentialFixture} from '../sandbox/vk-rest-contract-candidate.mjs';

const input={clientId:'12345678',redirectUri:'https://star-catcher-sandbox-api.santacinema.workers.dev/auth/vk/callback',
  serviceToken:'fixture-service-token-not-a-credential',code:'fixture-code',deviceId:'fixture-device',
  state:'fixture-state-123456789',codeVerifier:'A'.repeat(43)};
const token={access_token:'fixture-access',refresh_token:'fixture-refresh',id_token:'fixture-id',
  user_id:12345,state:input.state,token_type:'Bearer',expires_in:3600,scope:'vkid.personal_info'};
const profile={user:{user_id:'12345',email:'synthetic@example.invalid'}};
const json=x=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}});
function transport(first=token,second=profile){
  const calls=[];
  return {calls,fetchFixture:async(url,init)=>{
    calls.push({url,init,form:Object.fromEntries(init.body)});
    const result=calls.length===1?first:second;
    if(result instanceof Error)throw result;
    return result instanceof Response?result:json(result);
  }};
}
test('exact confidential REST request and verified subject only',async()=>{
  const mock=transport();
  assert.equal(await verifyVkConfidentialFixture(input,mock),'12345');
  assert.equal(mock.calls.length,2);
  assert.equal(mock.calls[0].url,'https://id.vk.ru/oauth2/auth');
  assert.equal(mock.calls[1].url,'https://id.vk.ru/oauth2/user_info');
  for(const c of mock.calls){
    assert.equal(c.init.method,'POST');
    assert.equal(c.init.redirect,'error');
    assert.equal(c.init.cache,'no-store');
    assert.equal(c.init.headers['Content-Type'],'application/x-www-form-urlencoded');
  }
  assert.deepEqual(mock.calls[0].form,{grant_type:'authorization_code',code_verifier:input.codeVerifier,
    redirect_uri:input.redirectUri,code:input.code,client_id:input.clientId,device_id:input.deviceId,
    state:input.state,service_token:input.serviceToken});
  assert.deepEqual(mock.calls[1].form,{client_id:input.clientId,access_token:token.access_token});
});
for(const [name,patch] of [
  ['missing service token',{serviceToken:''}],
  ['redirect mismatch',{redirectUri:'https://example.invalid/callback'}],
  ['missing device',{deviceId:''}],
  ['invalid verifier',{codeVerifier:'too-short'}],
  ['missing state',{state:''}],
  ['invalid client id',{clientId:'012345678'}]
]){
  test('reject before transport: '+name,async()=>{
    const mock=transport();
    await assert.rejects(verifyVkConfidentialFixture({...input,...patch},mock),/^Error: vk_fixture_contract_rejected$/);
    assert.equal(mock.calls.length,0);
  });
}
for(const [name,first] of [
  ['state mismatch',{...token,state:'wrong-state'}],
  ['malformed subject',{...token,user_id:'12345'}],
  ['unsafe numeric subject',{...token,user_id:Number.MAX_SAFE_INTEGER+1}],
  ['invalid token type',{...token,token_type:'Basic'}],
  ['expired token',{...token,expires_in:0}],
  ['extra scope',{...token,scope:'vkid.personal_info email'}],
  ['provider error',{error:'invalid_grant'}],
  ['redirect response',new Response(null,{status:302,headers:{location:'https://example.invalid'}})],
  ['wrong content type',new Response('not json')],
  ['oversized body',new Response('x'.repeat(33000),{headers:{'content-type':'application/json'}})],
  ['transport failure',new Error('fixture secret must not escape')]
]){
  test('reject token exchange: '+name,async()=>{
    const mock=transport(first);
    await assert.rejects(verifyVkConfidentialFixture(input,mock),/^Error: vk_fixture_contract_rejected$/);
    assert.equal(mock.calls.length,1);
  });
}
for(const [name,second] of [
  ['different user',{user:{user_id:'67890'}}],
  ['noncanonical user',{user:{user_id:'012345'}}],
  ['provider error',{error:'invalid_token'}]
]){
  test('reject user_info: '+name,async()=>{
    const mock=transport(token,second);
    await assert.rejects(verifyVkConfidentialFixture(input,mock),/^Error: vk_fixture_contract_rejected$/);
    assert.equal(mock.calls.length,2);
  });
}
test('cannot use public token input or implicit fetch',async()=>{
  await assert.rejects(verifyVkConfidentialFixture({access_token:'fixture-access',user_id:12345},transport()));
  await assert.rejects(verifyVkConfidentialFixture(input));
});
