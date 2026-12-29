// Pure, side-effect-free mapper between the game's 11 localStorage keys and cloud-save v1.
// The crystal migration marker is deliberately device-local and never enters the cloud payload.
export const CLOUD_SAVE_SCHEMA_VERSION = 1;

export const LOCAL_SAVE_KEYS = Object.freeze([
  "star-catcher-galaxy-v1",
  "star-catcher-achievements-v1",
  "star-catcher-best",
  "star-catcher-credits-v1",
  "star-catcher-crystals-v1",
  "star-catcher-crystals-migrated-v1",
  "star-catcher-shop-v1",
  "star-catcher-ship-upgrades-v1",
  "star-catcher-store-v1",
  "star-catcher-store-runs-v1",
  "star-catcher-graphics-v1"
]);

const STORE_LIMITS = Object.freeze({
  shield: 30, magnet: 30, engine: 3, collector: 3,
  scanner: 3, stabilizer: 2, chronometer: 2, navGuide: 3
});
const RUN_KEYS = Object.freeze(["engine", "collector", "scanner"]);
const SHIP_UPGRADE_KEYS = Object.freeze(["shadowGhost", "starGuardian"]);
const GRAPHICS = new Set(["auto", "high", "balanced", "low"]);

function object(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(label + " must be an object");
  return value;
}
function jsonObject(raw, label, fallback = {}) {
  if (raw == null || raw === "") return fallback;
  let value;
  try { value = JSON.parse(raw); } catch { throw new TypeError(label + " contains invalid JSON"); }
  return object(value, label);
}
function integer(value, label, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new TypeError(label + " is outside its allowed integer range");
  return n;
}
function id(value, allowed, label) {
  if (typeof value !== "string" || !allowed.has(value)) throw new TypeError(label + " is not a recognized game ID");
  return value;
}
function allowedSet(values, label) {
  if (!Array.isArray(values) || values.length === 0 || values.some(v => typeof v !== "string" || !v)) {
    throw new TypeError(label + " allowlist is required");
  }
  return new Set(values);
}
function pickBounded(source, limits, label) {
  const out = {};
  for (const [key, max] of Object.entries(limits)) out[key] = integer(source[key] ?? 0, label + "." + key, 0, max);
  for (const key of Object.keys(source)) if (!(key in limits)) throw new TypeError(label + " has unknown field " + key);
  return out;
}

export function serializeLocalStorage(storage, options = {}) {
  if (!storage || typeof storage.getItem !== "function") throw new TypeError("A Storage-like object is required");
  const worlds = allowedSet(options.worldIds, "worldIds");
  const skins = allowedSet(options.skinIds, "skinIds");
  const achievementIds = allowedSet(options.achievementIds, "achievementIds");
  const maxLevels = integer(options.maxLevels, "maxLevels", 1, 100000);

  const galaxy = jsonObject(storage.getItem("star-catcher-galaxy-v1"), "galaxy");
  const achievements = jsonObject(storage.getItem("star-catcher-achievements-v1"), "achievements");
  const shop = jsonObject(storage.getItem("star-catcher-shop-v1"), "shop");
  const shipUpgrades = jsonObject(storage.getItem("star-catcher-ship-upgrades-v1"), "ship upgrades");
  const store = jsonObject(storage.getItem("star-catcher-store-v1"), "store");
  const runsRaw = storage.getItem("star-catcher-store-runs-v1");
  const runs = jsonObject(runsRaw, "store runs");

  const unlocked = achievements.unlocked ?? [];
  if (!Array.isArray(unlocked) || unlocked.length > achievementIds.size) throw new TypeError("achievements.unlocked is invalid");
  const normalizedUnlocked = [...new Set(unlocked.map(v => id(v, achievementIds, "achievement")))];
  const owned = shop.owned ?? ["mint"];
  if (!Array.isArray(owned) || owned.length > skins.size) throw new TypeError("shop.owned is invalid");
  const normalizedOwned = [...new Set(["mint", ...owned.map(v => id(v, skins, "skin"))])];
  if (!skins.has("mint")) throw new TypeError("skin allowlist must include mint");
  const selected = id(shop.selected ?? "mint", skins, "shop.selected");
  if (!normalizedOwned.includes(selected)) throw new TypeError("selected skin must be owned");

  const selectedWorldId = galaxy.selectedWorldId == null ? null : id(galaxy.selectedWorldId, worlds, "galaxy.selectedWorldId");
  const bestRaw = storage.getItem("star-catcher-best");
  const bestScore = bestRaw == null || bestRaw === "" ? 0 : integer(bestRaw, "best score");
  const creditsRaw = storage.getItem("star-catcher-credits-v1");
  const crystalsRaw = storage.getItem("star-catcher-crystals-v1");
  const graphics = storage.getItem("star-catcher-graphics-v1") ?? "auto";
  if (!GRAPHICS.has(graphics)) throw new TypeError("graphics quality is invalid");

  return {
    schemaVersion: CLOUD_SAVE_SCHEMA_VERSION,
    progress: {
      galaxy: {
        completed: integer(galaxy.completed ?? 0, "galaxy.completed", 0, maxLevels),
        selectedWorldId
      }
    },
    settings: { graphicsQuality: graphics },
    ships: { ownedSkins: normalizedOwned, selectedSkin: selected },
    upgrades: {
      ship: pickBounded(shipUpgrades, Object.fromEntries(SHIP_UPGRADE_KEYS.map(k => [k, 3])), "ship upgrades"),
      store: pickBounded(store, STORE_LIMITS, "store"),
      storeRuns: pickBounded(
        runsRaw == null || runsRaw === ""
          ? Object.fromEntries(RUN_KEYS.map(k => [k, store[k] > 0 ? 10 : 0]))
          : runs,
        Object.fromEntries(RUN_KEYS.map(k => [k, 30])),
        "store runs"
      )
    },
    currency: {
      credits: creditsRaw == null || creditsRaw === "" ? 0 : integer(creditsRaw, "credits"),
      crystals: crystalsRaw == null || crystalsRaw === "" ? integer(achievements.crystals ?? 0, "legacy crystals") : integer(crystalsRaw, "crystals")
    },
    achievements: {
      unlocked: normalizedUnlocked,
      crystals: integer(achievements.crystals ?? 0, "achievements.crystals"),
      gold: integer(achievements.gold ?? 0, "achievements.gold")
    },
    statistics: { bestScore }
  };
}

// Returns a write plan. Caller must take a local backup and obtain explicit confirmation
// before applying it. The migration marker is intentionally absent from this plan.
export function deserializeCloudSave(save, options = {}) {
  object(save, "save");
  if (save.schemaVersion !== CLOUD_SAVE_SCHEMA_VERSION) throw new TypeError("Unsupported cloud save schemaVersion");
  const worlds = allowedSet(options.worldIds, "worldIds");
  const skins = allowedSet(options.skinIds, "skinIds");
  const achievementIds = allowedSet(options.achievementIds, "achievementIds");
  const maxLevels = integer(options.maxLevels, "maxLevels", 1, 100000);

  const progress = object(save.progress, "progress");
  const galaxy = object(progress.galaxy, "progress.galaxy");
  const selectedWorldId = galaxy.selectedWorldId == null ? null : id(galaxy.selectedWorldId, worlds, "selectedWorldId");
  const settings = object(save.settings, "settings");
  if (!GRAPHICS.has(settings.graphicsQuality)) throw new TypeError("graphics quality is invalid");
  const ships = object(save.ships, "ships");
  if (!Array.isArray(ships.ownedSkins) || ships.ownedSkins.length > skins.size) throw new TypeError("ownedSkins is invalid");
  const owned = [...new Set(["mint", ...ships.ownedSkins.map(v => id(v, skins, "owned skin"))])];
  const selected = id(ships.selectedSkin, skins, "selectedSkin");
  if (!owned.includes(selected)) throw new TypeError("selected skin must be owned");
  const upgrades = object(save.upgrades, "upgrades");
  const shipUpgrades = pickBounded(object(upgrades.ship, "upgrades.ship"), Object.fromEntries(SHIP_UPGRADE_KEYS.map(k => [k, 3])), "upgrades.ship");
  const store = pickBounded(object(upgrades.store, "upgrades.store"), STORE_LIMITS, "upgrades.store");
  const runs = pickBounded(object(upgrades.storeRuns, "upgrades.storeRuns"), Object.fromEntries(RUN_KEYS.map(k => [k, 30])), "upgrades.storeRuns");
  const currency = object(save.currency, "currency");
  const achievements = object(save.achievements, "achievements");
  if (!Array.isArray(achievements.unlocked) || achievements.unlocked.length > achievementIds.size) throw new TypeError("unlocked achievements are invalid");
  const unlocked = [...new Set(achievements.unlocked.map(v => id(v, achievementIds, "achievement")))];
  const statistics = object(save.statistics, "statistics");

  const plan = {
    "star-catcher-galaxy-v1": JSON.stringify({ completed: integer(galaxy.completed, "galaxy.completed", 0, maxLevels), selectedWorldId }),
    "star-catcher-achievements-v1": JSON.stringify({
      unlocked,
      crystals: integer(achievements.crystals, "achievements.crystals"),
      gold: integer(achievements.gold, "achievements.gold")
    }),
    "star-catcher-best": String(integer(statistics.bestScore, "bestScore")),
    "star-catcher-credits-v1": String(integer(currency.credits, "credits")),
    "star-catcher-crystals-v1": String(integer(currency.crystals, "crystals")),
    "star-catcher-shop-v1": JSON.stringify({ owned, selected }),
    "star-catcher-ship-upgrades-v1": JSON.stringify(shipUpgrades),
    "star-catcher-store-v1": JSON.stringify(store),
    "star-catcher-store-runs-v1": JSON.stringify(runs),
    "star-catcher-graphics-v1": settings.graphicsQuality
  };
  return Object.freeze(plan);
}
