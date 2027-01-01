import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {Miniflare} from "miniflare";
import sourceWorker from "../../sandbox/entry.mjs";
import {fulfillSandboxPayment} from "../../payments/payment-repository.mjs";
import {createSafeSync} from "../../../src/cloud-save/safe-sync.mjs";
async function scenario(t,worker,preview=false){
  const mf=new Miniflare({host:"127.0.0.1",port:0,telemetry:{enabled:false},enableDevRegistry:false,
    workers:[{config:{name:"star-catcher-integration",compatibilityDate:"2025-12-01",
      manifest:{mainModule:"test.mjs",modules:{"test.mjs":{type:"esm",contents:'export default { fetch(){return new Response("test-only")} };'}}},
      env:{DB:{type:"d1",id:"star-catcher-integration"}}}}]});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB");
  const schema=[];
  for (const file of ["../sandbox/bootstrap-auth.sql","0002_auth_rate_limits.sql","0003_player_saves.sql","0004_payment_sandbox.sql"]) {
    schema.push(...readFileSync(new URL("../../migrations/"+file,import.meta.url),"utf8").replace(/^--.*$/gm,"").split(";").map(x=>x.trim()).filter(Boolean));
  }
  await db.batch(schema.map(sql=>db.prepare(sql)));
  await db.batch([
    db.prepare("INSERT INTO users(id) VALUES (?), (?)").bind("player-a","player-b"),
    db.prepare("INSERT INTO payment_products(sku,entitlement_id,amount_minor,currency,active) VALUES (?,?,?,?,1)").bind("astral_titan","astralTitan",49900,"RUB")
  ]);
  const [pc,phone,other]=["a","b","c"].map(x=>x.repeat(64));
  for (const [index,token,user] of [[1,pc,"player-a"],[2,phone,"player-a"],[3,other,"player-b"]]) {
    await db.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES (?,?,?,?)")
      .bind("session-"+index,user,createHash("sha256").update(token).digest("hex"),Math.floor(Date.now()/1000)+900).run();
  }
  const origin=preview?"https://star-catcher-preview.santacinema.workers.dev":"https://santacinema.github.io";
  const env={SANDBOX_ENABLED:"true",SANDBOX_DB:db,...(preview?{SANDBOX_PREVIEW_ENABLED:"true"}:{})};
  const request=(token)=>(path,options={})=>worker.fetch(new Request("https://test.invalid"+path,{
    ...options,headers:{Origin:origin,Authorization:"Bearer "+token,...options.headers}
  }),env);
  assert.equal((await worker.fetch(new Request("https://test.invalid/health"),{DB:db})).status,404);
  assert.equal((await worker.fetch(new Request("https://test.invalid/health"),env)).status,503);
  assert.equal((await request(pc)("/api/save")).status,503);
  const marker=readFileSync(new URL("../../sandbox/identity.sql",import.meta.url),"utf8").replace(/^--.*$/gm,"").split(";").map(x=>x.trim()).filter(Boolean);
  await db.batch(marker.map(sql=>db.prepare(sql)));
  assert.equal((await worker.fetch(new Request("https://test.invalid/health"),{SANDBOX_DB:db})).status,404);
  const health=await worker.fetch(new Request("https://test.invalid/health"),env);
  assert.equal(health.status,200);
  assert.deepEqual(await health.json(),{status:"ok",sandbox:true,schemaReady:true,catalogReady:true});
  assert.equal((await worker.fetch(new Request("https://test.invalid/api/save"),{DB:db})).status,404);
  assert.equal((await worker.fetch(new Request("https://test.invalid/api/save",{headers:{Origin:"https://evil.invalid"}}),env)).status,403);
  assert.equal((await request("")("/sandbox/entitlements")).status,401);
  const oldOrigin=preview?"https://santacinema.github.io":"https://star-catcher-preview.santacinema.workers.dev";
  assert.equal((await request(pc)("/api/save",{headers:{Origin:oldOrigin}})).status,403);
  const preflight=await request(pc)("/api/save",{method:"OPTIONS"});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"),origin);
  const profile=await request(pc)("/api/me");
  assert.equal(profile.status,200);
  assert.equal(profile.headers.get("Access-Control-Allow-Origin"),origin);
  assert.equal((await request(pc)("/api/auth/exchange",{method:"POST"})).status,404);
  assert.equal((await request(pc)("/auth/yandex/start")).status,404);
  const a=createSafeSync({request:request(pc)}),b=createSafeSync({request:request(phone)}),c=createSafeSync({request:request(other)});
  const save={schemaVersion:1,progress:{galaxy:{completed:4,selectedWorldId:"first-flight"}},settings:{graphicsQuality:"high"},statistics:{bestScore:250}};
  assert.equal((await a.load()).version,0);
  assert.deepEqual(await a.upload(save,3),{conflict:true,version:0});
  assert.equal((await a.upload(save,0)).version,1);
  assert.deepEqual((await b.load()).save,save);
  assert.equal((await c.load()).save,null);
  const race=await Promise.all([a.upload(save,1),b.upload(save,1)]);
  assert.equal(race.filter(x=>x.conflict).length,1);
  assert.equal((await a.load()).version,2);
  const orderResponse=await request(pc)("/sandbox/orders",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({sku:"astral_titan",idempotencyKey:"test-order"})});
  assert.equal(orderResponse.status,201);
  const order=await orderResponse.json();
  assert.equal(order.amountMinor,49900);
  assert.equal((await request(phone)("/sandbox/orders/"+order.orderId)).status,200);
  assert.equal((await request(other)("/sandbox/orders/"+order.orderId)).status,404);
  const list=async token=>(await (await request(token)("/sandbox/entitlements")).json()).entitlements;
  assert.deepEqual(await list(phone),[]);
  assert.equal((await request(pc)("/sandbox/orders/"+order.orderId+"/confirm",{method:"POST"})).status,404);
  await fulfillSandboxPayment(db,{orderId:order.orderId,eventId:"test-event",payloadHash:"a".repeat(64)});
  assert.deepEqual(await list(pc),["astralTitan"]);
  assert.deepEqual(await list(phone),["astralTitan"]);
  assert.deepEqual(await list(other),[]);
  await request(phone)("/api/logout",{method:"POST"});
  assert.equal((await request(phone)("/sandbox/entitlements")).status,401);
  assert.deepEqual(await list(pc),["astralTitan"]);
}
test("isolated Worker source: account isolation, D1 save conflicts and entitlement",t=>scenario(t,sourceWorker));
test("dashboard bundle: same native D1 security and persistence checks",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"star-catcher-bundle-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bundle=join(dir,"sandbox-worker.mjs");
  const builder=fileURLToPath(new URL("../../../scripts/build-worker-dashboard.mjs",import.meta.url));
  execFileSync(process.execPath,[builder,bundle]);
  const first=readFileSync(bundle);
  execFileSync(process.execPath,[builder,bundle]);
  assert.deepEqual(readFileSync(bundle),first,"bundle generation must be deterministic");
  await scenario(t,(await import(pathToFileURL(bundle).href)).default,true);
});
