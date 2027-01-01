// Narrow projection matching the current server's non-economic save allowlist.
// Never use the full local snapshot for authenticated upload.
const GALAXY = "star-catcher-galaxy-v1";
const BEST = "star-catcher-best";
const GRAPHICS = "star-catcher-graphics-v1";
export const SYNC_KEYS = Object.freeze([GALAXY, BEST, GRAPHICS]);
const WORLD_IDS = new Set(["first-flight", "amethyst-depth", "fire-frontier", "ice-abyss", "universe-heart", "comet-belt"]);
const QUALITIES = new Set(["auto", "high", "balanced", "low"]);
const exact = (obj, keys) => obj && typeof obj === "object" && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k));
const number = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
export function validateSafeSave(save) {
  if (!exact(save, ["schemaVersion","progress","settings","statistics"]) || save.schemaVersion !== 1 ||
      !exact(save.progress, ["galaxy"]) || !exact(save.progress.galaxy, ["completed","selectedWorldId"]) ||
      !number(save.progress.galaxy.completed,8) ||
      !(save.progress.galaxy.selectedWorldId === null || WORLD_IDS.has(save.progress.galaxy.selectedWorldId)) ||
      !exact(save.settings, ["graphicsQuality"]) || !QUALITIES.has(save.settings.graphicsQuality) ||
      !exact(save.statistics, ["bestScore"]) || !number(save.statistics.bestScore,Number.MAX_SAFE_INTEGER)) {
    throw new TypeError("Invalid non-economic cloud save");
  }
  return save;
}
export function readSafeLocal(storage) {
  const raw = storage.getItem(GALAXY);
  const local = raw === null ? {} : JSON.parse(raw);
  if (!local || typeof local !== "object" || Array.isArray(local)) throw new TypeError("Invalid local galaxy");
  const best = storage.getItem(BEST);
  if (best !== null && !/^\d+$/.test(best)) throw new TypeError("Invalid local best score");
  return validateSafeSave({
    schemaVersion: 1,
    progress: { galaxy: { completed: local.completed ?? 0, selectedWorldId: local.selectedWorldId ?? null } },
    settings: { graphicsQuality: storage.getItem(GRAPHICS) ?? "auto" },
    statistics: { bestScore: best === null ? 0 : Number(best) }
  });
}
// Return a plan only; game UI must get user agreement and backup before applying.
// No wallet, shop, upgrades, achievements, migration marker or premium ownership.
export function planSafeRestore(save) {
  validateSafeSave(save);
  return Object.freeze({
    [GALAXY]: JSON.stringify(save.progress.galaxy),
    [BEST]: String(save.statistics.bestScore),
    [GRAPHICS]: save.settings.graphicsQuality
  });
}
// Explicit reads and compare-and-swap writes; never retry conflicts automatically.
export function createSafeSync({request, newId = () => crypto.randomUUID()} = {}) {
  if (typeof request !== "function") throw new TypeError("Authenticated request required");
  async function load() {
    const response = await request("/api/save", {method:"GET"});
    if (!response.ok) throw new Error("Cloud read failed: " + response.status);
    const data = await response.json();
    if (data.ok !== true || !number(data.version,Number.MAX_SAFE_INTEGER) ||
        (data.version === 0 ? data.save !== null : !data.save)) throw new Error("Invalid cloud response");
    if (data.save !== null) validateSafeSave(data.save);
    return {save:data.save,version:data.version,updatedAt:data.updatedAt};
  }
  async function upload(save, baseVersion) {
    validateSafeSave(save);
    if (!number(baseVersion,Number.MAX_SAFE_INTEGER)) throw new TypeError("Invalid base version");
    const clientSaveId = newId();
    if (typeof clientSaveId !== "string" || !/^[A-Za-z0-9._:-]{1,64}$/.test(clientSaveId)) throw new TypeError("Invalid client save ID");
    const response = await request("/api/save", {method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({schemaVersion:1,baseVersion,clientSaveId,save})});
    if (response.status === 409) {
      const result = await response.json();
      if (result.code !== "SAVE_VERSION_CONFLICT" || !number(result.version,Number.MAX_SAFE_INTEGER)) throw new Error("Invalid conflict response");
      return {conflict:true,version:result.version};
    }
    if (!response.ok) throw new Error("Cloud write failed: " + response.status);
    const result = await response.json();
    if (result.ok !== true || result.clientSaveId !== clientSaveId || result.version !== baseVersion + 1) throw new Error("Invalid cloud write response");
    return {conflict:false,version:result.version,updatedAt:result.updatedAt};
  }
  return Object.freeze({load,upload});
}
