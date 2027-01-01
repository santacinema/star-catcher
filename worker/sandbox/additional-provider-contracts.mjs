// Mock-only provider proof validation. No external fetch or production configuration.
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
const fail=()=>{throw new Error('Invalid provider proof');};
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const ascii=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&/^[\x21-\x7e]+$/.test(v);
export const base64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function decode(s){
 if(typeof s!=='string'||!s.length||s.length%4===1||!/^[A-Za-z0-9_-]+$/.test(s))fail();
 const bytes=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
 if(base64url(bytes)!==s)fail();
 return bytes;
}
function part(s){const value=JSON.parse(decoder.decode(decode(s)));if(!record(value))fail();return value;}
export async function s256(verifier){return base64url(await crypto.subtle.digest('SHA-256',encoder.encode(verifier)));}

// Intentionally narrow RS256 validator for deterministic mock OIDC tests.
// Before a real integration replace/review with a pinned audited JOSE implementation
// and an authenticated, pinned JWKS retrieval/cache policy.
export async function verifyGoogleMockIdToken(jwt,{clientId,nonce,jwks,now}){
 if(typeof jwt!=='string'||jwt.length>12000||!ascii(clientId,255)||!ascii(nonce,255)||!Number.isSafeInteger(now))fail();
 const segments=jwt.split('.');if(segments.length!==3)fail();
 const [h,p,s]=segments,header=part(h);
 if(header.alg!=='RS256'||!ascii(header.kid,128)||(header.typ!==undefined&&header.typ!=='JWT')||
    ['jku','jwk','x5u','x5c','crit','b64'].some(k=>Object.hasOwn(header,k)))fail();
 if(!Array.isArray(jwks?.keys)||jwks.keys.length>32)fail();
 const matches=jwks.keys.filter(k=>record(k)&&k.kid===header.kid);
 if(matches.length!==1)fail();
 const key=matches[0];
 if(key.kty!=='RSA'||(key.use!==undefined&&key.use!=='sig')||(key.alg!==undefined&&key.alg!=='RS256')||
    Object.hasOwn(key,'d')||typeof key.n!=='string'||key.n.length>1400||key.e!=='AQAB')fail();
 const modulus=decode(key.n);
 if(modulus.length<256||modulus.length>1024||modulus[0]===0||(modulus.length===256&&modulus[0]<128))fail();
 const publicKey=await crypto.subtle.importKey('jwk',{kty:'RSA',n:key.n,e:key.e,alg:'RS256',ext:true},
  {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',publicKey,decode(s),encoder.encode(h+'.'+p)))fail();
 const c=part(p);
 // Google documents a string aud for its web ID token. Reject multi-client tokens in this candidate.
 if(!['https://accounts.google.com','accounts.google.com'].includes(c.iss)||c.aud!==clientId||
    (c.azp!==undefined&&c.azp!==clientId)||!ascii(c.sub,255)||c.nonce!==nonce||
    !Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.iat)||c.exp<=now||c.iat>now+60||
    c.iat<now-600||c.exp<=c.iat||(c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>now)))fail();
 return c.sub; // email, access/refresh tokens and all other profile data are discarded.
}

function vkSubject(value){
 // SDK TokenResult.user_id is numeric; normalized userInfo fixtures may use a
 // canonical decimal string. Reject unsafe integers, leading zeroes, coercion.
 if(typeof value==='number')return Number.isSafeInteger(value)&&value>0?String(value):fail();
 if(typeof value==='string'&&/^[1-9][0-9]{0,15}$/.test(value)&&Number.isSafeInteger(Number(value))&&String(Number(value))===value)return value;
 return fail();
}
export async function verifyVkMockIdentity(token,{state,clientId,userInfo}){
 if(!record(token)||Object.hasOwn(token,'error')||token.state!==state||typeof token.user_id!=='number'||typeof token.access_token!=='string'||
    !ascii(token.access_token,4096)||typeof token.token_type!=='string'||token.token_type.toLowerCase()!=='bearer'||
    !Number.isSafeInteger(token.expires_in)||token.expires_in<=0||typeof userInfo!=='function')fail();
 const expected=vkSubject(token.user_id);
 // This is an injected, trusted mock userInfo adapter; no browser-supplied ID or JWT decoding.
 const profile=await userInfo({accessToken:token.access_token,clientId});
 if(!record(profile)||Object.hasOwn(profile,'error')||!record(profile.user)||vkSubject(profile.user.user_id)!==expected)fail();
 return expected;
}
