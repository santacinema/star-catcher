import test from "node:test";
import assert from "node:assert/strict";
import {createMemoryAuth} from "../../prototype/memory-auth.mjs";
const ticket="a".repeat(64), token="b".repeat(64);
function browser() { const state={href:"https://santacinema.github.io/star-catcher/#auth_ticket="+ticket,clean:null}; return {location:{get href(){return state.href}},history:{state:null,replaceState(_s,_t,u){state.clean=u;state.href="https://santacinema.github.io"+u}},state}; }
test("fragment removed before request, no persistence, expiry blocks access", async()=>{
 let time=1000000, calls=0; const win=browser();
 const auth=createMemoryAuth({now:()=>time,fetchImpl:async(_url,opts)=>{
  calls++; assert.equal(opts.credentials,"omit"); assert.equal(opts.cache,"no-store");
  if(calls===1){assert.equal(win.state.clean,"/star-catcher/"); return Response.json({accessToken:token,tokenType:"Bearer",expiresAt:1001});}
  assert.equal(new Headers(opts.headers).get("Authorization"),"Bearer "+token); return Response.json({ok:true});
 }});
 assert.equal(await auth.exchangeFromLocation(win),true);
 await auth.request("/api/me"); time=1001000;
 await assert.rejects(auth.request("/api/me"),/Login required/); assert.equal(calls,2);
});
test("logout race cannot restore token",async()=>{
 let resolve; const auth=createMemoryAuth({now:()=>1000,fetchImpl:()=>new Promise(r=>resolve=r)});
 const pending=auth.exchangeFromLocation(browser()); auth.clear();
 resolve(Response.json({accessToken:token,tokenType:"Bearer",expiresAt:100}));
 await assert.rejects(pending,/superseded/); assert.equal(auth.active(),false);
});
test("external path rejected",async()=>{const auth=createMemoryAuth(); await assert.rejects(auth.request("https://evil.example"),/Invalid API path/);});

test("logout clears immediately and late response cannot clear a newer login",async()=>{
 let time=1000, pendingLogout; const win=browser();
 const auth=createMemoryAuth({now:()=>time,fetchImpl:async(url)=>{
  if(url.endsWith("/api/logout")) return new Promise(r=>pendingLogout=r);
  return Response.json({accessToken:token,tokenType:"Bearer",expiresAt:100});
 }});
 await auth.exchangeFromLocation(win);
 const pending=auth.logout(); assert.equal(auth.active(),false);
 await auth.exchangeFromLocation(browser()); assert.equal(auth.active(),true);
 pendingLogout(Response.json({ok:true})); await pending;
 assert.equal(auth.active(),true);
});
