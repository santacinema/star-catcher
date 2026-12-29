import test from "node:test";
import assert from "node:assert/strict";
import { LOCAL_SAVE_KEYS, serializeLocalStorage, deserializeCloudSave } from "../save-schema.mjs";

const options = {
  // Exact IDs from world-catalog.js, game.js skinDefs, and game.js achievementDefs.
  worldIds: ["first-flight", "amethyst-depth", "fire-frontier", "ice-abyss", "universe-heart", "comet-belt"],
  // The premium Astral Titan is deliberately excluded: real-money entitlements must be server-verified separately.
  skinIds: ["mint", "gold", "nebula", "pulse", "phantom", "supernova", "shadowGhost", "starGuardian"],
  achievementIds: ["first", "crystals", "gold", "clean", "combo", "winner"],
  maxLevels: 8
};
function storage(seed = {}) {
  return { getItem(key) { return Object.hasOwn(seed, key) ? seed[key] : null; } };
}
const seed = {
  "star-catcher-galaxy-v1": JSON.stringify({ completed: 7, selectedWorldId: "comet-belt" }),
  "star-catcher-achievements-v1": JSON.stringify({ unlocked: ["first", "winner"], crystals: 4, gold: 2 }),
  "star-catcher-best": "1250",
  "star-catcher-credits-v1": "91",
  "star-catcher-crystals-v1": "12",
  "star-catcher-crystals-migrated-v1": "1",
  "star-catcher-shop-v1": JSON.stringify({ owned: ["mint", "gold"], selected: "gold" }),
  "star-catcher-ship-upgrades-v1": JSON.stringify({ shadowGhost: 2, starGuardian: 1 }),
  "star-catcher-store-v1": JSON.stringify({ shield: 3, magnet: 2, engine: 1, collector: 0, scanner: 2, stabilizer: 1, chronometer: 2, navGuide: 3 }),
  "star-catcher-store-runs-v1": JSON.stringify({ engine: 4, collector: 0, scanner: 10 }),
  "star-catcher-graphics-v1": "balanced"
};

test("inventory documents all 11 distinct local keys", () => {
  assert.equal(LOCAL_SAVE_KEYS.length, 11);
  assert.equal(new Set(LOCAL_SAVE_KEYS).size, 11);
});

test("serializes portable state and excludes the device-only migration marker", () => {
  const save = serializeLocalStorage(storage(seed), options);
  assert.equal(save.schemaVersion, 1);
  assert.equal(save.progress.galaxy.completed, 7);
  assert.equal(save.currency.credits, 91);
  assert.equal(save.currency.crystals, 12);
  assert.equal(save.ships.selectedSkin, "gold");
  assert.equal(save.statistics.bestScore, 1250);
  assert.equal(JSON.stringify(save).includes("crystals-migrated"), false);
});

test("matches the real game catalog and rejects premium ship ownership in ordinary saves", () => {
  assert.equal(options.worldIds.length, 6);
  assert.equal(options.maxLevels, 8);
  const premium = { ...seed, "star-catcher-shop-v1": JSON.stringify({ owned: ["mint", "astralTitan"], selected: "mint" }) };
  assert.throws(() => serializeLocalStorage(storage(premium), options), /recognized game ID/);
});

test("legacy crystals are used only when canonical crystal key is absent", () => {
  const legacy = { ...seed };
  delete legacy["star-catcher-crystals-v1"];
  assert.equal(serializeLocalStorage(storage(legacy), options).currency.crystals, 4);
});

test("reconstructs the game legacy 10-run default when store-runs key is absent", () => {
  const legacy = { ...seed };
  delete legacy["star-catcher-store-runs-v1"];
  const save = serializeLocalStorage(storage(legacy), options);
  assert.deepEqual(save.upgrades.storeRuns, { engine: 10, collector: 10, scanner: 10 });
});

test("round-trips all portable values without mutating input storage", () => {
  const save = serializeLocalStorage(storage(seed), options);
  const plan = deserializeCloudSave(save, options);
  const restored = {};
  for (const [key, value] of Object.entries(plan)) restored[key] = value;
  const again = serializeLocalStorage(storage({ ...restored, "star-catcher-crystals-migrated-v1": "1" }), options);
  assert.deepEqual(again, save);
  assert.equal(Object.hasOwn(plan, "star-catcher-crystals-migrated-v1"), false);
});

test("rejects unknown world, skin, achievement and invalid ranges", () => {
  const badWorld = { ...seed, "star-catcher-galaxy-v1": JSON.stringify({ completed: 1, selectedWorldId: "moon" }) };
  assert.throws(() => serializeLocalStorage(storage(badWorld), options), /recognized game ID/);
  const badSkin = { ...seed, "star-catcher-shop-v1": JSON.stringify({ owned: ["mint", "hacked"], selected: "mint" }) };
  assert.throws(() => serializeLocalStorage(storage(badSkin), options), /recognized game ID/);
  const badAchievement = { ...seed, "star-catcher-achievements-v1": JSON.stringify({ unlocked: ["admin"], crystals: 0, gold: 0 }) };
  assert.throws(() => serializeLocalStorage(storage(badAchievement), options), /recognized game ID/);
  const badBalance = { ...seed, "star-catcher-credits-v1": "-1" };
  assert.throws(() => serializeLocalStorage(storage(badBalance), options), /integer range/);
});

test("rejects malformed JSON, unsupported versions and unknown upgrade keys", () => {
  assert.throws(() => serializeLocalStorage(storage({ ...seed, "star-catcher-shop-v1": "{" }), options), /invalid JSON/);
  const save = serializeLocalStorage(storage(seed), options);
  assert.throws(() => deserializeCloudSave({ ...save, schemaVersion: 2 }, options), /Unsupported/);
  assert.throws(() => serializeLocalStorage(storage({ ...seed, "star-catcher-store-v1": JSON.stringify({ ...JSON.parse(seed["star-catcher-store-v1"]), exploit: 1 }) }), options), /unknown field/);
});

test("restore plan contains ten portable keys and leaves marker untouched", () => {
  const plan = deserializeCloudSave(serializeLocalStorage(storage(seed), options), options);
  assert.equal(Object.keys(plan).length, 10);
  assert.equal(Object.hasOwn(plan, "star-catcher-crystals-migrated-v1"), false);
});
