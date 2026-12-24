/* Scalable level progression. Existing launch levels keep their exact catalog values. */
(function(){
  'use strict';
  const FIRST_CAMPAIGN_LEVELS = 5;
  const BASE_TARGET = 16;
  const TARGET_STEP = 0.4;
  const MAX_TARGET = 54;
  const BASE_DURATION = 30;
  function getLevelConfig(level, catalogEntry){
    const n = Math.max(1, Math.floor(Number(level) || 1));
    const entry = catalogEntry || {};
    const legacy = n <= FIRST_CAMPAIGN_LEVELS;
    const targetStars = legacy
      ? Math.max(1, Number(entry.targetStars) || (8 + (n - 1) * 2))
      : Math.min(MAX_TARGET, BASE_TARGET + Math.floor((n - FIRST_CAMPAIGN_LEVELS) * TARGET_STEP));
    const durationSeconds = legacy
      ? Math.max(1, Number(entry.durationSeconds) || BASE_DURATION)
      : Math.max(1, Number(entry.durationSecondsOverride) || BASE_DURATION);
    const spawnPressure = n <= 6
      ? (n - 1) * 0.055
      : 0.275 + Math.min(0.145, (n - 6) * 0.002);
    const speedBonus = n <= 6
      ? Math.min(60, (n - 1) * 12)
      : 60 + Math.min(15, (n - 6) * 0.18);
    return Object.freeze({
      ...entry,
      level: n,
      targetStars,
      durationSeconds,
      spawnPressure,
      speedBonus
    });
  }
  window.STAR_CATCHER_PROGRESSION = Object.freeze({ getLevelConfig });
})();
