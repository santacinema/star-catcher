import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../',import.meta.url),ctx=vm.createContext({window:{}});
for(const f of ['world-catalog.js','progression.js'])vm.runInContext(readFileSync(new URL(f,root),'utf8'),ctx,{filename:f});
const cat=JSON.parse(JSON.stringify(ctx.window.STAR_CATCHER_CATALOG));
const config=n=>JSON.parse(JSON.stringify(ctx.window.STAR_CATCHER_PROGRESSION.getLevelConfig(n,cat.levels[n-1])));
test('append-only campaign keeps all eight existing IDs, worlds, targets and catalog durations',()=>{
  const worlds=['first-flight','amethyst-depth','fire-frontier','ice-abyss','universe-heart','comet-belt','comet-belt','comet-belt'];
  const targets=[8,10,12,14,16,16,16,17];
  assert.deepEqual(cat.levels.slice(0,8),worlds.map((worldId,i)=>({id:'level-'+String(i+1).padStart(2,'0'),worldId,targetStars:targets[i],durationSeconds:30})));
  assert.deepEqual(cat.levels.slice(0,8).map((_,i)=>config(i+1).durationSeconds),[30,30,30,30,30,35,35,35]);
  assert.deepEqual(cat.levels.slice(0,8).map((_,i)=>config(i+1).targetStars),targets);
});
test('20 levels, 10 worlds, unique stable IDs, four contiguous 3-stage new worlds',()=>{
  assert.equal(cat.levels.length,20);assert.equal(cat.worlds.length,10);
  assert.equal(new Set(cat.worlds.map(w=>w.id)).size,10);assert.equal(new Set(cat.levels.map(l=>l.id)).size,20);
  for(const [i,l] of cat.levels.entries()){assert.equal(l.id,'level-'+String(i+1).padStart(2,'0'));assert.ok(cat.worlds.some(w=>w.id===l.worldId));}
  for(const [i,w] of cat.worlds.slice(6).entries())assert.deepEqual(cat.levels.slice(8+i*3,11+i*3).map(l=>l.worldId),Array(3).fill(w.id));
  for(const w of cat.worlds){assert.ok(cat.levels.some(l=>l.worldId===w.id));assert.ok(['calm','crystal','fire','ice','core','comet'].includes(w.visual.kind));
    assert.equal(w.visual.planet.length,4);for(const c of [w.accent,w.visual.top,w.visual.bottom,w.visual.nebula,w.visual.accent,w.visual.ring,...w.visual.planet])assert.match(c,/^#[a-f0-9]{6}$/i);}
});
test('new catalog goals and times match existing progression; no change to formula',()=>{
  assert.deepEqual(cat.levels.slice(8).map(l=>l.targetStars),[17,18,18,18,19,19,20,20,20,21,21,22]);
  assert.deepEqual(cat.levels.slice(8).map(l=>l.durationSeconds),[35,35,40,40,40,40,40,40,40,40,40,40]);
  for(let n=9;n<=20;n++){const c=config(n),old=config(n-1);assert.equal(c.targetStars,cat.levels[n-1].targetStars);assert.equal(c.durationSeconds,cat.levels[n-1].durationSeconds);
    assert.ok(c.spawnPressure>=old.spawnPressure&&c.speedBonus>=old.speedBonus&&c.targetStars>=old.targetStars);}
  for(const n of [1,5,6,10,25,50,75,100]){const c=config(n);assert.ok(c.targetStars>=8&&c.targetStars<=54);assert.ok(c.spawnPressure<=0.42+1e-12&&c.speedBonus<=75);}
});
