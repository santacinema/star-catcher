// Local sandbox only. Tokens are never persisted; no production URL or OAuth fallback.
export function createLocalCloudSession({origin=globalThis.location?.origin,fetchImpl=globalThis.fetch}={}) {
 const url=new URL(origin);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.origin!==origin)throw new Error('Loopback preview required');
 const routes=new Set(['/api/me','/api/save','/api/logout']);
 let token=null,account=null,generation=0;
 function clear(){token=null;account=null;generation++;}
 async function request(path,options={}){
  if(!routes.has(path)||!token)throw new Error('Test session required');
  const current=generation,headers=new Headers(options.headers);
  headers.set('Authorization','Bearer '+token);headers.set('X-Star-Catcher-Preview','1');
  const response=await fetchImpl(origin+path,{...options,headers,cache:'no-store',credentials:'omit',redirect:'error'});
  if(current!==generation)throw new Error('Session superseded');
  if(response.status===401)clear();
  return response;
 }
 async function login(code){
  clear();if(!/^[a-f0-9]{64}$/.test(code))throw new Error('Invalid test code');
  token=code;const current=generation;
  try{const response=await request('/api/me',{method:'GET'});if(!response.ok)throw new Error('Test login failed');
   const data=await response.json();if(current!==generation)throw new Error('Session superseded');
   if(data.ok!==true||!/^preview-player-[ab]$/.test(data.user?.id??''))throw new Error('Invalid test account');
   account=data.user.id;return account;
  }catch(e){if(current===generation)clear();throw e;}
 }
 async function logout(){try{if(token)await request('/api/logout',{method:'POST'});}finally{clear();}}
 return Object.freeze({login,logout,request,clear,account:()=>account});
}
