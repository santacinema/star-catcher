import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyGoogleMockIdToken,verifyVkMockIdentity,s256} from '../sandbox/additional-provider-contracts.mjs';
import {makeMockIssuer} from './helpers/mock-oidc.mjs';
const now=1700000000,clientId='mock-google-client',nonce='fixture-nonce';
const claims={iss:'https://accounts.google.com',aud:clientId,sub:'unique-google-sub',nonce,iat:now-2,exp:now+600,email:'shared@example.invalid',email_verified:true};
test('Google: real RSA signature, trusted key, exact claims and immutable sub',async()=>{
 const issuer=await makeMockIssuer(),second=await makeMockIssuer();
 const context={clientId,nonce,jwks:issuer.jwks,now};
 const jwt=await issuer.sign(claims);
 assert.equal(await verifyGoogleMockIdToken(jwt,context),claims.sub);
 assert.equal(await verifyGoogleMockIdToken(await issuer.sign({...claims,iss:'accounts.google.com',azp:clientId,email:'changed@example.invalid'}),context),claims.sub);
 const invalidClaims=[
  {iss:'https://accounts.google.com.evil.invalid'},{aud:'other-client'},{aud:[clientId,'other']},{azp:'other-client'},
  {exp:now},{exp:String(now+10)},{iat:now+61},{iat:now-601},{iat:undefined},{exp:now-1},{nbf:now+1},{nonce:'wrong'},
  {nonce:undefined},{sub:''},{sub:123},{sub:'a'.repeat(256)},{sub:'\u0430'}
 ];
 for(const patch of invalidClaims)await assert.rejects(verifyGoogleMockIdToken(await issuer.sign({...claims,...patch}),context),JSON.stringify(patch));
 for(const header of [{alg:'none',kid:'fixture-rsa'},{alg:'HS256',kid:'fixture-rsa'},{alg:'RS256',kid:'unknown'},{alg:'RS256',kid:'fixture-rsa',jku:'https://evil.invalid'},{alg:'RS256',kid:'fixture-rsa',crit:['x']},{alg:'RS256',kid:'fixture-rsa',jwk:second.jwks.keys[0]}])
  await assert.rejects(verifyGoogleMockIdToken(await issuer.sign(claims,header),context));
 await assert.rejects(verifyGoogleMockIdToken(await second.sign(claims),context));
 const [h,p,s]=jwt.split('.');await assert.rejects(verifyGoogleMockIdToken(h+'.'+p+'.'+(s[0]==='A'?'B':'A')+s.slice(1),context));
 await assert.rejects(verifyGoogleMockIdToken(jwt,{...context,jwks:{keys:[issuer.jwks.keys[0],issuer.jwks.keys[0]]}}));
 await assert.rejects(verifyGoogleMockIdToken(jwt,{...context,jwks:{keys:[{...issuer.jwks.keys[0],use:'enc'}]}}));
});
test('PKCE S256 matches RFC 7636 vector',async()=>{
 assert.equal(await s256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});
test('VK: state plus server-exchanged numeric ID must agree with trusted profile',async()=>{
 const token={state:'state',user_id:42,access_token:'mock-provider-token',expires_in:300,token_type:'Bearer',refresh_token:'ignored'};
 const context={state:'state',clientId:'mock-vk-client',userInfo:async({accessToken,clientId})=>{assert.equal(accessToken,token.access_token);assert.equal(clientId,'mock-vk-client');return {user:{user_id:'42',email:'shared@example.invalid'}};}};
 assert.equal(await verifyVkMockIdentity(token,context),'42');
 for(const patch of [{error:'access_denied'},{state:'wrong'},{state:undefined},{user_id:'42'},{user_id:0},{user_id:-1},{user_id:Number.MAX_SAFE_INTEGER+1},{user_id:4.2},{access_token:''},{token_type:'Other'},{expires_in:0}])
  await assert.rejects(verifyVkMockIdentity({...token,...patch},context));
 for(const id of ['042','4e1',' 42','43',null,42.1,Number.MAX_SAFE_INTEGER+1])await assert.rejects(verifyVkMockIdentity(token,{...context,userInfo:async()=>({user:{user_id:id}})}));
 await assert.rejects(verifyVkMockIdentity(token,{...context,userInfo:async()=>({email:'shared@example.invalid'})}));
 await assert.rejects(verifyVkMockIdentity(token,{...context,userInfo:async()=>({error:'invalid_token',user:{user_id:'42'}})}));
});
