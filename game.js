/* ==========================================================
   AIR BLAST ADVENTURE — v2 full 2D mobile game
   No jump button. Movement via analog stick.
   Air Blast = directional impulse (aim-based, auto-corrects
   downward aim into an upward recovery burst).
   Energy Pulse = ranged attack on enemies, costs energy.
   ========================================================== */

(function () {
  "use strict";
  const __t = (k, p) => window.ABH_I18N.t(k, p); // i18n (see i18n.js)

  // ---------------------------------------------------------
  // CANVAS SETUP
  // ---------------------------------------------------------
  const canvas = document.getElementById("gameCanvas");
  let ctx = canvas.getContext("2d"); // `let`: the shop's form previews briefly swap it to draw the classic humanoid on a small canvas

  // ---------------------------------------------------------
  // PHASE 15 — NETWORK DEBUG MODE (?debug=1 only, never shown otherwise)
  // ---------------------------------------------------------
  let DEBUG = false;
  try { DEBUG = new URLSearchParams(window.location.search).get("debug") === "1"; } catch (e) { DEBUG = false; }
  const netDebugPanel = DEBUG ? document.getElementById("netDebugPanel") : null;
  if (netDebugPanel) netDebugPanel.classList.remove("hidden");
  let debugFrameCount = 0, debugFpsAccum = 0, debugFps = 0, debugRefreshAccum = 0;
  // Room id / seed aren't tracked anywhere else in the codebase (Duel/Co-op
  // use manual offer/answer codes, not a room id) — this is the one place
  // that remembers them, purely for the debug readout.
  let debugRoomId = null, debugLevelSeed = null, debugTick = 0;

  // Phone camera zoom-in: >1 = closer view (see less, things look bigger). Visual only — VW stays 960 so levels/multiplayer are unchanged.
  const TOUCH_VIEW_ZOOM = 1.25;
  let viewZoom = 1;
  function visibleW() { return VW / viewZoom; }
  let VW = 960, VH = 540; // internal virtual resolution (VH adapts to real aspect ratio in resize())
  // Gap between the ground line and the screen bottom (the lower it is, the shorter the visible ground).
  // Touch devices keep a bigger gap so the joystick/action buttons never cover the player or terrain;
  // computer screens (no on-screen controls) get a short ground.
  function groundMargin() { return document.documentElement.classList.contains("has-touch") ? 205 / viewZoom : 90 / viewZoom; } // touch: bigger action buttons need the ground higher (was 150)
  let GROUND_Y = VH - groundMargin(); // recomputed live in resize() below — must track VH, never go stale
  let scaleFactor = 1, offsetX = 0, offsetY = 0;

  // Canvas pixel ratio cap. Touch devices that cannot hold ~45fps while playing step this down automatically
  // (see adaptResolution); it only ever steps down and is remembered, so a slow phone gets snappier controls.
  let dprCap = 2;
  try { const v = parseFloat(localStorage.getItem("airBlastHero_dprCap")); if (v >= 1 && v <= 2) dprCap = v; } catch (_) {}
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    // Defensive fallback: some embedding contexts (e.g. an iframe that
    // hasn't finished laying out yet) can briefly report 0 for innerWidth/
    // innerHeight — dividing by that produces Infinity/NaN and breaks every
    // canvas draw call downstream (createLinearGradient throws first).
    // Real browser tabs/PWA installs always give a real, positive size.
    const w = window.innerWidth || 960;
    const h = window.innerHeight || 540;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Keep the horizontal virtual width fixed at 960 so side-scrolling
    // visibility/difficulty stays consistent, and adapt the virtual
    // height to match the real screen's aspect ratio. This lets the
    // game fill a tall portrait phone screen naturally (no forced
    // rotation, no black bars) instead of being locked to landscape.
    // Clamped so very extreme device shapes (a super-tall narrow phone,
    // or a wide tablet/monitor) don't stretch the play area into an
    // unplayable sliver or a mostly-empty column.
    viewZoom = document.documentElement.classList.contains("has-touch") ? TOUCH_VIEW_ZOOM : 1;
    VH = Math.max(480 / viewZoom, Math.min(VW * (h / w) / viewZoom, 1000 / viewZoom));
    if (!Number.isFinite(VH) || VH <= 0) VH = 540; // last-resort safety net, same reasoning as above
    scaleFactor = (w / VW) * viewZoom;
    offsetX = 0;
    offsetY = 0;
    GROUND_Y = VH - groundMargin();
  }
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 200));
  resize();

  // ---------------------------------------------------------
  // SETTINGS + SAVE (localStorage)
  // ---------------------------------------------------------
  const TOTAL_LEVELS = 30;
  const BOSS_LEVEL = TOTAL_LEVELS;
  // Final boss is a GIANT (was 74x104). Machine-gun ammo is limited on the boss level only.
  const BOSS_GIANT_W = 160, BOSS_GIANT_H = 225; // shrunk from 270x380 so the whole boss fits on screen
  const BOSS_AMMO_CRATE = 40;    // machine-gun rounds per ammo crate (+6 shotgun shells)
  const MAX_GENERATION_ATTEMPTS = 10; // PHASE 10 — regeneration retry cap before falling back to a known-safe layout
  // Permanent upgrades (bought with lifetime upgrade points, persisted in save)
  const UPGRADE_DEFS = {
    energy: { get label() { return __t("up.energy"); }, step: 15, maxLevel: 4, baseCost: 3, icon: "⚡" },
    health: { get label() { return __t("up.health"); }, step: 15, maxLevel: 4, baseCost: 3, icon: "❤️" },
    damage: { get label() { return __t("up.damage"); }, step: 4, maxLevel: 4, baseCost: 4, icon: "🔫" }
  };

  // ---------------------------------------------------------
  // POWER-UP REGISTRY (single source of truth: id, icon, colour, rarity,
  // shop price, duration, stack limit). POWERUP_DURATION / _COLORS / _ICONS
  // below are DERIVED from it so they can never drift apart.
  // Names/descriptions come from i18n (pu.<id> / pu.d.<id>), never hard-coded.
  // ---------------------------------------------------------
  const POWERUP_REGISTRY = {};
  [
    //  id           icon    colour     rarity       price dur stack timer            mp     weight boss        restrict
    ["shield",     "🛡️", "#6fe9ff", "common",       40,   8,   5, "shieldTime",    true,  1,   "shield",    true],
    ["rapid",      "🔫", "#ffd166", "common",       45,  10,   5, "rapidTime",     true,  1,   "rapid",     true],
    ["overcharge", "💥", "#ff8a3d", "rare",         55,   7,   5, "overchargeTime", true, 1,   "overcharge", true],
    ["magnet",     "🧲", "#ff6fa8", "rare",         60,  12,   5, "magnetTime",    false, 1,   "none",      true],
    ["slow",       "⏳", "#8ab6ff", "rare",         70,   6,   5, "slowTime",      false, 1,   "slow",      true],
    ["legend",     "🔥", "#ff3b2f", "legendary",   220,  15,   3, "legendTime",    false, 0.4, "legend",    true],
    ["speed",      "💨", "#7dff9a", "common",       45,  10,   5, "speedTime",     false, 1,   "none",      false],
    ["heal",       "❤️", "#ff5c7a", "common",       30,   0,   5, null,            false, 1,   "none",      false],
    ["infenergy",  "🔋", "#4aa8ff", "epic",         90,  10,   5, "infEnergyTime", false, 1,   "none",      false]
  ].forEach(([id, icon, color, rarity, price, duration, stackLimit, timer, mp, weight, bossKey, hasRestrict]) => {
    POWERUP_REGISTRY[id] = Object.freeze({
      id, icon, color, rarity, price, duration, stackLimit, timer, weight,
      mp,                         // true = also appears/works as a synced pickup in multiplayer matches; false = solo only
      cooldown: 0.4,              // seconds between two bag activations (anti double-tap)
      get name() { return __t("pu.n." + id); },
      get desc() { return __t("pu.d." + id, puTextParams(duration)); },       // the real effect
      get effect() { return this.desc; },
      get boss() { return __t("pu.b." + bossKey, puTextParams(duration)); },               // interaction with bosses
      get restrict() { return hasRestrict ? __t("pu.r." + id) : ""; },                                    // item-specific limits
      get bagRule() { return timer ? __t("pu.r.noReuse") : __t("pu.r.heal"); },                          // when the bag refuses it
      get mpRule() { return __t(mp ? "pu.m.sync" : "pu.m.solo"); },                                       // multiplayer rules
      get rarityLabel() { return __t("rarity." + rarity); }
    });
  });
  // look used for the local player (purchasable form) — falls back to the classic humanoid
  const FORM_REGISTRY = {};
  [  //  id         icon  rarity   price
    ["dragon",     "🐉", "epic",    400],
    ["phoenix",    "🔥", "epic",    450],
    ["wolf",       "🐺", "rare",    250],
    ["robot",      "🤖", "rare",    250],
    ["alien",      "👽", "rare",    300],
    ["skeleton",   "💀", "rare",    200]
  ].forEach(([id, icon, rarity, price]) => {
    FORM_REGISTRY[id] = Object.freeze({
      id, icon, rarity, price,
      get name() { return __t("form.n." + id); },
      get desc() { return __t("form.d." + id); },
      get rarityLabel() { return __t("rarity." + rarity); }
    });
  });
  function sanitizeForms(raw) {
    const out = {};
    for (const id in FORM_REGISTRY) out[id] = !!(raw && typeof raw === "object" && raw[id] === true);
    return out;
  }
  function hasSavedField(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }
  function sanitizeForm(id, forms) {
    return (typeof id === "string" && hasSavedField(FORM_REGISTRY, id) && forms[id] === true) ? id : "default";
  }
  const SAVE_VERSION = 4;          // v3 = adds coins + inventory; v4 = adds storyIntroCompleted + storyProgress (intro state split from airPushUnlocked)
  // STORY INTRO PROGRESS — independent from airPushUnlocked (an ability). Stages only ever move forward.
  const STORY_STAGES = ["a1_start", "a1_ruined", "a1_facility", "a1_discovered", "a2", "done"];
  function storyStageRank(s) { const i = STORY_STAGES.indexOf(s); return i < 0 ? 0 : i; }
  // Intro errands (v22.15). Stored INSIDE the active profile's save, so they follow the profile and survive restarts.
  // call: 0 not done / 2 done · pkg: 0 not taken / 1 carrying / 2 delivered (reward paid) · cat: 0 / 1 petted (reward paid)
  function sanitizeStoryMissions(raw) {
    const o = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
    const pkg = (o.pkg === 1 || o.pkg === 2) ? o.pkg : 0;
    return { call: (o.call === 2 || pkg > 0) ? 2 : 0, pkg, cat: o.cat === 1 ? 1 : 0 };
  }
  function sanitizeStoryProgress(raw, legacy) {
    // legacy = { airPush, done } is only used when the field is absent (saves from before v4)
    let stage = (raw && typeof raw === "object" && STORY_STAGES.includes(raw.stage)) ? raw.stage : null;
    if (!stage) stage = legacy.done ? "done" : (legacy.airPush ? "a1_discovered" : "a1_start");
    const x = (raw && typeof raw === "object" && typeof raw.x === "number" && Number.isFinite(raw.x)) ? clamp(raw.x, 0, 6000) : 0;
    return { stage, x };
  }
  const COIN_CAP = 999999;
  function sanitizeInventory(raw) {
    const out = {};
    for (const id in POWERUP_REGISTRY) {
      const q = raw && typeof raw === "object" ? Number(raw[id]) : 0;
      out[id] = Number.isFinite(q) ? clamp(Math.floor(q), 0, POWERUP_REGISTRY[id].stackLimit) : 0;
    }
    return out;
  }

  // ---- SAVE PROFILES storage layout ----
  //   abh_profiles_index    : { v, profiles: [{ id, name, created, lastPlayed, summary }] }
  //   abh_profile_<id>      : one complete save (same format as the old single save; fully independent per player)
  //   abh_active_profile    : id of the last profile used (only pre-selects a card, never auto-enters)
  //   abh_device_settings   : sound / vibration / touch-controls (shared by every profile on this device)
  // Legacy single save: airBlastHero_save_v2 (migrated once into a profile, then left untouched as a safety copy).
  const LEGACY_SAVE_KEY = "airBlastHero_save_v2";
  const PROFILES_INDEX_KEY = "abh_profiles_index";
  const PROFILE_KEY_PREFIX = "abh_profile_";
  const LAST_PROFILE_KEY = "abh_active_profile";
  const DEVICE_SETTINGS_KEY = "abh_device_settings";
  const LEGACY_MIGRATED_FLAG = "abh_legacy_migrated";
  const ENTER_PROFILE_KEY = "abh_enter_profile";   // sessionStorage hand-off: profile screen -> page reload -> game
  const PROFILE_NAME_MAX = 20;
  const DEVICE_SETTING_KEYS = ["soundEnabled", "vibrationEnabled", "touchControlsEnabled", "touchControlsUserSet"];
  let CORRUPT_SAVE_BACKUP_PREFIX = PROFILE_KEY_PREFIX + "none_backup_corrupt_";
  let saveWriteBlockedByCorruption = false;

  function preserveCorruptSave(raw, reason) {
    let backupKey = null;
    let saved = false;
    try {
      if (typeof raw !== "string") throw new Error("raw save text unavailable");
      let highestSuffix = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(CORRUPT_SAVE_BACKUP_PREFIX)) continue;
        if (localStorage.getItem(key) === raw) {
          backupKey = key;
          saved = true;
          break;
        }
        const suffix = Number(key.slice(CORRUPT_SAVE_BACKUP_PREFIX.length));
        if (Number.isInteger(suffix) && suffix > highestSuffix) highestSuffix = suffix;
      }
      if (!saved) {
        backupKey = CORRUPT_SAVE_BACKUP_PREFIX + (highestSuffix + 1);
        localStorage.setItem(backupKey, raw);
        saved = true;
      }
    } catch (e) {
      saveWriteBlockedByCorruption = true;
    }
    if (DEBUG) {
      console.warn("[AirBlastAdventure] Invalid save data detected; the original text was " +
        (saved ? "preserved separately." : "not preserved, so saving is blocked."),
      { reason, backupKey });
    }
    return saved;
  }

  function sanitizeSavedCount(value, fallback, onInvalid) {
    if (value === undefined) return fallback;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      onInvalid();
      return fallback;
    }
    if (!Number.isInteger(value)) onInvalid();
    return Math.floor(value);
  }

  function isValidInventorySave(raw) {
    if (raw === undefined) return true;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    for (const key of Object.keys(raw)) {
      if (!hasSavedField(POWERUP_REGISTRY, key)) return false;
      const value = raw[key];
      if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) ||
          value < 0 || value > POWERUP_REGISTRY[key].stackLimit) return false;
    }
    return true;
  }

  function isValidFormsSave(raw) {
    if (raw === undefined) return true;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    for (const key of Object.keys(raw)) {
      if (!hasSavedField(FORM_REGISTRY, key) || typeof raw[key] !== "boolean") return false;
    }
    return true;
  }

  function isValidUpgradesSave(raw) {
    if (raw === undefined) return true;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    for (const key of Object.keys(raw)) {
      if (!hasSavedField(UPGRADE_DEFS, key)) return false;
      const value = raw[key];
      if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) ||
          value < 0 || value > UPGRADE_DEFS[key].maxLevel) return false;
    }
    return true;
  }

  function sanitizeLevelRecord(raw, kind, onInvalid) {
    const out = Object.create(null);
    if (raw === undefined) return out;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      onInvalid();
      return out;
    }
    for (const [key, value] of Object.entries(raw)) {
      const levelNum = Number(key);
      if (!Number.isInteger(levelNum) || String(levelNum) !== key || levelNum < 1 || levelNum > TOTAL_LEVELS) {
        onInvalid();
        continue;
      }
      if (kind === "medals") {
        if (["bronze", "silver", "gold", "s"].includes(value)) out[key] = value;
        else onInvalid();
      } else if (kind === "perfectRuns") {
        if (value === true) out[key] = true;
        else onInvalid();
      } else if (kind === "timeAttackBest") {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) out[key] = value;
        else onInvalid();
      } else if (kind === "scoreAttackBest") {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          if (!Number.isInteger(value)) onInvalid();
          out[key] = Math.floor(value);
        } else onInvalid();
      }
    }
    return out;
  }

  function loadSaveRaw(key) {
    const fallback = { unlockedLevel: 1, soundEnabled: true, vibrationEnabled: true, touchControlsEnabled: true, touchControlsUserSet: false, medals: {}, goldSkinUnlocked: false, goldSkinActive: false, legendarySkinUnlocked: false, trailColor: "default", bestScore: 0, upgradePoints: 0, upgrades: { energy: 0, health: 0, damage: 0 }, timeAttackUnlocked: false, timeAttackBest: {}, tutorialDone: false, airPushUnlocked: false, storyIntroCompleted: false, storyProgress: { stage: "a1_start", x: 0 }, storyMissions: { call: 0, pkg: 0, cat: 0 }, perfectRuns: {}, hardcoreBestLevel: 0, scoreAttackBest: {}, survivalBestWave: 0, storyCompleted: false, storySeed: "", weapon: "melee", laserBattery: 0, laserBatteryFound: false, coins: 0, inventory: sanitizeInventory(null), forms: sanitizeForms(null), form: "default", saveVersion: SAVE_VERSION };
    saveWriteBlockedByCorruption = false;
    if (!key) return fallback;   // no profile selected yet: blank in-memory data that can never be written
    CORRUPT_SAVE_BACKUP_PREFIX = key + "_backup_corrupt_";
    let raw = null;
    try {
      raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        preserveCorruptSave(raw, "save root must be an object");
        return fallback;
      }
      let hasInvalidFields = false;
      const markInvalid = () => { hasInvalidFields = true; };
      const hasField = (key) => hasSavedField(parsed, key);
      for (const key of ["soundEnabled", "vibrationEnabled", "touchControlsEnabled", "touchControlsUserSet",
        "goldSkinUnlocked", "goldSkinActive", "legendarySkinUnlocked", "timeAttackUnlocked", "tutorialDone", "airPushUnlocked", "storyCompleted", "storyIntroCompleted"]) {
        if (hasField(key) && typeof parsed[key] !== "boolean") markInvalid();
      }
      if (hasField("saveVersion") && (!Number.isInteger(parsed.saveVersion) || parsed.saveVersion < 1 ||
          parsed.saveVersion > SAVE_VERSION)) markInvalid();
      if (hasField("coins") && (typeof parsed.coins !== "number" || !Number.isFinite(parsed.coins) ||
          !Number.isInteger(parsed.coins) || parsed.coins < 0 || parsed.coins > COIN_CAP)) markInvalid();
      if (!isValidInventorySave(parsed.inventory)) markInvalid();
      if (!isValidFormsSave(parsed.forms)) markInvalid();
      if (!isValidUpgradesSave(parsed.upgrades)) markInvalid();
      if (hasField("form") && (typeof parsed.form !== "string" ||
          (parsed.form !== "default" && !hasSavedField(FORM_REGISTRY, parsed.form)))) markInvalid();
      if (hasField("trailColor") && typeof parsed.trailColor !== "string") markInvalid();
      if (hasField("weapon") && (typeof parsed.weapon !== "string" ||
          !["gun", "shotgun", "laser", "melee", "dash"].includes(parsed.weapon))) markInvalid();
      const upg = parsed.upgrades && typeof parsed.upgrades === "object" ? parsed.upgrades : {};
      // SAVE MIGRATION (v2 -> v3): every old field is read exactly as before;
      // coins / inventory simply default to 0 / empty. The untouched original
      // is kept once under a backup key so nothing can be lost.
      const needsStamp = parsed.saveVersion !== SAVE_VERSION;
      if (needsStamp) { try {
        const bk = key + "_backup_pre_v" + (Number.isInteger(parsed.saveVersion) && parsed.saveVersion >= 3 ? 4 : 3);
        if (!localStorage.getItem(bk)) localStorage.setItem(bk, raw);
      } catch (e) {} }
      // STORY MIGRATION (v3 -> v4): the intro counts as finished only when the old flags prove it (tutorialDone && Air Push).
      // Saves that unlocked Air Push but never finished resume at the end of Area 1; older ones start the intro.
      const legacyIntroDone = parsed.tutorialDone === true && parsed.airPushUnlocked === true;
      const storyIntroCompleted = hasField("storyIntroCompleted") ? parsed.storyIntroCompleted === true : legacyIntroDone;
      let storyProgress = sanitizeStoryProgress(parsed.storyProgress, { airPush: parsed.airPushUnlocked === true, done: storyIntroCompleted });
      if (storyIntroCompleted) storyProgress = { stage: "done", x: 0 };
      let unlockedLevel = sanitizeSavedCount(parsed.unlockedLevel, 1, markInvalid);
      if (unlockedLevel < 1) { markInvalid(); unlockedLevel = 1; }
      if (unlockedLevel > TOTAL_LEVELS) { markInvalid(); unlockedLevel = TOTAL_LEVELS; }
      const hardcoreBestLevel = sanitizeSavedCount(parsed.hardcoreBestLevel, 0, markInvalid);
      const survivalBestWave = sanitizeSavedCount(parsed.survivalBestWave, 0, markInvalid);
      if (hardcoreBestLevel > TOTAL_LEVELS) markInvalid();
      const sanitized = {
        _stamp: needsStamp,
        coins: Number.isFinite(parsed.coins) ? clamp(Math.floor(parsed.coins), 0, COIN_CAP) : 0,
        inventory: sanitizeInventory(parsed.inventory),
        forms: sanitizeForms(parsed.forms),
        form: sanitizeForm(parsed.form, sanitizeForms(parsed.forms)),
        saveVersion: SAVE_VERSION,
        unlockedLevel,
        soundEnabled: parsed.soundEnabled !== false,
        vibrationEnabled: parsed.vibrationEnabled !== false,
        // BUGFIX: touchControlsEnabled is only an override when the player
        // actually flipped the toggle (touchControlsUserSet). Saves written
        // by older builds only carry the default `true`, which used to
        // switch off auto-detection and show the buttons on desktop; those
        // saves now have no userSet flag, so they go back to auto-detect.
        touchControlsEnabled: parsed.touchControlsEnabled !== false,
        touchControlsUserSet: parsed.touchControlsUserSet === true,
        medals: sanitizeLevelRecord(parsed.medals, "medals", markInvalid),
        goldSkinUnlocked: !!parsed.goldSkinUnlocked,
        goldSkinActive: !!parsed.goldSkinActive,
        legendarySkinUnlocked: !!parsed.legendarySkinUnlocked,
        trailColor: typeof parsed.trailColor === "string" ? parsed.trailColor : "default",
        bestScore: sanitizeSavedCount(parsed.bestScore, 0, markInvalid),
        upgradePoints: sanitizeSavedCount(parsed.upgradePoints, 0, markInvalid),
        upgrades: {
          energy: clamp(upg.energy || 0, 0, UPGRADE_DEFS.energy.maxLevel),
          health: clamp(upg.health || 0, 0, UPGRADE_DEFS.health.maxLevel),
          damage: clamp(upg.damage || 0, 0, UPGRADE_DEFS.damage.maxLevel)
        },
        timeAttackUnlocked: !!parsed.timeAttackUnlocked,
        timeAttackBest: sanitizeLevelRecord(parsed.timeAttackBest, "timeAttackBest", markInvalid),
        tutorialDone: !!parsed.tutorialDone,
        airPushUnlocked: parsed.airPushUnlocked === true, // strict: only a real boolean true unlocks the story ability
        storyIntroCompleted,
        storyProgress,
        storyMissions: sanitizeStoryMissions(parsed.storyMissions),
        // PHASE 12 — Perfect Run, independent from the S-medal: per-level
        // boolean, added backward-compatibly (old saves just get {}).
        perfectRuns: sanitizeLevelRecord(parsed.perfectRuns, "perfectRuns", markInvalid),
        hardcoreBestLevel: Math.min(TOTAL_LEVELS, hardcoreBestLevel),
        scoreAttackBest: sanitizeLevelRecord(parsed.scoreAttackBest, "scoreAttackBest", markInvalid),
        survivalBestWave,
        // Story ending flag: gates every mode except the story itself. Saves made before this flag existed count as
        // finished when they already unlocked Time Attack (which is only ever granted by beating level 30).
        storyCompleted: parsed.storyCompleted === true || parsed.timeAttackUnlocked === true,
        laserBatteryFound: parsed.laserBatteryFound === true,
        laserBattery: (typeof parsed.laserBattery === "number" && Number.isFinite(parsed.laserBattery)) ? clamp(parsed.laserBattery, 0, 100) : 0,
        storySeed: typeof parsed.storySeed === "string" ? parsed.storySeed.slice(0, 24) : "",
        weapon: ["gun", "shotgun", "laser", "melee"].includes(parsed.weapon) ? parsed.weapon : "gun" // (a saved "dash" from v70/v71 falls back to the gun: dash is its own button now)
      };
      if (hasInvalidFields) preserveCorruptSave(raw, "invalid saved field values");
      return sanitized;
    } catch (e) {
      if (raw !== null) preserveCorruptSave(raw, e && e.message ? e.message : "save could not be read");
      return fallback;
    }
  }
  // Device-wide settings are overlaid on every loaded profile and written back on every save.
  function readDeviceSettings() {
    try { const o = JSON.parse(localStorage.getItem(DEVICE_SETTINGS_KEY)); return (o && typeof o === "object" && !Array.isArray(o)) ? o : null; }
    catch (e) { return null; }
  }
  function writeDeviceSettings(sd) {
    try {
      const out = {};
      for (const k of DEVICE_SETTING_KEYS) out[k] = sd[k];
      const json = JSON.stringify(out);
      if (localStorage.getItem(DEVICE_SETTINGS_KEY) !== json) localStorage.setItem(DEVICE_SETTINGS_KEY, json);
    } catch (e) {}
  }
  function loadSave(key) {
    const sd = loadSaveRaw(key);
    const dev = readDeviceSettings();
    if (dev) for (const k of DEVICE_SETTING_KEYS) if (typeof dev[k] === "boolean") sd[k] = dev[k];
    return sd;
  }

  // ---- profile index helpers ----
  const profileKey = (id) => PROFILE_KEY_PREFIX + id;
  const isValidProfileId = (id) => typeof id === "string" && /^[a-z0-9]{4,32}$/.test(id);
  function newProfileId() { return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function normalizeProfileName(str) {
    return String(str == null ? "" : str).normalize("NFC").replace(/[\u0000-\u001F\u007F<>]/g, "").replace(/\s+/g, " ").trim().slice(0, PROFILE_NAME_MAX).trim();
  }
  function profileSummary(sd) {
    const rank = storyStageRank(sd.storyProgress.stage);
    let pct = sd.storyIntroCompleted ? 10 + Math.floor((Math.max(1, sd.unlockedLevel) - 1) / TOTAL_LEVELS * 90) : Math.floor(rank / 5 * 10);
    pct = sd.storyCompleted ? 100 : Math.min(99, pct);
    return { stage: sd.storyProgress.stage, intro: !!sd.storyIntroCompleted, level: sd.unlockedLevel, pct };
  }
  function sanitizeIndexEntry(e) {
    if (!e || typeof e !== "object" || !isValidProfileId(e.id)) return null;
    const name = normalizeProfileName(e.name);
    if (!name) return null;
    const sm = (e.summary && typeof e.summary === "object") ? e.summary : {};
    return {
      id: e.id, name,
      created: Number.isFinite(e.created) ? e.created : 0,
      lastPlayed: Number.isFinite(e.lastPlayed) ? e.lastPlayed : 0,
      summary: {
        stage: STORY_STAGES.includes(sm.stage) ? sm.stage : "a1_start", intro: sm.intro === true,
        level: Number.isInteger(sm.level) && sm.level >= 1 ? Math.min(sm.level, TOTAL_LEVELS) : 1,
        pct: Number.isFinite(sm.pct) ? clamp(Math.floor(sm.pct), 0, 100) : 0
      }
    };
  }
  function writeProfileIndex(list) {
    try { localStorage.setItem(PROFILES_INDEX_KEY, JSON.stringify({ v: 1, profiles: list })); return true; } catch (e) { return false; }
  }
  // Rebuilds the list from the abh_profile_* keys when the index is missing/corrupt, so a damaged index never hides a save.
  function rebuildProfileIndex() {
    const list = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(PROFILE_KEY_PREFIX)) continue;
        const id = k.slice(PROFILE_KEY_PREFIX.length);
        if (!isValidProfileId(id)) continue;
        list.push({ id, name: __t("prof.defaultName").replace(/\d+\s*$/, String(list.length + 1)), created: Date.now(), lastPlayed: 0, summary: {} });
      }
    } catch (e) {}
    const clean = list.map(sanitizeIndexEntry).filter(Boolean);
    if (clean.length) writeProfileIndex(clean);
    return clean;
  }
  function readProfileIndex() {
    let raw = null;
    try { raw = localStorage.getItem(PROFILES_INDEX_KEY); } catch (e) { return []; }
    if (raw !== null) {
      try {
        const o = JSON.parse(raw);
        if (o && typeof o === "object" && Array.isArray(o.profiles)) {
          const seen = new Set();
          return o.profiles.map(sanitizeIndexEntry).filter((e) => e && !seen.has(e.id) && seen.add(e.id));
        }
      } catch (e) {}
      try { localStorage.setItem(PROFILES_INDEX_KEY + "_backup_corrupt", raw); } catch (e) {}
    }
    return rebuildProfileIndex();
  }
  function touchProfileIndex(id, sd) {
    const list = readProfileIndex();
    const e = list.find((p) => p.id === id);
    if (!e) return false;               // profile was deleted (e.g. from another tab): never resurrect it
    e.lastPlayed = Date.now(); e.summary = profileSummary(sd);
    return writeProfileIndex(list);
  }
  function profileNameError(name, exceptId) {
    if (!name) return "prof.errEmpty";
    const low = name.toLowerCase();
    if (readProfileIndex().some((p) => p.id !== exceptId && p.name.toLowerCase() === low)) return "prof.errDup";
    return null;
  }
  function createProfile(name) {
    name = normalizeProfileName(name);
    if (profileNameError(name, null)) return null;
    const id = newProfileId();
    const blank = loadSave(null);                       // brand-new progress: nothing is copied from any other profile
    const list = readProfileIndex();                    // read BEFORE writing the new key (a missing index is rebuilt from keys)
    try { localStorage.setItem(profileKey(id), JSON.stringify(blank)); } catch (e) { return null; }
    list.push({ id, name, created: Date.now(), lastPlayed: 0, summary: profileSummary(blank) });
    if (!writeProfileIndex(list)) { try { localStorage.removeItem(profileKey(id)); } catch (e) {} return null; }
    return id;
  }
  function renameProfile(id, name) {
    name = normalizeProfileName(name);
    if (profileNameError(name, id)) return false;
    const list = readProfileIndex();
    const e = list.find((p) => p.id === id);
    if (!e) return false;
    e.name = name;                                      // only the label changes; the save data is never touched
    return writeProfileIndex(list);
  }
  function deleteProfile(id) {
    const list = readProfileIndex();
    if (!list.some((p) => p.id === id)) return false;
    if (!writeProfileIndex(list.filter((p) => p.id !== id))) return false;
    try {
      const doomed = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k === profileKey(id) || (k && k.startsWith(profileKey(id) + "_backup"))) doomed.push(k);
      }
      doomed.forEach((k) => localStorage.removeItem(k));
      if (localStorage.getItem(LAST_PROFILE_KEY) === id) localStorage.removeItem(LAST_PROFILE_KEY);
    } catch (e) {}
    return true;
  }
  // One-time move of the old single save into a profile. The legacy key is never modified or removed; a backup copy is made first.
  function migrateLegacySave() {
    try {
      if (localStorage.getItem(LEGACY_MIGRATED_FLAG)) return;
      const raw = localStorage.getItem(LEGACY_SAVE_KEY);
      if (raw === null) return;
      if (localStorage.getItem(PROFILES_INDEX_KEY) !== null && readProfileIndex().length) { localStorage.setItem(LEGACY_MIGRATED_FLAG, "1"); return; }
      if (localStorage.getItem(LEGACY_SAVE_KEY + "_backup_pre_profiles") === null) localStorage.setItem(LEGACY_SAVE_KEY + "_backup_pre_profiles", raw);
      try { // seed the device-wide settings from the old save
        const o = JSON.parse(raw);
        if (o && typeof o === "object" && localStorage.getItem(DEVICE_SETTINGS_KEY) === null) {
          const dev = {};
          for (const k of DEVICE_SETTING_KEYS) if (typeof o[k] === "boolean") dev[k] = o[k];
          localStorage.setItem(DEVICE_SETTINGS_KEY, JSON.stringify(dev));
        }
      } catch (e) {}
      const id = newProfileId();
      localStorage.setItem(profileKey(id), raw);
      const sd = loadSave(profileKey(id));              // also upgrades/validates; the raw copy above stays as stored
      if (!writeProfileIndex([{ id, name: __t("prof.defaultName"), created: Date.now(), lastPlayed: 0, summary: profileSummary(sd) }])) return;
      localStorage.setItem(LEGACY_MIGRATED_FLAG, "1");
    } catch (e) { /* storage unavailable: nothing to migrate */ }
  }

  // ---- boot: which profile (if any) is active in THIS page load ----
  // A profile is only ever chosen on the profile screen, which hands the id over through sessionStorage and reloads the page.
  // So memory always starts clean for the chosen player, and the active id can never change while the page is alive.
  migrateLegacySave();
  let activeProfileId = null;
  (function bootProfile() {
    let id = null;
    try { id = sessionStorage.getItem(ENTER_PROFILE_KEY); sessionStorage.removeItem(ENTER_PROFILE_KEY); } catch (e) {}
    if (!id && typeof window.name === "string" && window.name.indexOf("abh_enter:") === 0) { id = window.name.slice(10); window.name = ""; }
    if (id && readProfileIndex().some((p) => p.id === id)) activeProfileId = id;
  })();
  let saveData = loadSave(activeProfileId ? profileKey(activeProfileId) : null);
  function writeSave() {
    if (saveWriteBlockedByCorruption || !activeProfileId) return false;   // no profile = nothing is ever written
    if (!readProfileIndex().some((p) => p.id === activeProfileId)) return false;
    try {
      localStorage.setItem(profileKey(activeProfileId), JSON.stringify(saveData));
      writeDeviceSettings(saveData);
      touchProfileIndex(activeProfileId, saveData);
      return true;
    }
    catch (e) { /* storage unavailable (private mode, quota, etc.) - ignore silently */ return false; }
  }
  if (DEBUG) window.__debugSave = { get: () => saveData, write: () => writeSave(), activeId: () => activeProfileId };
  if (saveData._stamp) { delete saveData._stamp; writeSave(); } // persist the version stamp once for migrated saves
  // Moves the story intro checkpoint forward (never back) and saves it.
  function markStoryStage(stage, x) {
    if (saveData.storyIntroCompleted) return;
    if (storyStageRank(stage) < storyStageRank(saveData.storyProgress.stage)) return;
    saveData.storyProgress = { stage, x: Math.round(x || 0) };
    writeSave();
  }
  function completeStoryIntro() {
    saveData.tutorialDone = true;
    saveData.storyIntroCompleted = true;
    saveData.storyProgress = { stage: "done", x: 0 };
    writeSave();
  }
  function storyStageAtLeast(stage) { return saveData.storyIntroCompleted || storyStageRank(saveData.storyProgress.stage) >= storyStageRank(stage); }
  let pendingStoryResume = null; // checkpoint stage applied to the next loadLevel(0)

  // ---------------------------------------------------------
  // STORY SEED — the text the player types (or the random one we pick) is hashed to a 32-bit number; every level of the
  // story run is then generated from (seed, level number), so the same seed always gives the same world. storyRunSeed is
  // only set while a story / continue run is active (resetModeFlags clears it) so all other modes stay random.
  // ---------------------------------------------------------
  function hashSeed(str) {
    let h = 0x811C9DC5;
    str = String(str);
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  function deriveLevelSeed(runSeed, levelNum, salt) {
    let h = (runSeed ^ Math.imul(levelNum + 1, 0x9E3779B1) ^ Math.imul((salt || 0) + 1, 0x85EBCA6B)) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x7FEB352D); h ^= h >>> 15; h = Math.imul(h, 0x846CA68B); h ^= h >>> 16;
    return h >>> 0;
  }
  let storyRunSeed = null;
  // SPECIAL SEEDS — typing one of these words as the story seed changes every level of the run (not just the layout).
  //   allpowerups : a row with every power-up at the start of each level
  //   allgems     : a row of 20 gems at the start of each level
  //   allhearts   : a row of heal hearts at the start of each level
  //   nomonsters  : every level is built without enemies
  // Names are compared lower-cased with spaces / dashes / underscores removed, so "All Power-Ups" works too.
  const SPECIAL_SEEDS = {
    allpowerups: ["allpowerups", "كلالباور", "كلالباورابس", "كلالباورات"],
    allgems:     ["allgems", "allgem", "كلالجواهر", "كلالجوهر"],
    allhearts:   ["allhearts", "allheal", "كلالقلوب", "كلالصحه", "كلالصحة"],
    nomonsters:  ["nomonsters", "noenemies", "بدونوحوش", "بدوناعداء", "بدونأعداء"],
    everything:  ["everything", "allitems", "كلحاجه", "كلحاجة", "كلشي"],
    speed:       ["speed", "fast", "سرعه", "سرعة"],
    shield:      ["shield", "armor", "درع"],
    magnet:      ["magnet", "مغناطيس"],
    energy:      ["energy", "infenergy", "طاقه", "طاقة"],
    rapid:       ["rapid", "rapidfire", "نار", "رصاص"],
    slowmo:      ["slowmo", "slow", "بطيء", "بطئ"],
    legend:      []                       // THE legendary seed is matched by hash only (see LEGEND_SEED_HASH)
  };
  // Legendary seed: the plain seed is NOT stored in the code, only its salted SHA-256.
  const LEGEND_SEED_SALT = "abh-legend-v1:";
  const LEGEND_SEED_HASH = "ad9f2639dfb813e2bb47c09b9c8b86f267b3d1e9c08f28aee339b586fd0375e4";
  function sha256Hex(msg) {
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const bytes = Array.from(unescape(encodeURIComponent(msg)), (c) => c.charCodeAt(0));
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
    let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < bytes.length; o += 64) {
      const w = new Array(64);
      for (let i = 0; i < 16; i++) w[i] = (bytes[o+4*i] << 24) | (bytes[o+4*i+1] << 16) | (bytes[o+4*i+2] << 8) | bytes[o+4*i+3];
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i-15],7) ^ rotr(w[i-15],18) ^ (w[i-15] >>> 3);
        const s1 = rotr(w[i-2],17) ^ rotr(w[i-2],19) ^ (w[i-2] >>> 10);
        w[i] = (w[i-16] + s0 + w[i-7] + s1) | 0;
      }
      let [a,b,c,d,e,f,g,h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
        const S0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22);
        const mj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + mj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H = [H[0]+a|0,H[1]+b|0,H[2]+c|0,H[3]+d|0,H[4]+e|0,H[5]+f|0,H[6]+g|0,H[7]+h|0];
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
  }
  // Seeds that keep a power-up switched on for the whole story run (level 1 onwards, solo only).
  const SEED_AURAS = {
    speed: ["speedTime"], shield: ["shieldTime"], magnet: ["magnetTime"], energy: ["infEnergyTime"],
    rapid: ["rapidTime"], slowmo: ["slowTime"], legend: ["legendTime", "shieldTime", "rapidTime", "overchargeTime", "magnetTime", "slowTime", "speedTime", "infEnergyTime"] // legendary seed = every power-up on
  };
  let _seedKindKey = null, _seedKindVal = null;
  function specialSeedKind() {
    if (storyRunSeed === null) return null;
    const raw = String(saveData.storySeed || "");
    if (_seedKindKey === raw) return _seedKindVal;
    const t = raw.trim().toLowerCase().replace(/[\s\-_]+/g, "");
    let kind = null;
    for (const k in SPECIAL_SEEDS) if (SPECIAL_SEEDS[k].includes(t)) { kind = k; break; }
    if (!kind && t.length >= 8 && t.length <= 24 && sha256Hex(LEGEND_SEED_SALT + t) === LEGEND_SEED_HASH) kind = "legend";
    _seedKindKey = raw; _seedKindVal = kind;
    return kind;
  }
  // Legendary seed: the laser battery never drains (solo only)
  function infBattery() { return !mp.active && specialSeedKind() === "legend"; }
  function isAllPowerupsSeed() { const k = specialSeedKind(); return k === "allpowerups" || k === "everything" || k === "legend"; }
  // Called every frame: keeps the seed's power-ups "on" (999 s shows as an infinity chip in the HUD).
  function applySeedAuras() {
    if (mp.active || currentLevelNum < 1) return;
    const list = SEED_AURAS[specialSeedKind()];
    if (list) for (const k of list) player[k] = 999;
  }
  // Floating message in the middle of the screen (used by the legendary seed).
  function showSeedBanner(text) {
    let el = document.getElementById("seedBanner");
    if (!el) { el = document.createElement("div"); el.id = "seedBanner"; document.body.appendChild(el); }
    el.textContent = text;
    el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    clearTimeout(showSeedBanner._t);
    showSeedBanner._t = setTimeout(() => el.classList.remove("show"), 4200);
  }
  // Legendary seed perks: every outfit (skins + forms + trail colours) is unlocked and saved, then the player is told.
  function applyLegendSeedPerks() {
    saveData.goldSkinUnlocked = true; saveData.legendarySkinUnlocked = true;
    for (const id in FORM_REGISTRY) saveData.forms[id] = true;
    writeSave();
    showSeedBanner(__t("seed.legendUnlocked"));
  }
  function armStoryRunSeed() {
    storyRunSeed = saveData.storySeed ? hashSeed(saveData.storySeed) : null;
    if (specialSeedKind() === "legend") applyLegendSeedPerks();
  }

  // Effective stats after applying purchased permanent upgrades on top
  // of the base constants defined above.
  function effMaxHealth() { return PLAYER_MAX_HEALTH + saveData.upgrades.health * UPGRADE_DEFS.health.step; }
  function effMaxEnergy() { return ENERGY_MAX + saveData.upgrades.energy * UPGRADE_DEFS.energy.step; }
  function effPulseDamage() { return PULSE_DAMAGE + saveData.upgrades.damage * UPGRADE_DEFS.damage.step; }
  function upgradeCost(key) {
    const def = UPGRADE_DEFS[key];
    const lvl = saveData.upgrades[key];
    return def.baseCost + lvl * 2;
  }

  const MEDAL_RANK = { none: 0, bronze: 1, silver: 2, gold: 3, s: 4 };
  const MEDAL_ICON = { bronze: "🥉", silver: "🥈", gold: "🥇", s: "🌟" };
  // Game Over screen image — alternates between the two each death.
  const GAMEOVER_IMAGES = ["gameover-moai.jpg", "gameover-slender.jpg"];
  let gameOverImgIndex = 0;
  function computeMedal(lvl, timeTaken, gemsFraction, noDamage) {
    const par = lvl.length / 210; // approx seconds for a solid run at this level's length
    // S-Rank: a genuinely "legendary" clear — every gem, zero damage, well
    // under par. Sits above gold as the top tier.
    if (noDamage && timeTaken <= par * 0.85 && gemsFraction >= 1) return "s";
    if (noDamage && timeTaken <= par * 1.05 && gemsFraction >= 0.8) return "gold";
    if (timeTaken <= par * 1.4 && gemsFraction >= 0.4) return "silver";
    return "bronze";
  }
  function recordMedal(levelNum, medal) {
    const prev = saveData.medals[levelNum];
    if (!prev || MEDAL_RANK[medal] > MEDAL_RANK[prev]) {
      saveData.medals[levelNum] = medal;
    }
    let allGold = true, allS = true;
    for (let i = 1; i <= TOTAL_LEVELS; i++) {
      if (MEDAL_RANK[saveData.medals[i]] < MEDAL_RANK.gold) allGold = false;
      if (saveData.medals[i] !== "s") allS = false;
    }
    if (allGold && !saveData.goldSkinUnlocked) saveData.goldSkinUnlocked = true;
    if (allS && !saveData.legendarySkinUnlocked) saveData.legendarySkinUnlocked = true;
    writeSave();
    return saveData.medals[levelNum];
  }
  function unlockLevel(num) {
    if (num > saveData.unlockedLevel) {
      const prevUnlocked = saveData.unlockedLevel;
      saveData.unlockedLevel = Math.min(num, TOTAL_LEVELS);
      try { if (!mp.active && !saveData.storyCompleted) announceNewWeapons(prevUnlocked, saveData.unlockedLevel); } catch (e) {}
      writeSave();
    }
  }
  function vibrate(pattern) {
    if (!saveData.vibrationEnabled) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    if (navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) {} }
  }

  // ---------------------------------------------------------
  // SOUND ENGINE (lightweight WebAudio beeps, no asset files)
  // ---------------------------------------------------------
  let actx = null;
  function ensureAudio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch (e) { actx = null; }
    }
    if (actx && actx.state === "suspended") actx.resume();
  }
  function playTone(freq, duration, type, gainVal, sweepTo) {
    if (!actx || !saveData.soundEnabled) return;
    const osc = actx.createOscillator();
    const gain = actx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, actx.currentTime);
    if (sweepTo) osc.frequency.exponentialRampToValueAtTime(sweepTo, actx.currentTime + duration);
    gain.gain.setValueAtTime(gainVal || 0.15, actx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + duration);
    osc.connect(gain);
    gain.connect(actx.destination);
    osc.start();
    osc.stop(actx.currentTime + duration);
  }
  function playGunshot() {
    if (!actx || !saveData.soundEnabled) return;
    const dur = 0.07;
    const bufferSize = Math.max(1, Math.floor(actx.sampleRate * dur));
    const buffer = actx.createBuffer(1, bufferSize, actx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = actx.createBufferSource();
    noise.buffer = buffer;
    const filter = actx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1400;
    filter.Q.value = 0.7;
    const gain = actx.createGain();
    gain.gain.setValueAtTime(0.14, actx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(actx.destination);
    noise.start();
    // low thump underneath the crack for a punchier gunshot feel
    playTone(120, 0.05, "square", 0.065, 60);
  }
  const sfx = {
    blast: (soft) => soft ? playTone(220, 0.1, "sawtooth", 0.055, 420) : playTone(220, 0.22, "sawtooth", 0.14, 480),
    pulse: () => playGunshot(),
    hit: () => playTone(140, 0.1, "square", 0.12, 60),
    hurt: () => playTone(160, 0.18, "sawtooth", 0.16, 50),
    gem: () => playTone(880, 0.16, "sine", 0.14, 1400),
    bossHit: () => playTone(100, 0.12, "square", 0.15, 40),
    phase: () => playTone(90, 0.4, "sawtooth", 0.2, 300),
    victory: () => playTone(523, 0.6, "triangle", 0.18, 1046),
    airpush: () => { playTone(170, 0.32, "sawtooth", 0.15, 45); playTone(520, 0.2, "triangle", 0.07, 160); },
    gameover: () => playTone(200, 0.6, "sawtooth", 0.18, 60)
  };
  window.addEventListener("pointerdown", ensureAudio, { once: true });

  // ---------------------------------------------------------
  // CONSTANTS
  // ---------------------------------------------------------
  const GRAVITY = 1500;
  const MOVE_SPEED = 260;
  const AIR_MOVE_SPEED = 200;
  const FRICTION_GROUND = 2200;
  const AIR_BLAST_FORCE = 720;
  const AIR_BLAST_COOLDOWN = 0.5;
  // Wall Blast: touching a wall leaves a short grace window during which an
  // Air Blast aimed away from that wall gets an extra kick, like pushing off it.
  const WALL_TOUCH_GRACE = 0.16;
  const WALL_KICK_VX = 320;
  const WALL_KICK_VY = -150;
  // Charge Blast: holding the blast button (the continuous glide pulses)
  // ramps up in strength and energy cost the longer it's held, capping at
  // CHARGE_MAX_TIME seconds of continuous hold.
  const CHARGE_MAX_TIME = 1.0;
  const CHARGE_MAX_BONUS = 0.75; // up to +75% force at max charge
  const CHARGE_ENERGY_BASE = 2;
  const CHARGE_ENERGY_SCALE = 5;
  const BLAST_HOLD_INTERVAL = 0.11; // while the blast button is held, fire a gentle sustained thrust pulse this often — smooth continuous rise instead of one big hop
  const PULSE_COOLDOWN = 0; // machine gun cooldown removed entirely per request — fires nonstop for as long as it's held
  const PULSE_ENERGY_COST = 5; // lowered so sustained bursts are possible at the new fire rate
  const ENERGY_MAX = 100;
  const ENERGY_REGEN = 22; // per second
  const PULSE_SPEED = 640;
  const PULSE_DAMAGE = 25;
  const PULSE_RANGE = 520;
  // ---- WEAPONS (solo modes only) --------------------------------------
  // The machine gun ("gun") is unchanged: unlimited, no cooldown. The other
  // weapons trade raw fire-rate for a special role:
  //   shotgun — 7-pellet cone, short range, breaks enemy shields, and kicks
  //             the player backwards (a movement tool, like the Air Blast)
  //   laser   — instant piercing beam through every enemy in line, hits a
  //             Cloner without splitting it; costs energy + has a cooldown
  const WEAPON_ORDER = ["melee", "gun", "shotgun", "laser"];   // progression order: sword -> machine gun -> shotgun -> laser
  // First level you can USE each weapon (unlocked when you clear the level before it).
  const WEAPON_UNLOCK_LEVEL = { melee: 1, gun: 4, shotgun: 10, laser: 18 };
  // Finite ammo per region (rebuilt on every fresh build of the region). The sword never runs out.
  const GUN_FIRE_INTERVAL = 0.07;                          // seconds between machine-gun rounds when ammo is limited
  const gunAmmoFor = (n) => 150 + 6 * n;                   // region 1: 156 ... region 30: 330
  const shotgunAmmoFor = (n) => 12 + Math.floor(n / 2);    // region 10: 17 ... region 30: 27
  // The laser has no ammo: it drains a battery (0..100 %) shown under the energy bar.
  const BATTERY_REFILL = 35;                               // % per refill battery found in regions >= 18
  const LASER_BATTERY_PER_SEC = 4;                         // % per second of beam (~25 s of fire)
  const WEAPONS = {
    gun:     { icon: "⚡", get name() { return __t("weapon.gun"); } },
    shotgun: { icon: "💥", get name() { return __t("weapon.shotgun"); } },
    laser:   { icon: "🔆", get name() { return __t("weapon.laser"); } },
    melee:   { icon: "🗡️", get name() { return __t("weapon.melee"); } }
  };
  const SHOTGUN_PELLETS = 7, SHOTGUN_SPREAD = 0.36, SHOTGUN_COOLDOWN = 0.55;
  const SHOTGUN_SPEED = 600, SHOTGUN_RANGE = 300, SHOTGUN_DMG_MUL = 0.6, SHOTGUN_RECOIL = 240;
  // The laser now works like the machine gun: no cooldown, it fires every
  // frame while the button is held, and instead of a fixed cost per shot it
  // drains energy continuously until the tank is empty (then it needs to
  // recharge to LASER_RESUME before it can fire again).
  const LASER_COOLDOWN = 0, LASER_ENERGY_PER_SEC = 32, LASER_RANGE = 640;
  const LASER_RESUME = 20;                 // energy needed to start firing again after running dry
  const LASER_DMG_MUL = 1.6, LASER_STEP = 22, LASER_LIFE = 0.06;
  //   dash    — short invulnerable burst in the aim direction that damages and
  //             shield-breaks everything it passes through (once per dash)
  //   melee   — close sword arc: strong hit, big knockback, breaks shields,
  //             and DEFLECTS enemy projectiles back along your aim
  const DASH_SPEED = 1050, DASH_TIME = 0.2, DASH_COOLDOWN = 0.9, DASH_DMG_MUL = 3;
  const MELEE_COOLDOWN = 0.32, MELEE_DMG_MUL = 3, MELEE_REACH = 96, MELEE_PUSH = 38;
  const PLAYER_MAX_HEALTH = 100;
  const ENEMY_TOUCH_DAMAGE = 15;
  const FALL_DAMAGE = 25;
  const INVULN_TIME = 0.9;
  const PLAYER_W = 34, PLAYER_H = 44;
  // AIR PUSH (story ability): a radial shockwave that shoves enemies away from the player.
  // Separate from Air Blast (which moves the player). Numbers are a first balance pass.
  const AIRPUSH_ENERGY = 25, AIRPUSH_COOLDOWN = 2.5, AIRPUSH_RADIUS = 180, AIRPUSH_DAMAGE = 20;
  const AIRPUSH_PUSH_SPEED = 900, AIRPUSH_HEAVY_PUSH_SPEED = 180, AIRPUSH_STUN = 0.5, AIRPUSH_HEAVY_STUN = 0.15;
  const AIRPUSH_DEV_UNLOCK = DEBUG; // Unlocked via story prologue Scene 8 (saveData.airPushUnlocked); ?debug=1 enables dev testing
  // TOUCH RESPONSE (phones). Tweak these to taste.
  const INPUT_BUFFER = 0.15;      // s: a tap that arrives this close BEFORE a cooldown ends is kept and fires the instant it ends
  const TOUCH_MOVE_ACCEL = 16;    // horizontal response on touch (desktop keeps 10); higher = snappier
  const TOUCH_BLAST_EASE = 9;     // how fast an Air Blast thrust ramps in on touch (desktop keeps 5)
  let bufferedDashUntil = 0, bufferedPushUntil = 0;
  function touchUI() { return !mp.active && document.documentElement.classList.contains("has-touch"); }
  const AIRPUSH_PUSHED_TYPES = new Set(["walker", "fast", "chaser", "bomber", "cloner", "trapper", "thief", "shield", "elite", "mboss"]);

  // Scoring
  const SCORE_GEM = 10;
  const SCORE_SECRET_GEM = 40;
  const SCORE_ENEMY = 25;
  const SCORE_ELITE = 150;
  const SCORE_BOSS = 1000;
  const TIME_BONUS_MAX = 500;

  // Combo system: kills within COMBO_WINDOW seconds of each other chain
  // a multiplier; getting hit or letting the timer run out resets it.
  const COMBO_WINDOW = 2.5;
  const COMBO_MAX_TIER = 8; // tier caps the multiplier at 1 + 8*0.25 = 3x

  // Air Blast interaction radius: used for knocking back light enemies,
  // breaking shield-enemy shields, and deflecting incoming projectiles.
  const BLAST_HIT_RADIUS = 100;
  const BLAST_KNOCKBACK_SPEED = 340;
  const BLAST_KNOCKBACK_TIME = 0.5;
  const BLAST_PARRY_RADIUS = 85;
  // Directional punch: enemies caught in the jet's path (a forward cone
  // toward wherever the stick is aimed) get launched. The closest one takes
  // the full hit and flies into the air; any others further back in the
  // same line only get a lighter shove.
  const BLAST_CONE_DOT = 0.35; // min alignment with aim direction to count as "in front" (~70° cone)
  const BLAST_LAUNCH_KNOCKBACK_SPEED = 460; // primary target: strong shove
  const BLAST_LAUNCH_VY = -520; // primary target: launched airborne
  const BLAST_CHAIN_KNOCKBACK_SPEED = 160; // enemies behind the primary: light shove

  // --- Air Blast Techniques (Phase 1) ---
  // Blast Chain: consecutive DISCRETE taps (not the auto-repeat while
  // holding) fired within this window stack a small force/score bonus.
  const BLAST_CHAIN_WINDOW_MS = 480;
  const BLAST_CHAIN_MAX_TIER = 5;
  const BLAST_CHAIN_FORCE_PER_TIER = 0.07; // +7% travel force per stacked tier
  // Recovery Blast: reward for using Air Blast to cut a long freefall short
  // instead of just riding it out - a real "get back in control" moment.
  const RECOVERY_FALL_TIME = 1.1;
  const RECOVERY_SCORE = 25;
  // Kill Momentum: any kill directly caused by Air Blast (a countered/
  // deflected projectile finishing an enemy off, or a punched enemy dying
  // to an environmental/ring-out knockback) refunds a sliver of energy and
  // a small score bonus on top of the normal combo-scaled score.
  const KILL_MOMENTUM_ENERGY_REFUND = 10;
  const KILL_MOMENTUM_SCORE_BONUS = 15;
  const WALL_BLAST_SCORE = 15;
  const BLAST_CHAIN_VY = -140; // enemies behind the primary: small hop

  // Vacuum enemy: pulls the player toward it within range — forces
  // defensive use of Air Blast to break free or push past it.
  const VACUUM_RANGE = 260;
  const VACUUM_PULL_FORCE = 340;

  // Bomber enemy: harmless until the player gets close, then arms and
  // detonates — Air Blast is the safe way to shove it away before the
  // fuse runs out (see the "bomber" branch in tryAirBlast/updateEnemies).
  const BOMBER_FUSE_RANGE = 78;
  const BOMBER_DISARM_RANGE = 130; // stepping back past this cancels the fuse
  const BOMBER_ARM_TIME = 0.85;
  const BOMBER_EXPLOSION_RADIUS = 95;
  const BOMBER_EXPLOSION_DAMAGE = 30;

  // Cloner enemy: a machine-gun hit splits it into two weaker copies
  // instead of doing damage; only a close-range direct Air Blast hit
  // actually kills it (and its clones, which can't split again).
  const CLONER_DIRECT_HIT_RADIUS = 60;

  // Trapper enemy: doesn't attack directly — keeps its distance and
  // seeds the ground with small explosive traps to box the player in.
  const TRAPPER_FLEE_RANGE = 300;
  const TRAPPER_DROP_INTERVAL = 2.2;
  const TRAPPER_MAX_DROPS = 3;

  // Thief enemy: flees like the Trapper, but a blast hit on it steals the
  // player's Air Blast instead of knocking it back — the player has to hunt
  // it down with the machine gun to get it back (see tryAirBlast's guard
  // and the bullet-hit death handling for "thief").
  const THIEF_KEEP_DIST = 300;     // المسافة اللي بيحاول يحافظ عليها وهو بيراقب
  const THIEF_TRIGGER_DIST = 480;  // لو اللاعب أقرب من كده يبدأ يفكر في الاندفاع
  const THIEF_DASH_SPEED = 560;
  const THIEF_FLEE_SPEED = 260;    // سرعته وهو هارب بعد ما ياخد البلاست

  // Mirror enemy: replays the player's own left/right movement (and Air
  // Blast use) after a short delay, using a rolling history buffer of the
  // player's recent state (see recordPlayerHistory/getPlayerHistoryAt).
  const MIRROR_DELAY = 0.45;
  const MIRROR_HISTORY_MAX_AGE = 1.2;

  // Temporary power-ups
  // Air Blast trail cosmetics: purely visual, unlocked by medal milestones.
  const TRAIL_SKINS = {
    default: { color: "#bfe8ff", get label() { return __t("skin.default"); }, unlocked: () => true },
    amber: { color: "#ffd166", get label() { return __t("skin.amber"); }, unlocked: () => saveData.goldSkinUnlocked },
    violet: { color: "#c65cff", get label() { return __t("skin.violet"); }, unlocked: () => saveData.legendarySkinUnlocked || Object.values(saveData.medals).some(m => m === "s") },
    inferno: { color: "#ff5c3d", get label() { return __t("skin.inferno"); }, unlocked: () => saveData.legendarySkinUnlocked }
  };
  function getTrailColor() {
    const skin = TRAIL_SKINS[saveData.trailColor];
    return (skin && skin.unlocked()) ? skin.color : TRAIL_SKINS.default.color;
  }

  const POWERUP_TYPES = Object.keys(POWERUP_REGISTRY).filter((id) => POWERUP_REGISTRY[id].mp);   // multiplayer-synced pickups
  const POWERUP_DURATION = {}, POWERUP_COLORS = {};
  for (const id in POWERUP_REGISTRY) {            // derived from POWERUP_REGISTRY (see above)
    if (POWERUP_REGISTRY[id].duration > 0) POWERUP_DURATION[id] = POWERUP_REGISTRY[id].duration;
    POWERUP_COLORS[id] = POWERUP_REGISTRY[id].color;
  }
  // magnet + slow-motion are solo-only: POWERUP_TYPES (used by the synced
  // Versus spawner) is left alone, and if a seeded Race layout ever hands
  // one out it is converted to a plain shield (see updatePowerups) so no
  // player gets a time-warp or loot-pull advantage over the others.
  const SOLO_POWERUP_TYPES = Object.keys(POWERUP_REGISTRY);
  // spawn weights come from the registry: the legendary power-up is deliberately rarer than the rest
  const SOLO_POWERUP_WEIGHTS = Object.fromEntries(SOLO_POWERUP_TYPES.filter((id) => POWERUP_REGISTRY[id].weight !== 1).map((id) => [id, POWERUP_REGISTRY[id].weight]));
  function pickSoloPowerup() {
    let total = 0;
    for (const t of SOLO_POWERUP_TYPES) total += SOLO_POWERUP_WEIGHTS[t] || 1;
    let r = rand(0, total);
    for (const t of SOLO_POWERUP_TYPES) { r -= SOLO_POWERUP_WEIGHTS[t] || 1; if (r <= 0) return t; }
    return SOLO_POWERUP_TYPES[0];
  }
  // ---- KEYS & GATES (solo campaign levels only) ----------------------------
  // A gate is a full-height wall across the main ground path; its key lies on
  // the ground path somewhere BEFORE it (and after the previous gate), so the
  // level always stays finishable: the player walks the same route they'd walk
  // anyway, picks up the key and the gate opens. Seeded (Race) levels never
  // get gates, so shared layouts stay a pure movement race.
  const GATE_MIN_LEVEL = 4, GATE_W = 26, GATE_H = 1100, GATE_COLORS = ["#ffd166", "#6fe9ff", "#ff6fa8"];
  const MAGNET_RADIUS = 300, MAGNET_PULL = 560; // px, px/s
  // LEGENDARY: touch-kill for normal enemies. Bosses are NOT affected by touch (no merge) — they have to be shot.
  const LEGEND_BOSS_TOUCH_DMG = 40, LEGEND_BOSS_TOUCH_GAP = 0.4;   // touching a boss hurts it: flat damage every GAP seconds (no instant kill)
  const LEGEND_TOUCH_KILL_TYPES = new Set(["walker", "fast", "chaser", "flyer", "shooter", "shield", "vacuum", "bomber", "cloner", "trapper", "thief", "mirror"]); // the "normal" enemies (elite / mboss / bosses excluded)
  function puTextParams(duration) { return { s: duration, f: Math.round(SLOW_FACTOR * 100), d: LEGEND_BOSS_TOUCH_DMG, t: LEGEND_BOSS_TOUCH_GAP }; }
  const SLOW_FACTOR = 0.4;                       // enemies/bosses/hostile shots/movers run at 40%; the player does not

  // Performance caps: keep active entity counts bounded so later,
  // longer levels stay smooth on low-end mobile devices.
  const MAX_WALKERS = 12, MAX_FAST = 9, MAX_CHASERS = 7, MAX_FLYERS = 9,
        MAX_SHOOTERS = 6, MAX_FLOATS = 15, MAX_MOVERS = 9, MAX_SECRETS = 8, MAX_GEMS = 16,
        MAX_SHIELDS = 5, MAX_POWERUPS = 3, MAX_VACUUMS = 4, MAX_BOMBERS = 4, MAX_CLONERS = 3,
        MAX_TRAPPERS = 3, MAX_THIEVES = 3, MAX_MIRRORS = 3;


  // ---------------------------------------------------------
  // INPUT: FLOATING VIRTUAL JOYSTICK (Pointer Events = true multitouch)
  // ---------------------------------------------------------
  const joystick = { active: false, dx: 0, dy: 0, id: null, aimDx: 0, aimDy: -1 };
  const joyBase = document.getElementById("joystickBase");
  const joyThumb = document.getElementById("joystickThumb");
  const joyZone = document.getElementById("joystickZone");
  const JOY_RADIUS = 45;
  let joyOriginX = 0, joyOriginY = 0; // base center, in px relative to zone

  function zoneCenter() {
    const rect = joyZone.getBoundingClientRect();
    return { x: rect.width / 2, y: rect.height / 2, rect };
  }

  function joyPointerDown(e) {
    if (joystick.active) return; // one finger controls the stick
    e.preventDefault();
    joyZone.setPointerCapture(e.pointerId);
    joystick.active = true;
    joystick.id = e.pointerId;

    // floating: base jumps to the touch point (clamped inside the zone)
    const { rect } = zoneCenter();
    const maxOffset = rect.width / 2 - 20;
    let ox = e.clientX - rect.left - rect.width / 2;
    let oy = e.clientY - rect.top - rect.height / 2;
    const od = Math.hypot(ox, oy);
    if (od > maxOffset) { ox = (ox / od) * maxOffset; oy = (oy / od) * maxOffset; }
    joyOriginX = ox; joyOriginY = oy;
    joyBase.style.left = `calc(50% + ${ox}px)`;
    joyBase.style.top = `calc(50% + ${oy}px)`;
    joyBase.style.opacity = "1";

    updateJoyFromClient(e.clientX, e.clientY);
  }
  function joyPointerMove(e) {
    if (!joystick.active || e.pointerId !== joystick.id) return;
    e.preventDefault();
    updateJoyFromClient(e.clientX, e.clientY);
  }
  function joyPointerUp(e) {
    if (!joystick.active || e.pointerId !== joystick.id) return;
    joystick.active = false;
    joystick.id = null;
    joystick.dx = 0;
    joystick.dy = 0;
    joyThumb.style.transform = "translate(-50%, -50%)";
    joyBase.style.left = "50%";
    joyBase.style.top = "50%";
  }
  function updateJoyFromClient(clientX, clientY) {
    const rect = joyZone.getBoundingClientRect();
    const baseCx = rect.left + rect.width / 2 + joyOriginX;
    const baseCy = rect.top + rect.height / 2 + joyOriginY;
    let dx = clientX - baseCx;
    let dy = clientY - baseCy;
    const dist = Math.min(Math.hypot(dx, dy), JOY_RADIUS);
    const angle = Math.atan2(dy, dx);
    const nx = Math.cos(angle) * dist;
    const ny = Math.sin(angle) * dist;
    joyThumb.style.transform = `translate(calc(-50% + ${nx}px), calc(-50% + ${ny}px))`;
    joystick.dx = nx / JOY_RADIUS;
    joystick.dy = ny / JOY_RADIUS;
    const mag = Math.hypot(joystick.dx, joystick.dy);
    if (mag > 0.2) {
      joystick.aimDx = joystick.dx / mag;
      joystick.aimDy = joystick.dy / mag;
    }
  }

  joyZone.addEventListener("pointerdown", joyPointerDown);
  joyZone.addEventListener("pointermove", joyPointerMove);
  joyZone.addEventListener("pointerup", joyPointerUp);
  joyZone.addEventListener("pointercancel", joyPointerUp);

  // ---------------------------------------------------------
  // KEYBOARD CONTROLS (desktop) — feeds the same joystick/input state
  // that touch uses, so all downstream gameplay code stays untouched.
  // Arrows / WASD = move & aim, Space/J = Air Blast, K/Ctrl = machine gun.
  // ---------------------------------------------------------
  const keys = { left: false, right: false, up: false, down: false };
  function updateKeyboardJoystick() {
    const anyKey = keys.left || keys.right || keys.up || keys.down;
    if (!anyKey) {
      if (joystick.usingKeyboard) {
        joystick.usingKeyboard = false;
        if (joystick.id === null) { joystick.active = false; joystick.dx = 0; joystick.dy = 0; }
      }
      return;
    }
    let dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    let dy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    const mag = Math.hypot(dx, dy) || 1;
    dx /= mag; dy /= mag;
    joystick.usingKeyboard = true;
    joystick.active = true;
    joystick.dx = dx;
    joystick.dy = dy;
    joystick.aimDx = dx;
    joystick.aimDy = dy;
  }
  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    if (e.code === "Escape") {
      if (worldMapOpen) { closeWorldMap(); return; }
      if (bagOpen) { closeBag(); return; }
      if (state === STATE.PLAYING) { state = STATE.PAUSED; showScreen("pauseScreen"); }
      else if (state === STATE.PAUSED) { state = STATE.PLAYING; showScreen(null); }
      return;
    }
    switch (e.code) {
      case "ArrowLeft": case "KeyA": keys.left = true; break;
      case "ArrowRight": case "KeyD": keys.right = true; break;
      case "ArrowUp": case "KeyW": keys.up = true; break;
      case "ArrowDown": case "KeyS": keys.down = true; break;
      case "Space": case "KeyJ":
        ensureAudio();
        if (!input.blastHeld) input.blast = true; // fire the strong initial pulse only on the actual press
        input.blastHeld = true;
        e.preventDefault();
        break;
      case "KeyF": case "KeyK": case "ControlLeft": case "ControlRight":
        ensureAudio();
        input.pulseHeld = true;
        e.preventDefault();
        break;
      case "Digit1": if (state === STATE.PLAYING) selectWeapon("melee"); break;
      case "Digit2": if (state === STATE.PLAYING) selectWeapon("gun"); break;
      case "Digit3": if (state === STATE.PLAYING) selectWeapon("shotgun"); break;
      case "Digit4": if (state === STATE.PLAYING) selectWeapon("laser"); break;
      case "ShiftLeft": case "ShiftRight": case "KeyE": case "KeyX": if (!e.repeat) { ensureAudio(); tryDash(); } e.preventDefault(); break;
      case "KeyQ": if (state === STATE.PLAYING) cycleWeapon(); break;
      case "KeyR": if (e.repeat && level && level.story && level.story.waitingForFirstAirPush) { e.preventDefault(); break; } ensureAudio(); tryAirPush(); e.preventDefault(); break;
      case "KeyT": toggleOverview(); break;
      case "KeyI": toggleBag(); break;
      case "KeyM": toggleWorldMap(); break;
      default: return;
    }
    updateKeyboardJoystick();
  });
  window.addEventListener("keyup", (e) => {
    switch (e.code) {
      case "ArrowLeft": case "KeyA": keys.left = false; break;
      case "ArrowRight": case "KeyD": keys.right = false; break;
      case "ArrowUp": case "KeyW": keys.up = false; break;
      case "ArrowDown": case "KeyS": keys.down = false; break;
      case "KeyF": case "KeyK": case "ControlLeft": case "ControlRight": input.pulseHeld = false; break;
      case "Space": case "KeyJ": input.blastHeld = false; break;
      default: return;
    }
    updateKeyboardJoystick();
  });
  // if the window loses focus mid-keypress, don't leave keys stuck "down"
  window.addEventListener("blur", () => {
    keys.left = keys.right = keys.up = keys.down = false;
    input.pulseHeld = false;
    input.blastHeld = false;
    updateKeyboardJoystick();
  });

  // ---------------------------------------------------------
  // ACTION BUTTONS (independent pointers -> work simultaneously with joystick)
  // ---------------------------------------------------------
  const input = { blast: false, blastHeld: false, pulseHeld: false };
  const blastBtn = document.getElementById("blastBtn");
  const pulseBtn = document.getElementById("pulseBtn");

  // Air Blast: a tap fires one strong pulse; holding it down keeps blasting
  // smoothly (see BLAST_HOLD_INTERVAL in update()) for as long as it's held,
  // so the player rises in a steady stream of gentle pushes instead of one
  // instant jump.
  blastBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { if (e.pointerId != null) blastBtn.setPointerCapture(e.pointerId); } catch (_) {}
    input.blast = true;
    input.blastHeld = true;
  });
  blastBtn.addEventListener("pointerup", () => { input.blastHeld = false; });
  blastBtn.addEventListener("pointercancel", () => { input.blastHeld = false; });

  // Energy Pulse is auto-fire: a tap fires one shot, holding it down keeps
  // firing automatically at the weapon's cooldown rate until released.
  pulseBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { if (e.pointerId != null) pulseBtn.setPointerCapture(e.pointerId); } catch (_) {}
    input.pulseHeld = true;
  });
  const dashBtn = document.getElementById("dashBtn");
  if (dashBtn) dashBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault(); ensureAudio();
    if (player.dashCooldown > 0 && player.dashCooldown <= INPUT_BUFFER) bufferedDashUntil = performance.now() + INPUT_BUFFER * 1000; // early tap: fire when ready
    else tryDash();
  });
  const airPushBtn = document.getElementById("airPushBtn");
  if (airPushBtn) airPushBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault(); ensureAudio();
    if (player.airPushCooldown > 0 && player.airPushCooldown <= INPUT_BUFFER) bufferedPushUntil = performance.now() + INPUT_BUFFER * 1000; // early tap: fire when ready
    else tryAirPush();
  });
  const weaponBtn = document.getElementById("weaponBtn");
  if (weaponBtn) weaponBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); ensureAudio(); if (state === STATE.PLAYING) cycleWeapon(); });
  pulseBtn.addEventListener("pointerup", () => { input.pulseHeld = false; });
  pulseBtn.addEventListener("pointercancel", () => { input.pulseHeld = false; });

  // MOUSE (desktop/computer): left mouse button fires the rasha (pulse
  // weapon), same auto-fire-while-held behavior as the F key / pulse
  // button above — feeds the exact same input.pulseHeld flag, so nothing
  // else about the weapon logic changes.
  canvas.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return; // left click only
    ensureAudio();
    input.pulseHeld = true;
  });
  window.addEventListener("mouseup", (e) => {
    if (e.button !== 0) return;
    input.pulseHeld = false;
  });
  // ---------------------------------------------------------
  // UTIL
  // ---------------------------------------------------------
  function aabb(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  // currentRng is swapped to a seeded generator ONLY for the synchronous
  // duration of a seeded buildLevel() call (see PHASE 9), then restored.
  // Nothing else runs in between (JS is single-threaded, buildLevel has
  // no awaits), so this can never leak a seeded stream into unrelated
  // gameplay randomness (particles, AI, etc.) which keep using Math.random.
  let currentRng = Math.random;
  function rand(min, max) { return min + currentRng() * (max - min); }
  // mulberry32: small, fast, deterministic PRNG. Same seed -> same output
  // sequence every time, across host and guest — needed so Race mode (and
  // any future mode requiring identical procedural levels for every
  // player) can agree on a level from a shared seed alone.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------
  // PARTICLES
  // ---------------------------------------------------------
  let particles = [];
  function spawnParticles(x, y, color, count, spread, life, kind) {
    kind = kind || "dot";
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = rand(40, spread);
      particles.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, life, maxLife: life, color, kind });
    }
  }
  // A short thick streak oriented along (dirX,dirY) instead of a random-angle
  // dot — used for the air-jet trail and the "gust punching through an
  // enemy" effect, so the wind actually reads as directional motion.
  function spawnStreak(x, y, color, dirX, dirY, speed, life, len) {
    particles.push({
      x, y,
      vx: dirX * speed + rand(-18, 18), vy: dirY * speed + rand(-18, 18),
      life, maxLife: life, color, kind: "streak", dirX, dirY, len: len || 16
    });
  }
  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      // wind streaks and ground dust don't arc under gravity like debris —
      // they drift/hang instead, which reads as air/dust rather than chunks
      if (p.kind !== "streak" && p.kind !== "dust") p.vy += 300 * dt;
      else if (p.kind === "dust") p.vy += 60 * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }
  function drawParticles() {
    for (const p of particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.kind === "streak") {
        const ang = Math.atan2(p.dirY || 0, p.dirX || 1);
        ctx.save();
        ctx.translate(p.x - camera.x, p.y);
        ctx.rotate(ang);
        const len = (p.len || 16) * (0.55 + alpha * 0.45);
        ctx.fillRect(-len / 2, -1.6, len, 3.2);
        ctx.restore();
      } else if (p.kind === "dust") {
        ctx.beginPath();
        ctx.ellipse(p.x - camera.x, p.y, 4.5 * alpha + 1.5, 2.4 * alpha + 1, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x - camera.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------
  // SCREEN FLASH
  // ---------------------------------------------------------
  const flashOverlay = document.getElementById("flashOverlay");
  function flashScreen(color, duration) {
    flashOverlay.style.background = color;
    flashOverlay.style.transition = "none";
    flashOverlay.style.opacity = "0.85";
    requestAnimationFrame(() => {
      flashOverlay.style.transition = `opacity ${duration}s ease-out`;
      flashOverlay.style.opacity = "0";
    });
  }

  // ---------------------------------------------------------
  // LEVEL DATA (5 distinct levels)
  // ---------------------------------------------------------
  // seed: optional. When provided (currently used by the level validator's
  // retry path, and reserved for Race mode's shared-seed requirement),
  // generation becomes fully deterministic. When omitted, behaves exactly
  // as before (Math.random) — single-player feel is unchanged.
  // Milestone bosses (levels 5/10/15/20/25): one distinct boss kind each.
  // Race mode keeps the old deterministic elite (every client must build the
  // exact same layout), so it flips this flag while building its levels.
  let buildRaceMode = false;
  const MBOSS_KIND_BY_LEVEL = { 5: "brute", 10: "gunner", 15: "slammer", 20: "summoner", 25: "phantom" };
  const MBOSS_COLORS = { brute: "#c0392b", gunner: "#2f8fff", slammer: "#ff8a3d", summoner: "#b84dff", phantom: "#6fe9ff" };
  const MBOSS_SIZE = { brute: [66, 74], gunner: [56, 66], slammer: [76, 72], summoner: [54, 68], phantom: [50, 66] };
  const START_SAFE_RADIUS = 140; // nothing may spawn this close to the player's start (see validateLevel)
  function buildLevel(levelNum, seed) {
    const prevRng = currentRng;
    if (seed !== undefined && seed !== null) currentRng = mulberry32(seed >>> 0);
    else if (storyRunSeed !== null && !buildRaceMode) currentRng = mulberry32(deriveLevelSeed(storyRunSeed, levelNum, 0));
    const platforms = [];
    const movers = [];
    const traps = [];
    const gems = [];
    const enemies = [];

    let x = 0;
    // Length grows with level but is capped past level 14 so the very
    // late levels stay fast to render on low-end mobile devices instead
    // of becoming enormous.
    const lengthLevel = Math.min(levelNum, 14);
    const totalLength = 2700 + lengthLevel * 520 + Math.max(0, levelNum - 14) * 200;
    const gapChance = Math.min(0.26 + levelNum * 0.025, 0.52);
    const gapWidth = () => rand(70 + levelNum * 7, 120 + Math.min(levelNum, 16) * 13);
    const segMin = 220, segMax = 380;

    while (x < totalLength) {
      const segW = rand(segMin, segMax);
      platforms.push({ x: x, y: GROUND_Y, w: segW, h: 200, type: "ground" });
      x += segW;
      if (currentRng() < gapChance && x < totalLength - 300) {
        // occasional spike trap right before a gap on later levels
        if (levelNum >= 2 && currentRng() < 0.4) {
          traps.push({ x: x - 30, y: GROUND_Y - 14, w: 26, h: 14 });
        }
        x += gapWidth();
      }
    }

    // static floating platforms
    const floatCount = Math.min(4 + levelNum, MAX_FLOATS);
    for (let i = 0; i < floatCount; i++) {
      const fx = rand(300, totalLength - 300);
      const fy = rand(GROUND_Y - 320, GROUND_Y - 90);
      const fw = rand(90, 160);
      platforms.push({ x: fx, y: fy, w: fw, h: 24, type: "float" });
    }

    // moving platforms (increase with level)
    const moverCount = Math.min(Math.max(1, levelNum - 1) + 1, MAX_MOVERS);
    for (let i = 0; i < moverCount; i++) {
      const mx = rand(400, totalLength - 400);
      const my = rand(GROUND_Y - 260, GROUND_Y - 100);
      const horizontal = currentRng() < 0.6;
      const range = rand(90, 180);
      const mp = {
        x: mx, y: my, w: rand(90, 130), h: 22, type: "moving",
        baseX: mx, baseY: my, range, speed: rand(0.6, 1.1) + levelNum * 0.08,
        horizontal, t: rand(0, 6)
      };
      platforms.push(mp);
      movers.push(mp);
    }

    // secret high platform + gem reachable only via air blast
    const secretCount = Math.min(2 + Math.floor(levelNum / 2), MAX_SECRETS);
    for (let i = 0; i < secretCount; i++) {
      const sx = rand(350, totalLength - 350);
      const sy = GROUND_Y - rand(360, 440); // high up, needs air blast chain
      platforms.push({ x: sx, y: sy, w: 70, h: 20, type: "secret" });
      gems.push({ x: sx + 35, y: sy - 26, r: 10, collected: false, secret: true });
    }

    // regular reachable gems along the path
    const gemCount = Math.min(4 + levelNum, MAX_GEMS);
    for (let i = 0; i < gemCount; i++) {
      const gx = rand(200, totalLength - 200);
      const gy = GROUND_Y - rand(40, 160);
      gems.push({ x: gx, y: gy, r: 9, collected: false, secret: false });
    }

    // enemies: mix of types depending on level
    const groundSegs = platforms.filter(p => p.type === "ground" && p.w > 150);
    function pickSeg() { return groundSegs[Math.floor(rand(0, groundSegs.length))]; }

    const walkerCount = Math.min(2 + levelNum, MAX_WALKERS);
    for (let i = 0; i < walkerCount; i++) {
      const seg = pickSeg();
      if (!seg) continue;
      const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
      enemies.push({
        x: ex, y: seg.y - 30, w: 30, h: 30,
        w0: seg.x + 10, w1: seg.x + seg.w - 40,
        speed: rand(50, 70) + levelNum * 10,
        dir: currentRng() < 0.5 ? 1 : -1,
        health: 40 + levelNum * 15, maxHealth: 40 + levelNum * 15,
        damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "walker", hitFlash: 0
      });
    }

    if (levelNum >= 1) {
      const fastCount = Math.min(Math.floor(levelNum / 1.5) + 1, MAX_FAST);
      for (let i = 0; i < fastCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 24, w: 22, h: 24,
          w0: seg.x + 10, w1: seg.x + seg.w - 30,
          speed: rand(150, 190) + levelNum * 8,
          dir: currentRng() < 0.5 ? 1 : -1,
          health: 20 + levelNum * 8, maxHealth: 20 + levelNum * 8,
          damage: 10, alive: true, type: "fast", hitFlash: 0,
          flipTimer: rand(0.4, 1.2)
        });
      }
    }

    if (levelNum >= 2) {
      const chaseCount = Math.min(Math.floor(levelNum / 2) + 1, MAX_CHASERS);
      for (let i = 0; i < chaseCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 34, w: 32, h: 34,
          w0: seg.x - 220, w1: seg.x + seg.w + 220,
          speed: rand(90, 120) + levelNum * 8,
          dir: 1,
          health: 55 + levelNum * 18, maxHealth: 55 + levelNum * 18,
          damage: 18, alive: true, type: "chaser", hitFlash: 0,
          aggroRange: 340
        });
      }
    }

    if (levelNum >= 2) {
      const flyCount = Math.min(levelNum, MAX_FLYERS);
      for (let i = 0; i < flyCount; i++) {
        const fx = rand(400, totalLength - 300);
        const fy = rand(GROUND_Y - 300, GROUND_Y - 120);
        enemies.push({
          x: fx, y: fy, w: 30, h: 24, baseY: fy, t: rand(0, 10),
          speed: 90 + levelNum * 10,
          health: 30 + levelNum * 10, maxHealth: 30 + levelNum * 10,
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "flyer", hitFlash: 0
        });
      }
    }

    if (levelNum >= 3) {
      const shooterCount = Math.min(Math.floor(levelNum / 3) + 1, MAX_SHOOTERS);
      for (let i = 0; i < shooterCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 30, w: 28, h: 30,
          w0: seg.x + 10, w1: seg.x + seg.w - 40,
          speed: rand(25, 40),
          dir: currentRng() < 0.5 ? 1 : -1,
          health: 35 + levelNum * 10, maxHealth: 35 + levelNum * 10,
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "shooter", hitFlash: 0,
          range: 480, attackTimer: rand(0.5, 1.5)
        });
      }
    }

    // shield enemies: immune to the machine gun until their shield is
    // broken by an Air Blast hit — forces mixing both combat tools
    if (levelNum >= 4) {
      const shieldCount = Math.min(Math.floor(levelNum / 4), MAX_SHIELDS);
      for (let i = 0; i < shieldCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 34, w: 34, h: 34,
          w0: seg.x + 10, w1: seg.x + seg.w - 40,
          speed: rand(40, 60), dir: currentRng() < 0.5 ? 1 : -1,
          health: 45 + levelNum * 12, maxHealth: 45 + levelNum * 12,
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "shield", hitFlash: 0,
          shielded: true, shieldBreakFx: 0, knockbackVX: 0, knockbackTime: 0
        });
      }
    }

    // vacuum enemies: stationary, pull the player toward them within range —
    // an Air Blast in the opposite direction is the way to break free
    if (levelNum >= 6) {
      const vacuumCount = Math.min(Math.floor((levelNum - 6) / 3) + 1, MAX_VACUUMS);
      for (let i = 0; i < vacuumCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 40, w: 38, h: 40,
          w0: ex, w1: ex, speed: 0, dir: 1,
          health: 60 + levelNum * 10, maxHealth: 60 + levelNum * 10,
          damage: 8, alive: true, type: "vacuum", hitFlash: 0, t: 0
        });
      }
    }

    // bomber enemies: patrol like a walker but arm and detonate if the
    // player lingers too close — punch them away with Air Blast instead
    // of fighting them at melee range
    if (levelNum >= 5) {
      const bomberCount = Math.min(Math.floor((levelNum - 5) / 3) + 1, MAX_BOMBERS);
      for (let i = 0; i < bomberCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 30, w: 30, h: 30,
          w0: seg.x + 10, w1: seg.x + seg.w - 40,
          speed: rand(35, 55), dir: currentRng() < 0.5 ? 1 : -1,
          health: 30 + levelNum * 8, maxHealth: 30 + levelNum * 8,
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "bomber", hitFlash: 0,
          fuseTimer: 0, armed: false
        });
      }
    }

    // cloner enemies: shrug off the machine gun by splitting into two
    // weaker copies on hit — only a close, direct Air Blast finishes them
    if (levelNum >= 7) {
      const clonerCount = Math.min(Math.floor((levelNum - 7) / 4) + 1, MAX_CLONERS);
      for (let i = 0; i < clonerCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 32, w: 32, h: 32,
          w0: seg.x + 10, w1: seg.x + seg.w - 40,
          speed: rand(45, 65), dir: currentRng() < 0.5 ? 1 : -1,
          health: 50 + levelNum * 10, maxHealth: 50 + levelNum * 10,
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "cloner", hitFlash: 0,
          canSplit: true
        });
      }
    }

    // trapper enemies: don't attack directly — they back away and drop
    // small explosive traps on the ground to box the player in
    if (levelNum >= 6) {
      const trapperCount = Math.min(Math.floor((levelNum - 6) / 4) + 1, MAX_TRAPPERS);
      for (let i = 0; i < trapperCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 28, w: 28, h: 28,
          w0: seg.x + 10, w1: seg.x + seg.w - 40,
          speed: rand(70, 90), dir: currentRng() < 0.5 ? 1 : -1,
          health: 25 + levelNum * 6, maxHealth: 25 + levelNum * 6,
          damage: 0, alive: true, type: "trapper", hitFlash: 0,
          dropTimer: rand(0.6, 1.4), dropsLeft: TRAPPER_MAX_DROPS
        });
      }
    }

    // thief enemies: the "legendary" enemy — keeps its distance, studies the
    // player's movement, then times a dash to steal the Air Blast on contact.
    // Appears from level 8 onward, capped low since one active thief already
    // changes how the whole level must be played.
    if (levelNum >= 8) {
      const thiefCount = Math.min(Math.floor((levelNum - 8) / 4) + 1, MAX_THIEVES);
      for (let i = 0; i < thiefCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 32, w: 30, h: 32,
          w0: seg.x - 260, w1: seg.x + seg.w + 260,
          speed: rand(110, 140) + levelNum * 4,
          dir: currentRng() < 0.5 ? 1 : -1,
          health: 70 + levelNum * 12, maxHealth: 70 + levelNum * 12,
          damage: 14, alive: true, type: "thief", hitFlash: 0,
          state: "patrol", telegraph: 0, dashTimer: rand(0.8, 1.6),
          dashVX: 0, dashVY: 0, hasStolenBlast: false,
          dashesAttempted: 0, dashesLanded: 0, predictTime: 0.15
        });
      }
    }

    // mirror enemies: replay the player's own left/right movement (and Air
    // Blast use, cosmetically) after a short delay
    if (levelNum >= 4) {
      const mirrorCount = Math.min(Math.floor((levelNum - 4) / 3) + 1, MAX_MIRRORS);
      for (let i = 0; i < mirrorCount; i++) {
        const seg = pickSeg();
        if (!seg) continue;
        const ex = seg.x + rand(20, Math.max(21, seg.w - 40));
        enemies.push({
          x: ex, y: seg.y - 30, w: 28, h: 30,
          w0: seg.x + 10, w1: seg.x + seg.w - 40,
          speed: rand(90, 120), dir: currentRng() < 0.5 ? 1 : -1,
          health: 22 + levelNum * 5, maxHealth: 22 + levelNum * 5,
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "mirror", hitFlash: 0,
          nextBlastCheckIdx: blastPulseEvents.length
        });
      }
    }

    // temporary power-up pickups: shield / rapid-fire / cooldown-free blast
    const powerups = [];
    // Special story seed ("allpowerups" / "كل الباور"): every power-up is laid out in a row right at the start of each level.
    if (levelNum >= 1 && levelNum !== BOSS_LEVEL && isAllPowerupsSeed()) {
      Object.keys(POWERUP_REGISTRY).forEach((id, i) => {
        powerups.push({ x: 150 + i * 60, y: GROUND_Y - 70, r: 13, type: id, collected: false });
      });
    }
    // Other special seeds that add a row of pickups at the start of each level.
    const specialKind = specialSeedKind();
    if (levelNum >= 1 && levelNum !== BOSS_LEVEL) {
      if (specialKind === "allgems" || specialKind === "everything" || specialKind === "legend") {
        for (let i = 0; i < 20; i++) gems.push({ x: 150 + i * 40, y: GROUND_Y - 120, r: 9, collected: false, secret: false });
      }
      if (specialKind === "allhearts" || specialKind === "everything" || specialKind === "legend") {
        for (let i = 0; i < 8; i++) powerups.push({ x: (isAllPowerupsSeed() ? 720 : 150) + i * 60, y: GROUND_Y - 70, r: 13, type: "heal", collected: false });
      }
    }
    if (levelNum >= 2) {
      const puCount = Math.min(1 + Math.floor(levelNum / 5), MAX_POWERUPS);
      for (let i = 0; i < puCount; i++) {
        const px = rand(300, totalLength - 300);
        const py = GROUND_Y - rand(40, 160);
        const type = pickSoloPowerup();
        powerups.push({ x: px, y: py, r: 13, type, collected: false });
      }
    }

    // milestone mini-boss: a tougher, tankier elite enemy that needs several
    // hits, placed every 5 levels along the run (not on the final boss level)
    if (levelNum % 5 === 0 && levelNum !== BOSS_LEVEL && buildRaceMode) {
      const seg = groundSegs.length ? groundSegs[groundSegs.length - 1] : null;
      if (seg) {
        const eliteHealth = 300 + levelNum * 22;
        enemies.push({
          x: seg.x + seg.w * 0.5, y: seg.y - 60, w: 52, h: 60,
          w0: seg.x + 10, w1: seg.x + seg.w - 60,
          speed: 70 + levelNum * 2, dir: 1,
          health: eliteHealth, maxHealth: eliteHealth,
          damage: 24, alive: true, type: "elite", hitFlash: 0,
          telegraph: 0, chargeVX: 0, attackTimer: rand(1, 2)
        });
      }
    }

    // the level exit gate the player must reach to clear a non-boss stage
    const goal = { x: totalLength - 60, y: GROUND_Y - 80, w: 40, h: 80 };

    let boss = null;
    if (levelNum === BOSS_LEVEL) {
      const bossHealth = 1200;   // PER health bar — the boss has 3 bars (see lives)
      boss = {
        lives: 3, round: 1, invulnT: 0,
        x: totalLength + 540 + 37 - BOSS_GIANT_W / 2, y: GROUND_Y - BOSS_GIANT_H, w: BOSS_GIANT_W, h: BOSS_GIANT_H,
        dormant: true, wakeDist: 700,
        health: bossHealth, maxHealth: bossHealth,
        phase: 1, timer: 0, attackTimer: 1.5,
        alive: true, hitFlash: 0, baseY: GROUND_Y - BOSS_GIANT_H,
        pattern: "burst", telegraph: 0, dashVX: 0, enraged: false,
        // PHASE 13 — behavior-adaptation stats, gathered fresh each fight.
        // Only ever used to re-weight which EXISTING telegraphed pattern
        // gets picked next (see chooseBossPattern) — never to add new
        // attacks, skip telegraphs, or react to input directly.
        stats: { grounded: 0, airborne: 0, dashUses: 0, recentPatterns: [] }
      };
      platforms.push({ x: totalLength - 520, y: GROUND_Y, w: 1450, h: 200, type: "ground" });
    }

    // theme colors per level for visual variety — one distinct theme per stage
    // (30 entries now, one per level — see TOTAL_LEVELS. If TOTAL_LEVELS ever
    // grows past this list's length again, the modulo below just cycles back
    // to the start rather than breaking, but a real new tier deserves its own
    // new themes the same way levels 21-30 got these.)
    const allThemes = [
      { hue: 210, get name() { return __t("theme.1"); } },
      { hue: 265, get name() { return __t("theme.2"); } },
      { hue: 15, get name() { return __t("theme.3"); } },
      { hue: 330, get name() { return __t("theme.4"); } },
      { hue: 190, get name() { return __t("theme.5"); } },
      { hue: 45, get name() { return __t("theme.6"); } },
      { hue: 300, get name() { return __t("theme.7"); } },
      { hue: 130, get name() { return __t("theme.8"); } },
      { hue: 5, get name() { return __t("theme.9"); } },
      { hue: 175, get name() { return __t("theme.10"); } },
      { hue: 250, get name() { return __t("theme.11"); } },
      { hue: 95, get name() { return __t("theme.12"); } },
      { hue: 55, get name() { return __t("theme.13"); } },
      { hue: 320, get name() { return __t("theme.14"); } },
      { hue: 200, get name() { return __t("theme.15"); } },
      { hue: 30, get name() { return __t("theme.16"); } },
      { hue: 280, get name() { return __t("theme.17"); } },
      { hue: 145, get name() { return __t("theme.18"); } },
      { hue: 10, get name() { return __t("theme.19"); } },
      { hue: 350, get name() { return __t("theme.20"); } },
      { hue: 225, get name() { return __t("theme.21"); } },
      { hue: 60, get name() { return __t("theme.22"); } },
      { hue: 290, get name() { return __t("theme.23"); } },
      { hue: 165, get name() { return __t("theme.24"); } },
      { hue: 20, get name() { return __t("theme.25"); } },
      { hue: 205, get name() { return __t("theme.26"); } },
      { hue: 340, get name() { return __t("theme.27"); } },
      { hue: 110, get name() { return __t("theme.28"); } },
      { hue: 270, get name() { return __t("theme.29"); } },
      { hue: 0, get name() { return __t("theme.30"); } }
    ];
    const theme = allThemes[((levelNum - 1) % allThemes.length + allThemes.length) % allThemes.length];

    // PHASE 8 — real checkpoints: fixed markers tied to an actual ground
    // platform (never the "nearest ground segment to wherever the player
    // happens to be" hack the old respawnAtCheckpoint() used). Each one is
    // only usable once the player has actually walked over it.
    const checkpoints = [];
    const CHECKPOINT_SPACING = 900;
    let cpId = 0;
    for (let targetX = CHECKPOINT_SPACING; targetX < totalLength - 250; targetX += CHECKPOINT_SPACING) {
      let seg = null, bestDist = Infinity;
      for (const p of platforms) {
        if (p.type !== "ground") continue;
        const segLo = p.x + 20, segHi = p.x + p.w - 20;
        if (segHi <= segLo) continue;
        const cx = clamp(targetX, segLo, segHi);
        const d = Math.abs(cx - targetX);
        if (d < bestDist) { bestDist = d; seg = p; }
      }
      if (!seg) continue;
      const cx = clamp(targetX, seg.x + 20, seg.x + seg.w - 20);
      checkpoints.push({ id: "cp" + (++cpId), x: cx, y: seg.y, levelNum, activated: false });
    }

    const gates = [], keys = [];
    if ((seed === undefined || seed === null) && levelNum >= GATE_MIN_LEVEL && levelNum !== BOSS_LEVEL) {
      const segs = platforms.filter(p => p.type === "ground").sort((a, b) => a.x - b.x);
      const want = levelNum >= 24 ? 3 : levelNum >= 15 ? 2 : (currentRng() < 0.8 ? 1 : 0);
      let prevIdx = -2; // index of the previous gate's segment
      for (let gi = 0; gi < want; gi++) {
        // candidate segments: not the first/last (start + exit), wide enough,
        // far enough after the previous gate that the key fits in between
        const cands = [];
        for (let i = Math.max(1, prevIdx + 2); i <= segs.length - 2; i++) {
          const s = segs[i];
          if (s.w < 200) continue;
          // the gate lands anywhere in 42%..58% of the segment, so keep a
          // checkpoint-free window around the whole possible range
          const mid = s.x + s.w * 0.5;
          if (checkpoints.some(cp => cp.x > mid - 110 && cp.x < mid + 110)) continue;
          cands.push(i);
        }
        if (!cands.length) break;
        const idx = cands[Math.floor(rand(0, cands.length))];
        const s = segs[idx];
        const gx = s.x + s.w * rand(0.42, 0.58) - GATE_W / 2;
        // key: ground segment strictly after the previous gate's, before this one
        const kLo = prevIdx < 0 ? 0 : prevIdx + 1, kHi = idx - 1;
        if (kHi < kLo) break;
        const ks = segs[kLo + Math.floor(rand(0, kHi - kLo + 1))];
        let kx = ks.x + ks.w * rand(0.3, 0.7);
        // first segment: keep the key a little way from the spawn, but never off the segment's edge
        if (ks === segs[0]) kx = Math.max(kx, Math.min(40 + 200, ks.x + ks.w - 30));
        kx = Math.min(Math.max(kx, ks.x + 30), ks.x + ks.w - 30);
        const color = GATE_COLORS[gi % GATE_COLORS.length];
        gates.push({ id: gi, x: gx, y: GROUND_Y - GATE_H, w: GATE_W, h: GATE_H, color, open: false, fade: 0, msgAt: 0 });
        keys.push({ gateId: gi, x: kx, y: ks.y - 30, r: 12, color, collected: false });
        // keep the gate's footprint clear of enemies / loose gems / spikes
        for (let i = enemies.length - 1; i >= 0; i--) {
          const e = enemies[i];
          if (e.x + e.w > gx - 50 && e.x < gx + GATE_W + 50 && e.y + e.h > GROUND_Y - 260) enemies.splice(i, 1);
        }
        for (let i = gems.length - 1; i >= 0; i--) {
          if (!gems[i].secret && Math.abs(gems[i].x - (gx + GATE_W / 2)) < 36) gems.splice(i, 1);
        }
        for (let i = traps.length - 1; i >= 0; i--) {
          if (traps[i].x + traps[i].w > gx - 10 && traps[i].x < gx + GATE_W + 10) traps.splice(i, 1);
        }
        prevIdx = idx;
      }
    }
    // MILESTONE BOSS: a unique boss sits asleep on its own flat arena at ~72%
    // of the level (well before the exit). It only wakes when the player gets
    // close, and the exit gate stays locked until it's dead.
    if (levelNum % 5 === 0 && levelNum !== BOSS_LEVEL && !buildRaceMode) {
      const kind = MBOSS_KIND_BY_LEVEL[levelNum] || "brute";
      const [bw, bh] = MBOSS_SIZE[kind];
      const bx = Math.round(totalLength * 0.72);
      const ax0 = bx - 420, ax1 = bx + 420;
      platforms.push({ x: ax0, y: GROUND_Y, w: ax1 - ax0, h: 200, type: "ground", arena: true });
      for (let i = enemies.length - 1; i >= 0; i--) {
        if (enemies[i].x + enemies[i].w > ax0 - 40 && enemies[i].x < ax1 + 40) enemies.splice(i, 1);
      }
      for (let i = traps.length - 1; i >= 0; i--) {
        if (traps[i].x + traps[i].w > ax0 - 10 && traps[i].x < ax1 + 10) traps.splice(i, 1);
      }
      for (let i = gates.length - 1; i >= 0; i--) {
        const g = gates[i];
        if (g.x + g.w > ax0 - 20 && g.x < ax1 + 20) {
          for (let k = keys.length - 1; k >= 0; k--) if (keys[k].gateId === g.id) keys.splice(k, 1);
          gates.splice(i, 1);
        }
      }
      const hp = Math.round((360 + levelNum * 28) * 1.3);   // per bar, 2 bars
      enemies.push({
        x: bx - bw / 2, y: GROUND_Y - bh, w: bw, h: bh,
        w0: ax0 + 10, w1: ax1 - bw - 10,
        speed: 70 + levelNum, dir: -1,
        health: hp, maxHealth: hp, damage: 24, alive: true,
        type: "mboss", kind, isMilestoneBoss: true, lives: 2, round: 1, invulnT: 0,
        dormant: true, wakeDist: 560, hitFlash: 0, t: 0,
        attackTimer: 1.2, telegraph: 0, chargeVX: 0, chargeTime: 0,
        vy: 0, volley: 0, fade: 0, summonT: 3
      });
    }
    currentRng = prevRng; // restore — see note above buildLevel()
    // BUGFIX: the validator rejects any level with an enemy within
    // START_SAFE_RADIUS of the player's start, and ground enemies are placed
    // on the first segment (which begins at x=0) so ~85% of generated levels
    // failed and, after MAX_GENERATION_ATTEMPTS, dropped to the empty
    // fallback level (no enemies, no boss). Drop just those few enemies here.
    // Deterministic (no RNG used), so Race mode layouts stay identical.
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (Math.abs(e.x - 40) < START_SAFE_RADIUS && Math.abs(e.y - (GROUND_Y - PLAYER_H)) < 220) enemies.splice(i, 1);
    }
    if (specialKind === "nomonsters") enemies.length = 0;   // special seed: no enemies (the boss level keeps its boss)
    // Laser batteries. The FIRST one (100 %) lies near the start of the first region >= 18 you enter, until it is found.
    // After that every region >= 18 has refill batteries spread along the route (+35 % each, capped at 100 %).
    let batteries = null;
    if (levelNum >= WEAPON_UNLOCK_LEVEL.laser) {
      batteries = [];
      const bgrounds = platforms.filter((p) => p.type === "ground" && p.w >= 120);
      const spot = (wx) => {
        let best = null, bd = Infinity;
        for (const p of bgrounds) {
          const cx = clamp(wx, p.x + 40, p.x + p.w - 40);
          const d = Math.abs(cx - wx);
          if (d < bd) { bd = d; best = { x: cx, y: p.y - 30 }; }
        }
        return best || { x: wx, y: GROUND_Y - 30 };
      };
      if (!saveData.laserBatteryFound) batteries.push({ ...spot(620), r: 18, amount: 100, first: true, collected: false });
      for (const f of [0.38, 0.72]) {
        const wx = Math.round(totalLength * f);
        batteries.push({ ...spot(wx), r: 18, amount: BATTERY_REFILL, first: false, collected: false });
      }
    }
    // Final region: extra ammo crates (the guns are never unlimited). Ammo crates are spread along the route and inside the arena.
    let ammoCrates = null;
    if (levelNum === BOSS_LEVEL) {
      ammoCrates = [];
      const wanted = [];
      for (let x = 1500; x < totalLength - 600; x += 1700) wanted.push(x);          // along the route
      for (const dx of [-250, 80, 420, 760, 880]) wanted.push(totalLength + dx);   // inside the boss arena
      const grounds = platforms.filter((p) => p.type === "ground" && p.w >= 120);
      for (const wx of wanted) {
        let best = null, bd = Infinity;
        for (const p of grounds) {
          const cx = clamp(wx, p.x + 40, p.x + p.w - 40);
          const d = Math.abs(cx - wx);
          if (d < bd) { bd = d; best = { x: cx, y: p.y - 28 }; }
        }
        if (!best) best = { x: wx, y: GROUND_Y - 28 };
        ammoCrates.push({ x: best.x, y: best.y, r: 16, collected: false });
      }
    }
    return {
      platforms, movers, traps, gems, enemies, goal, boss, powerups, checkpoints, gates, keys,
      ammoCrates, batteries, ammo: { gun: gunAmmoFor(levelNum), shotgun: shotgunAmmoFor(levelNum) },
      length: totalLength + (levelNum === BOSS_LEVEL ? 950 : 0),
      startX: 40, startY: GROUND_Y - PLAYER_H,
      theme,
      totalGems: gems.length,
      totalSecrets: gems.filter(g => g.secret).length
    };
  }

  // TUTORIAL STAGE — a short, hand-built level (not procedurally generated)
  // that teaches movement, Air Blast, and the rasha one section at a time
  // before the player ever reaches the real, harder level 1. Uses levelNum
  // 0, kept completely separate from the 1..TOTAL_LEVELS progression/medal/
  // save system so it can never affect them.
  // =========================================================
  // STORY INTRO (SCENES 1..9) + AIR PUSH DISCOVERY + OPEN WORLD FOUNDATION
  // =========================================================
  // Area 1 (prologueArea = 1): Modern City Street -> Anomaly & Explosion ->
  // Mandatory Logo Cutscene (AIR BLAST / ADVENTURE) -> Awakening in Ruined Street ->
  // Exploring Ruined City -> Research Facility Fence & Breach -> First Monster ->
  // Instinctive Air Push Discovery -> Yellow Checkpoint Flag auto-transition.
  // Area 2 (prologueArea = 2): Connected Eastern Lab Perimeter linking the
  // Research Facility to Sector 1 (Level 1), demonstrating multi-area transition,
  // yellow checkpoint flags, and connected world progression.
  let prologueArea = 1; // 1 = City & Research Facility (Scenes 1-9), 2 = Connected Lab Perimeter
  if (DEBUG) window.__enterPrologueArea2ForTest = () => {
    saveData.airPushUnlocked = true;
    prologueArea = 2;
    loadLevel(0);
    state = STATE.PLAYING;
    showScreen(null);
    updateButtonStates();
  };
  if (DEBUG) window.__debugSkipArea2Gates = () => { // test-only: marks Area 2's scripted gates as done so the real end-of-intro code path can be exercised
    const st = level && level.story; if (!st || level.prologueArea !== 2) return false;
    st.gunPickedUp = true; st.hordeSpawned = true; st.flyUnlocked = true; st.waitingForFirstFly = false; st.flyDiscoveryStatus = "completed";
    level.enemies.length = 0; return true;
  };
  if (DEBUG) window.__debugSetPlayerX = (x) => { player.x = x; player.y = GROUND_Y - PLAYER_H; player.vx = 0; return player.x; };
  if (DEBUG) window.__debugTeleportNearGoal = () => { if (!level) return null; player.x = (level.goal ? level.goal.x : level.length) - 30; player.y = GROUND_Y - PLAYER_H; return player.x; };
  if (DEBUG) window.__testScene7EarlyKill = () => {
    if (!level || !level.story) return null;
    level.story.scene = 5;
    level.story.cityRuined = true;
    player.x = 2995; // step into Scene 7 encounter trigger
    return { scene: level.story.scene, x: player.x };
  };
  if (DEBUG) window.__killFirstStoryMonsterEarly = () => {
    if (!level || !level.enemies) return false;
    const m = level.enemies.find(e => e.isFirstStoryMonster);
    if (!m) return false;
    m.health = 0;
    m.alive = false;
    return true;
  };
  if (DEBUG) window.__getStoryDiscoveryState = () => {
    if (!level || !level.story) return null;
    return {
      scene: level.story.scene,
      encounterStarted: level.story.encounterStarted,
      discoveryStatus: level.story.discoveryStatus,
      airPushTriggered: level.story.airPushTriggered,
      waitingForFirstAirPush: level.story.waitingForFirstAirPush,
      savedAirPushUnlocked: !!saveData.airPushUnlocked,
      area: level.prologueArea, playerX: Math.round(player.x), levelNum: currentLevelNum,
      m: level.story.m ? { call: level.story.m.call, pkg: level.story.m.pkg, cat: level.story.m.cat, echoSobhy: level.story.m.echoSobhy, echoCat: level.story.m.echoCat, dlg: level.story.m.dlgQ.length } : null,
      catMode: level.story.cat ? level.story.cat.mode : null, catX: level.story.cat ? Math.round(level.story.cat.x) : null, sobhyX: level.story.npcs ? level.story.npcs[0].x : null, karimX: level.story.npcs ? level.story.npcs[1].x : null
    };
  };

  function buildPrologueArea1() {
    const totalLength = 3850;
    // Only continuous street ground — zero floating platforms in the prologue!
    const platforms = [
      { x: 0, y: GROUND_Y, w: totalLength, h: 200, type: "ground" }
    ];
    const gems = [];
    // 14 peaceful civilians walking along the bustling city street in Scene 1 (turned into non-gory unconscious survivors in Scene 4)
    const civilians = [
      { x: 130, w0: 80,  w1: 310,  dir: 1,  speed: 42, color: "#4ecdc4", fallenX: 145,  facing: 1 },
      { x: 220, w0: 140, w1: 420,  dir: -1, speed: 36, color: "#ff9f43", fallenX: 240,  facing: -1 },
      { x: 310, w0: 200, w1: 520,  dir: 1,  speed: 48, color: "#a29bfe", fallenX: 335,  facing: 1 },
      { x: 410, w0: 280, w1: 620,  dir: -1, speed: 40, color: "#fd79a8", fallenX: 430,  facing: -1 },
      { x: 500, w0: 360, w1: 740,  dir: 1,  speed: 45, color: "#ffeaa7", fallenX: 530,  facing: 1 },
      { x: 600, w0: 450, w1: 840,  dir: -1, speed: 38, color: "#55efc4", fallenX: 635,  facing: -1 },
      { x: 710, w0: 540, w1: 950,  dir: 1,  speed: 44, color: "#74b9ff", fallenX: 745,  facing: 1 },
      { x: 820, w0: 650, w1: 1060, dir: -1, speed: 39, color: "#fab1a0", fallenX: 855,  facing: -1 },
      { x: 930, w0: 760, w1: 1150, dir: 1,  speed: 46, color: "#81ecec", fallenX: 970,  facing: 1 },
      { x: 1040,w0: 860, w1: 1220, dir: -1, speed: 37, color: "#e17055", fallenX: 1090, facing: -1 },
      { x: 1150,w0: 960, w1: 1280, dir: 1,  speed: 43, color: "#00cec9", fallenX: 1210, facing: 1 },
      { x: 1250,w0: 1040,w1: 1320, dir: -1, speed: 41, color: "#fdcb6e", fallenX: 1340, facing: -1 },
      { x: 1480,w0: 1320,w1: 1680, dir: 1,  speed: 38, color: "#a29bfe", fallenX: 1580, facing: 1 },
      { x: 1760,w0: 1580,w1: 1960, dir: -1, speed: 42, color: "#ff7675", fallenX: 1840, facing: -1 }
    ];
    // Buildings & storefronts along the city street (0..2200) and a long separation before the Research Facility (2820..3700)
    const buildings = [
      { x: 60,   w: 190, h: 230, label: "METRO CAFE",     neon: "#ff9f43", shop: true },
      { x: 280,  w: 220, h: 290, label: "NOVA MART",      neon: "#2fe0ff", shop: true },
      { x: 530,  w: 200, h: 250, label: "CITY BOOKS",     neon: "#a29bfe", shop: true },
      { x: 760,  w: 240, h: 310, label: "PLAZA TOWER",    neon: "#5cff8a", shop: true },
      { x: 1040, w: 210, h: 260, label: "TECH HUB",       neon: "#ffd166", shop: true },
      { x: 1290, w: 220, h: 275, label: "PULSE DINER",    neon: "#ff5c7a", shop: true },
      { x: 1550, w: 215, h: 255, label: "STAR CINEMA",    neon: "#c65cff", shop: true },
      { x: 1810, w: 230, h: 240, label: "SECTOR TRANSIT", neon: "#6fe9ff", shop: false }
    ];
    const cars = [
      { x: 245,  color: "#3b82f6" },
      { x: 655,  color: "#eab308" },
      { x: 1160, color: "#ef4444" },
      { x: 1490, color: "#8b5cf6" },
      { x: 1920, color: "#10b981" }
    ];
    const checkpoints = [
      { id: "cp_facility_gate", x: 2920, y: GROUND_Y, levelNum: 0, activated: false }
    ];
    const goal = { x: totalLength - 90, y: GROUND_Y - 80, w: 44, h: 80 };
    const hints = [
      { x: 35, shown: false, get text() { return __t("story.s1.city"); } }
    ];
    const story = {
      areaId: 1,
      scene: 1,               // 1..9 corresponding to the 9 mandatory scenes
      timer: 0,
      cityRuined: false,      // false in Scene 1, true from Scene 4 onward
      clampMaxX: 1580,        // during Scene 1..3 keep hero in the city street (0..1580), far from the facility at 2820+
      anomalyX: 1250,         // Scene 1 lasts at least 10 seconds (or if player walks all the way to x=1250 after >=10s)
      explosionT: 0,
      waveX: 2950,            // shockwave starts at the distant Research Facility and sweeps left across the street
      blackoutAlpha: 0,
      logoT: 0,               // timer for Scene 3 mandatory logo sequence
      logoDuration: 4.3,      // 0.5s of pure black, then logo fade-in (0.5..1.6s), hold + pulse, fade-out (last 0.85s)
      logoShownCount: 0,      // verified counter: increments once when Scene 3 starts
      wakeT: 0,               // timer for Scene 4 gradual awakening & blur clearing
      blurAmount: 0,
      facilitySignX: 2860,    // Scene 6: fence & RESEARCH FACILITY — NO TRESPASSING sign (far east of shockwave street)
      facilityBreachX: 2990,  // Scene 6: damaged breach opening in the perimeter fence
      monsterSpawned: false,  // Scene 7: first monster spawned inside facility courtyard
      monsterCueShown: false,
      encounterStarted: false,       // Scene 7: tracks that the story encounter has started (independent of monster survival)
      discoveryStatus: "pending",    // "pending" | "prompting" | "completed" — guarantees Scene 8 runs once & never repeats
      waitingForFirstAirPush: false, // Scene 8: game freezes when monster gets right in front of hero, showing the Air Push button for the first time
      airPushTriggered: false,// Scene 8: set to true once the player presses the Air Push button to unleash the super-blast!
      airPushPauseT: 0,       // brief dramatic pause highlighting the discovery
      flagReached: false,     // Scene 9: invisible transition point reached -> save & auto-transition
      flagTransitionT: 0,
      civilians,
      buildings,
      cars,
      debris: [],
      // ---- NORMAL-WORLD MISSIONS (before the explosion) ----
      // call: 0 not started / 1 ringing-talking / 2 done · pkg: 0 / 1 carrying / 2 delivered · cat: 0 / 1 petted
      m: { call: saveData.storyMissions.call, pkg: saveData.storyMissions.pkg, cat: saveData.storyMissions.cat, petT: 0, doneAt: -1, wakeEchoT: -1, echoSobhy: false, echoCat: false, dlgQ: [], dlgT: 0, dlgShown: false },
      npcs: [
        { id: "sobhy", x: 330,  color: "#e8b04a", facing: 1,  nameKey: "ms.n.sobhy" },
        { id: "karim", x: 1410, color: "#ff7aa8", facing: -1, nameKey: "ms.n.karim" }
      ],
      cat: { x: 905, facing: 1, mode: "idle", vx: 0 }   // idle | follow | scared
    };
    return {
      platforms, movers: [], traps: [], gems, enemies: [], goal, boss: null, powerups: [],
      checkpoints,
      length: totalLength,
      startX: 60, startY: GROUND_Y - PLAYER_H,
      theme: { hue: 205, get name() { return __t("hud.prologue1"); } },
      totalGems: 0,
      totalSecrets: 0,
      isTutorial: true,
      isStoryPrologue: true,
      prologueArea: 1,
      story,
      hints
    };
  }

  function buildPrologueArea2() {
    const totalLength = 2400;
    // Continuous flat ground in Area 2 — no floating platforms
    const platforms = [
      { x: 0, y: GROUND_Y, w: totalLength, h: 200, type: "ground" }
    ];
    const gems = [];
    const enemies = []; // Spawned dynamically as a huge horde once the player picks up the machine gun!
    const checkpoints = [
      { id: "cp_area2_mid", x: 340, y: GROUND_Y, levelNum: 0, activated: false }
    ];
    const goal = { x: totalLength - 80, y: GROUND_Y - 80, w: 44, h: 80 };
    const hints = [
      { x: 35, shown: false, get text() { return __t("story.area2.enter"); } }
    ];
    return {
      platforms, movers: [], traps: [], gems, enemies, goal, boss: null, powerups: [],
      checkpoints,
      length: totalLength,
      startX: 50, startY: GROUND_Y - PLAYER_H,
      theme: { hue: 190, get name() { return __t("hud.prologue2"); } },
      totalGems: 0,
      totalSecrets: 0,
      isTutorial: true,
      isStoryPrologue: true,
      prologueArea: 2,
      story: {
        areaId: 2,
        scene: 10,
        timer: 0,
        cityRuined: true,
        gunPickupX: 340,
        gunPickedUp: false,
        ammoLeft: 0,
        maxAmmo: 15,
        ammoDepleted: false,
        noAmmoMsgShown: false,
        lastEmptyClickAt: 0,
        hordeSpawned: false,
        airPushTriesAfterAmmo: 0,
        waitingForFirstFly: false,
        flyUnlocked: false,
        flagReached: false,
        flagTransitionT: 0
      },
      hints
    };
  }

  function buildTutorialLevel() {
    if (prologueArea === 2) return buildPrologueArea2();
    return buildPrologueArea1();
  }

  // PHASE 10 — lightweight sanity/reachability pass over a generated level.
  // This is NOT a full physics simulation of every jump/blast (that's a
  // much bigger project on its own); it catches the kind of thing that
  // would actually make a level broken or unplayable: a gap wider than
  // the generator's own formula should ever produce (i.e. a real bug, not
  // intended difficulty), a missing goal/boss, or any enemy/checkpoint
  // ending up with a NaN/undefined position.
  function computeGroundGaps(platforms, totalLength) {
    const segs = platforms.filter(p => p.type === "ground").map(p => [p.x, p.x + p.w]).sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let cursor = 0;
    for (const [sx, ex] of segs) {
      if (sx > cursor) gaps.push(sx - cursor);
      cursor = Math.max(cursor, ex);
    }
    if (cursor < totalLength - 5) gaps.push(totalLength - cursor);
    return gaps;
  }

  function validateLevel(lvl) {
    const reasons = [];
    const MAX_GAP = 340; // generous — the generator's own gapWidth() formula tops out well under this
    // BUGFIX: boss levels set length = totalLength + 950 but the arena
    // platform ends 520px short of that, so the validator saw a phantom
    // 520px trailing "gap" and rejected the final boss level 100% of the time.
    const gapEnd = lvl.boss
      ? Math.max(0, ...lvl.platforms.filter(p => p.type === "ground").map(p => p.x + p.w))
      : lvl.length;
    for (const g of computeGroundGaps(lvl.platforms, gapEnd)) {
      if (g > MAX_GAP) { reasons.push("gap too wide (" + Math.round(g) + "px)"); break; }
    }
    if (!lvl.goal && !lvl.boss) reasons.push("no goal or boss present");
    for (const e of lvl.enemies) {
      if (!isFinite(e.x) || !isFinite(e.y)) { reasons.push("enemy has invalid position"); break; }
    }
    for (const cp of lvl.checkpoints || []) {
      if (!isFinite(cp.x) || !isFinite(cp.y)) { reasons.push("checkpoint has invalid position"); break; }
    }

    // PHASE 10 (extra passes) — a handful of cheap, targeted checks on top
    // of the gap/goal/finite checks above. None of these need a full path
    // simulation: the generator already guarantees most structure (ground
    // enemies sit on a chosen segment, checkpoints snap to one), so these
    // just catch the rare bad roll instead of re-deriving reachability
    // from scratch.

    // Start safety: nothing should be able to hit the player in the very
    // first stretch of the level, before they've even had a chance to move.
    for (const e of lvl.enemies) {
      if (Math.abs(e.x - lvl.startX) < START_SAFE_RADIUS && Math.abs(e.y - lvl.startY) < 220) {
        reasons.push("enemy spawns on top of the player's start"); break;
      }
    }

    // Enemy embedded in the ground: a ground-walking enemy's feet (y + h)
    // should sit at-or-above the ground line, never noticeably below it
    // (which would mean it spawned buried inside solid ground).
    for (const e of lvl.enemies) {
      const feetY = e.y + (e.h || 0);
      if (feetY > GROUND_Y + 20) { reasons.push("enemy embedded in ground"); break; }
    }

    // Finish reachable: the goal (non-boss levels) must sit inside the
    // level's own length and not past the last real ground/float platform.
    if (lvl.goal && !lvl.boss) {
      const lastPlatformEnd = Math.max(0, ...lvl.platforms.filter(p => p.type === "ground").map(p => p.x + p.w));
      if (lvl.goal.x > lvl.length + 5 || lvl.goal.x + lvl.goal.w < lastPlatformEnd - MAX_GAP) {
        reasons.push("goal not reachable from the last ground segment");
      }
    }

    // Secret / floating platforms: each one must have some other platform
    // within a flight-friendly vertical reach below it — otherwise a bad
    // RNG roll could park a secret so high (or so isolated) that even the
    // Air Blast's chained flight can't realistically reach it.
    const MAX_SECRET_LIFT = 460; // matches the generator's own sy formula (see buildLevel) + margin
    for (const p of lvl.platforms) {
      if (p.type !== "secret" && p.type !== "float") continue;
      let hasSupportBelow = false;
      for (const other of lvl.platforms) {
        if (other === p) continue;
        const dy = other.y - p.y;
        const dx = Math.abs((other.x + other.w / 2) - (p.x + p.w / 2));
        if (dy > 0 && dy <= MAX_SECRET_LIFT && dx <= 700) { hasSupportBelow = true; break; }
      }
      if (!hasSupportBelow) { reasons.push("floating/secret platform has no reachable support below it"); break; }
    }

    return { valid: reasons.length === 0, reasons };
  }

  // Known-safe, hand-built flat layout. Used only if generation fails
  // validation MAX_GENERATION_ATTEMPTS times in a row for the same level —
  // should be extremely rare — so the player is never stuck unable to play.
  function buildFallbackLevel(levelNum) {
    const length = 2400;
    const platforms = [{ x: 0, y: GROUND_Y, w: length, h: 200, type: "ground" }];
    const goal = { x: length - 60, y: GROUND_Y - 80, w: 40, h: 80 };
    // the safe level must still contain the final boss on the boss level,
    // otherwise the campaign can end without ever fighting it
    const fbBoss = levelNum === BOSS_LEVEL ? {
      x: length - 140, y: GROUND_Y - 120, w: 74, h: 104,
      health: 1400, maxHealth: 1400,
      phase: 1, timer: 0, attackTimer: 1.5,
      alive: true, hitFlash: 0, baseY: GROUND_Y - 120,
      pattern: "burst", telegraph: 0, dashVX: 0, enraged: false,
      stats: { grounded: 0, airborne: 0, dashUses: 0, recentPatterns: [] }
    } : null;
    return {
      platforms, movers: [], traps: [], gems: [], enemies: [], goal, boss: fbBoss, powerups: [],
      checkpoints: [{ id: "cp1", x: length / 2, y: GROUND_Y, levelNum, activated: false }],
      length, startX: 40, startY: GROUND_Y - PLAYER_H,
      theme: { hue: 210, get name() { return __t("theme.safe"); } },
      totalGems: 0, totalSecrets: 0
    };
  }

  // Runs buildLevel, validates the result, and retries with a fresh seed
  // (up to MAX_GENERATION_ATTEMPTS) if validation fails, before finally
  // falling back to buildFallbackLevel. Never enters an infinite loop.
  function buildValidatedLevel(levelNum) {
    if (levelNum === 0) return buildTutorialLevel(); // tutorial: hand-built, skip generation/validation
    let built = buildLevel(levelNum);
    let check = validateLevel(built);
    let attempts = 1;
    while (!check.valid && attempts < MAX_GENERATION_ATTEMPTS) {
      attempts++;
      const retrySeed = storyRunSeed !== null
        ? deriveLevelSeed(storyRunSeed, levelNum, attempts)
        : (Date.now() ^ (attempts * 2654435761)) >>> 0;
      built = buildLevel(levelNum, retrySeed);
      check = validateLevel(built);
    }
    if (!check.valid) {
      built = buildFallbackLevel(levelNum);
    }
    return built;
  }

  // Race-mode variant of buildValidatedLevel(): every client must reach
  // the EXACT same final layout from the EXACT same starting seed, so
  // retries must be derived from that seed too — never from Date.now()
  // (which would differ per device and desync the race).
  function buildValidatedRaceLevel(levelNum, seed) {
    buildRaceMode = true;
    try { return buildValidatedRaceLevelInner(levelNum, seed); } finally { buildRaceMode = false; }
  }
  function buildValidatedRaceLevelInner(levelNum, seed) {
    let s = seed >>> 0;
    let built = buildLevel(levelNum, s);
    let check = validateLevel(built);
    let attempts = 1;
    while (!check.valid && attempts < MAX_GENERATION_ATTEMPTS) {
      attempts++;
      s = (s ^ (attempts * 2654435761)) >>> 0; // deterministic — same sequence on every client
      built = buildLevel(levelNum, s);
      check = validateLevel(built);
    }
    if (!check.valid) built = buildFallbackLevel(levelNum);
    return built;
  }

  // ---------------------------------------------------------
  // THE HELL — secret punishment level for level 13
  // Triggered when the player falls in a hole OR dies on level 13.
  // Not a normal "reach the goal" stage: it's a flat arena where
  // 20-25 weakened bosses (5 hits each) + small mobs (2 hits each)
  // spawn in staged waves. Clearing every wave sends the player on
  // to level 14.
  // ---------------------------------------------------------
  let hellState = { active: false, phase: 0, waves: [], totalBosses: 0, clearTimer: 0, finished: false };

  function buildHellLevel() {
    const length = 2200; // tighter arena — the horde spawns close to the player anyway
    const platforms = [{ x: 0, y: GROUND_Y, w: length, h: 200, type: "ground" }];
    return {
      platforms, movers: [], traps: [], gems: [], enemies: [],
      goal: { x: -9999, y: -9999, w: 1, h: 1 }, // unreachable — Hell is cleared via waves, not a goal gate
      boss: null, powerups: [],
      length, startX: 60, startY: GROUND_Y - PLAYER_H,
      theme: { hue: 0, name: "THE HELL" },
      totalGems: 0, totalSecrets: 0,
      isHell: true
    };
  }

  // Splits a big random total of bosses (40-60) across 5 escalating waves,
  // with small mobs escalating fast too — a real horde, not a trickle.
  function planHellWaves() {
    const totalBosses = Math.floor(rand(40, 61));
    const waveCount = 5;
    const perWave = Math.floor(totalBosses / waveCount);
    let remainder = totalBosses - perWave * waveCount;
    const waves = [];
    for (let i = 0; i < waveCount; i++) {
      let bosses = perWave + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder--;
      waves.push({ bosses, mobs: 4 + i * 3 }); // later waves add a lot more small mobs
    }
    return { totalBosses, waves };
  }

  // Picks a spawn point close to the player instead of scattered across the
  // whole arena — enemies erupt in a ring around the player, alternating
  // sides, so the player is instantly surrounded instead of walking up to
  // them from a distance.
  function hellSpawnX(sideFlip) {
    const dist = rand(150, 480);
    const side = sideFlip ? -1 : 1;
    const px = player.x + player.w / 2 + side * dist;
    return clamp(px, 100, level.length - 100);
  }

  // A quick "portal tear" burst of dark/red particles at a spawn point so
  // enemies visibly rip into existence instead of just popping in.
  function spawnHellPortalFx(x, y) {
    spawnParticles(x, y, "#ff2f1a", 14, 200, 0.5);
    spawnParticles(x, y, "#1a0000", 10, 140, 0.6, "dust");
    spawnStreak(x, y - 20, "#ff5c33", 0, -1, 220, 0.3, 22);
  }

  function spawnHellWave(idx) {
    const wave = hellState.waves[idx];
    if (!wave) return;
    let sideFlip = false;
    for (let i = 0; i < wave.bosses; i++) {
      const ex = hellSpawnX(sideFlip); sideFlip = !sideFlip;
      spawnHellPortalFx(ex, GROUND_Y - 40);
      level.enemies.push({
        x: ex, y: GROUND_Y - 60, w: 50, h: 58,
        w0: ex - 100, w1: ex + 100,
        speed: rand(45, 75), dir: Math.random() < 0.5 ? 1 : -1,
        // weakened 5x vs a normal enemy: low damage, and dies in exactly
        // 5 hits from the machine gun no matter the player's upgrade level
        health: 5, maxHealth: 5, hitsToKill: 5, fixedHits: true,
        damage: 10, alive: true, hitFlash: 0, type: "elite", isHellBoss: true,
        telegraph: 0, chargeVX: 0, attackTimer: rand(1, 2)
      });
    }
    for (let i = 0; i < wave.mobs; i++) {
      const ex = hellSpawnX(sideFlip); sideFlip = !sideFlip;
      spawnHellPortalFx(ex, GROUND_Y - 15);
      level.enemies.push({
        x: ex, y: GROUND_Y - 30, w: 28, h: 30,
        w0: ex - 90, w1: ex + 90,
        speed: rand(60, 95), dir: Math.random() < 0.5 ? 1 : -1,
        health: 2, maxHealth: 2, hitsToKill: 2, fixedHits: true,
        damage: 6, alive: true, hitFlash: 0, type: "walker"
      });
    }
    hellState.phase = idx + 1;
    hellState.clearTimer = 0;
    const li = document.getElementById("levelIndicator");
    if (li) li.textContent = __t("hell.wave", { a: hellState.phase, b: hellState.waves.length });
    flashScreen("rgba(255,50,20,0.5)", 0.55);
    screenShake = 14;
    vibrate([30, 20, 30, 20, 60]);
    spawnFloatText(player.x + player.w / 2, player.y - 50, __t("wave.n", { n: hellState.phase }), "#ff4d4d");
  }

  function enterTheHell() {
    levelGen++;
    level = buildHellLevel();
    currentLevelNum = 13;
    projectiles = []; shockwaves = []; particles = [];
    camera.x = 0; camera.y = 0; overviewMode = false;
    resetPlayer();
    levelStartTime = performance.now();
    levelNoDamage = true;
    usedCheckpointThisLevel = false;
    updateHealthUI(); updateEnergyUI(); updateGemUI(); updateScoreUI();
    const bossWrap = document.getElementById("bossBarWrap");
    if (bossWrap) bossWrap.classList.add("hidden");
    const li = document.getElementById("levelIndicator");
    if (li) li.textContent = __t("hell.ready");
    const vign = document.getElementById("hellVignette");
    if (vign) vign.classList.add("active");
    const plan = planHellWaves();
    hellState = { active: true, phase: 0, waves: plan.waves, totalBosses: plan.totalBosses, clearTimer: 0, finished: false, emberTimer: 0 };
    spawnHellWave(0);
    state = STATE.PLAYING;
    showScreen(null);
    playLevelTransition();
    flashScreen("rgba(160,0,0,0.75)", 1.0);
    screenShake = 20;
    sfx.gameover();
    vibrate([50, 40, 50, 40, 80]);
  }

  function completeHell() {
    hellState.finished = true;
    const earned = 6;
    saveData.upgradePoints += earned;
    addCoins(50);
    writeSave();
    const vign = document.getElementById("hellVignette");
    if (vign) vign.classList.remove("active");
    flashScreen("rgba(255,255,255,0.85)", 1.0);
    spawnFloatText(player.x + player.w / 2, player.y - 50, __t("hell.done"), "#ffd166");
    const genAtClear = levelGen;
    setTimeout(() => {
      if (genAtClear !== levelGen) return;
      // Drop the player back into the REAL level 13 (not skip ahead to
      // 14) — same fix as level 26's gauntlet: the secret is a detour,
      // not a shortcut past the actual level.
      loadLevel(13);
      state = STATE.PLAYING;
      showScreen(null);
    }, 1500);
  }

  // ---------------------------------------------------------
  // LEVEL 26 EASTER EGG — "جيش الزعماء" (Army of Bosses). Same secret-
  // area architecture as THE HELL above (falling off the level triggers
  // it instead of a normal respawn — an optional secret, not a mandatory
  // gate; the real level 26 goal is still reachable normally), scaled up
  // per the request: 100 bosses tripled (300 total) across 5 waves, every
  // regular monster type mixed in too, monsters take 5 hits to kill,
  // "bosses" take 10 — all built on the exact same fixedHits mechanic
  // THE HELL already uses, just with bigger numbers and more variety.
  // ---------------------------------------------------------
  let level26State = { active: false, phase: 0, waves: [], totalBosses: 0, clearTimer: 0, finished: false };

  function buildLevel26Level() {
    const length = 2400; // a bit roomier than Hell — 300 bosses need space to spread out
    const platforms = [{ x: 0, y: GROUND_Y, w: length, h: 200, type: "ground" }];
    return {
      platforms, movers: [], traps: [], gems: [], enemies: [],
      goal: { x: -9999, y: -9999, w: 1, h: 1 }, // unreachable — cleared via waves, not a goal gate
      boss: null, powerups: [],
      length, startX: 60, startY: GROUND_Y - PLAYER_H,
      theme: { hue: 280, get name() { return __t("theme.l26"); } },
      totalGems: 0, totalSecrets: 0,
      isLevel26Gauntlet: true
    };
  }

  // 100 bosses × 3 = 300, split across 5 escalating waves (60 each), with
  // a growing mix of regular monsters (every type, not just walkers)
  // alongside them each wave.
  function planLevel26Waves() {
    const totalBosses = 100 * 3;
    const waveCount = 5;
    const perWave = Math.floor(totalBosses / waveCount);
    let remainder = totalBosses - perWave * waveCount;
    const waves = [];
    for (let i = 0; i < waveCount; i++) {
      let bosses = perWave + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder--;
      waves.push({ bosses, mobs: 14 + i * 8 });
    }
    return { totalBosses, waves };
  }

  // Same "portal tear" idea as Hell's FX, recolored gold/purple to match
  // the observatory theme instead of hellfire red.
  function spawnLevel26PortalFx(x, y) {
    spawnParticles(x, y, "#c98cff", 14, 200, 0.5);
    spawnParticles(x, y, "#2a0a40", 10, 140, 0.6, "dust");
    spawnStreak(x, y - 20, "#ffd166", 0, -1, 220, 0.3, 22);
  }

  function spawnLevel26Wave(idx) {
    const wave = level26State.waves[idx];
    if (!wave) return;
    let sideFlip = false;
    for (let i = 0; i < wave.bosses; i++) {
      const ex = hellSpawnX(sideFlip); sideFlip = !sideFlip;
      spawnLevel26PortalFx(ex, GROUND_Y - 50);
      level.enemies.push({
        x: ex, y: GROUND_Y - 60, w: 52, h: 60,
        w0: ex - 110, w1: ex + 110,
        speed: rand(55, 90), dir: Math.random() < 0.5 ? 1 : -1,
        // "بوسات ليها 10 مش 5" — 10 fixed hits to kill, no matter upgrades
        health: 10, maxHealth: 10, hitsToKill: 10, fixedHits: true,
        damage: 18, alive: true, hitFlash: 0, type: "elite", isLevel26Boss: true,
        showPhaseLabel: true,
        telegraph: 0, chargeVX: 0, attackTimer: rand(1, 2)
      });
    }
    const mobTypes = ["walker", "fast", "chaser", "flyer", "shield"];
    for (let i = 0; i < wave.mobs; i++) {
      const ex = hellSpawnX(sideFlip); sideFlip = !sideFlip;
      spawnLevel26PortalFx(ex, GROUND_Y - 15);
      const t = mobTypes[Math.floor(rand(0, mobTypes.length))];
      // "حتى الوحوش العادية ليها 5 فيز" — every regular monster type also
      // gets the same fixedHits treatment, just 5 instead of 10.
      const base = {
        x: ex, y: GROUND_Y - 30, w: 28, h: 30,
        w0: ex - 95, w1: ex + 95,
        speed: rand(65, 105), dir: Math.random() < 0.5 ? 1 : -1,
        health: 5, maxHealth: 5, hitsToKill: 5, fixedHits: true,
        damage: 9, alive: true, hitFlash: 0, type: t, showPhaseLabel: true
      };
      if (t === "chaser") { base.w0 = 0; base.w1 = level.length; base.aggroRange = 320; base.w = 32; base.h = 34; }
      if (t === "flyer") { base.y = GROUND_Y - rand(90, 210); base.baseY = base.y; base.t = rand(0, 10); }
      if (t === "shield") { base.w = 32; base.h = 34; base.shielded = true; base.shieldBreakFx = 0; base.knockbackVX = 0; base.knockbackTime = 0; }
      level.enemies.push(base);
    }
    level26State.phase = idx + 1;
    level26State.clearTimer = 0;
    const li = document.getElementById("levelIndicator");
    if (li) li.textContent = __t("l26.wave", { a: level26State.phase, b: level26State.waves.length });
    flashScreen("rgba(180,90,255,0.5)", 0.55);
    screenShake = 16;
    vibrate([30, 20, 30, 20, 80]);
    spawnFloatText(player.x + player.w / 2, player.y - 50, __t("l26.waveBoss", { n: level26State.phase, b: wave.bosses }), "#c98cff");
  }

  function enterLevel26Gauntlet() {
    levelGen++;
    level = buildLevel26Level();
    currentLevelNum = 26;
    projectiles = []; shockwaves = []; particles = [];
    camera.x = 0; camera.y = 0; overviewMode = false;
    resetPlayer();
    levelStartTime = performance.now();
    levelNoDamage = true;
    usedCheckpointThisLevel = false;
    updateHealthUI(); updateEnergyUI(); updateGemUI(); updateScoreUI();
    const bossWrap = document.getElementById("bossBarWrap");
    if (bossWrap) bossWrap.classList.add("hidden");
    const li = document.getElementById("levelIndicator");
    if (li) li.textContent = __t("l26.ready");
    const plan = planLevel26Waves();
    level26State = { active: true, phase: 0, waves: plan.waves, totalBosses: plan.totalBosses, clearTimer: 0, finished: false };
    spawnLevel26Wave(0);
    state = STATE.PLAYING;
    showScreen(null);
    playLevelTransition();
    flashScreen("rgba(120,40,200,0.75)", 1.0);
    screenShake = 20;
    sfx.gameover();
    vibrate([50, 40, 50, 40, 80]);
  }

  function completeLevel26Gauntlet() {
    level26State.finished = true;
    const earned = 20; // 300 "bosses" deserve a real reward for whoever actually finishes this
    saveData.upgradePoints += earned;
    writeSave();
    flashScreen("rgba(255,255,255,0.9)", 1.0);
    // the punchline — the whole point of the easter egg
    spawnFloatText(player.x + player.w / 2, player.y - 70, __t("l26.lol"), "#ffd166");
    const genAtClear = levelGen;
    setTimeout(() => {
      if (genAtClear !== levelGen) return;
      // Drop the player back into the REAL level 26 (not skip ahead to 27)
      // — the gauntlet is a detour, not a shortcut past the actual level.
      loadLevel(26);
      state = STATE.PLAYING;
      showScreen(null);
    }, 2200);
  }


  // its own arena builder, its own spawn logic, its own state object,
  // and it never sets currentLevelNum to 13, so the Hell-trigger code
  // in update() can never fire while this mode is active).
  // ---------------------------------------------------------
  let singMode = { active: false, beats: [], beatIdx: 0, duration: 0, audioEl: null, objUrl: null, kills: 0, fileName: "", nextBaselineAt: 0, elapsed: 0, audioStarted: false };

  function buildSingLevel() {
    const length = 2600;
    const platforms = [{ x: 0, y: GROUND_Y, w: length, h: 200, type: "ground" }];
    return {
      platforms, movers: [], traps: [], gems: [], enemies: [],
      goal: { x: -9999, y: -9999, w: 1, h: 1 }, // cleared when the song ends, not by reaching a goal
      boss: null, powerups: [],
      length, startX: 60, startY: GROUND_Y - PLAYER_H,
      theme: { hue: 260, get name() { return __t("theme.sing"); } },
      totalGems: 0, totalSecrets: 0,
      isSing: true
    };
  }

  // Simple offline onset/beat detector: slices the decoded audio into
  // ~50ms windows, tracks a rolling energy average, and flags a window as
  // a "beat" whenever it spikes well above the recent average (classic
  // energy-based beat detection — good enough to feel synced without
  // needing a full FFT/tempo model).
  async function analyzeSongBeats(arrayBuffer) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    let audioBuffer;
    try {
      audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    } finally {
      ctx.close();
    }
    const data = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const windowSize = Math.floor(sampleRate * 0.05);
    const energies = [];
    let maxEnergy = 0;
    for (let i = 0; i < data.length; i += windowSize) {
      let sum = 0;
      const end = Math.min(i + windowSize, data.length);
      for (let j = i; j < end; j++) sum += data[j] * data[j];
      const e = sum / (end - i);
      energies.push(e);
      if (e > maxEnergy) maxEnergy = e;
    }
    // Thresholds scale to THIS track's own loudness range instead of fixed
    // absolute numbers - a fixed floor tuned for one mastering level found
    // zero beats on quieter recordings (never cleared the floor) and on
    // very loud/compressed ones (energy stays high with too little spike
    // to clear the relative multiplier), which left Sing Mode with no
    // enemies at all on plenty of real songs.
    const floor = maxEnergy * 0.015;
    // Each detected onset now also records a 0..1 "strength" - how far it
    // spiked above its local threshold relative to the track's own energy
    // range - so combat intensity can actually track the music's intensity
    // instead of just alternating a fixed 1-2 count every 4th beat.
    const beats = [];
    const historyLen = 40; // ~2s of rolling history
    for (let i = 0; i < energies.length; i++) {
      const start = Math.max(0, i - historyLen);
      let avg = 0;
      for (let k = start; k < i; k++) avg += energies[k];
      avg = (i - start) > 0 ? avg / (i - start) : energies[i];
      const threshold = avg * 1.3 + floor;
      if (energies[i] > threshold && energies[i] > floor * 0.5) {
        const t = i * windowSize / sampleRate;
        if (!beats.length || t - beats[beats.length - 1].t > 0.22) {
          const strength = clamp((energies[i] - threshold) / Math.max(maxEnergy - threshold, 1e-9), 0, 1);
          beats.push({ t, strength });
        }
      }
    }

    // --- Real tempo (BPM) estimation, not just a raw onset list ---
    // Classic inter-onset-interval histogram: look at the time gap between
    // every pair of consecutive onsets, fold octave errors (a detector
    // catching only every other beat, or catching upbeats too) back into
    // one tempo band, bucket into ~20ms bins across a plausible 50-200 BPM
    // range, and take the most common bucket as the track's dominant beat
    // period. This is what turns "spikes we noticed" into an actual BPM.
    let bpm = null;
    if (beats.length > 3) {
      const minPeriod = 60 / 200, maxPeriod = 60 / 50;
      const binSize = 0.02;
      const bins = new Map();
      for (let i = 1; i < beats.length; i++) {
        let iv = beats[i].t - beats[i - 1].t;
        while (iv > maxPeriod) iv /= 2;
        while (iv > 0 && iv < minPeriod) iv *= 2;
        if (iv < minPeriod || iv > maxPeriod) continue;
        const bin = Math.round(iv / binSize);
        bins.set(bin, (bins.get(bin) || 0) + 1);
      }
      let bestBin = null, bestCount = 0;
      for (const [bin, count] of bins) {
        if (count > bestCount) { bestCount = count; bestBin = bin; }
      }
      if (bestBin !== null) bpm = Math.round(60 / (bestBin * binSize));
    }

    return { beats, duration: audioBuffer.duration, bpm };
  }

  // Spawns enemies right next to the player, timed to a beat. Count scales
  // with that beat's detected strength (a quiet onset spawns 1, a hard hit
  // spawns up to 4) instead of a fixed alternating count, so combat density
  // actually tracks how intense the music is at that moment. Reuses the
  // same "fixedHits" 2-hit mob as Hell's small mobs, but this is its own
  // code path, not hellState/spawnHellWave.
  function spawnSingBeatEnemies(strength) {
    const count = clamp(1 + Math.round(strength * 3), 1, 4);
    const strong = strength > 0.6;
    let sideFlip = Math.random() < 0.5;
    for (let i = 0; i < count; i++) {
      const dist = rand(140, 320);
      const side = sideFlip ? -1 : 1; sideFlip = !sideFlip;
      const ex = clamp(player.x + player.w / 2 + side * dist, 100, level.length - 100);
      spawnHellPortalFx(ex, GROUND_Y - 15);
      level.enemies.push({
        x: ex, y: GROUND_Y - 30, w: 28, h: 30,
        w0: ex - 90, w1: ex + 90,
        speed: rand(60, 95), dir: Math.random() < 0.5 ? 1 : -1,
        health: 2, maxHealth: 2, hitsToKill: 2, fixedHits: true,
        damage: 6, alive: true, hitFlash: 0, type: "walker"
      });
    }
    flashScreen(strong ? "rgba(150,80,255,0.4)" : "rgba(120,80,255,0.2)", strong ? 0.35 : 0.2);
    if (strong) screenShake = Math.max(screenShake, 6);
  }

  // Some browsers/devices block audioEl.play() outright (autoplay policy) -
  // when that happens we no longer leave the run silently stuck: we retry
  // playback on the player's very next tap/click, and gameplay timing
  // below never depends on this succeeding anyway.
  function attemptSingAudioPlay() {
    if (!singMode.audioEl) return;
    singMode.audioEl.play().then(() => {
      singMode.audioStarted = true;
      updateSingAudioHint();
    }).catch(() => {
      singMode.audioStarted = false;
      updateSingAudioHint();
      document.addEventListener("pointerdown", retrySingAudioOnce, { once: true });
    });
  }
  function retrySingAudioOnce() {
    if (singMode.active && singMode.audioEl && !singMode.audioStarted) {
      singMode.audioEl.play().then(() => { singMode.audioStarted = true; updateSingAudioHint(); }).catch(() => {});
    }
  }
  // Lets the player know why it's silent (browser blocked autoplay) instead
  // of leaving them guessing - clears itself the moment sound gets going.
  function updateSingAudioHint() {
    if (!level || !level.isSing) return;
    const li = document.getElementById("levelIndicator");
    if (!li) return;
    li.textContent = singMode.audioStarted
      ? `🎤 ${singMode.fileName}`
      : __t("sing.tapHint", { name: singMode.fileName });
  }

  function enterSingMode(file) {
    levelGen++;
    level = buildSingLevel();
    currentLevelNum = 0; // deliberately NOT 13 — keeps this mode fully outside THE HELL's trigger
    projectiles = []; shockwaves = []; particles = [];
    camera.x = 0; camera.y = 0; overviewMode = false;
    resetPlayer();
    levelStartTime = performance.now();
    levelNoDamage = true;
    usedCheckpointThisLevel = false;
    updateHealthUI(); updateEnergyUI(); updateGemUI(); updateScoreUI();
    const bossWrap = document.getElementById("bossBarWrap");
    if (bossWrap) bossWrap.classList.add("hidden");

    if (singMode.objUrl) URL.revokeObjectURL(singMode.objUrl);
    singMode.objUrl = URL.createObjectURL(file);
    const audioEl = new Audio(singMode.objUrl);
    audioEl.loop = false;
    singMode = { ...singMode, active: true, beatIdx: 0, audioEl, kills: 0, fileName: file.name, nextBaselineAt: 1.2, elapsed: 0, audioStarted: false };
    attemptSingAudioPlay();

    const li = document.getElementById("levelIndicator");
    if (li) li.textContent = `🎤 ${file.name}`;

    state = STATE.PLAYING;
    showScreen(null);
    playLevelTransition();
  }

  function completeSingMode() {
    if (!singMode.active) return;
    singMode.active = false;
    if (singMode.audioEl) { singMode.audioEl.pause(); }
    const earned = Math.min(10, Math.floor(singMode.kills / 4));
    saveData.upgradePoints += earned;
    writeSave();
    flashScreen("rgba(255,255,255,0.85)", 1.0);
    document.getElementById("singResultText").textContent =
      __t("sing.result", { k: singMode.kills, name: singMode.fileName, e: earned });
    state = STATE.MENU;
    showScreen("singResultScreen");
  }


  const STATE = { MENU: "menu", PLAYING: "playing", PAUSED: "paused", GAMEOVER: "gameover", VICTORY: "victory", LEVEL_COMPLETE: "levelcomplete" };
  let state = STATE.MENU;
  let currentLevelNum = 1;
  let level = null;
  let bagOpen = false, bagTimer = null; // inventory bag overlay (solo: freezes the game; multiplayer: never pauses)
  let overviewMode = false; // planner view: zoomed-out, gameplay frozen, pan with arrows/drag
  const OVERVIEW_ZOOM = 0.42;
  let overviewCamX = 0;
  let camera = { x: 0, y: 0 }; // y <= 0: the camera also follows the player UP (never below the normal view)
  let projectiles = [];
  let shockwaves = []; // ground shockwave hazards from boss slam
  let screenShake = 0;
  let collectedGemsTotal = 0;
  let levelStartTime = 0;
  let timeAttackMode = false;
  let timeAttackElapsed = 0;
  // Additional solo modes: practice (no-fail training), hardcore (one life
  // across the whole campaign), score attack (per-level high score chase),
  // and survival (endless waves in a fixed arena). Each reuses existing
  // plumbing (level-select / triggerLevelComplete / damagePlayer for the
  // first three, buildCoopArena/buildCoopWaveEnemies for survival).
  let practiceMode = false;
  let hardcoreMode = false;
  let scoreAttackMode = false;
  // Score Attack runs against the clock, not just for points: without a
  // limit a patient player could farm one level forever for an unbeatable
  // "high score". 90s is enough to clear a mid-length level at a normal
  // pace with a little room for mistakes.
  const SCORE_ATTACK_TIME_LIMIT = 90;
  let scoreAttackTimer = SCORE_ATTACK_TIME_LIMIT;
  let scoreAttackBadgeSec = -1;
  let survivalMode = false;
  let survivalWave = 1;
  let survivalWaveState = "idle"; // idle | active | transition
  function resetModeFlags() {
    storyRunSeed = null;
    timeAttackMode = false;
    practiceMode = false;
    hardcoreMode = false;
    scoreAttackMode = false;
    if (survivalMode) {
      survivalMode = false;
      const el = document.getElementById("survivalWaveIndicator");
      if (el) el.classList.add("hidden");
    }
  }
  function updateSpecialModeBadge() {
    const el = document.getElementById("specialModeBadge");
    if (!el) return;
    el.classList.remove("hardcore", "practice", "scoreattack");
    if (hardcoreMode) { el.textContent = __t("badge.hardcore"); el.classList.add("hardcore"); el.classList.remove("hidden"); }
    else if (practiceMode) { el.textContent = __t("badge.practice"); el.classList.add("practice"); el.classList.remove("hidden"); }
    else if (scoreAttackMode) { el.textContent = __t("badge.scoreAttack", { s: Math.max(0, Math.ceil(scoreAttackTimer)) }); el.classList.add("scoreattack"); el.classList.remove("hidden"); }
    else { el.classList.add("hidden"); }
  }
  let levelNoDamage = true;
  // PHASE 12 — Perfect Run tracks a stricter "no invalid state" condition
  // than the S-medal: the medal only cares about time+gems+noDamage, but a
  // Perfect Run is also voided by falling back on a checkpoint respawn
  // (i.e. the player never had to be bailed out mid-level).
  let usedCheckpointThisLevel = false;
  let runTotalGemsPossible = 0;
  let runScore = 0;
  let visitedLevels = new Set(); // avoid double-counting gems when a level is retried
  let levelGen = 0; // bumped every loadLevel(); guards stale setTimeout callbacks (e.g. boss burst attacks)
  let comboCount = 0;
  let comboTimer = 0;
  let runUpgradePointsEarned = 0;
  let lastBlastAt = -999; // performance.now() timestamp of the last Air Blast, used for the Perfect Dodge window
  let lastDiscreteBlastAt = -999; // like lastBlastAt but only counts real taps, not held-continuous pulses - drives Blast Chain
  let blastChainCount = 0;
  let fallTime = 0; // seconds spent continuously airborne+falling; drives Recovery Blast
  const PERFECT_DODGE_WINDOW = 260; // ms after an Air Blast during which incoming damage is fully negated

  const player = {
    x: 0, y: 0, vx: 0, vy: 0, w: PLAYER_W, h: PLAYER_H,
    facing: 1, health: PLAYER_MAX_HEALTH, maxHealth: PLAYER_MAX_HEALTH,
    energy: ENERGY_MAX, maxEnergy: ENERGY_MAX,
    onGround: false, blastCooldown: 0, pulseCooldown: 0, dashCooldown: 0, airPushCooldown: 0, dashTime: 0, dashDirX: 0, dashDirY: 0, dashHit: null,
    invuln: 0, blastFx: 0,
    shieldTime: 0, rapidTime: 0, overchargeTime: 0, magnetTime: 0, slowTime: 0, legendTime: 0, speedTime: 0, infEnergyTime: 0,
    blastTargetVX: 0, blastTargetVY: 0, blastEase: 0,
    blastHoldTimer: 0, blastChargeTime: 0,
    wallSide: 0, wallTime: 0,
    activeCheckpoint: null, // PHASE 8: last checkpoint object actually reached this level, or null
    down: false // PHASE 3 (co-op): true while downed, waiting for a teammate to revive
  };

  // --- Mirror-enemy support: a rolling buffer of the player's recent
  // horizontal state, so a Mirror enemy can replay it MIRROR_DELAY seconds
  // later. mirrorClock is just a simple accumulating timer, independent of
  // performance.now(), so pausing doesn't skew the delay.
  let mirrorClock = 0;
  let playerHistory = [];
  let blastPulseEvents = [];
  function recordPlayerHistory(dt) {
    mirrorClock += dt;
    playerHistory.push({ t: mirrorClock, x: player.x, vx: player.vx });
    while (playerHistory.length > 1 && mirrorClock - playerHistory[0].t > MIRROR_HISTORY_MAX_AGE) playerHistory.shift();
    while (blastPulseEvents.length && mirrorClock - blastPulseEvents[0] > MIRROR_HISTORY_MAX_AGE) blastPulseEvents.shift();
  }
  function getPlayerHistoryAt(t) {
    if (!playerHistory.length) return null;
    let best = playerHistory[0];
    for (const s of playerHistory) { if (s.t <= t) best = s; else break; }
    return best;
  }

  function resetPlayer() {
    player.x = level.startX;
    player.y = level.startY;
    player.vx = 0;
    player.vy = 0;
    player.facing = 1;
    player.onGround = false;
    player.blastCooldown = 0;
    player.blastStolen = false;
    player.pulseCooldown = 0;
    player.dashTime = 0; player.dashHit = null; player.dashCooldown = 0; player.airPushCooldown = 0;
    player.blastEase = 0;
    player.blastHoldTimer = 0;
    player.blastChargeTime = 0;
    player.wallSide = 0;
    player.wallTime = 0;
    player.invuln = 1.0;
    player.maxHealth = effMaxHealth();
    player.health = player.maxHealth;
    player.maxEnergy = effMaxEnergy();
    player.energy = player.maxEnergy;
    player.shieldTime = 0;
    player.rapidTime = 0;
    player.overchargeTime = 0;
    player.magnetTime = 0;
    player.slowTime = 0;
    player.legendTime = 0; player.speedTime = 0; player.infEnergyTime = 0;
    player.activeCheckpoint = null;
    player.down = false;
    comboCount = 0;
    comboTimer = 0;
    updateComboUI();
  }

  // ---------------------------------------------------------
  // MULTIPLAYER: shared player-sync / emote / ping infrastructure.
  // Each side stays fully authoritative over its OWN player (position,
  // health, energy) and simply broadcasts a snapshot ~20x/sec on the
  // fast "state" channel. player2 never runs local physics — it only
  // renders wherever the last snapshot (smoothed toward with a light
  // interpolation) says it is. One-shot events (emotes, hits, mode/
  // round control) travel on the reliable "ctrl" channel instead.
  // ---------------------------------------------------------
  const player2 = {
    x: 0, y: 0, vx: 0, vy: 0, w: PLAYER_W, h: PLAYER_H,
    facing: -1, health: PLAYER_MAX_HEALTH, maxHealth: PLAYER_MAX_HEALTH,
    energy: ENERGY_MAX, maxEnergy: ENERGY_MAX,
    blastFx: 0, invuln: 0,
    connected: false, // true once at least one snapshot has arrived
    tx: 0, ty: 0,       // interpolation target (latest received position)
    down: false // PHASE 3 (co-op): mirrored from peer's snapshot
  };
  // co-op revive bookkeeping (PHASE 3) — how long I've been standing next
  // to a downed teammate; separate from mp.coopReviveProgress, which is
  // the OTHER direction (my own downed bar, filled in by the reviver).
  let coopReviveTimer = 0;
  let coopReviveProgressSendAccum = 0;
  const COOP_REVIVE_RADIUS = 90;
  const COOP_REVIVE_TIME = 3.0;
  const EMOTES = [
    { id: "wave", icon: "👋" },
    { id: "like", icon: "👍" },
    { id: "laugh", icon: "😂" },
    { id: "help", icon: "🆘" },
    { id: "here", icon: "📍" },
    { id: "gg", icon: "🎉" }
  ];
  let localEmoteIcon = null, localEmoteUntil = 0;
  let peerEmoteIcon = null, peerEmoteUntil = 0;
  let mpSyncAccum = 0;
  const MP_SYNC_INTERVAL = 0.05; // ~20Hz outgoing state broadcast

  function resetPlayer2() {
    player2.x = level ? level.startX : 0;
    player2.y = level ? level.startY : 0;
    player2.tx = player2.x; player2.ty = player2.y;
    player2.vx = 0; player2.vy = 0; player2.facing = -1;
    player2.maxHealth = PLAYER_MAX_HEALTH; player2.health = player2.maxHealth;
    player2.maxEnergy = ENERGY_MAX; player2.energy = player2.maxEnergy;
    player2.blastFx = 0; player2.invuln = 0;
    player2.connected = false;
    player2.down = false;
  }

  // ---- online shot visibility ------------------------------------------
  // Hits were always resolved on the shooter's side, but nobody else could
  // SEE the bullets, so it was impossible to tell who was shooting. Each
  // state snapshot now carries "am I holding fire + which way am I aiming";
  // every other client turns that into visual-only tracers from the shooter
  // (20/s — the real gun fires 60/s). They never hit anything locally, so
  // there is no double damage and no new authority.
  const REMOTE_SHOT_INTERVAL = 0.05, REMOTE_SHOT_MAX = 160, REMOTE_SHOT_STALE_MS = 350;
  function fireFields() {
    if (!mp.active || state !== STATE.PLAYING || !input.pulseHeld || player.down || mp.ffaAlive === false) return { fire: 0 };
    return { fire: 1, fa: Math.round(getWeaponAim().aimAng * 100) };
  }
  function applyRemoteFire(r, s) {
    if (s.fire) { r.fire = true; r.fa = (s.fa || 0) / 100; r.fireAt = performance.now(); }
    else r.fire = false;
  }
  function remoteShotColor(r) {
    if (mp.mode === "team") return r.team === "A" ? "#2fe0ff" : "#ff8a3d";
    if (mp.mode === "coop" || mp.mode === "bossrush") return "#8affc1";
    return "#ff6f9c";
  }
  function emitRemoteShots(r, dt) {
    if (!r.fire || performance.now() - (r.fireAt || 0) > REMOTE_SHOT_STALE_MS) return;
    if (r.connected === false || r.alive === false || r.down) return;
    r.shotTimer = (r.shotTimer || 0) - dt;
    if (r.shotTimer > 0) return;
    r.shotTimer = REMOTE_SHOT_INTERVAL;
    const sx = r.x - camera.x;
    if (sx < -VW || sx > VW * 2) return; // shooter is far off-screen: nothing to show
    let n = 0;
    for (const p of projectiles) if (p.remote) n++;
    if (n >= REMOTE_SHOT_MAX) return;
    const a = r.fa || 0, adx = Math.cos(a), ady = Math.sin(a);
    const mx = r.x + PLAYER_W / 2 + adx * (PLAYER_W / 2 + 4), my = r.y + PLAYER_H / 2 + ady * (PLAYER_H / 2 + 4);
    const ang = a + rand(-0.05, 0.05), col = remoteShotColor(r);
    projectiles.push({
      x: mx, y: my, vx: Math.cos(ang) * PULSE_SPEED, vy: Math.sin(ang) * PULSE_SPEED,
      life: PULSE_RANGE / PULSE_SPEED, friendly: true, remote: true, r: 5, color: col, dmg: 0
    });
    spawnParticles(mx, my, col, 3, 70, 0.1); // muzzle flash on the shooter
  }
  function updateRemoteFire(dt) {
    if (!mp.active) return;
    if (player2 && player2.connected) emitRemoteShots(player2, dt);
    for (const id in remotePlayers) emitRemoteShots(remotePlayers[id], dt);
  }

  function mpBroadcastState() {
    if (!mp.active || !MP.isConnected()) return;
    const ff = fireFields();
    MP.sendState({
      x: player.x, y: player.y, vx: player.vx, vy: player.vy,
      facing: player.facing, health: player.health, maxHealth: player.maxHealth,
      energy: player.energy, blastFx: player.blastFx, invuln: player.invuln,
      down: player.down, fire: ff.fire, fa: ff.fa
    });
  }

  function mpApplyIncomingState(msg) {
    const firstSnapshot = !player2.connected;
    player2.connected = true;
    applyRemoteFire(player2, msg);
    player2.tx = msg.x; player2.ty = msg.y;
    player2.vx = msg.vx; player2.vy = msg.vy;
    player2.facing = msg.facing;
    player2.health = msg.health; player2.maxHealth = msg.maxHealth;
    player2.energy = msg.energy; player2.blastFx = msg.blastFx; player2.invuln = msg.invuln;
    player2.down = !!msg.down;
    if (firstSnapshot) { player2.x = msg.x; player2.y = msg.y; } // snap on first contact, no slide-in from (0,0)
  }

  // PHASE 3 (co-op) — the host's authoritative enemy-wave state, sent on the
  // same fast "state" channel as the player snapshot above but tagged so the
  // receiver can tell them apart. Guests never run their own enemy AI in
  // co-op (see the updateEnemies() call site) — this is the only source of
  // truth for where enemies are, corrected ~20x/sec exactly like player2.
  function coopEnemySnapshot(e) {
    return {
      type: e.type, x: Math.round(e.x), y: Math.round(e.y), w: e.w, h: e.h,
      health: Math.round(e.health), maxHealth: e.maxHealth, alive: e.alive,
      dir: e.dir || 1, hitFlash: e.hitFlash || 0, baseY: e.baseY, t: e.t
    };
  }

  function mpBroadcastCoopWorld() {
    if (!(mp.active && mp.mode === "coop" && MP.isHost() && level && level.enemies)) return;
    MP.sendState({ t: "cw", enemies: level.enemies.map(coopEnemySnapshot), remaining: mp.coopEnemiesRemaining });
  }

  function updateMpSync(dt) {
    if (!mp.active) return;
    // interpolate player2's render position toward the latest snapshot
    player2.x += (player2.tx - player2.x) * clamp(dt * 14, 0, 1);
    player2.y += (player2.ty - player2.y) * clamp(dt * 14, 0, 1);
    mpSyncAccum += dt;
    if (mpSyncAccum >= MP_SYNC_INTERVAL) { mpSyncAccum = 0; mpBroadcastState(); mpBroadcastCoopWorld(); }
  }

  function mpSendEmote(id) {
    const e = EMOTES.find(x => x.id === id);
    if (!e || !MP.isConnected()) return;
    localEmoteIcon = e.icon;
    localEmoteUntil = performance.now() + 2200;
    MP.sendCtrl({ t: "emote", id });
    vibrate(15);
  }

  function updateMpPingUI() {
    const wrap = document.getElementById("mpPingIndicator");
    if (!wrap) return;
    if (!mp.active && !MP.isConnected()) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    const q = MP.connectionQuality();
    const dot = document.getElementById("mpPingDot");
    const text = document.getElementById("mpPingText");
    const ping = MP.getPing();
    dot.className = "mpPingDot " + (q || "none");
    text.textContent = ping === null ? "..." : Math.round(ping) + " ms";
  }

  // ---------------------------------------------------------
  // CONNECTED WORLD — story levels 1..30 play as ONE continuous world instead of 30 separate stages.
  // The player always lives inside a single "active segment" (so every system — physics, AI, bosses, checkpoints,
  // gems, saves — keeps working untouched). The neighbouring segments are only DRAWN beside it (frozen) and, when the
  // player crosses the boundary, the segment objects are swapped while the player and camera are shifted by the
  // segment length, so nothing visibly jumps: no loading, no fade, no results screen, and you can walk back too.
  // Hard cuts remain only for the special arenas (THE HELL on level 13, the level-26 gauntlet — both are entered by
  // falling/dying there) and for the special modes (practice, time attack, survival, hardcore, multiplayer).
  // ---------------------------------------------------------
  const WORLD_SEGMENT_HEAL = 0.5;  // fraction of max health restored when entering a NEW segment (energy is refilled)
  const WORLD_BUILD_AT = 0.35;     // start building the next segment once the player is this far (0..1) through the current one
  let worldCache = new Map();      // levelNum -> segment object kept for this run (identical layout when you walk back)
  let worldNext = null, worldPrev = null; // { num, level } neighbours drawn beside the active segment
  function worldReset() { worldCache = new Map(); worldNext = null; worldPrev = null; }
  function worldBaseOK() {
    return !!level && !mp.active && !timeAttackMode && !practiceMode && !scoreAttackMode && !survivalMode && !hardcoreMode
      && !level.isStoryPrologue && !level.isTutorial && !level.isSing && !level.isHell && !level.isLevel26Gauntlet
      && currentLevelNum >= 1 && currentLevelNum <= TOTAL_LEVELS;
  }
  function canGoNext() { return worldBaseOK() && currentLevelNum < TOTAL_LEVELS; }
  function worldHasNext() { return canGoNext() && !!worldNext && worldNext.num === currentLevelNum + 1; }
  function worldHasPrev() { return worldBaseOK() && !!worldPrev && worldPrev.num === currentLevelNum - 1; }
  // Build the next segment ahead of time (once, while the player is still far from the boundary).
  function worldTick() {
    if (!canGoNext() || worldNext || state !== STATE.PLAYING) return;
    if (player.x < level.length * WORLD_BUILD_AT) return;
    const n = currentLevelNum + 1;
    worldNext = { num: n, level: worldCache.get(n) || buildValidatedLevel(n) };
  }
  function worldCheckSwap() {
    if (!level || mp.active || state !== STATE.PLAYING) return;
    const cx = player.x + player.w / 2;
    if (cx >= level.length && level.worldCleared && worldHasNext()) worldSwap(1);
    else if (cx < 0 && worldHasPrev()) worldSwap(-1);
  }
  function worldSwap(dir) { // dir +1: into the next segment, -1: back into the previous one
    const target = dir > 0 ? worldNext : worldPrev;
    if (!target) return false;
    const from = level, fromNum = currentLevelNum;
    const dx = dir > 0 ? -from.length : target.level.length; // added to every x so that nothing moves on screen
    worldCache.set(fromNum, from);
    levelGen++; // cancels any pending timeouts that belonged to the old segment
    currentLevelNum = target.num;
    level = target.level;
    const link = (m) => (m >= 1 && m <= TOTAL_LEVELS && worldCache.has(m)) ? { num: m, level: worldCache.get(m) } : null;
    worldPrev = link(currentLevelNum - 1);
    worldNext = link(currentLevelNum + 1);
    player.x += dx; camera.x += dx;
    for (const p of particles) p.x += dx;
    for (const h of playerHistory) h.x += dx;
    projectiles = []; shockwaves = []; slashFx = []; airPushFx = []; laserBeams = [];
    const fresh = !visitedLevels.has(currentLevelNum);
    if (fresh) {
      visitedLevels.add(currentLevelNum);
      runTotalGemsPossible += level.totalGems;
      player.health = Math.min(player.maxHealth, player.health + player.maxHealth * WORLD_SEGMENT_HEAL);
      player.energy = player.maxEnergy;
      levelStartTime = performance.now();
      levelNoDamage = true;
      usedCheckpointThisLevel = false;
    }
    player.activeCheckpoint = null;
    zoneTime = 0; zoneTickTimer = 0;
    player.invuln = Math.max(player.invuln, 0.5);
    const bossWrap = document.getElementById("bossBarWrap");
    if (bossWrap) {
      if (level.boss) {
        if (level.boss.dormant) bossWrap.classList.add("hidden"); else bossWrap.classList.remove("hidden");
        const bn = document.getElementById("bossName"); if (bn) { bn.classList.remove("enraged"); bn.textContent = __t("boss.name"); }
        const bp = document.getElementById("bossPhaseText"); if (bp) bp.textContent = "";
      } else bossWrap.classList.add("hidden");
    }
    mbossBarKind = null;
    updateHealthUI(); updateEnergyUI(); updateGemUI(); updateLevelIndicator();
    return true;
  }
  // Draw a neighbouring segment (frozen) on its side of the boundary: dir +1 = to the right, -1 = to the left.
  function drawWorldNeighbour(nb, dir) {
    if (!nb || !level || overviewMode) return;
    const active = level;
    const edge = dir > 0 ? active.length - camera.x : -camera.x; // where the neighbour starts, in screen space
    if (dir > 0 ? edge > VW + 20 : edge < -20) return;            // boundary not on screen yet
    const camX = camera.x;
    ctx.save();
    ctx.beginPath();
    if (dir > 0) ctx.rect(Math.max(0, edge), -4000, VW, 9000); else ctx.rect(0, -4000, Math.min(VW, edge), 9000);
    ctx.clip();
    level = nb.level;
    camera.x = dir > 0 ? camX - active.length : camX + nb.level.length;
    drawBackground();
    ctx.save();
    ctx.translate(0, -camera.y);
    for (const p of level.platforms) drawPlatform(p);
    for (const t of level.traps) drawTrap(t);
    for (const g of level.gems) drawGem(g);
    drawGatesAndKeys();
    if (level.powerups) for (const p of level.powerups) drawPowerup(p);
    drawAmmoCrates();
    drawCheckpoints();
    drawGoal();
    for (const e of level.enemies) drawEnemy(e);
    drawBoss();
    ctx.restore();
    camera.x = camX;
    level = active;
    ctx.restore();
  }
  function drawWorldNeighbours() {
    if (!worldBaseOK()) return;
    if (canGoNext() && worldNext && worldNext.num === currentLevelNum + 1) drawWorldNeighbour(worldNext, 1);
    if (worldHasPrev()) drawWorldNeighbour(worldPrev, -1);
  }

  // Puts a freshly built Area 1 back at the checkpoint the player reached. Scenes 1-3 (short cinematic) simply replay.
  function applyStoryResume(stage, savedX) {
    const st = level && level.story;
    if (!st || level.prologueArea !== 1) return;
    if (stage === "a1_start" || storyStageRank(stage) < storyStageRank("a1_ruined")) return;
    st.cityRuined = true; st.clampMaxX = level.length; st.blackoutAlpha = 0; st.blurAmount = 0;
    let hintKey = "story.s5.explore";
    if (stage === "a1_ruined") { st.scene = 5; player.x = clamp(savedX || 60, 60, 950); }
    else if (stage === "a1_facility") { st.scene = 6; player.x = 2660; hintKey = "story.s6.fence"; }
    else { // a1_discovered: Air Push already found; the monster is gone, only the exit remains
      st.scene = 8; st.monsterSpawned = true; st.encounterStarted = true; st.monsterCueShown = true;
      st.discoveryStatus = "completed"; st.airPushTriggered = true; st.waitingForFirstAirPush = false;
      player.x = 2995; hintKey = "story.s8.howto";
    }
    player.y = GROUND_Y - PLAYER_H;
    camera.x = clamp(player.x - visibleW() / 2, 0, Math.max(0, level.length - visibleW()));
    if (st.m) { // the errands done before the disaster decide who is around (they are read from the active profile)
      placeStoryEchoes();
      if (stage === "a1_ruined") st.m.wakeEchoT = 3.2;      // same echoes as right after waking up
      else {                                                // later checkpoint: the echoes already happened
        st.m.echoSobhy = true; st.m.echoCat = true;
        if (st.m.cat === 1) { st.cat.mode = "follow"; st.cat.x = player.x - 60; } else st.cat.mode = "gone";
      }
    }
    setTimeout(() => { if (level && level.story === st) showTutorialHint(__t(hintKey)); }, 700);
  }
  function loadLevel(num) {
    levelGen++;
    exitScene = null;
    currentLevelNum = num;
    level = buildValidatedLevel(num);
    worldReset(); worldCache.set(num, level);
    const vign = document.getElementById("hellVignette");
    if (vign) vign.classList.remove("active"); // always clear Hell's red vignette on a normal level load
    if (!visitedLevels.has(num)) {
      visitedLevels.add(num);
      runTotalGemsPossible += level.totalGems;
    }
    projectiles = [];
    shockwaves = [];
    particles = [];
    camera.x = 0; camera.y = 0; overviewMode = false;
    resetPlayer();
    player.health = player.maxHealth;
    player.energy = player.maxEnergy;
    if (num === 0 && pendingStoryResume) applyStoryResume(pendingStoryResume, saveData.storyProgress.x);
    pendingStoryResume = null;
    levelStartTime = performance.now();
    timeAttackElapsed = 0;
    scoreAttackTimer = SCORE_ATTACK_TIME_LIMIT;
    levelNoDamage = true;
    usedCheckpointThisLevel = false;
    updateHealthUI();
    updateEnergyUI();
    updateGemUI();
    updateScoreUI();
    updateLevelIndicator();
    const bossWrap = document.getElementById("bossBarWrap");
    const bossNameEl = document.getElementById("bossName");
    const bossPhaseEl = document.getElementById("bossPhaseText");
    if (level.boss) {
      if (level.boss.dormant) bossWrap.classList.add("hidden"); else bossWrap.classList.remove("hidden");
      bossNameEl.classList.remove("enraged");
      bossNameEl.textContent = __t("boss.name");
      if (bossPhaseEl) bossPhaseEl.textContent = "";
    } else bossWrap.classList.add("hidden");
    mbossBarKind = null;
    const taTimerEl = document.getElementById("timeAttackTimer");
    if (taTimerEl) {
      taTimerEl.classList.toggle("hidden", !timeAttackMode);
      if (timeAttackMode) taTimerEl.textContent = "⏱️ 0.0";
    }
    playLevelTransition();
  }

  // Brief fade-to-black/fade-in whenever a new level loads, so moving
  // between stages reads as a deliberate transition rather than a snap-cut.
  function playLevelTransition() {
    const overlay = document.getElementById("transitionOverlay");
    if (!overlay) return;
    overlay.classList.add("active");
    requestAnimationFrame(() => {
      setTimeout(() => overlay.classList.remove("active"), 60);
    });
  }

  // TUTORIAL hint banner — a short instruction line shown once per
  // threshold as the player reaches that part of the tutorial stage.
  let tutorialHintTimer = null;
  function showTutorialHint(text) {
    const el = document.getElementById("tutorialHint");
    if (!el) return;
    el.textContent = text;
    el.classList.add("visible");
    if (tutorialHintTimer) clearTimeout(tutorialHintTimer);
    tutorialHintTimer = setTimeout(() => el.classList.remove("visible"), 3200);
  }
  function updateTutorialHints() {
    if (!level.hints) return;
    for (const h of level.hints) {
      if (!h.shown && player.x >= h.x) {
        h.shown = true;
        showTutorialHint(h.text);
      }
    }
  }

  // Small rising score/label popup at a world position (e.g. "+25", "سري!").
  function spawnFloatText(worldX, worldY, text, color) {
    const layer = document.getElementById("floatingTextLayer");
    if (!layer) return;
    const el = document.createElement("div");
    el.className = "floatText";
    el.textContent = text;
    el.style.color = color || "#fff3d0";
    el.style.left = (worldX - camera.x) * scaleFactor + offsetX + "px";
    el.style.top = (worldY - camera.y) * scaleFactor + offsetY + "px";
    layer.appendChild(el);
    setTimeout(() => el.remove(), 950);
  }

  // ---------------------------------------------------------
  // UI HELPERS
  // ---------------------------------------------------------
  function showScreen(id) {
    if (id && bagOpen) closeBag();
    if (id && worldMapOpen) closeWorldMap();
    document.querySelectorAll(".screen").forEach(s => s.classList.add("hidden"));
    if (id) document.getElementById(id).classList.remove("hidden");
    if (id === "menuScreen") refreshMenuScreen();
    if (id === "modeSelectScreen") refreshMenuScreen();
    if (id === "seedScreen") refreshSeedScreen();
    if (id === "levelSelectScreen") refreshLevelSelectScreen();
    if (id === "settingsScreen") refreshSettingsScreen();
    if (id === "shopScreen") refreshShopScreen();
  }
  const STORY_LOCKED_MODE_IDS = ["singModeBtn", "levelSelectBtn", "survivalBtn", "practiceModeBtn", "hardcoreModeBtn", "scoreAttackBtn", "multiplayerBtn", "mpRoomsBtn"];
  function refreshSeedScreen() {
    const el = document.getElementById("storySeedLast");
    if (el) el.textContent = saveData.storySeed ? __t("seed.last", { s: saveData.storySeed }) : "";
  }
  // Capture-phase guard on the mode grid: a tap on a locked mode never reaches that button's own handler
  // (including the rooms button whose handler lives in mp-lobby.js).
  (function installModeLockGuard() {
    const grid = document.querySelector("#modeSelectScreen .modeGrid");
    if (!grid) return;
    grid.addEventListener("click", (e) => {
      const btn = e.target.closest ? e.target.closest(".modeGridBtn") : null;
      if (!btn || !STORY_LOCKED_MODE_IDS.includes(btn.id) || saveData.storyCompleted) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      btn.classList.remove("modeShake");
      void btn.offsetWidth;
      btn.classList.add("modeShake");
    }, true);
  })();
  function refreshMenuScreen() {
    const btn = document.getElementById("continueBtn");
    const contLbl = btn.querySelector(".modeLabel");
    if (contLbl) contLbl.textContent = __t("mode.continue", { n: saveData.unlockedLevel });
    const introInProgress = !saveData.storyIntroCompleted && storyStageRank(saveData.storyProgress.stage) > 0;
    if (contLbl && introInProgress) contLbl.textContent = __t("mode.continueIntro");
    if (saveData.unlockedLevel > 1 || introInProgress) {
      btn.classList.add("visible");
    } else {
      btn.classList.remove("visible");
    }
    const taBtn = document.getElementById("timeAttackBtn");
    if (taBtn) taBtn.classList.toggle("hidden", !saveData.timeAttackUnlocked || !saveData.storyCompleted);
    // Every mode except the story (and resuming it with "continue") stays locked until the story is finished.
    for (const id of STORY_LOCKED_MODE_IDS) {
      const b = document.getElementById(id);
      if (b) b.classList.toggle("modeLocked", !saveData.storyCompleted);
    }
    const lockHint = document.getElementById("modeLockHint");
    if (lockHint) lockHint.classList.toggle("hidden", !!saveData.storyCompleted);
    const hcBtn = document.getElementById("hardcoreModeBtn");
    if (hcBtn) {
      const label = hcBtn.querySelector(".modeLabel");
      if (label) label.textContent = saveData.hardcoreBestLevel > 0
        ? __t("mode.hardcoreBest", { n: saveData.hardcoreBestLevel })
        : __t("mode.hardcore");
    }
    const svBtn = document.getElementById("survivalBtn");
    if (svBtn) {
      const label = svBtn.querySelector(".modeLabel");
      if (label) label.textContent = saveData.survivalBestWave > 0
        ? __t("mode.survivalBest", { n: saveData.survivalBestWave })
        : __t("mode.survival");
    }
  }
  function refreshLevelSelectScreen() {
    const grid = document.getElementById("levelGrid");
    grid.innerHTML = "";
    // Tutorial stage — sits before level 1, replayable any time once
    // the player has completed it once via "لعب فردي" the first time.
    const tutLocked = !saveData.tutorialDone;
    const tutCell = document.createElement("button");
    tutCell.className = "levelCell tutorial" + (tutLocked ? " locked" : "");
    tutCell.innerHTML = `<span>${tutLocked ? "🔒" : "🎓"}</span>`;
    if (!tutLocked) {
      tutCell.addEventListener("click", () => {
        prologueArea = 1; pendingStoryResume = null;
        loadLevel(0);
        state = STATE.PLAYING;
        showScreen(null);
      });
    }
    grid.appendChild(tutCell);
    for (let i = 1; i <= TOTAL_LEVELS; i++) {
      const cell = document.createElement("button");
      const locked = !timeAttackMode && !practiceMode && i > saveData.unlockedLevel;
      cell.className = "levelCell" + (locked ? " locked" : "") + (i === BOSS_LEVEL ? " boss" : "");
      const numLabel = locked ? "🔒" : (i === BOSS_LEVEL ? "👹" : i);
      const medal = saveData.medals[i];
      let badge = (!locked && medal) ? `<span class="medalBadge">${MEDAL_ICON[medal]}</span>` : "";
      if (timeAttackMode && saveData.timeAttackBest[i] !== undefined) {
        badge = `<span class="medalBadge">⏱️${saveData.timeAttackBest[i].toFixed(1)}</span>`;
      } else if (scoreAttackMode && saveData.scoreAttackBest[i] !== undefined) {
        badge = `<span class="medalBadge">🎯${saveData.scoreAttackBest[i]}</span>`;
      }
      cell.innerHTML = `<span>${numLabel}</span>` + badge;
      if (!locked) {
        cell.addEventListener("click", () => {
          if (scoreAttackMode) { runScore = 0; updateScoreUI(); }
          loadLevel(i);
          state = STATE.PLAYING;
          showScreen(null);
          updateSpecialModeBadge();
        });
      }
      grid.appendChild(cell);
    }
  }

  function updateLevelIndicator() {
    const el = document.getElementById("levelIndicator");
    if (!el) return;
    if (!level) { el.textContent = __t("hud.level", { n: 1, t: TOTAL_LEVELS, name: __t("theme.1") }); return; }
    if (currentLevelNum === 0) {
      el.textContent = (level.prologueArea === 2) ? __t("hud.prologue2") : __t("hud.prologue1");
      return;
    }
    el.textContent = __t(worldBaseOK() ? "hud.world" : "hud.level", { n: currentLevelNum, t: TOTAL_LEVELS, name: level.theme.name });
  }
  function renderLanguagePicker() {
    const box = document.getElementById("langPicker");
    if (!box || !window.ABH_I18N) return;
    box.innerHTML = "";
    const cur = ABH_I18N.getLang();
    ABH_I18N.langs.forEach((l) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "langBtn" + (l.code === cur ? " active" : "");
      b.textContent = l.name;
      b.setAttribute("lang", l.code);
      b.addEventListener("click", () => {
        if (l.code === ABH_I18N.getLang()) return;
        ABH_I18N.setLang(l.code);
      });
      box.appendChild(b);
    });
  }
  try { updateLevelIndicator(); } catch (e) {}
  // Re-render every piece of dynamic text after the language changes
  // (static HTML is handled by ABH_I18N.applyStatic).
  window.addEventListener("abh-langchange", () => {
    mbossBarKind = null;
    try { refreshMenuScreen(); } catch (e) {}
    try { refreshSettingsScreen(); } catch (e) {}
    try { if (!document.getElementById("upgradesScreen").classList.contains("hidden")) refreshUpgradesScreen(); } catch (e) {}
    try { if (!document.getElementById("levelSelectScreen").classList.contains("hidden")) refreshLevelSelectScreen(); } catch (e) {}
    try { updateLevelIndicator(); } catch (e) {}
    try { updateSpecialModeBadge(); } catch (e) {}
    try { updateScoreUI(); } catch (e) {}
    try {
      const bossNameEl = document.getElementById("bossName");
      if (bossNameEl && !bossNameEl.classList.contains("enraged") && level && level.boss) bossNameEl.textContent = __t("boss.name");
    } catch (e) {}
    try {
      const ps = document.getElementById("pauseScoreText");
      if (ps && !document.getElementById("pauseScreen").classList.contains("hidden")) ps.textContent = __t("pause.score", { n: runScore });
    } catch (e) {}
  });
  function refreshSettingsScreen() {
    renderLanguagePicker();
    document.getElementById("soundToggleBtn").classList.toggle("on", saveData.soundEnabled);
    document.getElementById("vibrationToggleBtn").classList.toggle("on", saveData.vibrationEnabled);
    // Show the REAL state (what the page is doing right now), not the
    // stored value, so the toggle can never say "on" while the buttons
    // are hidden by auto-detection.
    document.getElementById("touchControlsToggleBtn").classList.toggle("on", document.documentElement.classList.contains("has-touch"));
    // Gold-skin settings row removed from the UI by request — the
    // underlying achievement flag (saveData.goldSkinUnlocked) still gets
    // set when the player golds every level, it just no longer has a
    // settings toggle to activate it.
    const skinRow = document.getElementById("skinSettingsRow");
    if (skinRow) skinRow.innerHTML = "";

    // Air Blast trail color swatches — purely cosmetic, unlocked by medal milestones.
    const trailRow = document.getElementById("trailSkinSettingsRow");
    if (trailRow) {
      trailRow.innerHTML = `<span>${__t("set.trail")}</span>`;
      const swatchWrap = document.createElement("div");
      swatchWrap.style.cssText = "display:flex;gap:8px;";
      for (const key in TRAIL_SKINS) {
        const skin = TRAIL_SKINS[key];
        const unlocked = skin.unlocked();
        const sw = document.createElement("button");
        sw.className = "toggleBtn";
        sw.title = skin.label;
        sw.style.cssText = `width:32px;height:32px;border-radius:50%;background:${unlocked ? skin.color : "#333"};opacity:${unlocked ? 1 : 0.35};border:2px solid ${saveData.trailColor === key ? "#fff" : "transparent"};`;
        if (unlocked) {
          sw.addEventListener("click", () => {
            saveData.trailColor = key;
            writeSave();
            refreshSettingsScreen();
          });
        }
        swatchWrap.appendChild(sw);
      }
      trailRow.appendChild(swatchWrap);
    }
  }
  function updateHealthUI() {
    const pct = clamp(player.health / player.maxHealth, 0, 1) * 100;
    document.getElementById("healthFill").style.width = pct + "%";
    document.getElementById("healthText").textContent = `${Math.max(0, Math.round(player.health))}/${player.maxHealth}`;
  }
  function updateBatteryUI() {
    const wrap = document.getElementById("batteryWrap");
    if (!wrap) return;
    const show = !!level && !mp.active && currentLevelNum >= 1 && weaponUnlocked("laser");
    wrap.classList.toggle("hidden", !show);
    if (!show) return;
    const inf = infBattery();
    const pct = inf ? 100 : (saveData.laserBatteryFound ? clamp(saveData.laserBattery, 0, 100) : 0);
    document.getElementById("batteryFill").style.width = pct + "%";
    document.getElementById("batteryText").textContent = inf ? "🔋 ∞" : `🔋 ${Math.round(pct)}%`;
  }
  function updateEnergyUI() {
    updateBatteryUI();
    const pct = clamp(player.energy / player.maxEnergy, 0, 1) * 100;
    document.getElementById("energyFill").style.width = pct + "%";
    document.getElementById("energyText").textContent = `${WEAPONS[activeWeapon()].icon} ${Math.max(0, Math.round(player.energy))}`;
  }
  function updateGemUI() {
    const collected = level ? level.gems.filter(g => g.collected).length : 0;
    document.getElementById("gemIndicator").textContent = `💎 ${collected}/${level ? level.totalGems : 0}`;
  }
  function updateScoreUI() {
    const el = document.getElementById("scoreIndicator");
    if (el) el.textContent = `🏆 ${runScore}`;
  }
  let lastPulseLabel = "";
  function isStoryAbilitiesRestricted() {
    return !!(level && level.isStoryPrologue);
  }
  function canUseStoryShoot() {
    if (!level || !level.isStoryPrologue) return true;
    return !!(level.prologueArea === 2 && level.story && level.story.gunPickedUp);
  }
  function canUseStoryFly() {
    if (!level || !level.isStoryPrologue) return true;
    return !!(level.prologueArea === 2 && level.story && (level.story.waitingForFirstFly || level.story.flyUnlocked));
  }
  function updateButtonStates() {
    const ovb = document.getElementById("overviewBtn");
    if (ovb) ovb.classList.toggle("hidden", !!mp.active); // planner view is single-player only
    const wmb = document.getElementById("worldMapBtn");
    if (wmb) wmb.classList.toggle("hidden", !!mp.active);
    const inPrologue = isStoryAbilitiesRestricted();
    const st = (level && level.story) ? level.story : null;
    const waitingAirPushPrompt = !!(inPrologue && st && st.waitingForFirstAirPush && !st.airPushTriggered);
    const waitingFlyPrompt = !!(inPrologue && st && st.waitingForFirstFly && !st.flyUnlocked);
    if (document.body) document.body.classList.toggle("story-force-airpush-btn", waitingAirPushPrompt || waitingFlyPrompt);
    if (weaponBtn) weaponBtn.classList.toggle("hidden", inPrologue || (!mp.active && availableWeapons().length < 2));
    if (dashBtn) {
      dashBtn.classList.toggle("hidden", inPrologue);
      dashBtn.classList.toggle("disabled", player.dashCooldown > 0);
    }
    if (airPushBtn) {
      const showAirPush = waitingAirPushPrompt || airPushAvailable();
      airPushBtn.classList.toggle("hidden", !showAirPush);
      airPushBtn.classList.toggle("storyPromptPulse", waitingAirPushPrompt);
      airPushBtn.classList.toggle("disabled", !waitingAirPushPrompt && !airPushReady());
    }
    if (blastBtn) {
      const showBlast = !inPrologue || canUseStoryFly();
      blastBtn.classList.toggle("hidden", !showBlast);
      blastBtn.classList.toggle("storyPromptPulse", waitingFlyPrompt);
      blastBtn.classList.toggle("ready", player.blastCooldown <= 0 && !player.blastStolen);
      blastBtn.classList.toggle("disabled", !waitingFlyPrompt && !!player.blastStolen);
      blastBtn.style.setProperty("--cooldownPct", "360deg");
    }
    if (pulseBtn) {
      const showPulse = !inPrologue || canUseStoryShoot();
      pulseBtn.classList.toggle("hidden", !showPulse);
      const w = WEAPONS[activeWeapon()];
      const akey = ammoWeaponKey();
      const isLaser = !inPrologue && !mp.active && activeWeapon() === "laser";
      const ammoOut = !!(inPrologue && st && st.gunPickedUp && st.ammoDepleted) || (akey && level.ammo[akey] <= 0) || (isLaser && !infBattery() && (!saveData.laserBatteryFound || saveData.laserBattery <= 0));
      const lbl = w.icon + "<br>" + w.name + (inPrologue && st && st.gunPickedUp ? ` (${st.ammoLeft})` : (akey ? ` (${level.ammo[akey]})` : (isLaser ? (infBattery() ? " (∞)" : ` (${Math.round(saveData.laserBattery)}%)`) : "")));
      if (lbl !== lastPulseLabel) {
        lastPulseLabel = lbl;
        const span = pulseBtn.querySelector(".btnLabel");
        if (span) span.innerHTML = lbl;
        updateEnergyUI();
      }
      pulseBtn.classList.toggle("disabled", !!ammoOut || player.energy < PULSE_ENERGY_COST);
      pulseBtn.classList.toggle("firing", !ammoOut && input.pulseHeld && player.energy >= PULSE_ENERGY_COST);
    }
  }
  // ---- COINS (shop currency) ----------------------------------------
  // Earned only in solo play and never in Practice (no-farming training
  // mode) or any multiplayer match. Saved with a short debounce; level
  // clears / game over also call writeSave() themselves.
  let coinFlushTimer = null;
  function addCoins(n) {
    if (!Number.isFinite(n) || mp.active || practiceMode) return 0;
    n = Math.floor(n);
    if (!(n > 0)) return 0;
    const current = Number.isFinite(saveData.coins) ? clamp(Math.floor(saveData.coins), 0, COIN_CAP) : 0;
    const next = Math.min(COIN_CAP, current + n);
    const added = next - current;
    if (!(added > 0)) return 0;
    saveData.coins = next;
    if (!coinFlushTimer) coinFlushTimer = setTimeout(() => { coinFlushTimer = null; writeSave(); }, 800);
    return added;
  }
  function addScore(amount, worldX, worldY, label, color) {
    runScore += amount;
    updateScoreUI();
    if (worldX !== undefined) spawnFloatText(worldX, worldY, label || `+${amount}`, color);
  }
  function comboMultiplier() {
    return 1 + Math.min(comboCount, COMBO_MAX_TIER) * 0.25;
  }
  function updateComboUI() {
    const el = document.getElementById("comboIndicator");
    if (!el) return;
    if (comboCount >= 2) {
      el.classList.remove("hidden");
      el.textContent = __t("hud.combo", { m: (comboMultiplier()).toFixed(2).replace(/\.?0+$/, "") });
    } else {
      el.classList.add("hidden");
    }
  }
  // Called whenever an enemy or boss dies from player damage; chains the
  // combo multiplier and awards score scaled by it.
  function registerKill(baseScore, worldX, worldY, color) {
    if (level.isSing && singMode.active) singMode.kills++;
    comboCount++;
    comboTimer = COMBO_WINDOW;
    const mult = comboMultiplier();
    const total = Math.round(baseScore * mult);
    addCoins(baseScore >= SCORE_BOSS ? 25 : baseScore >= SCORE_ELITE ? 5 : 1);
    const label = comboCount >= 2 ? `+${total} (x${mult.toFixed(2).replace(/\.?0+$/, "")})` : `+${total}`;
    addScore(total, worldX, worldY, label, color);
    updateComboUI();
  }
  function updateBossUI() {
    if (!level.boss) return;
    const pct = clamp(level.boss.health / level.boss.maxHealth, 0, 1) * 100;
    document.getElementById("bossFill").style.width = pct + "%";
    const phaseEl = document.getElementById("bossPhaseText");
    if (phaseEl && level.boss.lives) phaseEl.textContent = bossLivesText(level.boss);
  }

  // ---------------------------------------------------------
  // GAME FLOW BUTTONS
  // ---------------------------------------------------------
  document.getElementById("startBtn").addEventListener("click", () => {
    ensureAudio();
    showScreen("modeSelectScreen");
  });
  document.getElementById("modeBackBtn").addEventListener("click", () => {
    showScreen("menuScreen");
  });
  // Story button opens the seed screen; the actual start happens in startStoryRun().
  function startStoryRun() {
    const input = document.getElementById("storySeedInput");
    let seedText = input ? input.value.trim().slice(0, 24) : "";
    if (!seedText) {
      // no seed typed -> write a random one into the box (and remember it)
      seedText = String(Math.floor(100000000 + Math.random() * 900000000));
      if (input) input.value = seedText;
    }
    saveData.storySeed = seedText;
    writeSave();
    ensureAudio();
    resetModeFlags();
    armStoryRunSeed();
    // Story routing. Air Push is only ever unlocked by the discovery scene in Area 1, so anyone who does not have it yet
    // (including saves from before the story intro existed) goes through the intro once. Air Push unlocked but the tutorial
    // unfinished -> resume in Area 2. Both done -> straight to Level 1. Their progress (levels, coins...) is never touched.
    // Routing now follows storyIntroCompleted + the saved checkpoint, NOT airPushUnlocked (an ability, not a progress flag).
    const needsIntro = !saveData.storyIntroCompleted;
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    if (needsIntro) { prologueArea = saveData.storyProgress.stage === "a2" ? 2 : 1; pendingStoryResume = saveData.storyProgress.stage; }
    loadLevel(needsIntro ? 0 : 1);
    state = STATE.PLAYING;
    showScreen(null);
    updateSpecialModeBadge();
  }
  document.getElementById("modeStoryBtn").addEventListener("click", () => {
    ensureAudio();
    const input = document.getElementById("storySeedInput");
    if (input) input.value = "";
    showScreen("seedScreen");
  });
  document.getElementById("storySeedStartBtn").addEventListener("click", startStoryRun);
  document.getElementById("storySeedInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); startStoryRun(); }
  });
  document.getElementById("storySeedBackBtn").addEventListener("click", () => showScreen("modeSelectScreen"));
  document.getElementById("continueBtn").addEventListener("click", () => {
    ensureAudio();
    resetModeFlags();
    armStoryRunSeed();
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    if (!saveData.storyIntroCompleted) { // Continue never skips an unfinished intro: it resumes it at the saved checkpoint
      prologueArea = saveData.storyProgress.stage === "a2" ? 2 : 1;
      pendingStoryResume = saveData.storyProgress.stage;
      loadLevel(0);
    } else loadLevel(saveData.unlockedLevel);
    state = STATE.PLAYING;
    showScreen(null);
    updateSpecialModeBadge();
  });
  document.getElementById("levelSelectBtn").addEventListener("click", () => {
    ensureAudio();
    resetModeFlags();
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    showScreen("levelSelectScreen");
  });
  document.getElementById("closeLevelSelectBtn").addEventListener("click", () => showScreen("modeSelectScreen"));
  document.getElementById("practiceModeBtn").addEventListener("click", () => {
    ensureAudio();
    resetModeFlags();
    practiceMode = true;
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    showScreen("levelSelectScreen");
  });
  document.getElementById("hardcoreModeBtn").addEventListener("click", () => {
    ensureAudio();
    resetModeFlags();
    hardcoreMode = true;
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    loadLevel(1);
    state = STATE.PLAYING;
    showScreen(null);
    updateSpecialModeBadge();
  });
  document.getElementById("scoreAttackBtn").addEventListener("click", () => {
    ensureAudio();
    resetModeFlags();
    scoreAttackMode = true;
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    showScreen("levelSelectScreen");
  });
  document.getElementById("survivalBtn").addEventListener("click", () => {
    ensureAudio();
    resetModeFlags();
    survivalMode = true;
    startSurvivalMode();
  });
  document.getElementById("survivalRetryBtn").addEventListener("click", () => {
    startSurvivalMode();
  });
  document.getElementById("survivalBackBtn").addEventListener("click", () => {
    resetModeFlags();
    state = STATE.MENU;
    showScreen("menuScreen");
  });

  // ---- غنيها يا معلم — UI wiring ----
  let singPickedFile = null, singPickedBeats = null;
  let singPickGen = 0; // bumped on every file pick; guards a slower, older analysis
  // from overwriting a newer pick's result/status if the user selects two songs quickly.
  document.getElementById("singModeBtn").addEventListener("click", () => {
    ensureAudio();
    singPickGen++;
    singPickedFile = null; singPickedBeats = null;
    document.getElementById("singStatusText").textContent = "";
    document.getElementById("singStartBtn").classList.add("hidden");
    showScreen("singScreen");
  });
  document.getElementById("singBackBtn").addEventListener("click", () => showScreen("modeSelectScreen"));
  document.getElementById("singPickBtn").addEventListener("click", () => {
    document.getElementById("singFileInput").click();
  });
  document.getElementById("singFileInput").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = ""; // reset so picking the same file again still fires "change"
    if (!file) return;
    const myGen = ++singPickGen;
    singPickedFile = file;
    singPickedBeats = null;
    document.getElementById("singStartBtn").classList.add("hidden");
    document.getElementById("singStatusText").textContent = __t("sing.analyzing", { name: file.name });
    try {
      const arrayBuffer = await file.arrayBuffer();
      const result = await analyzeSongBeats(arrayBuffer);
      if (myGen !== singPickGen) return; // a newer pick superseded this one - drop stale result
      singPickedBeats = result;
      const mins = Math.floor(result.duration / 60), secs = Math.floor(result.duration % 60).toString().padStart(2, "0");
      const bpmTxt = result.bpm ? ` — ${result.bpm} BPM` : "";
      document.getElementById("singStatusText").textContent =
        __t("sing.ready", { name: file.name, m: mins, s: secs, bpm: bpmTxt, n: result.beats.length });
      document.getElementById("singStartBtn").classList.remove("hidden");
    } catch (err) {
      if (myGen !== singPickGen) return; // stale - don't clobber a newer pick's status
      document.getElementById("singStatusText").textContent = __t("sing.fail");
    }
  });
  document.getElementById("singStartBtn").addEventListener("click", () => {
    if (!singPickedFile || !singPickedBeats) return;
    ensureAudio();
    singMode.beats = singPickedBeats.beats;
    singMode.duration = singPickedBeats.duration;
    enterSingMode(singPickedFile);
  });
  document.getElementById("singResultBackBtn").addEventListener("click", () => {
    showScreen("menuScreen");
  });
  document.getElementById("timeAttackRetryBtn").addEventListener("click", () => {
    loadLevel(currentLevelNum);
    state = STATE.PLAYING;
    showScreen(null);
  });
  document.getElementById("timeAttackBackBtn").addEventListener("click", () => {
    showScreen("levelSelectScreen");
  });
  document.getElementById("timeAttackBtn").addEventListener("click", () => {
    ensureAudio();
    resetModeFlags();
    timeAttackMode = true;
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    showScreen("levelSelectScreen");
  });
  document.getElementById("practiceRetryBtn").addEventListener("click", () => {
    loadLevel(currentLevelNum);
    state = STATE.PLAYING;
    showScreen(null);
    updateSpecialModeBadge();
  });
  document.getElementById("practiceBackBtn").addEventListener("click", () => {
    showScreen("levelSelectScreen");
  });
  document.getElementById("practiceMenuBtn").addEventListener("click", () => {
    practiceMode = false;
    state = STATE.MENU;
    showScreen("menuScreen");
  });
  document.getElementById("scoreAttackRetryBtn").addEventListener("click", () => {
    runScore = 0; updateScoreUI();
    loadLevel(currentLevelNum);
    state = STATE.PLAYING;
    showScreen(null);
    updateSpecialModeBadge();
  });
  document.getElementById("scoreAttackBackBtn").addEventListener("click", () => {
    showScreen("levelSelectScreen");
  });

  let settingsReturnScreen = "menuScreen";
  document.getElementById("settingsBtn").addEventListener("click", () => {
    settingsReturnScreen = "menuScreen";
    showScreen("settingsScreen");
  });
  document.getElementById("settingsFromPauseBtn").addEventListener("click", () => {
    settingsReturnScreen = "pauseScreen";
    showScreen("settingsScreen");
  });
  document.getElementById("closeSettingsBtn").addEventListener("click", () => showScreen(settingsReturnScreen));
  document.getElementById("soundToggleBtn").addEventListener("click", () => {
    saveData.soundEnabled = !saveData.soundEnabled;
    writeSave();
    refreshSettingsScreen();
  });
  document.getElementById("vibrationToggleBtn").addEventListener("click", () => {
    saveData.vibrationEnabled = !saveData.vibrationEnabled;
    writeSave();
    refreshSettingsScreen();
    if (saveData.vibrationEnabled) vibrate(15);
  });
  document.getElementById("touchControlsToggleBtn").addEventListener("click", () => {
    const nowShown = document.documentElement.classList.contains("has-touch");
    saveData.touchControlsEnabled = !nowShown;
    saveData.touchControlsUserSet = true;
    writeSave();
    // apply immediately, no reload needed. Do this BEFORE refreshing the
    // settings screen: the toggle now mirrors the page's real state.
    document.documentElement.classList.toggle("no-touch", !saveData.touchControlsEnabled);
    document.documentElement.classList.toggle("has-touch", saveData.touchControlsEnabled);
    resize();
    refreshSettingsScreen();
  });

  // ---------------------------------------------------------
  // PERMANENT UPGRADES SCREEN
  // ---------------------------------------------------------
  function refreshUpgradesScreen() {
    document.getElementById("upgradePointsText").textContent = __t("up.points", { n: saveData.upgradePoints });
    const list = document.getElementById("upgradesList");
    list.innerHTML = "";
    for (const key in UPGRADE_DEFS) {
      const def = UPGRADE_DEFS[key];
      const lvl = saveData.upgrades[key];
      const maxed = lvl >= def.maxLevel;
      const cost = upgradeCost(key);
      const row = document.createElement("div");
      row.className = "upgradeRow";
      row.innerHTML = `
        <div class="upgradeInfo">
          <div class="upgradeName">${def.icon} ${def.label}</div>
          <div class="upgradeLevel">${__t("up.level", { l: lvl, m: def.maxLevel })}</div>
        </div>
        <button class="upgradeBuyBtn" ${(maxed || saveData.upgradePoints < cost) ? "disabled" : ""}>
          ${maxed ? __t("up.maxed") : `⭐ ${cost}`}
        </button>
      `;
      if (!maxed) {
        row.querySelector(".upgradeBuyBtn").addEventListener("click", () => {
          if (saveData.upgradePoints < cost) return;
          saveData.upgradePoints -= cost;
          saveData.upgrades[key]++;
          writeSave();
          refreshUpgradesScreen();
        });
      }
      list.appendChild(row);
    }
  }
  document.getElementById("upgradesBtn").addEventListener("click", () => {
    refreshUpgradesScreen();
    showScreen("upgradesScreen");
  });
  document.getElementById("closeUpgradesBtn").addEventListener("click", () => showScreen("menuScreen"));

  // ---------------------------------------------------------
  // POWER-UP SHOP — buy with coins, items go to saveData.inventory.
  // Price + validity ALWAYS come from POWERUP_REGISTRY, never from the DOM.
  // ---------------------------------------------------------
  let shopLockUntil = 0;     // blocks double-clicks / rapid taps (global, 350 ms)
  let shopMsgTimer = null;
  function setShopMsg(text, ok) {
    const el = document.getElementById("shopMsg");
    if (!el) return;
    el.textContent = text || "";
    el.classList.toggle("ok", !!ok);
    el.classList.toggle("bad", !!text && !ok);
    clearTimeout(shopMsgTimer);
    if (text) shopMsgTimer = setTimeout(() => { el.textContent = ""; el.classList.remove("ok", "bad"); }, 3500);
  }
  // Returns { ok, reason?, saved? }. Deducts exactly once, only after every check passed.
  function buyPowerup(id) {
    const now = performance.now();
    if (now < shopLockUntil) return { ok: false, reason: "busy" };
    shopLockUntil = now + 350;
    const def = (typeof id === "string" && Object.prototype.hasOwnProperty.call(POWERUP_REGISTRY, id)) ? POWERUP_REGISTRY[id] : null;
    if (!def || !Number.isInteger(def.price) || def.price <= 0) return { ok: false, reason: "invalid" };
    const have = saveData.inventory[id] || 0;
    if (have >= def.stackLimit) return { ok: false, reason: "full" };
    if (!Number.isFinite(saveData.coins) || saveData.coins < def.price) return { ok: false, reason: "funds" };
    saveData.coins -= def.price;
    saveData.inventory[id] = have + 1;
    return { ok: true, saved: writeSave() };
  }
  let shopTab = "powerups", previewRAF = 0;
  // Returns { ok, reason?, saved? }. Cosmetic one-time purchase; auto-equips.
  function buyForm(id) {
    const now = performance.now();
    if (now < shopLockUntil) return { ok: false, reason: "busy" };
    shopLockUntil = now + 350;
    const def = (typeof id === "string" && Object.prototype.hasOwnProperty.call(FORM_REGISTRY, id)) ? FORM_REGISTRY[id] : null;
    if (!def || !Number.isInteger(def.price) || def.price <= 0) return { ok: false, reason: "invalid" };
    if (saveData.forms[id]) return { ok: false, reason: "owned" };
    if (!Number.isFinite(saveData.coins) || saveData.coins < def.price) return { ok: false, reason: "funds" };
    saveData.coins -= def.price;
    saveData.forms[id] = true;
    saveData.form = id;
    return { ok: true, saved: writeSave() };
  }
  function equipForm(id) {
    if (id !== "default" && !(Object.prototype.hasOwnProperty.call(FORM_REGISTRY, id) && saveData.forms[id])) return { ok: false, reason: "invalid" };
    saveData.form = id;
    return { ok: true, saved: writeSave() };
  }
  function startFormPreviews() {
    cancelAnimationFrame(previewRAF);
    const loop = () => {
      const scr = document.getElementById("shopScreen");
      const cvs = document.querySelectorAll("canvas.formPrev");
      if (!scr || scr.classList.contains("hidden") || shopTab !== "forms" || !cvs.length) return;
      for (const cv of cvs) {
        const p = cv.getContext("2d"); p.setTransform(2, 0, 0, 2, 0, 0); p.clearRect(0, 0, 72, 76);
        const id = cv.dataset.form;
        if (id === "default") { const prev = ctx; ctx = p; try { drawHumanoid(36, 18, 34, 44, 1, 110, 0, true, "#2fe0ff", false); } finally { ctx = prev; } }
        else drawCreature(p, CREATURE_LOOKS[id], 36, 18, 34, 44, 1, 110, 0, true, {});
      }
      previewRAF = requestAnimationFrame(loop);
    };
    previewRAF = requestAnimationFrame(loop);
  }
  function renderFormRows(list) {
    const classic = { id: "default", icon: "🧍", rarity: "common", price: 0, get name() { return __t("form.n.default"); }, get desc() { return __t("form.d.default"); }, get rarityLabel() { return __t("rarity.common"); } };
    const rows = [["default", classic]].concat(Object.entries(FORM_REGISTRY));
    for (const [id, def] of rows) {
      const owned = id === "default" || !!saveData.forms[id];
      const equipped = currentForm() === id;
      const row = document.createElement("div");
      row.className = "shopRow rarity-" + def.rarity + (equipped ? " isEquipped" : "");
      const cv = document.createElement("canvas"); cv.className = "formPrev"; cv.dataset.form = id; cv.width = 144; cv.height = 152;
      const info = document.createElement("div"); info.className = "shopInfo";
      const nm = document.createElement("div"); nm.className = "shopName"; nm.textContent = def.name + " ";
      const rar = document.createElement("span"); rar.className = "shopRarity"; rar.textContent = def.rarityLabel; nm.appendChild(rar);
      const ds = document.createElement("div"); ds.className = "shopDesc"; ds.textContent = def.desc;
      const mt = document.createElement("div"); mt.className = "shopMeta"; mt.textContent = equipped ? __t("form.equipped") : (owned ? __t("form.owned") : "");
      info.append(nm, ds, mt);
      const btn = document.createElement("button");
      if (equipped) { btn.className = "upgradeBuyBtn shopBuyBtn short"; btn.textContent = "✔"; btn.disabled = true; }
      else if (owned) {
        btn.className = "upgradeBuyBtn shopBuyBtn"; btn.textContent = __t("form.equip");
        btn.addEventListener("click", () => { const r = equipForm(id); if (r.ok) setShopMsg(__t("form.equippedMsg", { name: def.name }) + (r.saved ? "" : " — " + __t("shop.saveFail")), r.saved); refreshShopScreen(); });
      } else {
        btn.className = "upgradeBuyBtn shopBuyBtn" + (saveData.coins < def.price ? " short" : ""); btn.textContent = "🪙 " + def.price;
        btn.addEventListener("click", () => {
          const r = buyForm(id);
          if (r.ok) { setShopMsg(__t("form.bought", { name: def.name }) + (r.saved ? "" : " — " + __t("shop.saveFail")), r.saved); sfx.gem(); }
          else if (r.reason === "funds") setShopMsg(__t("shop.noFunds", { n: def.price - saveData.coins }), false);
          else if (r.reason === "owned") setShopMsg(__t("form.alreadyOwned"), false);
          else if (r.reason === "invalid") setShopMsg(__t("shop.invalid"), false);
          refreshShopScreen();
        });
      }
      row.append(cv, info, btn);
      list.appendChild(row);
    }
  }
  function refreshShopScreen() {
    const coinsEl = document.getElementById("shopCoinsText");
    if (coinsEl) coinsEl.textContent = __t("shop.coins", { n: saveData.coins });
    const list = document.getElementById("shopList");
    if (!list) return;
    list.innerHTML = "";
    document.getElementById("shopTabPU").classList.toggle("active", shopTab === "powerups");
    document.getElementById("shopTabForms").classList.toggle("active", shopTab === "forms");
    document.getElementById("shopFormNote").classList.toggle("hidden", shopTab !== "forms");
    if (shopTab === "forms") { renderFormRows(list); startFormPreviews(); return; }
    renderPowerupRows(list);
  }
  function renderPowerupRows(list) {
    for (const id in POWERUP_REGISTRY) {
      const def = POWERUP_REGISTRY[id];
      const owned = saveData.inventory[id] || 0;
      const row = document.createElement("div");
      row.className = "shopRow rarity-" + def.rarity;
      const icon = document.createElement("div"); icon.className = "shopIcon"; icon.textContent = def.icon; icon.style.borderColor = def.color;
      const info = document.createElement("div"); info.className = "shopInfo";
      const nm = document.createElement("div"); nm.className = "shopName";
      nm.textContent = def.name + " ";
      const rar = document.createElement("span"); rar.className = "shopRarity"; rar.textContent = def.rarityLabel; nm.appendChild(rar);
      const ds = document.createElement("div"); ds.className = "shopDesc"; ds.textContent = def.desc;
      const mt = document.createElement("div"); mt.className = "shopMeta";
      mt.textContent = (def.duration > 0 ? __t("shop.dur", { s: def.duration }) : __t("shop.instant")) + "  ·  " + __t("shop.owned", { n: owned, m: def.stackLimit });
      info.append(nm, ds);
      if (def.restrict) { const rs = document.createElement("div"); rs.className = "shopRestrict"; rs.textContent = "⚠ " + def.restrict; info.appendChild(rs); }
      info.appendChild(mt);
      const btn = document.createElement("button");
      btn.className = "upgradeBuyBtn shopBuyBtn" + (saveData.coins < def.price ? " short" : "");
      btn.textContent = "🪙 " + def.price;
      btn.addEventListener("click", () => {
        const r = buyPowerup(id);
        if (r.ok) {
          setShopMsg(__t("shop.bought", { name: def.name }) + (r.saved ? "" : " — " + __t("shop.saveFail")), r.saved);
          sfx.gem();
        } else if (r.reason === "funds") setShopMsg(__t("shop.noFunds", { n: def.price - saveData.coins }), false);
        else if (r.reason === "full") setShopMsg(__t("shop.full", { m: def.stackLimit }), false);
        else if (r.reason === "invalid") setShopMsg(__t("shop.invalid"), false);
        refreshShopScreen();
      });
      row.append(icon, info, btn);
      list.appendChild(row);
    }
  }
  document.getElementById("shopTabPU").addEventListener("click", () => { shopTab = "powerups"; setShopMsg(""); refreshShopScreen(); });
  document.getElementById("shopTabForms").addEventListener("click", () => { shopTab = "forms"; setShopMsg(""); refreshShopScreen(); });
  document.getElementById("shopBtn").addEventListener("click", () => { setShopMsg(""); showScreen("shopScreen"); });
  document.getElementById("closeShopBtn").addEventListener("click", () => showScreen("menuScreen"));
  window.addEventListener("abh-langchange", () => {
    const s = document.getElementById("shopScreen");
    if (s && !s.classList.contains("hidden")) refreshShopScreen();
    if (bagOpen) refreshBag();
    lastFxKey = ""; // force the HUD effect chips to re-render in the new language
  });

  // ---------------------------------------------------------
  // INVENTORY BAG (🎒 next to the health / energy bars; key I)
  //  - solo: the game freezes while it is open
  //  - multiplayer: never pauses or desyncs anything; the bag is view-only
  //    there (items are not usable in any multiplayer mode — see bag.mpNote)
  // Using an item = validate -> activate once through applyPowerup() (the
  // exact same code a pickup runs) -> verify it took effect -> only THEN
  // remove one from the stack and save. Any failure leaves the stack alone.
  // ---------------------------------------------------------
  let bagUseLockUntil = 0;
  function bagUsableNow() { return state === STATE.PLAYING && !!level && !overviewMode && !player.down; }
  // returns "" when usable, otherwise the reason key
  function bagBlockReason(def) {
    if (mp.active) return "mp";
    if (!bagUsableNow()) return "notNow";
    if (def.timer) { if (player[def.timer] > 0) return "active"; }
    else if (player.health >= player.maxHealth) return "fullHealth";
    return "";
  }
  function useInventoryItem(id) {
    const now = performance.now();
    if (now < bagUseLockUntil) return { ok: false, reason: "busy" };
    const def = (typeof id === "string" && Object.prototype.hasOwnProperty.call(POWERUP_REGISTRY, id)) ? POWERUP_REGISTRY[id] : null;
    bagUseLockUntil = now + (def ? def.cooldown * 1000 : 400);
    if (!def) return { ok: false, reason: "invalid" };
    if ((saveData.inventory[id] || 0) < 1) return { ok: false, reason: "empty" };
    const block = bagBlockReason(def);
    if (block) return { ok: false, reason: block };
    try { applyPowerup(id); } catch (e) { return { ok: false, reason: "failed" }; }
    const took = def.timer ? player[def.timer] > 0 : player.health >= player.maxHealth;
    if (!took) return { ok: false, reason: "failed" };           // activation did not happen -> nothing is spent
    saveData.inventory[id] = Math.max(0, (saveData.inventory[id] || 0) - 1);
    const saved = writeSave();
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, def.color, 18, 220, 0.5);
    spawnFloatText(player.x + player.w / 2, player.y - 24, __t("pu." + id), def.color);
    vibrate(20);
    return { ok: true, saved };
  }
  function setBagMsg(text, ok) {
    const el = document.getElementById("bagMsg");
    if (!el) return;
    el.textContent = text || "";
    el.classList.toggle("ok", !!ok); el.classList.toggle("bad", !!text && !ok);
  }
  function refreshBag() {
    const list = document.getElementById("bagList");
    if (!list) return;
    const note = document.getElementById("bagMpNote");
    if (note) note.classList.toggle("hidden", !mp.active);
    list.innerHTML = "";
    let any = false;
    for (const id in POWERUP_REGISTRY) {
      const def = POWERUP_REGISTRY[id];
      const qty = saveData.inventory[id] || 0;
      const left = def.timer ? player[def.timer] : 0;
      if (qty < 1 && !(left > 0)) continue;        // only owned or currently-active items are listed
      any = true;
      const row = document.createElement("div");
      row.className = "bagRow" + (left > 0 ? " isActive" : "");
      const icon = document.createElement("div"); icon.className = "shopIcon"; icon.textContent = def.icon; icon.style.borderColor = def.color;
      const info = document.createElement("div"); info.className = "shopInfo";
      const nm = document.createElement("div"); nm.className = "shopName";
      nm.textContent = def.name + "  ";
      const q = document.createElement("span"); q.className = "bagQty"; q.textContent = __t("bag.qty", { n: qty, m: def.stackLimit }); nm.appendChild(q);
      const ds = document.createElement("div"); ds.className = "shopDesc"; ds.textContent = def.desc;
      const st = document.createElement("div"); st.className = "bagState";
      st.textContent = left > 0 ? __t("bag.active", { s: Math.ceil(left) }) : (def.duration > 0 ? __t("shop.dur", { s: def.duration }) : __t("shop.instant"));
      info.append(nm, ds);
      if (def.restrict) { const rs = document.createElement("div"); rs.className = "shopRestrict"; rs.textContent = "⚠ " + def.restrict; info.appendChild(rs); }
      info.appendChild(st);
      const btn = document.createElement("button");
      const blocked = qty < 1 || !!bagBlockReason(def);
      btn.className = "upgradeBuyBtn shopBuyBtn" + (blocked ? " short" : "");
      btn.textContent = __t("bag.use");
      btn.addEventListener("click", () => {
        const r = useInventoryItem(id);
        if (r.ok) setBagMsg(__t("bag.used", { name: def.name }) + (r.saved ? "" : " — " + __t("shop.saveFail")), r.saved);
        else if (r.reason !== "busy") setBagMsg(__t("bag.err." + r.reason), false);
        refreshBag();
      });
      row.append(icon, info, btn);
      list.appendChild(row);
    }
    const empty = document.getElementById("bagEmpty");
    if (empty) empty.classList.toggle("hidden", any);
  }
  function openBag() {
    if (bagOpen || state !== STATE.PLAYING || !level || overviewMode) return;
    bagOpen = true;
    if (!mp.active) { input.pulseHeld = false; input.blastHeld = false; input.blast = false; }
    const ov = document.getElementById("bagOverlay");
    ov.classList.remove("hidden"); ov.classList.toggle("mp", !!mp.active);
    setBagMsg("");
    refreshBag();
    clearInterval(bagTimer);
    bagTimer = setInterval(() => { if (bagOpen) refreshBag(); }, 250); // keeps the "active" countdowns live (they tick in multiplayer too)
    const btn = document.getElementById("bagBtn"); if (btn) btn.classList.add("active");
  }
  function closeBag() {
    bagOpen = false;
    clearInterval(bagTimer); bagTimer = null;
    const ov = document.getElementById("bagOverlay"); if (ov) ov.classList.add("hidden");
    const btn = document.getElementById("bagBtn"); if (btn) btn.classList.remove("active");
    if (!mp.active) { input.pulseHeld = false; input.blastHeld = false; input.blast = false; }
  }
  function toggleBag() { bagOpen ? closeBag() : openBag(); }
  document.getElementById("bagBtn").addEventListener("click", toggleBag);
  document.getElementById("bagCloseBtn").addEventListener("click", closeBag);
  document.getElementById("bagOverlay").addEventListener("click", (e) => { if (e.target.id === "bagOverlay") closeBag(); });

  // ---------------------------------------------------------
  // CONNECTED WORLD MAP (Open World Foundation)
  // Visible from the very beginning via the 🗺️ HUD button or key M.
  // Shows connected regions, yellow checkpoint flags, current location,
  // and keeps undiscovered areas dark/mysterious.
  // ---------------------------------------------------------
  let worldMapOpen = false;
  function getWorldNodes() {
    const st = (level && level.story) ? level.story : null;
    const inPrologue1 = currentLevelNum === 0 && (!level || level.prologueArea !== 2);
    const inPrologue2 = currentLevelNum === 0 && level && level.prologueArea === 2;
    const facilityDiscovered = saveData.tutorialDone || storyStageAtLeast("a1_facility") || inPrologue2 || (st && st.scene >= 6);
    const perimeterDiscovered = saveData.tutorialDone || inPrologue2 || currentLevelNum >= 1;
    const forestDiscovered = saveData.tutorialDone || currentLevelNum >= 1 || saveData.unlockedLevel > 1;
    const cavesDiscovered = saveData.unlockedLevel >= 5;
    const reactorDiscovered = saveData.unlockedLevel >= 15;
    const citadelDiscovered = saveData.unlockedLevel >= 25;
    return [
      { id: "city", x: 90, y: 185, name: __t("wmap.node.city"), discovered: true, current: inPrologue1 && (!st || st.scene < 6), hasFlag: true },
      { id: "facility", x: 210, y: 120, name: __t("wmap.node.facility"), discovered: facilityDiscovered, current: inPrologue1 && st && st.scene >= 6, hasFlag: true },
      { id: "perimeter", x: 335, y: 175, name: __t("wmap.node.perimeter"), discovered: perimeterDiscovered, current: inPrologue2, hasFlag: true },
      { id: "forest", x: 455, y: 115, name: __t("wmap.node.forest"), discovered: forestDiscovered, current: currentLevelNum >= 1 && currentLevelNum < 5, hasFlag: true },
      { id: "caves", x: 555, y: 195, name: __t("wmap.node.caves"), discovered: cavesDiscovered, current: currentLevelNum >= 5 && currentLevelNum < 15, hasFlag: true },
      { id: "reactor", x: 635, y: 120, name: __t("wmap.node.reactor"), discovered: reactorDiscovered, current: currentLevelNum >= 15 && currentLevelNum < 25, hasFlag: true },
      { id: "citadel", x: 705, y: 170, name: __t("wmap.node.citadel"), discovered: citadelDiscovered, current: currentLevelNum >= 25, hasFlag: true }
    ];
  }
  function renderWorldMap() {
    const cv = document.getElementById("worldMapCanvas");
    const leg = document.getElementById("worldMapLegend");
    if (!cv || !leg) return;
    const c = cv.getContext("2d");
    const w = cv.width, h = cv.height;
    c.clearRect(0, 0, w, h);
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#000");
    bg.addColorStop(1, "#000");
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    // Subtle grid lines
    c.strokeStyle = "rgba(47,224,255,0.08)";
    c.lineWidth = 1;
    for (let gx = 40; gx < w; gx += 48) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, h); c.stroke(); }
    for (let gy = 32; gy < h; gy += 48) { c.beginPath(); c.moveTo(0, gy); c.lineTo(w, gy); c.stroke(); }

    const nodes = getWorldNodes();
    // Draw connecting paths (main road + side secret branches)
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const lit = a.discovered && b.discovered;
      c.save();
      c.strokeStyle = lit ? "#2fe0ff" : "rgba(110,130,155,0.22)";
      c.lineWidth = lit ? 3.5 : 2;
      if (!lit) c.setLineDash([6, 6]);
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
      c.restore();
    }
    // Side exploration branches (secrets / future ability-gated paths)
    const branches = [
      { from: nodes[1], x: 230, y: 245, label: "🔒 Air Push Lab Vault" },
      { from: nodes[2], x: 355, y: 65, label: "🔒 Underground Conduit" }
    ];
    for (const br of branches) {
      c.save();
      c.strokeStyle = "rgba(198,92,255,0.28)";
      c.lineWidth = 1.8;
      c.setLineDash([4, 5]);
      c.beginPath();
      c.moveTo(br.from.x, br.from.y);
      c.lineTo(br.x, br.y);
      c.stroke();
      c.fillStyle = "rgba(25,18,44,0.85)";
      c.beginPath();
      c.arc(br.x, br.y, 11, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "rgba(198,92,255,0.5)";
      c.setLineDash([]);
      c.stroke();
      c.restore();
    }

    leg.innerHTML = "";
    for (const n of nodes) {
      c.save();
      if (n.discovered) {
        c.shadowColor = n.current ? "#ffd166" : "#2fe0ff";
        c.shadowBlur = n.current ? 18 : 10;
        c.fillStyle = n.current ? "#ffd166" : "#13324d";
        c.strokeStyle = n.current ? "#ffffff" : "#2fe0ff";
        c.lineWidth = 3;
        c.beginPath();
        c.arc(n.x, n.y, n.current ? 18 : 14, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.shadowBlur = 0;
        // Yellow save flag icon next to discovered region
        if (n.hasFlag) {
          c.fillStyle = "#ffd166";
          c.fillRect(n.x + 12, n.y - 22, 2.5, 14);
          c.beginPath();
          c.moveTo(n.x + 14.5, n.y - 22);
          c.lineTo(n.x + 25, n.y - 18);
          c.lineTo(n.x + 14.5, n.y - 14);
          c.closePath();
          c.fill();
        }
        c.fillStyle = n.current ? "#ffd166" : "#eaf6ff";
        c.font = "bold 11px sans-serif";
        c.textAlign = "center";
        c.fillText(n.name, n.x, n.y + 32);
      } else {
        // Undiscovered area: dark silhouette + fog shroud
        const fog = c.createRadialGradient(n.x, n.y, 4, n.x, n.y, 38);
        fog.addColorStop(0, "rgba(8,12,22,0.95)");
        fog.addColorStop(1, "rgba(5,8,16,0)");
        c.fillStyle = fog;
        c.beginPath();
        c.arc(n.x, n.y, 38, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#0b111e";
        c.strokeStyle = "rgba(120,140,165,0.3)";
        c.lineWidth = 2;
        c.beginPath();
        c.arc(n.x, n.y, 13, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillStyle = "#6c7a89";
        c.font = "bold 12px sans-serif";
        c.textAlign = "center";
        c.fillText("?", n.x, n.y + 4);
        c.font = "10px sans-serif";
        c.fillText("???", n.x, n.y + 28);
      }
      c.restore();

      const chip = document.createElement("div");
      chip.className = "wmapNodeChip " + (n.current ? "current" : (n.discovered ? "discovered" : "locked"));
      chip.textContent = n.discovered
        ? `${n.current ? "📍 " : "🚩 "}${n.name} (${n.current ? __t("wmap.current") : __t("wmap.discovered")})`
        : __t("wmap.locked");
      leg.appendChild(chip);
    }
  }
  function openWorldMap() {
    if (worldMapOpen || state !== STATE.PLAYING || !level || mp.active || overviewMode) return;
    if (bagOpen) closeBag();
    worldMapOpen = true;
    input.pulseHeld = false; input.blastHeld = false; input.blast = false;
    const ov = document.getElementById("worldMapOverlay");
    if (ov) ov.classList.remove("hidden");
    const btn = document.getElementById("worldMapBtn");
    if (btn) btn.classList.add("active");
    renderWorldMap();
  }
  function closeWorldMap() {
    worldMapOpen = false;
    const ov = document.getElementById("worldMapOverlay");
    if (ov) ov.classList.add("hidden");
    const btn = document.getElementById("worldMapBtn");
    if (btn) btn.classList.remove("active");
    input.pulseHeld = false; input.blastHeld = false; input.blast = false;
  }
  function toggleWorldMap() { worldMapOpen ? closeWorldMap() : openWorldMap(); }
  const worldMapBtnEl = document.getElementById("worldMapBtn");
  if (worldMapBtnEl) worldMapBtnEl.addEventListener("click", toggleWorldMap);
  const worldMapCloseBtnEl = document.getElementById("worldMapCloseBtn");
  if (worldMapCloseBtnEl) worldMapCloseBtnEl.addEventListener("click", closeWorldMap);
  const worldMapOverlayEl = document.getElementById("worldMapOverlay");
  if (worldMapOverlayEl) worldMapOverlayEl.addEventListener("click", (e) => { if (e.target.id === "worldMapOverlay") closeWorldMap(); });

  // HUD chips: which timed effects are running + seconds left (works for pickups and bag items alike)
  let lastFxKey = "", fxAccum = 0;
  function updateActiveFxHud(dt) {
    fxAccum += dt;
    if (fxAccum < 0.2) return;
    fxAccum = 0;
    const el = document.getElementById("activeFx");
    if (!el) return;
    const parts = [];
    for (const id in POWERUP_REGISTRY) {
      const d = POWERUP_REGISTRY[id];
      if (d.timer && player[d.timer] > 0) parts.push([d, player[d.timer] > 500 ? "∞" : Math.ceil(player[d.timer])]);
    }
    const key = parts.map(([d, s]) => d.id + s).join("|");
    if (key === lastFxKey) return;
    lastFxKey = key;
    el.innerHTML = "";
    for (const [d, s] of parts) {
      const c = document.createElement("span");
      c.className = "fxChip"; c.style.borderColor = d.color;
      c.textContent = d.icon + " " + s;
      c.title = d.name;
      el.appendChild(c);
    }
  }

  // ---------------------------------------------------------
  // MULTIPLAYER LOBBY (WebRTC, no server — manual code exchange)
  // ---------------------------------------------------------
  const mp = {
    mode: null,        // "versus" | "coop" | "missions"
    role: null,        // "host" | "guest"
    status: "idle",     // idle | connecting | connected | disconnected
    active: false,       // true while an actual MP session (shared level) is running
    // --- versus mode state ---
    roundWins: { me: 0, peer: 0 },
    roundsToWin: 2,       // best of 3
    roundNumber: 1,
    roundActive: false,   // false during the brief pause between rounds (no damage applies)
    roundResolving: false, // guards against double-counting a round when both sides report near-simultaneously
    // --- co-op mode state (PHASE 3/4 — 2-player wave survival) ---
    coopWave: 1,
    coopTotalWaves: 5,
    coopEnemiesRemaining: 0,
    coopWaveState: "idle", // idle | active | transition | victory | defeat
    coopReviveProgress: 0, // 0..1 — progress of MY revive bar, while I'm downed and a teammate is reviving me
    coopTransport: "duel", // "duel" = old 2-peer mp.js connection, "room" = N-player mp-room-net.js (up to 20)
    // --- room PvP state (PHASE 1 — FFA / Team, N players via mp-room-net.js) ---
    ffaAlive: true,
    ffaOver: false,
    // --- race mode state (PHASE 5 — seeded shared-level race, N players) ---
    raceFinished: false,
    raceOver: false,
    raceMyRank: null,
    raceOrder: [], // [{id, name}] in finish order, as known so far
    // --- boss rush state (PHASE 6 — chained boss fights, N players) ---
    bossRushIndex: 0,
    bossRushTotal: 3,
    bossRushOver: false,
    // --- PHASE 7 — Hunted mode: one real player is the Hunter (faster,
    // marked in red), everyone else is a Runner trying to survive a timer.
    // No stealth/AI on the Hunter — being a visible human player IS the
    // telegraph, and escalations are announced, never a silent ambush.
    huntedRole: null,        // "hunter" | "runner"
    huntedTimeLeft: 0,
    huntedEscalation: 0,
    huntedOver: false,
    huntedHunterId: null,
    // --- PHASE 16 — tracks the Firebase room this match is running inside,
    // so endMpSession() can reopen it (clear "startedAt") for mp-lobby.js's
    // public room browser once the match is over. null/false outside a
    // room-net match (Duel and old 2-peer co-op don't use this).
    roomNetRoomRef: null,
    roomNetIsHost: false
  };

  // FFA/Team (room PvP) — separate from the player2 1-peer mirror above,
  // since this uses the N-player star topology in mp-room-net.js, not
  // mp.js's single connection. peerId -> mirror object.
  let remotePlayers = {};
  let hostRoomRawStates = {}; // host-only: peerId -> latest raw snapshot received from that guest
  let localPeerId = null;
  let ffaIsHost = false;
  let myFfaName = "";
  let myFfaTeam = null; // "A" | "B" | null (null = FFA, not Team)
  let ffaSyncAccum = 0;
  const FFA_SYNC_INTERVAL = 0.05; // base rate for small rooms (<=6 players), ~20Hz

  // PERFORMANCE (proactive fix ahead of real 20-player testing): in this
  // star topology the HOST's upload is the real bottleneck — it sends
  // its own state individually to every connected peer, so total
  // outgoing traffic scales with room size, not just player density.
  // Slowing the broadcast tick down as the room grows keeps that roughly
  // bounded instead of climbing linearly forever; small rooms (Duel/
  // Co-op-sized, <=6) are completely unaffected.
  function roomSyncInterval() {
    const n = 1 + Object.keys(remotePlayers).length;
    if (n <= 6) return FFA_SYNC_INTERVAL;
    if (n <= 12) return 0.08;
    return 0.12;
  }
  // PHASE 7 — Hunted mode tuning
  const HUNTED_SURVIVAL_TIME = 90;     // seconds Runners must survive
  const HUNTED_ESCALATION_INTERVAL = 20; // seconds between speed-up announcements
  const HUNTED_SPEED_STEP = 0.12;      // +12% Hunter speed per escalation
  // Race mode (PHASE 5) reuses the same remotePlayers/hostRoomRawStates
  // mirrors and ffaIsHost flag as FFA/Team above (only one room-net mode
  // is ever active at once), but keeps its own sync timer and grace timer
  // so it can never interfere with FFA/Team's win-condition logic.
  let raceSyncAccum = 0;
  let raceFirstFinishAt = 0;
  const RACE_GRACE_MS = 30000; // once someone finishes, give stragglers this long before closing the race
  // Boss Rush (PHASE 6) also reuses the same remotePlayers/hostRoomRawStates
  // mirrors, and reuses the SAME updateBoss()/telegraph/pattern AI a
  // single-player boss fight already uses — just fed a fresh boss preset
  // per encounter instead of writing new boss logic (per the spec's own
  // "reuse existing boss behavior instead of copying boss code" note).
  let bossRushSyncAccum = 0;
  // Non-hell, non-boss levels — hell levels (5/10/15/20/25) and the final
  // boss level (30) need systems a plain race isn't built to handle.
  const RACE_LEVEL_POOL = [2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19, 21, 22, 23, 24, 26, 27, 28, 29];

  const mpEls = {
    modeSelect: document.getElementById("mpModeSelect"),
    roleSelect: document.getElementById("mpRoleSelect"),
    hostFlow: document.getElementById("mpHostFlow"),
    joinFlow: document.getElementById("mpJoinFlow"),
    statusText: document.getElementById("mpStatusText"),
    hostOfferCode: document.getElementById("mpHostOfferCode"),
    hostAnswerInput: document.getElementById("mpHostAnswerInput"),
    joinOfferInput: document.getElementById("mpJoinOfferInput"),
    joinAnswerCode: document.getElementById("mpJoinAnswerCode")
  };

  function mpSetStatus(text) { mpEls.statusText.textContent = text || ""; }

  function mpResetLobbyUI() {
    mp.mode = null; mp.role = null; mp.status = "idle";
    mpEls.modeSelect.classList.add("hidden"); // only one real mode left on this screen (Duel) - see Phase 2 cleanup
    mpEls.roleSelect.classList.add("hidden");
    mpEls.hostFlow.classList.add("hidden");
    mpEls.joinFlow.classList.add("hidden");
    mpEls.hostOfferCode.value = "";
    mpEls.hostAnswerInput.value = "";
    mpEls.joinOfferInput.value = "";
    mpEls.joinAnswerCode.value = "";
    document.querySelectorAll(".mpModeBtn").forEach(b => b.classList.remove("selected"));
    mpSetStatus("");
    MP.disconnect();
  }

  // ---------------------------------------------------------
  // MULTIPLAYER SESSION — generic fallback used only if mp.mode is ever
  // something other than "versus" or "ffa" when a connection completes.
  // Since Phase 2 removed the old screen's non-functional "تعاوني"/"مهام"
  // buttons (they connected real players but then just loaded ordinary
  // single-player level 1 for each - see mpResetLobbyUI), this path is no
  // longer reachable through the UI. Left in place as a defensive fallback
  // rather than deleted, per the "don't delete without a clear reason" rule.
  // ---------------------------------------------------------
  function startMpSession() {
    mp.active = true;
    resetPlayer2();
    localEmoteIcon = null; peerEmoteIcon = null;
    document.getElementById("mpPingIndicator").classList.remove("hidden");
    document.getElementById("mpEmoteWrap").classList.remove("hidden");
    timeAttackMode = false;
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    loadLevel(1);
    state = STATE.PLAYING;
    showScreen(null);
  }

  function endMpSession(reasonText) {
    const wasRoomPvp = mp.mode === "ffa" || mp.mode === "team" || mp.mode === "race" || mp.mode === "bossrush" || mp.mode === "hunted" || (mp.mode === "coop" && mp.coopTransport === "room");
    mp.active = false;
    mp.mode = null;
    document.getElementById("mpPingIndicator").classList.add("hidden");
    document.getElementById("mpEmoteWrap").classList.add("hidden");
    document.getElementById("mpEmotePanel").classList.add("hidden");
    document.getElementById("versusHud").classList.add("hidden");
    const coopWrap = document.getElementById("coopHud"); if (coopWrap) coopWrap.classList.add("hidden");
    const ffaWrap = document.getElementById("ffaHud"); if (ffaWrap) ffaWrap.classList.add("hidden");
    const raceWrap = document.getElementById("raceHud"); if (raceWrap) raceWrap.classList.add("hidden");
    const huntedWrap = document.getElementById("huntedHud"); if (huntedWrap) huntedWrap.classList.add("hidden");
    document.getElementById("statsWrap").classList.remove("hidden");
    document.getElementById("centerStats").classList.remove("hidden");
    if (wasRoomPvp) {
      try { MPRoomNet.shutdown(); } catch (e) {}
      remotePlayers = {}; hostRoomRawStates = {};
      // PHASE 16 — reopen the room for mp-lobby.js's public browse list:
      // it filters out any room with "startedAt" set, so clearing it here
      // is what lets a finished room show up again (once it also has a
      // free slot — see renderPublicRooms()). Only the host writes this;
      // guests have no reason to and every room-net match already only
      // lets the host flip "startedAt" on in the first place.
      if (mp.roomNetIsHost && mp.roomNetRoomRef) {
        try { mp.roomNetRoomRef.child("startedAt").remove(); } catch (e) {}
      }
    }
    mp.roomNetRoomRef = null; mp.roomNetIsHost = false;
    mp.raceFinished = false; mp.raceOver = false; mp.raceMyRank = null; mp.raceOrder = [];
    raceFirstFinishAt = 0;
    mp.huntedRole = null; mp.huntedOver = false; mp.huntedHunterId = null; mp.huntedEscalation = 0;
    if (DEBUG) { debugRoomId = null; debugLevelSeed = null; } // small cleanup: don't show a stale room/seed once back in single-player
    if (state === STATE.PLAYING || state === STATE.PAUSED) {
      state = STATE.MENU;
      showScreen("menuScreen");
    }
    if (reasonText) mpSetStatus(reasonText);
  }

  // ---------------------------------------------------------
  // VERSUS MODE (1×1) — small closed arena, separate health bars,
  // Best of 3 rounds, mid-arena power-ups. Each side stays
  // authoritative over its own health (see damagePlayer / the "hit"
  // ctrl message); the host is authoritative over power-up spawns
  // so both screens always show the same pickups in the same spots.
  // ---------------------------------------------------------
  let mpNextPowerupAt = 0;
  let mpPowerupIdCounter = 0;

  function buildVersusArena() {
    const length = VW;
    return {
      length,
      startX: 100, startY: GROUND_Y - PLAYER_H,
      platforms: [
        { x: 0, y: GROUND_Y, w: length, h: 200, type: "ground" },
        { x: length * 0.5 - 70, y: GROUND_Y - 140, w: 140, h: 22, type: "static" },
        { x: length * 0.15 - 55, y: GROUND_Y - 240, w: 110, h: 22, type: "static" },
        { x: length * 0.85 - 55, y: GROUND_Y - 240, w: 110, h: 22, type: "static" }
      ],
      movers: [], traps: [], enemies: [], gems: [], totalGems: 0,
      powerups: [], goal: null, boss: null,
      theme: { hue: 210, get name() { return __t("theme.duel"); } }
    };
  }

  function startVersusMatch() {
    mp.mode = "versus";
    mp.active = true;
    mp.roundWins = { me: 0, peer: 0 };
    mp.roundNumber = 1;
    localEmoteIcon = null; peerEmoteIcon = null;
    document.getElementById("mpPingIndicator").classList.remove("hidden");
    document.getElementById("mpEmoteWrap").classList.remove("hidden");
    document.getElementById("statsWrap").classList.add("hidden");
    document.getElementById("centerStats").classList.add("hidden");
    state = STATE.PLAYING;
    showScreen(null);
    startVersusRound();
  }

  function startVersusRound() {
    mp.roundResolving = false;
    levelGen++;
    level = buildVersusArena();
    camera.x = 0; camera.y = 0; overviewMode = false;
    projectiles = []; shockwaves = []; particles = [];
    const iAmHost = MP.isHost();
    player.x = iAmHost ? 100 : VW - 100 - PLAYER_W;
    player.y = GROUND_Y - PLAYER_H;
    player.vx = 0; player.vy = 0; player.facing = iAmHost ? 1 : -1;
    player.maxHealth = PLAYER_MAX_HEALTH; player.health = player.maxHealth;
    player.maxEnergy = ENERGY_MAX; player.energy = player.maxEnergy;
    player.invuln = 1.2; player.shieldTime = 0; player.rapidTime = 0; player.overchargeTime = 0; player.magnetTime = 0; player.slowTime = 0; player.legendTime = 0; player.speedTime = 0; player.infEnergyTime = 0;
    player.activeCheckpoint = null; // arena has no checkpoints; also clears any stale one from single-player
    resetPlayer2();
    player2.x = iAmHost ? VW - 100 - PLAYER_W : 100;
    player2.y = GROUND_Y - PLAYER_H;
    player2.tx = player2.x; player2.ty = player2.y;
    updateHealthUI();
    updateEnergyUI();
    updateVersusHud();
    mpNextPowerupAt = performance.now() + rand(4000, 7000);
    spawnFloatText(VW / 2, 90, __t("vs.round", { n: mp.roundNumber }), "#ffd166");
    mp.roundActive = true;
  }

  function handleVersusRoundLoss() {
    if (mp.roundResolving) return;
    mp.roundResolving = true;
    mp.roundActive = false;
    mp.roundWins.peer++;
    MP.sendCtrl({ t: "roundLost" });
    showVersusRoundResult(false);
  }

  function showVersusRoundResult(won) {
    updateVersusHud();
    vibrate(won ? [20, 40, 20] : [60, 80]);
    spawnFloatText(VW / 2, VH / 2 - 30, won ? __t("vs.roundWon") : __t("vs.roundLost"), won ? "#5cff8a" : "#ff5c7a");
    const meWon = mp.roundWins.me >= mp.roundsToWin;
    const peerWon = mp.roundWins.peer >= mp.roundsToWin;
    const genAtResolve = levelGen;
    if (meWon || peerWon) {
      setTimeout(() => { if (genAtResolve === levelGen) endVersusMatch(meWon); }, 1800);
    } else {
      mp.roundNumber++;
      setTimeout(() => { if (mp.active && mp.mode === "versus" && genAtResolve === levelGen) startVersusRound(); }, 1800);
    }
  }

  function endVersusMatch(won) {
    spawnFloatText(VW / 2, VH / 2, won ? __t("vs.matchWon") : __t("vs.matchLost"), won ? "#ffd166" : "#ff5c7a");
    vibrate(won ? [50, 60, 50, 60, 120] : [80, 100]);
    const score = `${mp.roundWins.me}-${mp.roundWins.peer}`;
    setTimeout(() => {
      endMpSession(won ? __t("vs.endWon", { s: score }) : __t("vs.endLost", { s: score }));
    }, 2200);
  }

  function spawnVersusPowerup() {
    if (!MP.isHost() || !level || !level.powerups) return;
    const type = POWERUP_TYPES[Math.floor(rand(0, POWERUP_TYPES.length))];
    const x = rand(VW * 0.35, VW * 0.65);
    const y = GROUND_Y - rand(60, 220);
    const id = "pu" + (++mpPowerupIdCounter) + "-" + Date.now();
    level.powerups.push({ x, y, r: 14, type, id, collected: false });
    MP.sendCtrl({ t: "powerupSpawn", id, x, y, type });
    mpNextPowerupAt = performance.now() + rand(5000, 9000);
  }

  // ---------------------------------------------------------
  // CO-OP MODE (2 players, wave survival) — PHASE 3/4.
  // Reuses the exact same proven 2-peer WebRTC connection as Duel (host +
  // 1 guest), NOT the experimental up-to-20 star topology in
  // mp-room-net.js — that foundation isn't wired to any gameplay yet, and
  // bolting real-time co-op onto it in the same pass would be far riskier
  // than reusing the connection that's already known to work end-to-end.
  //
  // AUTHORITY MODEL: the host runs the real enemy-wave simulation locally
  // (the exact same updateEnemies()/damagePlayer() code single-player
  // already uses, completely untouched) and streams it to the guest, who
  // never runs enemy AI of their own (see the updateEnemies() call site
  // in update()) — only mirrors host's enemies and predicts hits locally
  // for instant feedback, corrected by the next host snapshot. This is
  // the same "client predicts, host corrects" pattern already used for
  // versus-mode hits (see the "optimistic local prediction" comments).
  // ---------------------------------------------------------
  function buildCoopArena() {
    // Same proven, always-reachable geometry as the versus arena (no gaps,
    // no procedural randomness — nothing to desync between host/guest).
    const length = VW * 1.3;
    return {
      length,
      startX: 100, startY: GROUND_Y - PLAYER_H,
      platforms: [
        { x: 0, y: GROUND_Y, w: length, h: 200, type: "ground" },
        { x: length * 0.5 - 80, y: GROUND_Y - 150, w: 160, h: 22, type: "static" },
        { x: length * 0.18 - 55, y: GROUND_Y - 240, w: 110, h: 22, type: "static" },
        { x: length * 0.82 - 55, y: GROUND_Y - 240, w: 110, h: 22, type: "static" }
      ],
      movers: [], traps: [], enemies: [], gems: [], totalGems: 0,
      powerups: [], goal: null, boss: null, checkpoints: [],
      theme: { hue: 145, get name() { return __t("theme.coop"); } }
    };
  }

  // Escalating enemy composition per wave — reuses the exact same enemy
  // object shapes buildLevel() creates (same fields updateEnemies() and
  // the renderer already know how to handle), just placed on the fixed
  // co-op arena instead of a procedurally generated level.
  function coopWaveComposition(waveNum) {
    const comps = [
      [{ type: "walker", count: 3 }],
      [{ type: "walker", count: 2 }, { type: "fast", count: 2 }],
      [{ type: "walker", count: 2 }, { type: "fast", count: 2 }, { type: "chaser", count: 1 }],
      [{ type: "fast", count: 3 }, { type: "chaser", count: 2 }],
      [{ type: "chaser", count: 2 }, { type: "flyer", count: 2 }, { type: "walker", count: 2 }]
    ];
    return comps[Math.min(waveNum, comps.length) - 1];
  }

  function buildCoopWaveEnemies(waveNum, playerCount) {
    const groundSeg = level.platforms.find(p => p.type === "ground");
    const scale = 1 + (waveNum - 1) * 0.18; // escalating difficulty per PHASE 6/16 test-matrix intent
    // More players → more enemies per wave, capped so a 20-player room
    // doesn't spawn an unreasonable swarm. Omitting playerCount (the old
    // 2-player call site) keeps the multiplier at 1x — unchanged behavior.
    const countMult = Math.min(4, Math.max(1, Math.ceil((playerCount || 2) / 2)));
    const enemies = [];
    let slot = 0;
    const comp = coopWaveComposition(waveNum);
    const totalCount = comp.reduce((s, c) => s + c.count * countMult, 0);
    for (const group of comp) {
      for (let i = 0; i < group.count * countMult; i++) {
        slot++;
        const ex = groundSeg.x + 220 + (slot / (totalCount + 1)) * (level.length - 440);
        if (group.type === "walker") {
          enemies.push({
            x: ex, y: GROUND_Y - 30, w: 30, h: 30,
            w0: ex - 140, w1: ex + 140,
            speed: 55 * scale, dir: Math.random() < 0.5 ? 1 : -1,
            health: Math.round(40 * scale), maxHealth: Math.round(40 * scale),
            damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "walker", hitFlash: 0
          });
        } else if (group.type === "fast") {
          enemies.push({
            x: ex, y: GROUND_Y - 24, w: 22, h: 24,
            w0: ex - 160, w1: ex + 160,
            speed: 160 * scale, dir: Math.random() < 0.5 ? 1 : -1,
            health: Math.round(22 * scale), maxHealth: Math.round(22 * scale),
            damage: 10, alive: true, type: "fast", hitFlash: 0, flipTimer: rand(0.4, 1.2)
          });
        } else if (group.type === "chaser") {
          enemies.push({
            x: ex, y: GROUND_Y - 34, w: 32, h: 34,
            w0: 0, w1: level.length,
            speed: 100 * scale, dir: 1,
            health: Math.round(60 * scale), maxHealth: Math.round(60 * scale),
            damage: 18, alive: true, type: "chaser", hitFlash: 0, aggroRange: 340
          });
        } else if (group.type === "flyer") {
          enemies.push({
            x: ex, y: GROUND_Y - rand(160, 260), w: 30, h: 24, baseY: GROUND_Y - rand(160, 260), t: rand(0, 10),
            speed: 95 * scale,
            health: Math.round(32 * scale), maxHealth: Math.round(32 * scale),
            damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "flyer", hitFlash: 0
          });
        }
      }
    }
    return enemies;
  }

  // ---------------------------------------------------------
  // SURVIVAL MODE — solo, endless waves. Reuses the exact same arena
  // (buildCoopArena) and wave-composition/escalation logic
  // (buildCoopWaveEnemies) the co-op mode already established, just
  // driven locally (no host/guest sync, no revive) and with no fixed
  // wave cap — it just keeps escalating until the player dies.
  // ---------------------------------------------------------
  // ---- Survival wave design -------------------------------------------
  // Enemy roster grows with the wave number (same unlock pacing as the
  // campaign levels), the head-count grows too (3 → 14 over the first
  // ~13 waves instead of being stuck at 6), and every 5th wave brings an
  // elite mini-boss. Co-op keeps using buildCoopWaveEnemies untouched —
  // this builder is survival-only, so nothing network-synced changes.
  const SURVIVAL_UNLOCK = { walker: 1, fast: 2, chaser: 3, shooter: 3, flyer: 4, shield: 4, mirror: 4, bomber: 5, trapper: 6, vacuum: 6, cloner: 7, thief: 8 };
  const SURVIVAL_WEIGHT = { walker: 5, fast: 4, chaser: 3, shooter: 2, flyer: 3, shield: 2, mirror: 1, bomber: 2, trapper: 1, vacuum: 1, cloner: 2, thief: 1 };
  const SURVIVAL_TYPE_CAP = { shield: 5, bomber: 4, mirror: 3, trapper: 3, vacuum: 3, cloner: 3, thief: 3 };
  const SURVIVAL_MAX_ENEMIES = 14;     // arena is only ~1.3 screens wide
  const SURVIVAL_MINIBOSS_EVERY = 5;

  function survivalIsMiniBossWave(wave) { return wave % SURVIVAL_MINIBOSS_EVERY === 0; }
  function survivalEnemyCount(wave) {
    return Math.min(SURVIVAL_MAX_ENEMIES, 3 + Math.floor((wave - 1) * 0.9));
  }

  function pickSurvivalTypes(wave, count) {
    const avail = Object.keys(SURVIVAL_UNLOCK).filter(t => SURVIVAL_UNLOCK[t] <= wave);
    const picked = [];
    // a type's first wave always features it, so the player meets it on purpose
    for (const t of avail) if (SURVIVAL_UNLOCK[t] === wave && picked.length < count) picked.push(t);
    let guard = 0;
    while (picked.length < count && guard++ < 300) {
      let total = 0;
      for (const t of avail) total += SURVIVAL_WEIGHT[t];
      let r = rand(0, total), choice = avail[0];
      for (const t of avail) { r -= SURVIVAL_WEIGHT[t]; if (r <= 0) { choice = t; break; } }
      const cap = SURVIVAL_TYPE_CAP[choice] || 99;
      if (picked.filter(x => x === choice).length >= cap) continue;
      picked.push(choice);
    }
    while (picked.length < count) picked.push("walker"); // everything capped: fall back to filler
    // shuffle so special types aren't always bunched at the same end of the arena
    for (let i = picked.length - 1; i > 0; i--) {
      const j = Math.floor(rand(0, i + 1));
      const tmp = picked[i]; picked[i] = picked[j]; picked[j] = tmp;
    }
    return picked;
  }

  function makeSurvivalEnemy(type, wave, ex) {
    const seg = level.platforms.find(p => p.type === "ground");
    const gy = seg.y;
    // health keeps growing forever (at half rate after wave 30); speed stops
    // at wave 20 so late waves get tougher, not unplayably fast
    const hp = wave <= 30 ? wave : 30 + (wave - 30) * 0.5;
    const sp = Math.min(wave, 20);
    const lo = seg.x + 10, hi = level.length - 50;
    const p0 = Math.max(lo, ex - 150), p1 = Math.min(hi, ex + 150);
    const dir = rand(0, 1) < 0.5 ? 1 : -1;
    switch (type) {
      case "walker":
        return { x: ex, y: gy - 30, w: 30, h: 30, w0: p0, w1: p1, speed: rand(50, 70) + sp * 10, dir,
          health: Math.round(40 + hp * 15), maxHealth: Math.round(40 + hp * 15),
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "walker", hitFlash: 0 };
      case "fast":
        return { x: ex, y: gy - 24, w: 22, h: 24, w0: p0, w1: p1, speed: rand(150, 190) + sp * 8, dir,
          health: Math.round(20 + hp * 8), maxHealth: Math.round(20 + hp * 8),
          damage: 10, alive: true, type: "fast", hitFlash: 0, flipTimer: rand(0.4, 1.2) };
      case "chaser":
        return { x: ex, y: gy - 34, w: 32, h: 34, w0: lo, w1: hi, speed: rand(90, 120) + sp * 8, dir: 1,
          health: Math.round(55 + hp * 18), maxHealth: Math.round(55 + hp * 18),
          damage: 18, alive: true, type: "chaser", hitFlash: 0, aggroRange: 340 };
      case "flyer": {
        const fy = gy - rand(160, 260);
        return { x: ex, y: fy, w: 30, h: 24, baseY: fy, t: rand(0, 10), speed: 90 + sp * 10,
          health: Math.round(30 + hp * 10), maxHealth: Math.round(30 + hp * 10),
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "flyer", hitFlash: 0 };
      }
      case "shooter":
        return { x: ex, y: gy - 30, w: 28, h: 30, w0: p0, w1: p1, speed: rand(25, 40), dir,
          health: Math.round(35 + hp * 10), maxHealth: Math.round(35 + hp * 10),
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "shooter", hitFlash: 0,
          range: 480, attackTimer: rand(0.5, 1.5) };
      case "shield":
        return { x: ex, y: gy - 34, w: 34, h: 34, w0: p0, w1: p1, speed: rand(40, 60), dir,
          health: Math.round(45 + hp * 12), maxHealth: Math.round(45 + hp * 12),
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "shield", hitFlash: 0,
          shielded: true, shieldBreakFx: 0, knockbackVX: 0, knockbackTime: 0 };
      case "vacuum":
        return { x: ex, y: gy - 40, w: 38, h: 40, w0: ex, w1: ex, speed: 0, dir: 1,
          health: Math.round(60 + hp * 10), maxHealth: Math.round(60 + hp * 10),
          damage: 8, alive: true, type: "vacuum", hitFlash: 0, t: 0 };
      case "bomber":
        return { x: ex, y: gy - 30, w: 30, h: 30, w0: p0, w1: p1, speed: rand(35, 55), dir,
          health: Math.round(30 + hp * 8), maxHealth: Math.round(30 + hp * 8),
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "bomber", hitFlash: 0,
          fuseTimer: 0, armed: false };
      case "cloner":
        return { x: ex, y: gy - 32, w: 32, h: 32, w0: p0, w1: p1, speed: rand(45, 65), dir,
          health: Math.round(50 + hp * 10), maxHealth: Math.round(50 + hp * 10),
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "cloner", hitFlash: 0, canSplit: true };
      case "trapper":
        return { x: ex, y: gy - 28, w: 28, h: 28, w0: p0, w1: p1, speed: rand(70, 90), dir,
          health: Math.round(25 + hp * 6), maxHealth: Math.round(25 + hp * 6),
          damage: 0, alive: true, type: "trapper", hitFlash: 0,
          dropTimer: rand(0.6, 1.4), dropsLeft: TRAPPER_MAX_DROPS };
      case "thief":
        return { x: ex, y: gy - 32, w: 30, h: 32, w0: lo, w1: hi, speed: rand(110, 140) + sp * 4, dir,
          health: Math.round(70 + hp * 12), maxHealth: Math.round(70 + hp * 12),
          damage: 14, alive: true, type: "thief", hitFlash: 0,
          state: "patrol", telegraph: 0, dashTimer: rand(0.8, 1.6),
          dashVX: 0, dashVY: 0, hasStolenBlast: false,
          dashesAttempted: 0, dashesLanded: 0, predictTime: 0.15 };
      case "mirror":
        return { x: ex, y: gy - 30, w: 28, h: 30, w0: p0, w1: p1, speed: rand(90, 120), dir,
          health: Math.round(22 + hp * 5), maxHealth: Math.round(22 + hp * 5),
          damage: ENEMY_TOUCH_DAMAGE, alive: true, type: "mirror", hitFlash: 0,
          nextBlastCheckIdx: blastPulseEvents.length };
    }
    return null;
  }

  function buildSurvivalWaveEnemies(wave) {
    const seg = level.platforms.find(p => p.type === "ground");
    const miniBoss = survivalIsMiniBossWave(wave);
    const total = survivalEnemyCount(wave);
    const normalCount = miniBoss ? Math.max(2, Math.ceil(total * 0.6)) : total;
    const types = pickSurvivalTypes(wave, normalCount);
    const enemies = [];
    for (let i = 0; i < types.length; i++) {
      // evenly spread along the arena, starting well away from the player's spawn
      const ex = seg.x + 260 + ((i + 0.5) / types.length) * (level.length - 520);
      const e = makeSurvivalEnemy(types[i], wave, ex);
      if (e) enemies.push(e);
    }
    if (miniBoss) {
      const eliteHealth = 300 + Math.min(wave, 40) * 22;
      enemies.push({
        x: seg.x + level.length * 0.6, y: seg.y - 60, w: 52, h: 60,
        w0: seg.x + 10, w1: level.length - 70,
        speed: 70 + Math.min(wave, 20) * 2, dir: -1,
        health: eliteHealth, maxHealth: eliteHealth,
        damage: 24, alive: true, type: "elite", hitFlash: 0,
        telegraph: 0, chargeVX: 0, attackTimer: rand(1, 2)
      });
    }
    return enemies;
  }

  function startSurvivalMode() {
    survivalMode = true;
    levelGen++;
    level = buildCoopArena();
    level.theme = { hue: 145, get name() { return __t("theme.surv"); } };
    camera.x = 0; camera.y = 0; overviewMode = false;
    projectiles = []; shockwaves = []; particles = [];
    // resetPlayer() also clears blastStolen / power-up timers / combo that the
    // old hand-rolled reset missed (a thief could carry the stolen blast over)
    resetPlayer();
    player.invuln = 1.2;
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    levelStartTime = performance.now();
    timeAttackElapsed = 0;
    levelNoDamage = true;
    usedCheckpointThisLevel = false;
    // 0 is also the tutorial / Sing Mode marker; that is harmless here
    // (survival never reaches triggerLevelComplete and has its own
    // retry/restart paths) but code that cares must test survivalMode first.
    currentLevelNum = 0;
    const li = document.getElementById("levelIndicator");
    if (li) li.textContent = __t("sv.label");
    updateHealthUI(); updateEnergyUI(); updateScoreUI(); updateGemUI();
    state = STATE.PLAYING;
    showScreen(null);
    updateSpecialModeBadge();
    spawnSurvivalWave(1);
  }

  function spawnSurvivalWave(waveNum) {
    survivalWave = waveNum;
    survivalWaveState = "active";
    level.traps = [];           // clear the previous wave's trapper traps
    level.enemies = buildSurvivalWaveEnemies(waveNum);
    const boss = survivalIsMiniBossWave(waveNum);
    spawnFloatText(VW / 2, 90, boss ? __t("sv.waveBoss", { n: waveNum }) : __t("sv.waveNormal", { n: waveNum }), boss ? "#ff5c7a" : "#ffd166");
    vibrate(boss ? [30, 40, 60] : 20);
    updateSurvivalHud();
  }

  function updateSurvivalHud(remainingOverride) {
    const el = document.getElementById("survivalWaveIndicator");
    if (!el) return;
    if (!survivalMode) { el.classList.add("hidden"); return; }
    const remaining = remainingOverride !== undefined ? remainingOverride
      : (level.enemies ? level.enemies.filter(e => e.alive).length : 0);
    el.textContent = __t("sv.hud", { icon: survivalIsMiniBossWave(survivalWave) ? "👹" : "🌊", w: survivalWave, r: remaining, b: saveData.survivalBestWave });
    el.classList.remove("hidden");
  }

  // Host-equivalent progress check, but local/solo: no networking, no
  // fixed total — a cleared wave just spawns a harder one after a short
  // breather, forever.
  function updateSurvivalWaveProgress(dt) {
    if (survivalWaveState !== "active" || !level.enemies) return;
    const remaining = level.enemies.filter(e => e.alive).length;
    updateSurvivalHud(remaining);
    if (remaining === 0 && level.enemies.length > 0) {
      survivalWaveState = "transition";
      if (survivalWave > saveData.survivalBestWave) { saveData.survivalBestWave = survivalWave; writeSave(); }
      spawnFloatText(VW / 2, VH / 2 - 40, __t("wave.done", { n: survivalWave }), "#5cff8a");
      const genAtClear = levelGen;
      setTimeout(() => {
        if (genAtClear !== levelGen || !survivalMode) return;
        spawnSurvivalWave(survivalWave + 1);
      }, 1500);
    }
  }

  // Called from damagePlayer() when the player dies while survivalMode is
  // active — ends the run, banks the best-wave record + an upgrade-point
  // reward scaled by how far the player got, and shows the result screen.
  function endSurvivalRun() {
    survivalWaveState = "idle";
    if (survivalWave > saveData.survivalBestWave) { saveData.survivalBestWave = survivalWave; }
    const earned = Math.max(1, survivalWave * 2);
    saveData.upgradePoints += earned;
    writeSave();
    const resultEl = document.getElementById("survivalResultText");
    if (resultEl) {
      resultEl.textContent = __t("sv.result", { w: survivalWave, b: saveData.survivalBestWave, e: earned });
    }
    sfx.gameover();
    showScreen("survivalResultScreen");
  }

  function startCoopMatch() {
    mp.mode = "coop";
    mp.coopTransport = "duel";
    mp.active = true;
    mp.coopWave = 1;
    mp.coopWaveState = "active";
    mp.coopReviveProgress = 0;
    coopReviveTimer = 0;
    localEmoteIcon = null; peerEmoteIcon = null;
    document.getElementById("mpPingIndicator").classList.remove("hidden");
    document.getElementById("mpEmoteWrap").classList.remove("hidden");
    document.getElementById("statsWrap").classList.add("hidden");
    document.getElementById("centerStats").classList.add("hidden");
    levelGen++;
    level = buildCoopArena();
    camera.x = 0; camera.y = 0; overviewMode = false;
    projectiles = []; shockwaves = []; particles = [];
    const iAmHost = MP.isHost();
    player.x = iAmHost ? level.startX : level.startX + 120;
    player.y = level.startY;
    player.vx = 0; player.vy = 0; player.facing = 1;
    player.maxHealth = effMaxHealth(); player.health = player.maxHealth;
    player.maxEnergy = effMaxEnergy(); player.energy = player.maxEnergy;
    player.invuln = 1.2; player.down = false; player.activeCheckpoint = null;
    resetPlayer2();
    player2.x = iAmHost ? level.startX + 120 : level.startX;
    player2.y = level.startY; player2.tx = player2.x; player2.ty = player2.y;
    updateHealthUI(); updateEnergyUI();
    state = STATE.PLAYING;
    showScreen(null);
    spawnFloatText(VW / 2, 90, __t("coop.title"), "#5cff8a");
    if (iAmHost) startCoopWave(1);
    else level.enemies = []; // guest waits for host's first waveStart/cw broadcast
    updateCoopHud();
  }

  function startCoopWave(waveNum) {
    if (!MP.isHost()) return;
    mp.coopWave = waveNum;
    mp.coopWaveState = "active";
    level.enemies = buildCoopWaveEnemies(waveNum);
    mp.coopEnemiesRemaining = level.enemies.length;
    MP.sendCtrl({ t: "waveStart", wave: waveNum, enemies: level.enemies.map(coopEnemySnapshot) });
    spawnFloatText(VW / 2, 90, __t("wave.of", { n: waveNum, t: mp.coopTotalWaves }), "#ffd166");
    vibrate(20);
    updateCoopHud();
  }

  // Host-only: watches for a fully-cleared wave and advances the mission.
  function updateCoopWaveProgress() {
    if (!(MP.isHost() && mp.active && mp.mode === "coop" && mp.coopWaveState === "active")) return;
    const remaining = level.enemies.filter(e => e.alive).length;
    mp.coopEnemiesRemaining = remaining;
    if (remaining === 0 && level.enemies.length > 0) {
      mp.coopWaveState = "transition";
      const doneWave = mp.coopWave;
      MP.sendCtrl({ t: "waveCleared", wave: doneWave });
      spawnFloatText(VW / 2, VH / 2 - 40, __t("wave.done", { n: doneWave }), "#5cff8a");
      const genAtClear = levelGen;
      setTimeout(() => {
        if (genAtClear !== levelGen || !(mp.active && mp.mode === "coop")) return;
        if (doneWave >= mp.coopTotalWaves) {
          mp.coopWaveState = "victory";
          MP.sendCtrl({ t: "coopVictory" });
          endCoopMatch(true);
        } else {
          startCoopWave(doneWave + 1);
        }
      }, 1800);
    }
  }

  function enterCoopDown() {
    player.down = true;
    player.vx = 0; player.vy = 0;
    player.invuln = 999;
    input.blast = false; input.blastHeld = false; input.pulseHeld = false;
    spawnFloatText(player.x + player.w / 2, player.y - 20, __t("coop.fell"), "#ff5c7a");
    vibrate([50, 50, 50]);
    updateCoopHud();
  }

  // Runs every frame in co-op: handles reviving a downed teammate (I'm the
  // reviver) and, host-side only, detects the shared fail condition (both
  // players down at once).
  function updateCoopRevive(dt) {
    if (!(mp.active && mp.mode === "coop")) return;
    if (!player.down && player2.connected && player2.down) {
      const d = Math.hypot((player.x + player.w / 2) - (player2.x + player2.w / 2), (player.y + player.h / 2) - (player2.y + player2.h / 2));
      if (d < COOP_REVIVE_RADIUS) {
        coopReviveTimer += dt;
        const prog = clamp(coopReviveTimer / COOP_REVIVE_TIME, 0, 1);
        coopReviveProgressSendAccum += dt;
        if (coopReviveProgressSendAccum > 0.15) { coopReviveProgressSendAccum = 0; MP.sendCtrl({ t: "revProg", v: prog }); }
        if (coopReviveTimer >= COOP_REVIVE_TIME) {
          MP.sendCtrl({ t: "revived" });
          coopReviveTimer = 0;
          spawnFloatText(player2.x + player2.w / 2, player2.y - 20, __t("coop.saved"), "#5cff8a");
          vibrate([20, 30, 20]);
        }
      } else if (coopReviveTimer > 0) {
        coopReviveTimer = 0;
        coopReviveProgressSendAccum = 0;
        MP.sendCtrl({ t: "revProg", v: 0 });
      }
    } else if (coopReviveTimer > 0) {
      // BUGFIX (revive interruption): this branch fires whenever a revive
      // was in progress and stopped being valid for any reason OTHER than
      // moving out of range (the reviver themselves got downed, or the
      // partner disconnected) — it used to reset the local timer but never
      // tell the downed partner, so their revive progress bar stayed stuck
      // showing whatever percentage they'd last received instead of
      // reflecting that the attempt was actually interrupted.
      coopReviveTimer = 0;
      coopReviveProgressSendAccum = 0;
      MP.sendCtrl({ t: "revProg", v: 0 });
    }
    // Shared fail condition — host is the sole authority on this to avoid
    // both sides racing to declare failure independently.
    if (MP.isHost() && player.down && player2.connected && player2.down && mp.coopWaveState !== "defeat" && mp.coopWaveState !== "victory") {
      mp.coopWaveState = "defeat";
      MP.sendCtrl({ t: "coopFail" });
      endCoopMatch(false);
    }
    updateCoopHud();
  }

  // Guests never run updateEnemies() in co-op (that would make them a
  // second, conflicting authority over enemy state) — but they still need
  // to take contact damage from the host-driven enemies they can see.
  function updateCoopGuestContact() {
    if (!(mp.active && mp.mode === "coop" && !MP.isHost()) || player.down) return;
    for (const e of level.enemies) {
      if (!e.alive) continue;
      if (aabb(player, e)) { damagePlayer(e.damage || ENEMY_TOUCH_DAMAGE, false); break; }
    }
  }

  function endCoopMatch(won) {
    if (!(mp.active && mp.mode === "coop")) return;
    mp.coopWaveState = won ? "victory" : "defeat";
    spawnFloatText(VW / 2, VH / 2, won ? __t("coop.winFloat") : __t("coop.loseFloat"), won ? "#ffd166" : "#ff5c7a");
    vibrate(won ? [50, 60, 50, 60, 120] : [80, 100, 80]);
    const genAtEnd = levelGen;
    setTimeout(() => {
      if (genAtEnd !== levelGen) return;
      endMpSession(won ? __t("coop.winEnd") : __t("coop.loseEnd"));
    }, 2200);
  }

  function updateCoopHud() {
    const wrap = document.getElementById("coopHud");
    if (!wrap) return;
    if (!(mp.active && mp.mode === "coop")) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    const waveEl = document.getElementById("coopWaveText");
    const remEl = document.getElementById("coopEnemiesText");
    if (waveEl) waveEl.textContent = __t("wave.hud", { n: mp.coopWave, t: mp.coopTotalWaves });
    if (remEl) remEl.textContent = __t("enemies.left", { n: mp.coopEnemiesRemaining });
    const downedWrap = document.getElementById("coopDownWrap");
    if (downedWrap) {
      if (player.down) {
        downedWrap.classList.remove("hidden");
        const fill = document.getElementById("coopReviveFill");
        if (fill) fill.style.width = clamp(mp.coopReviveProgress, 0, 1) * 100 + "%";
      } else {
        downedWrap.classList.add("hidden");
      }
    }
  }

  // ---------------------------------------------------------
  // CO-OP — N PLAYERS (PHASE 3/4 expansion, up to 20) — the exact same
  // wave-survival design as the 2-player version above (same arena
  // builder, same wave compositions, same escalating-health enemies),
  // ported onto mp-room-net.js's host-relay star topology instead of
  // the 2-peer mp.js connection, so more than 2 people can play
  // together. Revive and the shared fail condition are the one real
  // behavior change: they loop over every connected remotePlayers
  // mirror instead of assuming a single player2.
  // ---------------------------------------------------------
  let coopSyncAccum = 0;

  function startRoomCoopMatch(info) {
    mp.mode = "coop";
    mp.coopTransport = "room";
    mp.active = true;
    mp.roomNetRoomRef = info.roomRef; mp.roomNetIsHost = !!info.isHost;
    mp.coopWave = 1;
    mp.coopTotalWaves = 5;
    mp.coopWaveState = "active";
    mp.coopReviveProgress = 0;
    coopReviveTimer = 0;
    coopReviveProgressSendAccum = 0;
    coopSyncAccum = 0;
    localPeerId = info.myId;
    ffaIsHost = !!info.isHost;
    remotePlayers = {};
    hostRoomRawStates = {};
    myFfaName = (info.roster[info.myId] && info.roster[info.myId].name) || __t("common.player");
    myFfaTeam = null;

    const ids = Object.keys(info.roster).sort();
    const myIndex = ids.indexOf(info.myId);
    const playerCount = ids.length;
    level = buildCoopArena();
    if (playerCount > 2) level.length = Math.max(level.length, VW * (0.8 + playerCount * 0.35));
    const spawns = [];
    for (let i = 0; i < playerCount; i++) spawns.push(90 + (i * (level.length - 180)) / (Math.max(playerCount, 2) - 1 || 1));

    camera.x = 0; camera.y = 0; overviewMode = false;
    projectiles = []; shockwaves = []; particles = [];
    player.x = spawns[myIndex] !== undefined ? spawns[myIndex] : level.startX;
    player.y = level.startY;
    player.vx = 0; player.vy = 0; player.facing = 1;
    player.maxHealth = effMaxHealth(); player.health = player.maxHealth;
    player.maxEnergy = effMaxEnergy(); player.energy = player.maxEnergy;
    player.invuln = 1.2; player.down = false; player.activeCheckpoint = null;

    ids.forEach((id, idx) => {
      if (id === info.myId) return;
      const mirror = makeRemoteMirror((info.roster[id] && info.roster[id].name) || __t("common.player"), null);
      mirror.x = spawns[idx] !== undefined ? spawns[idx] : level.startX;
      mirror.y = level.startY; mirror.tx = mirror.x; mirror.ty = mirror.y;
      mirror.down = false;
      remotePlayers[id] = mirror;
    });

    updateHealthUI(); updateEnergyUI();
    state = STATE.PLAYING;
    showScreen(null);
    document.getElementById("mpPingIndicator").classList.remove("hidden");
    spawnFloatText(VW / 2, 90, __t("coop.title"), "#5cff8a");

    if (ffaIsHost) {
      MPRoomNet.hostInit(info.roomRef, info.myId);
      MPRoomNet.onPeerJoin(() => updateCoopHud());
      MPRoomNet.onPeerLeave((id) => {
        if (remotePlayers[id]) { remotePlayers[id].connected = false; remotePlayers[id].down = true; }
        delete hostRoomRawStates[id];
        updateCoopHud();
        checkRoomCoopWipe();
      });
      MPRoomNet.onPeerState((id, obj) => { hostRoomRawStates[id] = obj; });
      MPRoomNet.onPeerCtrl((id, obj) => { handleRoomCoopHostCtrl(id, obj); });
      MPRoomNet.hostConnectToAll(ids.filter((id) => id !== info.myId));
      startRoomCoopWave(1, playerCount);
    } else {
      level.enemies = [];
      MPRoomNet.guestInit(info.roomRef, info.myId);
      MPRoomNet.onHostState((obj) => applyRoomCoopWorldState(obj));
      MPRoomNet.onHostCtrl((obj) => handleRoomCoopGuestCtrl(obj));
      MPRoomNet.onHostConn((connState) => {
        if (connState === "lost") endMpSession(__t("net.hostLost"));
      });
    }
    updateCoopHud();
  }

  function startRoomCoopWave(waveNum, playerCount) {
    if (!ffaIsHost) return;
    mp.coopWave = waveNum;
    mp.coopWaveState = "active";
    level.enemies = buildCoopWaveEnemies(waveNum, playerCount || (1 + Object.keys(remotePlayers).length));
    mp.coopEnemiesRemaining = level.enemies.length;
    MPRoomNet.hostBroadcastCtrl({ t: "waveStart", wave: waveNum, enemies: level.enemies.map(coopEnemySnapshot) });
    spawnFloatText(VW / 2, 90, __t("wave.of", { n: waveNum, t: mp.coopTotalWaves }), "#ffd166");
    vibrate(20);
    updateCoopHud();
  }

  function applyRoomCoopWorldState(obj) {
    if (!(mp.active && mp.mode === "coop" && mp.coopTransport === "room")) return;
    if (obj.players) {
      Object.keys(obj.players).forEach((id) => {
        if (id === localPeerId) return;
        const s = obj.players[id];
        let mirror = remotePlayers[id];
        if (!mirror) { mirror = makeRemoteMirror(s.name, null); remotePlayers[id] = mirror; }
        mirror.connected = true;
        applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
        mirror.facing = s.facing; mirror.health = s.health; mirror.maxHealth = s.maxHealth;
        mirror.down = !!s.down; mirror.blastFx = s.blastFx; mirror.invuln = s.invuln;
        if (s.name) mirror.name = s.name;
      });
    }
    if (obj.enemies && level && level.enemies) {
      for (let k = 0; k < obj.enemies.length; k++) {
        if (level.enemies[k]) Object.assign(level.enemies[k], obj.enemies[k]);
        else level.enemies[k] = Object.assign({}, obj.enemies[k]);
      }
      mp.coopEnemiesRemaining = obj.remaining;
    }
    updateCoopHud();
  }

  function updateRoomCoopSync(dt) {
    if (!(mp.active && mp.mode === "coop" && mp.coopTransport === "room")) return;
    coopSyncAccum += dt;
    if (coopSyncAccum < roomSyncInterval()) return;
    coopSyncAccum = 0;
    const mySnap = {
      name: myFfaName, x: Math.round(player.x), y: Math.round(player.y), vx: Math.round(player.vx), vy: Math.round(player.vy),
      facing: player.facing, health: Math.round(player.health), maxHealth: player.maxHealth,
      down: player.down, blastFx: player.blastFx, invuln: player.invuln
    };
    if (ffaIsHost) {
      const players = Object.assign({}, hostRoomRawStates);
      Object.assign(mySnap, fireFields()); players[localPeerId] = mySnap;
      const payload = { players };
      if (level.enemies) { payload.enemies = level.enemies.map(coopEnemySnapshot); payload.remaining = mp.coopEnemiesRemaining; }
      MPRoomNet.hostBroadcastState(payload);
      Object.keys(hostRoomRawStates).forEach((id) => {
        const s = hostRoomRawStates[id];
        let mirror = remotePlayers[id];
        if (!mirror) { mirror = makeRemoteMirror(s.name, null); remotePlayers[id] = mirror; }
        mirror.connected = true;
        applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
        mirror.facing = s.facing; mirror.health = s.health; mirror.maxHealth = s.maxHealth;
        mirror.down = !!s.down; mirror.blastFx = s.blastFx; mirror.invuln = s.invuln;
        if (s.name) mirror.name = s.name;
      });
    } else {
      Object.assign(mySnap, fireFields()); MPRoomNet.guestSendState(mySnap);
    }
    updateCoopHud();
  }

  function sendRoomCoopEnemyHit(i, dmg) {
    if (ffaIsHost) return;
    MPRoomNet.guestSendCtrl({ t: "enemyHit", i, dmg });
  }

  // Host-only: watches for a fully-cleared wave and advances the mission.
  function updateRoomCoopWaveProgress() {
    if (!(ffaIsHost && mp.active && mp.mode === "coop" && mp.coopTransport === "room" && mp.coopWaveState === "active")) return;
    const remaining = level.enemies.filter(e => e.alive).length;
    mp.coopEnemiesRemaining = remaining;
    if (remaining === 0 && level.enemies.length > 0) {
      mp.coopWaveState = "transition";
      const doneWave = mp.coopWave;
      MPRoomNet.hostBroadcastCtrl({ t: "waveCleared", wave: doneWave });
      spawnFloatText(VW / 2, VH / 2 - 40, __t("wave.done", { n: doneWave }), "#5cff8a");
      const genAtClear = levelGen;
      setTimeout(() => {
        if (genAtClear !== levelGen || !(mp.active && mp.mode === "coop" && mp.coopTransport === "room")) return;
        if (doneWave >= mp.coopTotalWaves) {
          mp.coopWaveState = "victory";
          MPRoomNet.hostBroadcastCtrl({ t: "coopVictory" });
          endCoopMatch(true);
        } else {
          startRoomCoopWave(doneWave + 1, 1 + Object.keys(remotePlayers).length);
        }
      }, 1800);
    }
  }

  // Every frame: try to revive the NEAREST downed teammate within range
  // (loops over every connected remote player instead of the single
  // player2 the 2-player version above checks).
  function updateRoomCoopRevive(dt) {
    if (!(mp.active && mp.mode === "coop" && mp.coopTransport === "room")) return;
    if (player.down) {
      if (coopReviveTimer > 0) coopReviveTimer = 0;
    } else {
      let nearestId = null, nearestDist = Infinity;
      Object.keys(remotePlayers).forEach((id) => {
        const rp = remotePlayers[id];
        if (!rp.connected || !rp.down) return;
        const d = Math.hypot((player.x + player.w / 2) - (rp.x + PLAYER_W / 2), (player.y + player.h / 2) - (rp.y + PLAYER_H / 2));
        if (d < nearestDist) { nearestDist = d; nearestId = id; }
      });
      if (nearestId && nearestDist < COOP_REVIVE_RADIUS) {
        coopReviveTimer += dt;
        const prog = clamp(coopReviveTimer / COOP_REVIVE_TIME, 0, 1);
        coopReviveProgressSendAccum += dt;
        if (coopReviveProgressSendAccum > 0.15) {
          coopReviveProgressSendAccum = 0;
          if (ffaIsHost) MPRoomNet.hostSendCtrlTo(nearestId, { t: "revProg", v: prog });
          else MPRoomNet.guestSendCtrl({ t: "revProgReport", targetId: nearestId, v: prog });
        }
        if (coopReviveTimer >= COOP_REVIVE_TIME) {
          if (ffaIsHost) MPRoomNet.hostSendCtrlTo(nearestId, { t: "revived" });
          else MPRoomNet.guestSendCtrl({ t: "revivedReport", targetId: nearestId });
          coopReviveTimer = 0;
          const rp = remotePlayers[nearestId];
          spawnFloatText(rp.x + PLAYER_W / 2, rp.y - 20, __t("coop.saved"), "#5cff8a");
          vibrate([20, 30, 20]);
        }
      } else if (coopReviveTimer > 0) {
        coopReviveTimer = 0;
        coopReviveProgressSendAccum = 0;
      }
    }
    if (ffaIsHost) checkRoomCoopWipe();
    updateCoopHud();
  }

  function handleRoomCoopHostCtrl(fromId, obj) {
    if (!(mp.active && mp.mode === "coop" && mp.coopTransport === "room")) return;
    if (obj.t === "enemyHit") {
      const e = level.enemies && level.enemies[obj.i];
      if (e && e.alive) {
        e.health -= obj.dmg;
        e.hitFlash = 0.15;
        if (e.health <= 0) {
          e.health = 0; e.alive = false;
          spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#ff9142", 16, 220, 0.5);
          registerKill(SCORE_ENEMY, e.x + e.w / 2, e.y, "#ff9142");
        }
      }
    } else if (obj.t === "revProgReport") {
      // relay a guest-to-guest revive-progress ping through the host
      if (obj.targetId === localPeerId) mp.coopReviveProgress = obj.v;
      else MPRoomNet.hostSendCtrlTo(obj.targetId, { t: "revProg", v: obj.v });
    } else if (obj.t === "revivedReport") {
      if (obj.targetId === localPeerId) applyRoomCoopRevive();
      else MPRoomNet.hostSendCtrlTo(obj.targetId, { t: "revived" });
    }
  }

  function handleRoomCoopGuestCtrl(obj) {
    if (!(mp.active && mp.mode === "coop" && mp.coopTransport === "room")) return;
    if (obj.t === "waveStart") {
      mp.coopWave = obj.wave;
      mp.coopWaveState = "active";
      level.enemies = obj.enemies.map(e => Object.assign({}, e));
      mp.coopEnemiesRemaining = level.enemies.filter(e => e.alive).length;
      spawnFloatText(VW / 2, 90, __t("wave.of", { n: obj.wave, t: mp.coopTotalWaves }), "#ffd166");
      vibrate(20);
      updateCoopHud();
    } else if (obj.t === "waveCleared") {
      spawnFloatText(VW / 2, VH / 2 - 40, __t("wave.done", { n: obj.wave }), "#5cff8a");
    } else if (obj.t === "revProg") {
      mp.coopReviveProgress = obj.v;
    } else if (obj.t === "revived") {
      applyRoomCoopRevive();
    } else if (obj.t === "coopVictory") {
      endCoopMatch(true);
    } else if (obj.t === "coopFail") {
      endCoopMatch(false);
    }
  }

  function applyRoomCoopRevive() {
    if (!player.down) return;
    player.down = false;
    player.health = Math.round(player.maxHealth * 0.4);
    player.invuln = 1.2;
    mp.coopReviveProgress = 0;
    spawnFloatText(player.x + player.w / 2, player.y - 30, __t("coop.rescued"), "#5cff8a");
    vibrate([30, 40, 30]);
  }

  // Host-only shared fail condition: every connected player is down.
  function checkRoomCoopWipe() {
    if (!(ffaIsHost && mp.active && mp.mode === "coop" && mp.coopTransport === "room" && mp.coopWaveState !== "defeat" && mp.coopWaveState !== "victory")) return;
    const totalKnown = 1 + Object.keys(remotePlayers).length;
    if (totalKnown <= 1) return;
    const anyoneUp = !player.down || Object.values(remotePlayers).some(rp => rp.connected && !rp.down);
    if (!anyoneUp) {
      mp.coopWaveState = "defeat";
      MPRoomNet.hostBroadcastCtrl({ t: "coopFail" });
      endCoopMatch(false);
    }
  }

  // Guests never run updateEnemies() in the N-player co-op either — same
  // reasoning as the 2-player version's updateCoopGuestContact() above.
  function updateRoomCoopGuestContact() {
    if (!(mp.active && mp.mode === "coop" && mp.coopTransport === "room" && !ffaIsHost) || player.down) return;
    for (const e of level.enemies) {
      if (!e.alive) continue;
      if (aabb(player, e)) { damagePlayer(e.damage || ENEMY_TOUCH_DAMAGE, false); break; }
    }
  }


  // host-relay star topology. Team mode reuses this same skeleton with
  // one extra layer (team assignment + friendly-fire check + team-based
  // win condition) instead of being a separate system.
  //
  // Guests can't talk to each other directly in a star topology, so the
  // HOST is the relay for both world-state (positions/health) AND combat
  // (a guest who lands a hit tells the host, the host either applies it
  // directly if it owns the target, or forwards it to whichever guest
  // does) — the same "each side is authoritative over its own health"
  // rule Duel already uses, just relayed through one extra hop.
  // ---------------------------------------------------------
  function makeRemoteMirror(name, team) {
    return {
      name: name || __t("common.player"), team: team || null,
      x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0, facing: 1,
      health: 100, maxHealth: 100, alive: true, connected: false,
      blastFx: 0, invuln: 0
    };
  }

  function buildRoomArena(n) {
    const length = Math.max(VW * 1.4, VW * (0.55 + n * 0.32));
    const segs = Math.max(n, 2);
    const spawns = [];
    for (let i = 0; i < segs; i++) spawns.push(90 + (i * (length - 180)) / (segs - 1 || 1));
    return {
      length, startX: spawns[0], startY: GROUND_Y - PLAYER_H, spawns,
      platforms: [
        { x: 0, y: GROUND_Y, w: length, h: 200, type: "ground" },
        { x: length * 0.33 - 70, y: GROUND_Y - 150, w: 140, h: 22, type: "static" },
        { x: length * 0.66 - 70, y: GROUND_Y - 220, w: 140, h: 22, type: "static" }
      ],
      movers: [], traps: [], enemies: [], gems: [], totalGems: 0,
      powerups: [], goal: null, boss: null, checkpoints: [],
      theme: { hue: 5, get name() { return __t("theme.ffa"); } }
    };
  }

  // info = { roomRef, myId, isHost, roster: {id: {name}}, mode: "ffa"|"team" }
  function startRoomPvpMatch(info) {
    mp.mode = info.mode; // "ffa" or "team"
    mp.active = true;
    mp.roomNetRoomRef = info.roomRef; mp.roomNetIsHost = !!info.isHost;
    if (DEBUG) debugRoomId = (info.roomRef && info.roomRef.key) || null;
    mp.ffaAlive = true;
    mp.ffaOver = false;
    localPeerId = info.myId;
    ffaIsHost = !!info.isHost;
    remotePlayers = {};
    hostRoomRawStates = {};
    ffaSyncAccum = 0;
    myFfaName = (info.roster[info.myId] && info.roster[info.myId].name) || __t("common.player");

    const ids = Object.keys(info.roster).sort();
    // Team assignment: deterministic from the SAME sorted roster every
    // client already has (via Firebase), so no extra network round-trip
    // is needed for everyone to agree on who's on which team.
    const teamOf = {};
    if (info.mode === "team") ids.forEach((id, i) => { teamOf[id] = (i % 2 === 0) ? "A" : "B"; });
    myFfaTeam = info.mode === "team" ? teamOf[info.myId] : null;

    // BUGFIX (Team spawn locations): spawn slots used to be handed out in
    // plain sorted-id order, which — combined with the A/B/A/B team
    // assignment right above — interleaved the two teams along the arena
    // (A,B,A,B,...) instead of grouping them. Every player landed right
    // next to an enemy at the whistle, and never near their own teammate.
    // For Team mode, sort by team first so team A gets the first
    // contiguous block of spawn slots and team B gets the rest; FFA has
    // no teams, so its order is untouched.
    const spawnOrderIds = info.mode === "team"
      ? ids.slice().sort((a, b) => {
          if (teamOf[a] !== teamOf[b]) return teamOf[a] < teamOf[b] ? -1 : 1;
          return a < b ? -1 : 1;
        })
      : ids;
    const myIndex = spawnOrderIds.indexOf(info.myId);

    level = buildRoomArena(ids.length);
    camera.x = 0; camera.y = 0; overviewMode = false;
    projectiles = []; shockwaves = []; particles = [];
    player.x = level.spawns[myIndex] !== undefined ? level.spawns[myIndex] : level.startX;
    player.y = level.startY;
    player.vx = 0; player.vy = 0; player.facing = 1;
    player.maxHealth = effMaxHealth(); player.health = player.maxHealth;
    player.maxEnergy = effMaxEnergy(); player.energy = player.maxEnergy;
    player.invuln = 1.2; player.down = false; player.activeCheckpoint = null;

    ids.forEach((id) => {
      if (id === info.myId) return;
      const spawnIdx = spawnOrderIds.indexOf(id);
      const mirror = makeRemoteMirror((info.roster[id] && info.roster[id].name) || __t("common.player"), teamOf[id] || null);
      mirror.x = level.spawns[spawnIdx] !== undefined ? level.spawns[spawnIdx] : level.startX;
      mirror.y = level.startY; mirror.tx = mirror.x; mirror.ty = mirror.y;
      remotePlayers[id] = mirror;
    });


    updateHealthUI(); updateEnergyUI();
    state = STATE.PLAYING;
    showScreen(null);
    document.getElementById("mpPingIndicator").classList.remove("hidden");
    spawnFloatText(VW / 2, 90, info.mode === "team" ? __t("ffa.team") : __t("ffa.all"), "#ff8a3d");

    if (ffaIsHost) {
      MPRoomNet.hostInit(info.roomRef, info.myId);
      MPRoomNet.onPeerJoin(() => updateFfaHud());
      MPRoomNet.onPeerLeave((id) => {
        if (remotePlayers[id]) { remotePlayers[id].connected = false; remotePlayers[id].alive = false; }
        delete hostRoomRawStates[id];
        updateFfaHud();
        checkFfaWinCondition();
      });
      MPRoomNet.onPeerState((id, obj) => { hostRoomRawStates[id] = obj; });
      MPRoomNet.onPeerCtrl((id, obj) => { handleFfaHostCtrl(id, obj); });
      MPRoomNet.hostConnectToAll(ids.filter((id) => id !== info.myId));
    } else {
      MPRoomNet.guestInit(info.roomRef, info.myId);
      MPRoomNet.onHostState((obj) => applyFfaWorldState(obj));
      MPRoomNet.onHostCtrl((obj) => handleFfaGuestCtrl(obj));
      MPRoomNet.onHostConn((connState) => {
        if (connState === "lost") endMpSession(__t("net.hostLost"));
      });
    }
    updateFfaHud();
  }

  function applyFfaWorldState(obj) {
    if (!(mp.active && (mp.mode === "ffa" || mp.mode === "team")) || !obj.players) return;
    Object.keys(obj.players).forEach((id) => {
      if (id === localPeerId) return;
      const s = obj.players[id];
      let mirror = remotePlayers[id];
      if (!mirror) { mirror = makeRemoteMirror(s.name, s.team); remotePlayers[id] = mirror; }
      mirror.connected = true;
      applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
      mirror.facing = s.facing; mirror.health = s.health; mirror.maxHealth = s.maxHealth;
      mirror.alive = s.alive; mirror.blastFx = s.blastFx; mirror.invuln = s.invuln;
      if (s.name) mirror.name = s.name;
      if (s.team) mirror.team = s.team;
    });
    updateFfaHud();
  }

  function updateFfaSync(dt) {
    if (!(mp.active && (mp.mode === "ffa" || mp.mode === "team"))) return;
    ffaSyncAccum += dt;
    if (ffaSyncAccum < roomSyncInterval()) return;
    ffaSyncAccum = 0;
    const mySnap = {
      name: myFfaName, team: myFfaTeam, x: Math.round(player.x), y: Math.round(player.y), vx: Math.round(player.vx), vy: Math.round(player.vy),
      facing: player.facing, health: Math.round(player.health), maxHealth: player.maxHealth,
      alive: mp.ffaAlive, blastFx: player.blastFx, invuln: player.invuln
    };
    if (ffaIsHost) {
      const players = Object.assign({}, hostRoomRawStates);
      Object.assign(mySnap, fireFields()); players[localPeerId] = mySnap;
      MPRoomNet.hostBroadcastState({ players });
      Object.keys(hostRoomRawStates).forEach((id) => {
        const s = hostRoomRawStates[id];
        let mirror = remotePlayers[id];
        if (!mirror) { mirror = makeRemoteMirror(s.name, s.team); remotePlayers[id] = mirror; }
        mirror.connected = true;
        applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
        mirror.facing = s.facing; mirror.health = s.health; mirror.maxHealth = s.maxHealth;
        mirror.alive = s.alive; mirror.blastFx = s.blastFx; mirror.invuln = s.invuln;
        if (s.name) mirror.name = s.name;
      });
      checkFfaWinCondition();
    } else {
      Object.assign(mySnap, fireFields()); MPRoomNet.guestSendState(mySnap);
    }
    updateFfaHud();
  }

  function sendFfaHit(targetId, dmg) {
    if (ffaIsHost) MPRoomNet.hostSendCtrlTo(targetId, { t: "hit", dmg });
    else MPRoomNet.guestSendCtrl({ t: "hitReport", targetId, dmg });
  }

  function handleFfaHostCtrl(fromId, obj) {
    if (!(mp.active && (mp.mode === "ffa" || mp.mode === "team"))) return;
    if (obj.t === "hitReport") {
      if (obj.targetId === localPeerId) {
        if (mp.ffaAlive) damagePlayer(obj.dmg, false);
      } else {
        MPRoomNet.hostSendCtrlTo(obj.targetId, { t: "hit", dmg: obj.dmg });
      }
    }
  }

  function handleFfaGuestCtrl(obj) {
    if (!(mp.active && (mp.mode === "ffa" || mp.mode === "team"))) return;
    if (obj.t === "hit") {
      if (mp.ffaAlive) damagePlayer(obj.dmg, false);
    } else if (obj.t === "ffaEnd") {
      endFfaMatch(obj.winnerId, obj.winnerName, obj.winnerTeam);
    }
  }

  function eliminateFfaPlayer() {
    mp.ffaAlive = false;
    player.vx = 0; player.vy = 0; player.invuln = 999;
    spawnFloatText(player.x + player.w / 2, player.y - 20, __t("ffa.out"), "#ff5c7a");
    vibrate([80, 80, 80]);
    updateFfaHud();
    updateBossRushHud();
    if (ffaIsHost) {
      if (mp.mode === "bossrush") checkBossRushWipe();
      else checkFfaWinCondition();
    }
  }

  // Host-only authority: decides when the match is over. FFA = last
  // player standing; Team = last team with anyone still alive.
  function checkFfaWinCondition() {
    if (!(ffaIsHost && mp.active && (mp.mode === "ffa" || mp.mode === "team") && !mp.ffaOver)) return;
    const totalKnown = 1 + Object.keys(remotePlayers).length;
    if (totalKnown <= 1) return; // still waiting for peers to connect
    if (mp.mode === "team") {
      const aliveTeams = new Set();
      if (mp.ffaAlive) aliveTeams.add(myFfaTeam);
      Object.values(remotePlayers).forEach((rp) => { if (rp.alive && rp.connected) aliveTeams.add(rp.team); });
      if (aliveTeams.size <= 1) {
        mp.ffaOver = true;
        const winnerTeam = [...aliveTeams][0] || null;
        MPRoomNet.hostBroadcastCtrl({ t: "ffaEnd", winnerTeam });
        endFfaMatch(null, null, winnerTeam);
      }
    } else {
      const aliveIds = [];
      if (mp.ffaAlive) aliveIds.push(localPeerId);
      Object.keys(remotePlayers).forEach((id) => { if (remotePlayers[id].alive && remotePlayers[id].connected) aliveIds.push(id); });
      if (aliveIds.length <= 1) {
        mp.ffaOver = true;
        const winnerId = aliveIds[0] || null;
        const winnerName = winnerId === localPeerId ? myFfaName : (winnerId && remotePlayers[winnerId] ? remotePlayers[winnerId].name : null);
        MPRoomNet.hostBroadcastCtrl({ t: "ffaEnd", winnerId, winnerName });
        endFfaMatch(winnerId, winnerName, null);
      }
    }
  }

  function endFfaMatch(winnerId, winnerName, winnerTeam) {
    if (!(mp.active && (mp.mode === "ffa" || mp.mode === "team"))) return;
    mp.ffaOver = true;
    let msg, color;
    if (mp.mode === "team") {
      const iWon = winnerTeam && winnerTeam === myFfaTeam;
      msg = winnerTeam ? (iWon ? __t("ffa.teamWon") : __t("ffa.teamOtherWon", { t: winnerTeam })) : __t("ffa.roundEnd");
      color = iWon ? "#ffd166" : "#eaf6ff";
    } else {
      const iWon = winnerId === localPeerId;
      msg = iWon ? __t("ffa.youWon") : (winnerName ? __t("ffa.nameWon", { name: winnerName }) : __t("ffa.roundEnd"));
      color = iWon ? "#ffd166" : "#eaf6ff";
    }
    spawnFloatText(VW / 2, VH / 2, msg, color);
    vibrate(color === "#ffd166" ? [50, 60, 50, 60, 120] : [60, 60]);
    const genAtEnd = levelGen;
    setTimeout(() => {
      if (genAtEnd !== levelGen) return;
      endMpSession(msg);
    }, 2200);
  }

  function updateFfaHud() {
    const wrap = document.getElementById("ffaHud");
    if (!wrap) return;
    if (!(mp.active && (mp.mode === "ffa" || mp.mode === "team"))) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    const aliveCount = (mp.ffaAlive ? 1 : 0) + Object.values(remotePlayers).filter((rp) => rp.alive && rp.connected).length;
    const totalCount = 1 + Object.keys(remotePlayers).length;
    const line = document.getElementById("ffaAliveText");
    if (line) {
      if (mp.mode === "team") {
        const aTeam = (mp.ffaAlive && myFfaTeam === "A" ? 1 : 0) + Object.values(remotePlayers).filter(rp => rp.team === "A" && rp.alive && rp.connected).length;
        const bTeam = (mp.ffaAlive && myFfaTeam === "B" ? 1 : 0) + Object.values(remotePlayers).filter(rp => rp.team === "B" && rp.alive && rp.connected).length;
        line.textContent = __t("ffa.teamLine", { t: myFfaTeam, a: aTeam, b: bTeam });
      } else {
        line.textContent = __t("ffa.alive", { a: aliveCount, b: totalCount });
      }
    }
  }

  // ===========================================================
  // PHASE 7 — HUNTED MODE
  // One real player = Hunter (visible, faster, no stealth — that
  // visibility IS the telegraph). Everyone else = Runner. Runners win by
  // surviving HUNTED_SURVIVAL_TIME; Hunter wins by eliminating every
  // Runner first. Host is the sole authority on the timer, escalation and
  // catches, exactly like FFA's win-condition authority above.
  // ===========================================================
  function startRoomHuntedMatch(info) {
    mp.mode = "hunted";
    mp.active = true;
    mp.roomNetRoomRef = info.roomRef; mp.roomNetIsHost = !!info.isHost;
    if (DEBUG) debugRoomId = (info.roomRef && info.roomRef.key) || null;
    mp.huntedOver = false;
    mp.huntedTimeLeft = HUNTED_SURVIVAL_TIME;
    mp.huntedEscalation = 0;
    mp.ffaAlive = true; // reused as "still in the round" (catch = eliminated, same as FFA)
    localPeerId = info.myId;
    ffaIsHost = !!info.isHost;
    remotePlayers = {};
    hostRoomRawStates = {};
    ffaSyncAccum = 0;
    myFfaName = (info.roster[info.myId] && info.roster[info.myId].name) || __t("common.player");
    myFfaTeam = null;

    // Deterministic Hunter pick: same sorted roster everyone already has,
    // no extra round-trip needed to agree on who it is.
    const ids = Object.keys(info.roster).sort();
    mp.huntedHunterId = ids[0];
    mp.huntedRole = (info.myId === mp.huntedHunterId) ? "hunter" : "runner";

    level = buildRoomArena(ids.length);
    camera.x = 0; camera.y = 0; overviewMode = false;
    projectiles = []; shockwaves = []; particles = [];
    const myIndex = ids.indexOf(info.myId);
    player.x = level.spawns[myIndex] !== undefined ? level.spawns[myIndex] : level.startX;
    player.y = level.startY;
    player.vx = 0; player.vy = 0; player.facing = 1;
    player.maxHealth = effMaxHealth(); player.health = player.maxHealth;
    player.maxEnergy = effMaxEnergy(); player.energy = player.maxEnergy;
    player.invuln = 1.2; player.down = false; player.activeCheckpoint = null;

    ids.forEach((id) => {
      if (id === info.myId) return;
      const spawnIdx = ids.indexOf(id);
      const mirror = makeRemoteMirror((info.roster[id] && info.roster[id].name) || __t("common.player"), null);
      mirror.x = level.spawns[spawnIdx] !== undefined ? level.spawns[spawnIdx] : level.startX;
      mirror.y = level.startY; mirror.tx = mirror.x; mirror.ty = mirror.y;
      mirror.isHunter = (id === mp.huntedHunterId);
      remotePlayers[id] = mirror;
    });

    updateHealthUI(); updateEnergyUI();
    state = STATE.PLAYING;
    showScreen(null);
    document.getElementById("mpPingIndicator").classList.remove("hidden");
    spawnFloatText(VW / 2, 90, mp.huntedRole === "hunter" ? __t("hunt.youHunter") : __t("hunt.runAway"),
      mp.huntedRole === "hunter" ? "#ff5c7a" : "#5cff8a");

    if (ffaIsHost) {
      MPRoomNet.hostInit(info.roomRef, info.myId);
      MPRoomNet.onPeerJoin(() => updateHuntedHud());
      MPRoomNet.onPeerLeave((id) => {
        if (remotePlayers[id]) { remotePlayers[id].connected = false; remotePlayers[id].alive = false; }
        delete hostRoomRawStates[id];
        updateHuntedHud();
        checkHuntedWinCondition();
      });
      MPRoomNet.onPeerState((id, obj) => { hostRoomRawStates[id] = obj; });
      MPRoomNet.onPeerCtrl((id, obj) => { handleHuntedHostCtrl(id, obj); });
      MPRoomNet.hostConnectToAll(ids.filter((id) => id !== info.myId));
    } else {
      MPRoomNet.guestInit(info.roomRef, info.myId);
      MPRoomNet.onHostState((obj) => applyHuntedWorldState(obj));
      MPRoomNet.onHostCtrl((obj) => handleHuntedGuestCtrl(obj));
      MPRoomNet.onHostConn((connState) => {
        if (connState === "lost") endMpSession(__t("net.hostLost"));
      });
    }
    updateHuntedHud();
  }

  function applyHuntedWorldState(obj) {
    if (!(mp.active && mp.mode === "hunted")) return;
    if (typeof obj.timeLeft === "number") mp.huntedTimeLeft = obj.timeLeft;
    if (typeof obj.escalation === "number" && obj.escalation > mp.huntedEscalation) mp.huntedEscalation = obj.escalation;
    if (!obj.players) { updateHuntedHud(); return; }
    Object.keys(obj.players).forEach((id) => {
      if (id === localPeerId) return;
      const s = obj.players[id];
      let mirror = remotePlayers[id];
      if (!mirror) { mirror = makeRemoteMirror(s.name, null); mirror.isHunter = (id === mp.huntedHunterId); remotePlayers[id] = mirror; }
      mirror.connected = true;
      applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
      mirror.facing = s.facing; mirror.alive = s.alive; mirror.blastFx = s.blastFx; mirror.invuln = s.invuln;
      if (s.name) mirror.name = s.name;
    });
    updateHuntedHud();
  }

  function updateHuntedSync(dt) {
    if (!(mp.active && mp.mode === "hunted")) return;
    if (ffaIsHost && !mp.huntedOver) {
      mp.huntedTimeLeft = Math.max(0, mp.huntedTimeLeft - dt);
      checkHuntedEscalation();
    }
    ffaSyncAccum += dt;
    if (ffaSyncAccum < roomSyncInterval()) return;
    ffaSyncAccum = 0;
    const mySnap = {
      name: myFfaName, x: Math.round(player.x), y: Math.round(player.y), vx: Math.round(player.vx), vy: Math.round(player.vy),
      facing: player.facing, alive: mp.ffaAlive, blastFx: player.blastFx, invuln: player.invuln
    };
    if (ffaIsHost) {
      const players = Object.assign({}, hostRoomRawStates);
      Object.assign(mySnap, fireFields()); players[localPeerId] = mySnap;
      MPRoomNet.hostBroadcastState({ players, timeLeft: mp.huntedTimeLeft, escalation: mp.huntedEscalation });
      Object.keys(hostRoomRawStates).forEach((id) => {
        const s = hostRoomRawStates[id];
        let mirror = remotePlayers[id];
        if (!mirror) { mirror = makeRemoteMirror(s.name, null); mirror.isHunter = (id === mp.huntedHunterId); remotePlayers[id] = mirror; }
        mirror.connected = true;
        applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
        mirror.facing = s.facing; mirror.alive = s.alive; mirror.blastFx = s.blastFx; mirror.invuln = s.invuln;
        if (s.name) mirror.name = s.name;
      });
      checkHuntedContacts();
      checkHuntedWinCondition();
    } else {
      Object.assign(mySnap, fireFields()); MPRoomNet.guestSendState(mySnap);
    }
    updateHuntedHud();
  }

  // Host-only: every HUNTED_ESCALATION_INTERVAL seconds of time REMAINING
  // that ticks past, bump the Hunter's speed — announced to everyone the
  // instant it happens, so it's never a silent/unfair surprise.
  function checkHuntedEscalation() {
    const elapsed = HUNTED_SURVIVAL_TIME - mp.huntedTimeLeft;
    const dueLevel = Math.floor(elapsed / HUNTED_ESCALATION_INTERVAL);
    if (dueLevel > mp.huntedEscalation) {
      mp.huntedEscalation = dueLevel;
      MPRoomNet.hostBroadcastCtrl({ t: "huntedEscalate", level: dueLevel });
      spawnFloatText(VW / 2, 120, __t("hunt.faster"), "#ff5c7a");
      vibrate([60, 40, 60]);
    }
  }

  // Host-only: AABB contact between the Hunter and any still-alive Runner
  // eliminates that Runner. Simple, visible, unambiguous — no gradual
  // "damage without a clear reason" the spec warns against.
  function checkHuntedContacts() {
    if (!(ffaIsHost && mp.active && mp.mode === "hunted" && !mp.huntedOver)) return;
    const hunterBox = (mp.huntedRole === "hunter")
      ? { x: player.x, y: player.y, w: player.w, h: player.h, alive: mp.ffaAlive }
      : (() => { const h = remotePlayers[mp.huntedHunterId]; return h ? { x: h.tx, y: h.ty, w: PLAYER_W, h: PLAYER_H, alive: h.alive && h.connected } : null; })();
    if (!hunterBox || !hunterBox.alive) return;

    const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

    if (mp.huntedRole === "runner" && mp.ffaAlive) {
      if (overlaps(hunterBox, { x: player.x, y: player.y, w: player.w, h: player.h })) {
        eliminateFfaPlayer();
        spawnFloatText(player.x + player.w / 2, player.y - 20, __t("hunt.caught"), "#ff5c7a");
      }
    }
    Object.keys(remotePlayers).forEach((id) => {
      if (id === mp.huntedHunterId) return;
      const rp = remotePlayers[id];
      if (!rp.alive || !rp.connected) return;
      if (overlaps(hunterBox, { x: rp.tx, y: rp.ty, w: PLAYER_W, h: PLAYER_H })) {
        rp.alive = false;
        MPRoomNet.hostSendCtrlTo(id, { t: "huntedCaught" });
      }
    });
  }

  function handleHuntedHostCtrl(fromId, obj) {
    if (!(mp.active && mp.mode === "hunted")) return;
    // Runners never deal damage in Hunted mode, so there's nothing to
    // relay here besides what checkHuntedContacts already resolves —
    // kept as a named handler (rather than omitted) so MPRoomNet.onPeerCtrl
    // always has a defined target, matching the other room modes.
  }

  function handleHuntedGuestCtrl(obj) {
    if (!(mp.active && mp.mode === "hunted")) return;
    if (obj.t === "huntedCaught") {
      if (mp.ffaAlive) eliminateFfaPlayer();
    } else if (obj.t === "huntedEscalate") {
      if (obj.level > mp.huntedEscalation) {
        mp.huntedEscalation = obj.level;
        spawnFloatText(VW / 2, 120, __t("hunt.faster"), "#ff5c7a");
        vibrate([60, 40, 60]);
      }
    } else if (obj.t === "huntedEnd") {
      endHuntedMatch(obj.hunterWon, obj.hunterLeft);
    }
  }

  // Host-only authority, mirrors checkFfaWinCondition's shape.
  function checkHuntedWinCondition() {
    if (!(ffaIsHost && mp.active && mp.mode === "hunted" && !mp.huntedOver)) return;
    const totalKnown = 1 + Object.keys(remotePlayers).length;
    if (totalKnown <= 1) return; // still waiting for peers to connect
    // If the Hunter itself disconnects, nobody can be caught anymore —
    // end the round in the Runners' favor right away instead of making
    // everyone sit out the rest of the timer against a match that can no
    // longer be lost.
    const hunterStillIn = (mp.huntedRole === "hunter")
      || (remotePlayers[mp.huntedHunterId] && remotePlayers[mp.huntedHunterId].connected);
    if (!hunterStillIn) {
      mp.huntedOver = true;
      MPRoomNet.hostBroadcastCtrl({ t: "huntedEnd", hunterWon: false, hunterLeft: true });
      endHuntedMatch(false, true);
      return;
    }
    const runnersAlive = (mp.huntedRole === "runner" && mp.ffaAlive ? 1 : 0)
      + Object.keys(remotePlayers).filter((id) => id !== mp.huntedHunterId && remotePlayers[id].alive && remotePlayers[id].connected).length;
    if (runnersAlive <= 0) {
      mp.huntedOver = true;
      MPRoomNet.hostBroadcastCtrl({ t: "huntedEnd", hunterWon: true });
      endHuntedMatch(true);
    } else if (mp.huntedTimeLeft <= 0) {
      mp.huntedOver = true;
      MPRoomNet.hostBroadcastCtrl({ t: "huntedEnd", hunterWon: false });
      endHuntedMatch(false);
    }
  }

  function endHuntedMatch(hunterWon, hunterLeft) {
    if (!(mp.active && mp.mode === "hunted")) return;
    mp.huntedOver = true;
    const iAmHunter = mp.huntedRole === "hunter";
    const iWon = hunterWon === iAmHunter;
    const msg = hunterLeft
      ? __t("hunt.hunterLeft")
      : hunterWon
      ? (iAmHunter ? __t("hunt.huntWin") : __t("hunt.huntLose"))
      : (iAmHunter ? __t("hunt.timeUpHunter") : __t("hunt.runnerWin"));
    spawnFloatText(VW / 2, VH / 2, msg, (hunterLeft || !iAmHunter) ? "#eaf6ff" : (iWon ? "#ffd166" : "#eaf6ff"));
    vibrate(!hunterLeft && iWon ? [50, 60, 50, 60, 120] : [60, 60]);
    const genAtEnd = levelGen;
    setTimeout(() => {
      if (genAtEnd !== levelGen) return;
      endMpSession(msg);
    }, 2200);
  }

  function updateHuntedHud() {
    const wrap = document.getElementById("huntedHud");
    if (!wrap) return;
    if (!(mp.active && mp.mode === "hunted")) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    const runnersAlive = (mp.huntedRole === "runner" && mp.ffaAlive ? 1 : 0)
      + Object.values(remotePlayers).filter((rp) => !rp.isHunter && rp.alive && rp.connected).length;
    const mins = Math.floor(mp.huntedTimeLeft / 60);
    const secs = Math.floor(mp.huntedTimeLeft % 60).toString().padStart(2, "0");
    const line = document.getElementById("huntedStatusText");
    if (line) {
      line.textContent = mp.huntedRole === "hunter"
        ? __t("hunt.hudHunter", { n: runnersAlive, m: mins, s: secs })
        : __t("hunt.hudRunner", { n: runnersAlive, m: mins, s: secs });
    }
  }

  // Contact/pursuit damage between players isn't a thing here — only
  // blast/bullet hits — so, unlike co-op, FFA/Team never call
  // updateEnemies() at all (buildRoomArena() always has an empty
  // enemies array; nothing to simulate).
  function drawRemotePlayers() {
    Object.keys(remotePlayers).forEach((id) => {
      const rp = remotePlayers[id];
      if (!rp.connected) return;
      rp.x += (rp.tx - rp.x) * 0.35;
      rp.y += (rp.ty - rp.y) * 0.35;
      const sx = rp.x - camera.x;
      if (sx < -60 || sx > VW + 60) return;
      ctx.save();
      const isDown = !!rp.down; // co-op only — FFA/Team/Hunted use rp.alive instead
      if (!rp.alive || isDown) ctx.globalAlpha = 0.35;
      const isHunted = mp.active && mp.mode === "hunted";
      const color = isHunted ? (rp.isHunter ? "#ff5c7a" : "#5cff8a") : (mp.mode === "team" ? (rp.team === "A" ? "#2fe0ff" : "#ff8a3d") : "#ff5c7a");
      if (isHunted && rp.isHunter && rp.alive) {
        const pulse = 6 + Math.sin(performance.now() / 150) * 3;
        ctx.strokeStyle = "rgba(255,92,122,0.85)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sx + PLAYER_W / 2, rp.y + PLAYER_H / 2, PLAYER_W / 2 + pulse, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawHumanoid(sx + PLAYER_W / 2, rp.y, PLAYER_W, PLAYER_H, rp.facing, (rp.tx - rp.x) * 9, (rp.ty - rp.y) * 9, Math.abs(rp.ty - rp.y) < 1.2, color, false);
      ctx.fillStyle = "#eaf6ff";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText((!rp.alive ? "💀 " : isDown ? "🆘 " : "") + rp.name, sx + PLAYER_W / 2, rp.y - 8);
      // tiny health sliver above the name tag — Hunted mode has no health
      // concept (contact = eliminated), so it's skipped there.
      if (!isHunted) {
        const hpw = 34;
        ctx.fillStyle = "rgba(0,0,0,0.5)";
        ctx.fillRect(sx + PLAYER_W / 2 - hpw / 2, rp.y - 20, hpw, 4);
        ctx.fillStyle = color;
        ctx.fillRect(sx + PLAYER_W / 2 - hpw / 2, rp.y - 20, hpw * clamp(rp.health / (rp.maxHealth || 100), 0, 1), 4);
      }
      ctx.restore();
    });
  }

  // ---------------------------------------------------------
  // RACE MODE (PHASE 5) — up to 20 players, ONE shared seeded level
  // (host picks seed + level, both written to Firebase before start —
  // see mp-lobby.js), no combat, no shared enemies. Host is authority
  // over finish order (guests report "I finished", host assigns rank
  // and rebroadcasts the standing list) — same host-relay star topology
  // as FFA/Team via mp-room-net.js, just a different payload.
  // ---------------------------------------------------------
  // info = { roomRef, myId, isHost, roster: {id:{name}}, mode:"race", raceSeed, raceLevel }
  function startRoomRaceMatch(info) {
    mp.mode = "race";
    mp.active = true;
    mp.roomNetRoomRef = info.roomRef; mp.roomNetIsHost = !!info.isHost;
    if (DEBUG) { debugRoomId = (info.roomRef && info.roomRef.key) || null; debugLevelSeed = info.raceSeed; }
    mp.raceFinished = false;
    mp.raceOver = false;
    mp.raceMyRank = null;
    mp.raceOrder = [];
    localPeerId = info.myId;
    ffaIsHost = !!info.isHost;
    remotePlayers = {};
    hostRoomRawStates = {};
    raceSyncAccum = 0;
    raceFirstFinishAt = 0;
    myFfaName = (info.roster[info.myId] && info.roster[info.myId].name) || __t("common.player");
    myFfaTeam = null;

    const ids = Object.keys(info.roster).sort();

    // Same seed + same level number for every client (PHASE 9): nobody
    // calls Math.random() here, so all clients build an identical layout.
    level = buildValidatedRaceLevel(info.raceLevel, info.raceSeed >>> 0);
    level.enemies = []; // pure movement race — no shared-enemy sync needed
    level.boss = null;

    camera.x = 0; camera.y = 0; overviewMode = false;
    projectiles = []; shockwaves = []; particles = [];
    player.x = level.startX; player.y = level.startY;
    player.vx = 0; player.vy = 0; player.facing = 1;
    player.maxHealth = effMaxHealth(); player.health = player.maxHealth;
    player.maxEnergy = effMaxEnergy(); player.energy = player.maxEnergy;
    player.invuln = 1.2; player.down = false; player.activeCheckpoint = null;

    ids.forEach((id) => {
      if (id === info.myId) return;
      const mirror = makeRemoteMirror((info.roster[id] && info.roster[id].name) || __t("common.player"), null);
      mirror.x = level.startX; mirror.y = level.startY; mirror.tx = mirror.x; mirror.ty = mirror.y;
      remotePlayers[id] = mirror;
    });

    updateHealthUI(); updateEnergyUI();
    state = STATE.PLAYING;
    showScreen(null);
    document.getElementById("mpPingIndicator").classList.remove("hidden");
    spawnFloatText(VW / 2, 90, __t("race.go"), "#ffd166");

    if (ffaIsHost) {
      MPRoomNet.hostInit(info.roomRef, info.myId);
      MPRoomNet.onPeerJoin(() => updateRaceHud());
      MPRoomNet.onPeerLeave((id) => {
        if (remotePlayers[id]) { remotePlayers[id].connected = false; }
        delete hostRoomRawStates[id];
        // A straggler leaving shouldn't block the race from ever ending.
        checkRaceEnd();
        updateRaceHud();
      });
      MPRoomNet.onPeerState((id, obj) => { hostRoomRawStates[id] = obj; });
      MPRoomNet.onPeerCtrl((id, obj) => { handleRaceHostCtrl(id, obj); });
      MPRoomNet.hostConnectToAll(ids.filter((id) => id !== info.myId));
    } else {
      MPRoomNet.guestInit(info.roomRef, info.myId);
      MPRoomNet.onHostState((obj) => applyRaceWorldState(obj));
      MPRoomNet.onHostCtrl((obj) => handleRaceGuestCtrl(obj));
      MPRoomNet.onHostConn((connState) => {
        if (connState === "lost") {
          // Small polish: if you'd already finished before the host's
          // connection dropped, say so instead of a bare "connection lost"
          // — your run still counted, you're just not getting the final
          // synced standings from a host that's no longer there.
          const msg = mp.raceFinished
            ? __t("race.lostWithRank", { r: mp.raceMyRank ? __t("race.rank", { n: mp.raceMyRank }) : __t("race.unknownRank") })
            : __t("net.hostLost");
          endMpSession(msg);
        }
      });
    }
    updateRaceHud();
  }

  function applyRaceWorldState(obj) {
    if (!(mp.active && mp.mode === "race") || !obj.players) return;
    Object.keys(obj.players).forEach((id) => {
      if (id === localPeerId) return;
      const s = obj.players[id];
      let mirror = remotePlayers[id];
      if (!mirror) { mirror = makeRemoteMirror(s.name, null); remotePlayers[id] = mirror; }
      mirror.connected = true;
      applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
      mirror.facing = s.facing; mirror.alive = true; mirror.invuln = 0;
      if (s.name) mirror.name = s.name;
    });
  }

  function updateRaceSync(dt) {
    if (!(mp.active && mp.mode === "race")) return;
    raceSyncAccum += dt;
    if (raceSyncAccum < roomSyncInterval()) return;
    raceSyncAccum = 0;
    const mySnap = { name: myFfaName, x: Math.round(player.x), y: Math.round(player.y), vx: Math.round(player.vx), vy: Math.round(player.vy), facing: player.facing };
    if (ffaIsHost) {
      const players = Object.assign({}, hostRoomRawStates);
      Object.assign(mySnap, fireFields()); players[localPeerId] = mySnap;
      MPRoomNet.hostBroadcastState({ players });
      Object.keys(hostRoomRawStates).forEach((id) => {
        const s = hostRoomRawStates[id];
        let mirror = remotePlayers[id];
        if (!mirror) { mirror = makeRemoteMirror(s.name, null); remotePlayers[id] = mirror; }
        mirror.connected = true;
        applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
        mirror.facing = s.facing; mirror.alive = true; mirror.invuln = 0;
        if (s.name) mirror.name = s.name;
      });
    } else {
      Object.assign(mySnap, fireFields()); MPRoomNet.guestSendState(mySnap);
    }
  }

  // Called the instant a player (host or guest) touches level.goal.
  function handleRaceFinish() {
    if (!(mp.active && mp.mode === "race") || mp.raceFinished) return;
    mp.raceFinished = true;
    player.vx = 0;
    spawnFloatText(player.x + player.w / 2, player.y - 20, __t("race.finished"), "#ffd166");
    vibrate([50, 60, 50, 60, 120]);
    if (ffaIsHost) {
      reportRaceFinish(localPeerId, myFfaName);
    } else {
      MPRoomNet.guestSendCtrl({ t: "raceFinish" });
    }
    updateRaceHud();
  }

  // Host-only authority over finish order (mirrors checkFfaWinCondition's
  // role for FFA/Team, but for race the "win condition" is a ranked list,
  // not a single winner).
  function reportRaceFinish(id, name) {
    if (!(ffaIsHost && mp.active && mp.mode === "race" && !mp.raceOver)) return;
    if (mp.raceOrder.some((r) => r.id === id)) return; // already recorded
    mp.raceOrder.push({ id, name: name || __t("common.player") });
    if (mp.raceOrder.length === 1) {
      raceFirstFinishAt = performance.now();
      setTimeout(() => { if (mp.active && mp.mode === "race" && !mp.raceOver) endRaceMatch(); }, RACE_GRACE_MS);
    }
    if (id === localPeerId) mp.raceMyRank = mp.raceOrder.length;
    MPRoomNet.hostBroadcastCtrl({ t: "raceStanding", order: mp.raceOrder });
    checkRaceEnd();
    updateRaceHud();
  }

  function checkRaceEnd() {
    if (!(ffaIsHost && mp.active && mp.mode === "race" && !mp.raceOver)) return;
    const totalKnown = 1 + Object.keys(remotePlayers).length;
    if (totalKnown <= 1) return; // still waiting for peers to connect
    const finishedIds = new Set(mp.raceOrder.map(r => r.id));
    const hostDone = finishedIds.has(localPeerId);
    const allConnectedGuestsDone = Object.keys(remotePlayers).every(
      (id) => !remotePlayers[id].connected || finishedIds.has(id)
    );
    if (hostDone && allConnectedGuestsDone) endRaceMatch();
  }

  function endRaceMatch() {
    if (!(mp.active && mp.mode === "race") || mp.raceOver) return;
    mp.raceOver = true;
    if (ffaIsHost) MPRoomNet.hostBroadcastCtrl({ t: "raceEnd", order: mp.raceOrder });
    updateRaceHud();
    const genAtEnd = levelGen;
    setTimeout(() => {
      if (genAtEnd !== levelGen) return;
      const myRankTxt = mp.raceMyRank ? __t("race.rank", { n: mp.raceMyRank }) : __t("race.notFinished");
      endMpSession(__t("race.endMsg", { r: myRankTxt }));
    }, 2600);
  }

  function handleRaceHostCtrl(fromId, obj) {
    if (!(mp.active && mp.mode === "race")) return;
    if (obj.t === "raceFinish") {
      const name = (remotePlayers[fromId] && remotePlayers[fromId].name) || __t("common.player");
      reportRaceFinish(fromId, name);
    }
  }

  function handleRaceGuestCtrl(obj) {
    if (!(mp.active && mp.mode === "race")) return;
    if (obj.t === "raceStanding" || obj.t === "raceEnd") {
      mp.raceOrder = obj.order || [];
      const mine = mp.raceOrder.find((r) => r.id === localPeerId);
      if (mine) mp.raceMyRank = mp.raceOrder.indexOf(mine) + 1;
      if (obj.t === "raceEnd") endRaceMatch();
      updateRaceHud();
    }
  }

  // PHASE 5 (completeness) — live ranking while the race is still running.
  // Before this, the HUD only listed players once they'd actually finished
  // (mp.raceOrder) — while the race was in progress there was no "where do
  // I stand right now" feedback at all, which is most of what makes a race
  // feel like a race. Ranks finishers first (by finish order), then
  // everyone still running by how far along the level they've gotten.
  function computeLiveRaceRank() {
    const entries = [{ id: localPeerId, x: player.x, finished: mp.raceFinished }];
    Object.keys(remotePlayers).forEach((id) => {
      const rp = remotePlayers[id];
      if (!rp.connected) return;
      entries.push({ id, x: rp.tx !== undefined ? rp.tx : rp.x, finished: mp.raceOrder.some((r) => r.id === id) });
    });
    entries.sort((a, b) => {
      const aRank = mp.raceOrder.findIndex((r) => r.id === a.id);
      const bRank = mp.raceOrder.findIndex((r) => r.id === b.id);
      if (a.finished && b.finished) return aRank - bRank;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.x - a.x;
    });
    const myPos = entries.findIndex((e) => e.id === localPeerId) + 1;
    return { rank: myPos, total: entries.length };
  }

  function updateRaceHud() {
    const wrap = document.getElementById("raceHud");
    if (!wrap) return;
    if (!(mp.active && mp.mode === "race")) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    const rankText = document.getElementById("raceRankText");
    if (rankText) {
      if (mp.raceFinished) {
        rankText.textContent = mp.raceMyRank ? __t("race.hudDone", { n: mp.raceMyRank }) : __t("race.hudWait");
      } else {
        const live = computeLiveRaceRank();
        rankText.textContent = live.total > 1 ? __t("race.hudLive", { a: live.rank, b: live.total }) : __t("race.hudRunning");
      }
    }
    const list = document.getElementById("raceStandingList");
    if (list) {
      list.innerHTML = mp.raceOrder.slice(0, 5).map((r, i) =>
        `<div>${i + 1}. ${r.id === localPeerId ? __t("common.you") : r.name}</div>`
      ).join("");
    }
  }

  function drawRacePlayers() {
    Object.keys(remotePlayers).forEach((id) => {
      const rp = remotePlayers[id];
      if (!rp.connected) return;
      rp.x += (rp.tx - rp.x) * 0.35;
      rp.y += (rp.ty - rp.y) * 0.35;
      const sx = rp.x - camera.x;
      if (sx < -60 || sx > VW + 60) return;
      ctx.save();
      drawHumanoid(sx + PLAYER_W / 2, rp.y, PLAYER_W, PLAYER_H, rp.facing, (rp.tx - rp.x) * 9, (rp.ty - rp.y) * 9, Math.abs(rp.ty - rp.y) < 1.2, "#2fe0ff", false);
      ctx.fillStyle = "#eaf6ff";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(rp.name, sx + PLAYER_W / 2, rp.y - 8);
      ctx.restore();
    });
  }

  // ---------------------------------------------------------
  // BOSS RUSH (PHASE 6) — a chain of boss fights, up to 6 players
  // co-operating against them one at a time. Deliberately reuses
  // updateBoss()'s existing telegraph/pattern/phase AI completely
  // unmodified (same as the single-player final boss) — only the
  // starting stat preset changes per encounter, per the spec's own
  // note not to invent a second boss system from scratch.
  //
  // Host runs the real fight (updateBoss targets the host's own
  // player, same limitation already accepted for co-op's enemies);
  // guests mirror the boss state and report their own hits, exactly
  // like the co-op enemyHit relay, just carried over mp-room-net.js's
  // N-player channel instead of the 2-peer Duel connection.
  // ---------------------------------------------------------
  function makeBossRushBoss(index) {
    const scale = 1 + index * 0.35;
    const bossHealth = Math.round(1400 * scale);
    return {
      x: 0, y: GROUND_Y - 120, w: 74, h: 104,
      health: bossHealth, maxHealth: bossHealth,
      phase: 1, timer: 0, attackTimer: 1.5,
      alive: true, hitFlash: 0, baseY: GROUND_Y - 120,
      pattern: "burst", telegraph: 0, dashVX: 0, enraged: false,
      stats: { grounded: 0, airborne: 0, dashUses: 0, recentPatterns: [] }
    };
  }

  function placeBossRushBoss(b) {
    b.x = level.length - 160; b.y = GROUND_Y - 120; b.baseY = b.y;
  }

  // info = { roomRef, myId, isHost, roster: {id:{name}}, mode:"bossrush" }
  function startRoomBossRushMatch(info) {
    mp.mode = "bossrush";
    mp.active = true;
    mp.roomNetRoomRef = info.roomRef; mp.roomNetIsHost = !!info.isHost;
    if (DEBUG) debugRoomId = (info.roomRef && info.roomRef.key) || null;
    mp.ffaAlive = true;
    mp.bossRushIndex = 0;
    mp.bossRushTotal = 3;
    mp.bossRushOver = false;
    localPeerId = info.myId;
    ffaIsHost = !!info.isHost;
    remotePlayers = {};
    hostRoomRawStates = {};
    bossRushSyncAccum = 0;
    myFfaName = (info.roster[info.myId] && info.roster[info.myId].name) || __t("common.player");
    myFfaTeam = null;

    const ids = Object.keys(info.roster).sort();
    const myIndex = ids.indexOf(info.myId);
    level = buildRoomArena(ids.length);
    level.boss = ffaIsHost ? makeBossRushBoss(0) : null;
    if (level.boss) placeBossRushBoss(level.boss);

    camera.x = 0; camera.y = 0; overviewMode = false;
    projectiles = []; shockwaves = []; particles = [];
    player.x = level.spawns[myIndex] !== undefined ? level.spawns[myIndex] : level.startX;
    player.y = level.startY;
    player.vx = 0; player.vy = 0; player.facing = 1;
    player.maxHealth = effMaxHealth(); player.health = player.maxHealth;
    player.maxEnergy = effMaxEnergy(); player.energy = player.maxEnergy;
    player.invuln = 1.2; player.down = false; player.activeCheckpoint = null;

    ids.forEach((id, idx) => {
      if (id === info.myId) return;
      const mirror = makeRemoteMirror((info.roster[id] && info.roster[id].name) || __t("common.player"), null);
      mirror.x = level.spawns[idx] !== undefined ? level.spawns[idx] : level.startX;
      mirror.y = level.startY; mirror.tx = mirror.x; mirror.ty = mirror.y;
      remotePlayers[id] = mirror;
    });

    updateHealthUI(); updateEnergyUI(); updateBossUI();
    state = STATE.PLAYING;
    showScreen(null);
    document.getElementById("mpPingIndicator").classList.remove("hidden");
    spawnFloatText(VW / 2, 90, __t("br.title"), "#ff5c7a");

    if (ffaIsHost) {
      MPRoomNet.hostInit(info.roomRef, info.myId);
      MPRoomNet.onPeerJoin(() => updateBossRushHud());
      MPRoomNet.onPeerLeave((id) => {
        if (remotePlayers[id]) { remotePlayers[id].connected = false; remotePlayers[id].alive = false; }
        delete hostRoomRawStates[id];
        checkBossRushWipe();
        updateBossRushHud();
      });
      MPRoomNet.onPeerState((id, obj) => { hostRoomRawStates[id] = obj; });
      MPRoomNet.onPeerCtrl((id, obj) => { handleBossRushHostCtrl(id, obj); });
      MPRoomNet.hostConnectToAll(ids.filter((id) => id !== info.myId));
    } else {
      MPRoomNet.guestInit(info.roomRef, info.myId);
      MPRoomNet.onHostState((obj) => applyBossRushWorldState(obj));
      MPRoomNet.onHostCtrl((obj) => handleBossRushGuestCtrl(obj));
      MPRoomNet.onHostConn((connState) => {
        if (connState === "lost") endMpSession(__t("net.hostLost"));
      });
    }
    updateBossRushHud();
  }

  function bossRushSnapshot(b) {
    return {
      x: Math.round(b.x), y: Math.round(b.y), w: b.w, h: b.h, health: Math.round(b.health), maxHealth: b.maxHealth,
      alive: b.alive, phase: b.phase, pattern: b.pattern, telegraph: b.telegraph,
      enraged: b.enraged, hitFlash: b.hitFlash || 0, baseY: b.baseY
    };
  }

  function applyBossRushWorldState(obj) {
    if (!(mp.active && mp.mode === "bossrush")) return;
    if (obj.players) {
      Object.keys(obj.players).forEach((id) => {
        if (id === localPeerId) return;
        const s = obj.players[id];
        let mirror = remotePlayers[id];
        if (!mirror) { mirror = makeRemoteMirror(s.name, null); remotePlayers[id] = mirror; }
        mirror.connected = true;
        applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
        mirror.facing = s.facing; mirror.health = s.health; mirror.maxHealth = s.maxHealth;
        mirror.alive = s.alive; mirror.blastFx = s.blastFx; mirror.invuln = s.invuln;
        if (s.name) mirror.name = s.name;
      });
    }
    if (obj.boss) {
      if (!level.boss) level.boss = makeBossRushBoss(mp.bossRushIndex);
      Object.assign(level.boss, obj.boss);
      updateBossUI();
    }
    updateBossRushHud();
  }

  function updateBossRushSync(dt) {
    if (!(mp.active && mp.mode === "bossrush")) return;
    bossRushSyncAccum += dt;
    if (bossRushSyncAccum < roomSyncInterval()) return;
    bossRushSyncAccum = 0;
    const mySnap = {
      name: myFfaName, x: Math.round(player.x), y: Math.round(player.y), vx: Math.round(player.vx), vy: Math.round(player.vy),
      facing: player.facing, health: Math.round(player.health), maxHealth: player.maxHealth,
      alive: mp.ffaAlive, blastFx: player.blastFx, invuln: player.invuln
    };
    if (ffaIsHost) {
      const players = Object.assign({}, hostRoomRawStates);
      Object.assign(mySnap, fireFields()); players[localPeerId] = mySnap;
      const payload = { players };
      if (level.boss) payload.boss = bossRushSnapshot(level.boss);
      MPRoomNet.hostBroadcastState(payload);
      Object.keys(hostRoomRawStates).forEach((id) => {
        const s = hostRoomRawStates[id];
        let mirror = remotePlayers[id];
        if (!mirror) { mirror = makeRemoteMirror(s.name, null); remotePlayers[id] = mirror; }
        mirror.connected = true;
        applyRemoteFire(mirror, s); mirror.tx = s.x; mirror.ty = s.y; mirror.vx = s.vx; mirror.vy = s.vy;
        mirror.facing = s.facing; mirror.health = s.health; mirror.maxHealth = s.maxHealth;
        mirror.alive = s.alive; mirror.blastFx = s.blastFx; mirror.invuln = s.invuln;
        if (s.name) mirror.name = s.name;
      });
      checkBossRushWipe();
    } else {
      Object.assign(mySnap, fireFields()); MPRoomNet.guestSendState(mySnap);
    }
    updateBossRushHud();
  }

  function sendBossRushHit(dmg) {
    if (ffaIsHost) return; // host applies its own hits directly, no relay needed
    MPRoomNet.guestSendCtrl({ t: "bossHit", dmg });
  }

  function handleBossRushHostCtrl(fromId, obj) {
    if (!(mp.active && mp.mode === "bossrush") || !level.boss) return;
    if (obj.t === "bossHit" && level.boss.alive) {
      level.boss.health -= obj.dmg;
      level.boss.hitFlash = 0.15;
      if (level.boss.health <= 0) {
        level.boss.alive = false;
        spawnParticles(level.boss.x + level.boss.w / 2, level.boss.y + level.boss.h / 2, "#ffd166", 46, 320, 0.9);
        screenShake = 16;
        flashScreen("rgba(255,209,102,0.7)", 0.7);
        addScore(SCORE_BOSS, level.boss.x + level.boss.w / 2, level.boss.y, `+${SCORE_BOSS}`, "#ffd166");
        handleBossRushKill();
      }
      updateBossUI();
    }
  }

  function handleBossRushGuestCtrl(obj) {
    if (!(mp.active && mp.mode === "bossrush")) return;
    if (obj.t === "brNextBoss") {
      mp.bossRushIndex = obj.index;
      level.boss = makeBossRushBoss(obj.index);
      placeBossRushBoss(level.boss);
      spawnFloatText(VW / 2, 90, __t("br.boss", { a: obj.index + 1, b: mp.bossRushTotal }), "#ffd166");
      updateBossUI();
      updateBossRushHud();
    } else if (obj.t === "brEnd") {
      endBossRushMatch(obj.won);
    }
  }

  // Host-only: fires right after level.boss.health hits 0, whether that
  // kill came from the host's own local hit or a relayed guest "bossHit".
  function handleBossRushKill() {
    if (!(ffaIsHost && mp.active && mp.mode === "bossrush")) return;
    mp.bossRushIndex++;
    if (mp.bossRushIndex >= mp.bossRushTotal) {
      mp.bossRushOver = true;
      MPRoomNet.hostBroadcastCtrl({ t: "brEnd", won: true });
      endBossRushMatch(true);
    } else {
      MPRoomNet.hostBroadcastCtrl({ t: "brNextBoss", index: mp.bossRushIndex });
      spawnFloatText(VW / 2, VH / 2 - 40, __t("br.down"), "#ffd166");
      const genAtKill = levelGen;
      setTimeout(() => {
        if (genAtKill !== levelGen || !(mp.active && mp.mode === "bossrush")) return;
        level.boss = makeBossRushBoss(mp.bossRushIndex);
        placeBossRushBoss(level.boss);
        updateBossUI();
        spawnFloatText(VW / 2, 90, __t("br.boss", { a: mp.bossRushIndex + 1, b: mp.bossRushTotal }), "#ffd166");
      }, 1800);
    }
    updateBossRushHud();
  }

  // Host-only: shared fail condition — everyone in the room is down.
  function checkBossRushWipe() {
    if (!(ffaIsHost && mp.active && mp.mode === "bossrush" && !mp.bossRushOver)) return;
    const totalKnown = 1 + Object.keys(remotePlayers).length;
    if (totalKnown <= 1) return; // still waiting for peers to connect
    const anyoneAlive = mp.ffaAlive || Object.values(remotePlayers).some(rp => rp.alive && rp.connected);
    if (!anyoneAlive) {
      mp.bossRushOver = true;
      MPRoomNet.hostBroadcastCtrl({ t: "brEnd", won: false });
      endBossRushMatch(false);
    }
  }

  function endBossRushMatch(won) {
    if (!(mp.active && mp.mode === "bossrush")) return;
    mp.bossRushOver = true;
    spawnFloatText(VW / 2, VH / 2, won ? __t("br.winFloat") : __t("br.loseFloat"), won ? "#ffd166" : "#ff5c7a");
    vibrate(won ? [50, 60, 50, 60, 120] : [80, 100, 80]);
    const genAtEnd = levelGen;
    setTimeout(() => {
      if (genAtEnd !== levelGen) return;
      endMpSession(won ? __t("br.winEnd") : __t("br.loseEnd"));
    }, 2200);
  }

  // Guests never run updateBoss() in Boss Rush (that would make them a
  // second, conflicting authority over the fight) — but they still need
  // to take contact damage from the host-driven boss they can see,
  // mirroring the single check updateBoss() itself uses (aabb(player,b)).
  function updateBossRushGuestContact() {
    if (!(mp.active && mp.mode === "bossrush" && !ffaIsHost) || player.down || !mp.ffaAlive) return;
    if (level.boss && level.boss.alive && aabb(player, level.boss)) damagePlayer(22, false);
  }

  function updateBossRushHud() {
    const wrap = document.getElementById("bossRushHud");
    if (!wrap) return;
    if (!(mp.active && mp.mode === "bossrush")) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    const el = document.getElementById("bossRushText");
    if (el) el.textContent = __t("br.boss", { a: Math.min(mp.bossRushIndex + 1, mp.bossRushTotal), b: mp.bossRushTotal });
  }

  function updateVersusHud() {
    const wrap = document.getElementById("versusHud");
    if (!wrap) return;
    if (!(mp.active && mp.mode === "versus")) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    document.getElementById("versusMeFill").style.width = clamp(player.health / player.maxHealth, 0, 1) * 100 + "%";
    document.getElementById("versusPeerFill").style.width = clamp(player2.health / player2.maxHealth, 0, 1) * 100 + "%";
    let pips = "";
    for (let i = 0; i < mp.roundsToWin; i++) pips += (i < mp.roundWins.me ? "🔵" : "⚪");
    pips += ` ${mp.roundNumber} `;
    for (let i = 0; i < mp.roundsToWin; i++) pips += (i < mp.roundWins.peer ? "🟠" : "⚪");
    document.getElementById("versusRoundPips").textContent = pips;
  }

  MP.onStateMessage((msg) => {
    if (msg.t === "cw") {
      if (mp.active && mp.mode === "coop" && !MP.isHost() && level && level.enemies) {
        for (let k = 0; k < msg.enemies.length; k++) {
          if (level.enemies[k]) Object.assign(level.enemies[k], msg.enemies[k]);
          else level.enemies[k] = Object.assign({}, msg.enemies[k]);
        }
        mp.coopEnemiesRemaining = msg.remaining;
      }
      return;
    }
    mpApplyIncomingState(msg);
  });
  MP.onCtrlMessage((msg) => {
    if (msg.t === "emote") {
      const e = EMOTES.find(x => x.id === msg.id);
      if (e) { peerEmoteIcon = e.icon; peerEmoteUntil = performance.now() + 2200; }
    } else if (msg.t === "hit") {
      if (mp.active && mp.mode === "versus" && mp.roundActive) damagePlayer(msg.dmg, false);
    } else if (msg.t === "roundLost") {
      if (mp.active && mp.mode === "versus" && !mp.roundResolving) {
        mp.roundResolving = true;
        mp.roundActive = false;
        mp.roundWins.me++;
        showVersusRoundResult(true);
      }
    } else if (msg.t === "powerupSpawn") {
      if (mp.active && mp.mode === "versus" && !MP.isHost() && level && level.powerups) {
        level.powerups.push({ x: msg.x, y: msg.y, r: 14, type: msg.type, id: msg.id, collected: false });
      }
    } else if (msg.t === "powerupTaken") {
      if (mp.active && mp.mode === "versus" && level && level.powerups) {
        const p = level.powerups.find(pp => pp.id === msg.id);
        if (p) p.collected = true;
      }
    } else if (msg.t === "waveStart") {
      if (mp.active && mp.mode === "coop") {
        mp.coopWave = msg.wave;
        mp.coopWaveState = "active";
        if (!MP.isHost()) {
          level.enemies = msg.enemies.map(e => Object.assign({}, e));
          mp.coopEnemiesRemaining = level.enemies.filter(e => e.alive).length;
        }
        spawnFloatText(VW / 2, 90, __t("wave.of", { n: msg.wave, t: mp.coopTotalWaves }), "#ffd166");
        vibrate(20);
        updateCoopHud();
      }
    } else if (msg.t === "waveCleared") {
      if (mp.active && mp.mode === "coop") {
        spawnFloatText(VW / 2, VH / 2 - 40, __t("wave.done", { n: msg.wave }), "#5cff8a");
      }
    } else if (msg.t === "enemyHit") {
      // Guest reports a hit; host is the only one allowed to actually
      // apply it, since host's copy of level.enemies is the real one.
      if (mp.active && mp.mode === "coop" && MP.isHost() && level && level.enemies && level.enemies[msg.i]) {
        const e = level.enemies[msg.i];
        if (e.alive) {
          e.health -= msg.dmg;
          e.hitFlash = 0.15;
          if (e.health <= 0) {
            e.health = 0; e.alive = false;
            spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#ff9142", 16, 220, 0.5);
            registerKill(SCORE_ENEMY, e.x + e.w / 2, e.y, "#ff9142");
          }
        }
      }
    } else if (msg.t === "revProg") {
      if (mp.active && mp.mode === "coop") mp.coopReviveProgress = msg.v;
    } else if (msg.t === "revived") {
      if (mp.active && mp.mode === "coop" && player.down) {
        player.down = false;
        player.health = Math.round(player.maxHealth * 0.4);
        player.invuln = 1.2;
        mp.coopReviveProgress = 0;
        spawnFloatText(player.x + player.w / 2, player.y - 30, __t("coop.rescued"), "#5cff8a");
        vibrate([30, 40, 30]);
      }
    } else if (msg.t === "coopVictory") {
      if (mp.active && mp.mode === "coop") endCoopMatch(true);
    } else if (msg.t === "coopFail") {
      if (mp.active && mp.mode === "coop") endCoopMatch(false);
    }
  });

  document.querySelectorAll(".mpEmoteBtn").forEach(btn => {
    btn.addEventListener("click", () => {
      mpSendEmote(btn.dataset.emote);
      document.getElementById("mpEmotePanel").classList.add("hidden");
    });
  });
  document.getElementById("mpEmoteToggleBtn").addEventListener("click", () => {
    document.getElementById("mpEmotePanel").classList.toggle("hidden");
  });

  setInterval(updateMpPingUI, 500);

  document.getElementById("multiplayerBtn").addEventListener("click", () => {
    ensureAudio();
    mpResetLobbyUI();
    // Only one real mode lives on this screen now (Duel) - see Phase 2
    // cleanup notes on mpResetLobbyUI. Skip straight to Host/Join instead
    // of a "choose between 1 option" step.
    mp.mode = "versus";
    mpEls.roleSelect.classList.remove("hidden");
    showScreen("mpLobbyScreen");
  });
  document.getElementById("mpBackBtn").addEventListener("click", () => {
    mpResetLobbyUI();
    showScreen("modeSelectScreen");
  });

  document.querySelectorAll(".mpModeBtn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".mpModeBtn").forEach(b => b.classList.remove("selected"));
      btn.classList.add("selected");
      mp.mode = btn.dataset.mode;
      mpEls.roleSelect.classList.remove("hidden");
    });
  });

  document.getElementById("mpHostBtn").addEventListener("click", async () => {
    mp.role = "host";
    mpEls.hostFlow.classList.remove("hidden");
    mpEls.joinFlow.classList.add("hidden");
    mpSetStatus(__t("mp.genCode"));
    try {
      const code = await MP.createHostOffer();
      mpEls.hostOfferCode.value = code;
      mpSetStatus(__t("mp.sendCodeWait"));
    } catch (e) {
      mpSetStatus(__t("mp.genError"));
    }
  });

  document.getElementById("mpJoinBtn").addEventListener("click", () => {
    mp.role = "guest";
    mpEls.joinFlow.classList.remove("hidden");
    mpEls.hostFlow.classList.add("hidden");
    mpSetStatus(__t("mp.pasteHostCode"));
  });

  document.getElementById("mpCopyOfferBtn").addEventListener("click", () => {
    mpEls.hostOfferCode.select();
    document.execCommand("copy");
    mpSetStatus(__t("mp.copiedFriend"));
  });

  document.getElementById("mpCopyAnswerBtn").addEventListener("click", () => {
    mpEls.joinAnswerCode.select();
    document.execCommand("copy");
    mpSetStatus(__t("mp.copiedHost"));
  });

  document.getElementById("mpGenerateAnswerBtn").addEventListener("click", async () => {
    const offerCode = mpEls.joinOfferInput.value.trim();
    if (!offerCode) { mpSetStatus(__t("mp.pasteCodeFirst")); return; }
    mpSetStatus(__t("mp.processing"));
    try {
      const answerCode = await MP.joinWithOfferCode(offerCode);
      mpEls.joinAnswerCode.value = answerCode;
      mpSetStatus(__t("mp.sendReplyWait"));
    } catch (e) {
      mpSetStatus(__t("mp.badCode"));
    }
  });

  document.getElementById("mpConnectHostBtn").addEventListener("click", async () => {
    const answerCode = mpEls.hostAnswerInput.value.trim();
    if (!answerCode) { mpSetStatus(__t("mp.pasteReplyFirst")); return; }
    mpSetStatus(__t("mp.connecting"));
    try {
      await MP.acceptAnswer(answerCode);
    } catch (e) {
      mpSetStatus(__t("mp.badCode"));
    }
  });

  MP.onState((s) => {
    const wasActive = mp.active;
    mp.status = s;
    if (s === "connected") {
      mpSetStatus(__t("mp.connected"));
      vibrate(20);
      if (mp.mode === "versus") startVersusMatch();
      else if (mp.mode === "coop") startCoopMatch();
      else startMpSession();
    } else if (s === "disconnected") {
      if (wasActive) endMpSession(__t("mp.peerLost"));
      else if (mp.status !== "idle") mpSetStatus(__t("mp.lost"));
    } else if (s === "error") {
      mpSetStatus(__t("mp.connError"));
    }
  });

  function stopSingAudio() {
    if (singMode.active) {
      singMode.active = false;
      if (singMode.audioEl) singMode.audioEl.pause();
    }
  }

  document.getElementById("pauseBtn").addEventListener("click", () => {
    if (state === STATE.PLAYING) {
      state = STATE.PAUSED;
      if (singMode.active && singMode.audioEl) singMode.audioEl.pause();
      const pauseScoreEl = document.getElementById("pauseScoreText");
      if (pauseScoreEl) pauseScoreEl.textContent = __t("pause.score", { n: runScore });
      showScreen("pauseScreen");
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === STATE.PLAYING) {
      state = STATE.PAUSED;
      if (singMode.active && singMode.audioEl) singMode.audioEl.pause();
      const pauseScoreEl = document.getElementById("pauseScoreText");
      if (pauseScoreEl) pauseScoreEl.textContent = __t("pause.score", { n: runScore });
      showScreen("pauseScreen");
    }
  });
  window.addEventListener("blur", () => {
    if (state === STATE.PLAYING) {
      state = STATE.PAUSED;
      if (singMode.active && singMode.audioEl) singMode.audioEl.pause();
      const pauseScoreEl = document.getElementById("pauseScoreText");
      if (pauseScoreEl) pauseScoreEl.textContent = __t("pause.score", { n: runScore });
      showScreen("pauseScreen");
    }
  });
  document.getElementById("resumeBtn").addEventListener("click", () => {
    state = STATE.PLAYING;
    if (singMode.active && singMode.audioEl) attemptSingAudioPlay();
    showScreen(null);
  });
  // Sing Mode isn't a numbered level (currentLevelNum stays 0 while it's
  // active), so "retry"/"restart" can't just call loadLevel(currentLevelNum)
  // the way normal levels do - that used to build level 0 with a broken
  // theme lookup and crash. Replay the same song instead; if it's not
  // available anymore (e.g. session reload), fall back to the main menu
  // instead of building a bogus level.
  function restartCurrentRun() {
    if (level && level.isSing) {
      if (singPickedFile && singPickedBeats) {
        singMode.beats = singPickedBeats.beats;
        singMode.duration = singPickedBeats.duration;
        enterSingMode(singPickedFile);
      } else {
        state = STATE.MENU; showScreen("menuScreen");
      }
    } else if (survivalMode) {
      startSurvivalMode();
    } else {
      loadLevel(currentLevelNum); state = STATE.PLAYING; showScreen(null);
      updateSpecialModeBadge();
    }
  }
  document.getElementById("restartFromPauseBtn").addEventListener("click", () => {
    stopSingAudio();
    restartCurrentRun();
  });
  document.getElementById("menuFromPauseBtn").addEventListener("click", () => {
    stopSingAudio();
    if (mp.active) {
      endMpSession(); // clears mp.active first so the disconnect below doesn't also fire the "connection lost" message
      MP.disconnect();
    } else {
      resetModeFlags();
      state = STATE.MENU; showScreen("menuScreen");
    }
  });
  document.getElementById("retryBtn").addEventListener("click", () => {
    stopSingAudio();
    if (hardcoreMode) {
      // one life across the whole campaign — dying always sends you back
      // to level 1 for a fresh attempt, never back to the level you died on.
      collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
      loadLevel(1);
      state = STATE.PLAYING;
      showScreen(null);
      updateSpecialModeBadge();
    } else {
      restartCurrentRun();
    }
  });
  document.getElementById("menuFromGameOverBtn").addEventListener("click", () => { stopSingAudio(); resetModeFlags(); state = STATE.MENU; showScreen("menuScreen"); });
  document.getElementById("playAgainBtn").addEventListener("click", () => {
    stopSingAudio();
    collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); runScore = 0;
    loadLevel(1); state = STATE.PLAYING; showScreen(null);
    updateSpecialModeBadge();
  });
  document.getElementById("menuFromVictoryBtn").addEventListener("click", () => { stopSingAudio(); resetModeFlags(); state = STATE.MENU; showScreen("menuScreen"); });
  document.getElementById("nextLevelBtn").addEventListener("click", () => {
    loadLevel(currentLevelNum + 1); state = STATE.PLAYING; showScreen(null);
    updateSpecialModeBadge();
  });

  function triggerGameOver() {
    state = STATE.GAMEOVER;
    const vign = document.getElementById("hellVignette");
    if (vign) vign.classList.remove("active");
    sfx.gameover();
    if (runScore > saveData.bestScore) { saveData.bestScore = runScore; writeSave(); }
    let earned = Math.max(1, Math.floor(runScore / 300));
    if (hardcoreMode) {
      earned *= 2; // hardcore risk pays double in upgrade points
      const clearedLevels = Math.max(0, currentLevelNum - 1);
      if (clearedLevels > saveData.hardcoreBestLevel) saveData.hardcoreBestLevel = clearedLevels;
    }
    saveData.upgradePoints += earned;
    writeSave();
    document.getElementById("gameOverLevelText").textContent = hardcoreMode
      ? __t("go.levelHardcore", { n: currentLevelNum, b: saveData.hardcoreBestLevel })
      : __t("go.level", { n: currentLevelNum });
    const scoreEl = document.getElementById("gameOverScoreText");
    if (scoreEl) scoreEl.textContent = __t("go.score", { s: runScore, b: saveData.bestScore, e: earned });
    const goImg = document.getElementById("gameOverImg");
    if (goImg) {
      goImg.src = GAMEOVER_IMAGES[gameOverImgIndex];
      gameOverImgIndex = (gameOverImgIndex + 1) % GAMEOVER_IMAGES.length; // alternate every death
    }
    showScreen("gameOverScreen");
  }
  // Shared by both ways a Score Attack run can end: clearing the level
  // (timedOut = false) or the 90s clock running out mid-level
  // (timedOut = true). Either way the run's score is final and gets
  // compared against the level's best.
  function endScoreAttackRun(timedOut) {
    const prevBest = saveData.scoreAttackBest[currentLevelNum];
    // a 0-point run (e.g. clock ran out before scoring anything) is never a "record"
    const isRecord = runScore > 0 && (prevBest === undefined || runScore > prevBest);
    if (isRecord) { saveData.scoreAttackBest[currentLevelNum] = runScore; writeSave(); }
    state = STATE.LEVEL_COMPLETE;
    sfx.gem();
    const resultEl = document.getElementById("scoreAttackResultText");
    if (resultEl) {
      const prefix = timedOut ? __t("sa.timeUp") : "";
      resultEl.textContent = prefix + (isRecord
        ? __t("sa.newRecord", { s: runScore })
        : __t("sa.yourScore", { s: runScore, b: prevBest === undefined ? 0 : prevBest }));
    }
    showScreen("scoreAttackResultScreen");
  }
  function triggerLevelComplete() {
    if (currentLevelNum === 0) { // tutorial stage — no medals/score/progression, just move on to level 1
      completeStoryIntro();
      collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear(); // keep the tutorial's own gem out of the real run's totals
      loadLevel(1);
      state = STATE.PLAYING;
      showScreen(null);
      return;
    }
    if (timeAttackMode) {
      const finalTime = timeAttackElapsed;
      const prevBest = saveData.timeAttackBest[currentLevelNum];
      const isRecord = prevBest === undefined || finalTime < prevBest;
      if (isRecord) { saveData.timeAttackBest[currentLevelNum] = finalTime; writeSave(); }
      state = STATE.LEVEL_COMPLETE;
      sfx.gem();
      const resultEl = document.getElementById("timeAttackResultText");
      if (resultEl) {
        resultEl.textContent = isRecord
          ? __t("ta.newRecord", { t: finalTime.toFixed(2) })
          : __t("ta.yourTime", { t: finalTime.toFixed(2), b: prevBest.toFixed(2) });
      }
      showScreen("timeAttackResultScreen");
      return;
    }
    if (practiceMode) {
      // no saves, no progression — just a clean loop of retry/back so the
      // player can drill a level as many times as they like.
      state = STATE.LEVEL_COMPLETE;
      sfx.gem();
      const resultEl = document.getElementById("practiceResultText");
      if (resultEl) resultEl.textContent = __t("pr.done", { n: currentLevelNum });
      showScreen("practiceResultScreen");
      return;
    }
    if (scoreAttackMode) {
      endScoreAttackRun(false);
      return;
    }
    if (level && level.worldCleared) return; // connected world: already cleared (the goal keeps overlapping while you walk through)

    unlockLevel(currentLevelNum + 1);
    const timeTaken = (performance.now() - levelStartTime) / 1000;
    const collected = level.gems.filter(g => g.collected).length;
    const gemsFraction = level.totalGems > 0 ? collected / level.totalGems : 1;
    const medal = computeMedal(level, timeTaken, gemsFraction, levelNoDamage);
    recordMedal(currentLevelNum, medal);
    const medalIcon = MEDAL_ICON[medal] || "";

    // PHASE 12 — Perfect Run: independent from the S-medal (which also
    // requires a time/gem threshold). A Perfect Run only cares about "did
    // nothing go wrong": no damage taken, no checkpoint bailout, and the
    // level was actually completed (true by definition at this point).
    // Doesn't touch medal/progression — purely an extra flag + small bonus.
    const isPerfectRun = levelNoDamage && !usedCheckpointThisLevel;
    if (isPerfectRun) {
      saveData.perfectRuns[currentLevelNum] = true;
    }

    // time bonus: faster, cleaner clears earn more points
    const timeBonus = Math.max(0, Math.round(TIME_BONUS_MAX - timeTaken * 3));
    addScore(timeBonus);

    // permanent upgrade currency: 1 point per level clear, +1 more per medal tier
    const medalBonus = medal === "gold" ? 2 : medal === "silver" ? 1 : 0;
    // Perfect Run reward: +1 upgrade point on top of the existing medal
    // bonus, every time it's achieved — same repeatable-reward pattern the
    // medal bonus already uses, so it doesn't change how progression works.
    const perfectRunBonus = isPerfectRun ? 1 : 0;
    let earnedUpgradePoints = 1 + medalBonus + perfectRunBonus;
    // Hardcore clears are worth double, and a completed level always raises
    // the run's high-water mark even before the run itself ends in death.
    if (hardcoreMode) {
      earnedUpgradePoints *= 2;
      if (currentLevelNum > saveData.hardcoreBestLevel) { saveData.hardcoreBestLevel = currentLevelNum; }
    }
    saveData.upgradePoints += earnedUpgradePoints;
    const coinsEarned = addCoins((15 + currentLevelNum * 2) * (hardcoreMode ? 2 : 1));
    if (coinsEarned) spawnFloatText(player.x + player.w / 2, player.y - 54, `🪙 +${coinsEarned}`, "#ffd166");
    writeSave();

    if (currentLevelNum >= TOTAL_LEVELS) {
      state = STATE.VICTORY;
      sfx.victory();
      vibrate([50, 60, 50, 60, 120]);
      flashScreen("rgba(255,255,255,0.9)", 0.8);
      if (runScore > saveData.bestScore) { saveData.bestScore = runScore; writeSave(); }
      if (!saveData.timeAttackUnlocked) { saveData.timeAttackUnlocked = true; writeSave(); }
      if (!saveData.storyCompleted) { saveData.storyCompleted = true; writeSave(); } // story finished -> every mode unlocks
      const victoryTextEl = document.getElementById("victoryGemsText");
      if (victoryTextEl) victoryTextEl.textContent = __t("vic.gems", { a: collectedGemsTotal, b: runTotalGemsPossible });
      const victoryMedalEl = document.getElementById("victoryMedalText");
      if (victoryMedalEl) victoryMedalEl.textContent = __t("vic.medal", { icon: medalIcon, m: medal === "s" ? __t("medal.sFull") : medal === "gold" ? __t("medal.goldFull") : medal === "silver" ? __t("medal.silverFull") : __t("medal.bronzeFull") });
      const victoryScoreEl = document.getElementById("victoryScoreText");
      if (victoryScoreEl) victoryScoreEl.textContent = __t("vic.score", { s: runScore, b: saveData.bestScore });
      const victoryPerfectEl = document.getElementById("victoryPerfectRunText");
      if (victoryPerfectEl) victoryPerfectEl.textContent = isPerfectRun ? __t("vic.perfect") : "";
      const victoryGhostEl = document.getElementById("victoryGhostText");
      if (victoryGhostEl) victoryGhostEl.textContent = "";
      if (saveData.goldSkinUnlocked) {
        const unlockEl = document.getElementById("victorySkinUnlock");
        if (unlockEl) unlockEl.textContent = __t("vic.goldAll");
      }
      if (hardcoreMode) {
        const ghostEl2 = document.getElementById("victoryGhostText");
        if (ghostEl2) ghostEl2.textContent = (ghostEl2.textContent ? ghostEl2.textContent + " · " : "") + __t("vic.hardcoreAll");
      }
      showScreen("victoryScreen");
    } else if (canGoNext()) {
      // Connected world: nothing loads. The segment is marked cleared (rewards/medal/save were just handled above) and
      // crossing its right edge swaps the next segment in without any cut.
      level.worldCleared = true;
      sfx.gem();
      spawnFloatText(player.x + player.w / 2, player.y - 30, `${medalIcon} +${timeBonus}`, "#5cff8a");
    } else {
      // No seamless link here (arena swap / special mode): advance with a normal load.
      sfx.gem();
      spawnFloatText(player.x + player.w / 2, player.y - 30, `${medalIcon} +${timeBonus}`, "#5cff8a");
      loadLevel(currentLevelNum + 1);
      state = STATE.PLAYING;
      showScreen(null);
      updateSpecialModeBadge();
    }
  }

  // ---------------------------------------------------------
  // PLAYER ACTIONS
  // ---------------------------------------------------------
  function tryAirBlast(continuous) {
    if (!canUseStoryFly()) return;
    if (level && level.isStoryPrologue && level.prologueArea === 2 && level.story && level.story.waitingForFirstFly && !level.story.flyUnlocked) {
      level.story.waitingForFirstFly = false;
      level.story.flyUnlocked = true;
      level.story.flyDiscoveryStatus = "completed";
      if (document.body) document.body.classList.remove("story-force-airpush-btn");
      showTutorialHint(__t("story.area2.flying"));
      updateButtonStates();
      // Give the very first flight burst a strong upward + forward boost so the hero immediately soars above the monster horde!
      player.vy = -780;
      player.vx = 340;
      player.onGround = false;
    }
    if (player.blastCooldown > 0) return;
    if (player.blastStolen) {
      // a thief is holding the Air Blast — nothing happens until it's
      // killed (or the level/checkpoint is restarted); a rare cue so the
      // player understands why the button stopped working, without
      // spamming a float-text on every single held-button tick.
      if (!continuous && Math.random() < 0.35) {
        spawnFloatText(player.x + player.w / 2, player.y - 28, __t("msg.thiefStole"), "#ffcf5c");
      }
      return;
    }
    player.blastCooldown = 0; // Air Blast has no cooldown — always available
    const wasOnGround = player.onGround; // captured before we clear it below, used for the ground-dust kick-up
    // PHASE 13 — feeds the boss's behavior-adaptation stats (see updateBoss/
    // chooseBossPattern); harmless no-op outside an active boss fight.
    if (level.boss && level.boss.alive) {
      if (!level.boss.stats) level.boss.stats = { grounded: 0, airborne: 0, dashUses: 0, recentPatterns: [] };
      level.boss.stats.dashUses++;
    }

    // The joystick/arrow now sets the travel direction DIRECTLY — push the
    // stick up and the blast carries you up, push it toward the wall/enemy
    // and it carries you that way, exactly like a jetpack aimed where you
    // point it. (No more rocket-style recoil, which used to send the player
    // the OPPOSITE way of the arrow and made "up" feel broken.)
    // No input -> straight up, so a plain tap always gets you off the ground.
    let aimX = joystick.aimDx, aimY = joystick.aimDy;
    const aimMag = Math.hypot(aimX, aimY);
    if (!joystick.active || aimMag < 0.2) { aimX = 0; aimY = -1; }
    else { aimX /= aimMag; aimY /= aimMag; }
    const dx = aimX, dy = aimY; // travel direction = arrow direction (ground or air)

    // ease into the new velocity instead of snapping to it instantly, and
    // fly through it with lightened gravity for a real "flying" glide
    // instead of a hop/jump. While the button is held, this function is
    // called repeatedly at a short interval (see BLAST_HOLD_INTERVAL in
    // update()) with continuous=true — each call re-targets the velocity
    // and re-arms the ease, so the player keeps gliding upward smoothly in
    // small feel-able pushes instead of one instant snap-to-the-top jump.
    // Charge Blast: while continuously held, the sustained pulses ramp up in
    // force (and energy cost) the longer the button has stayed down.
    let chargeMul = 1;
    if (continuous && player.blastChargeTime > 0) {
      chargeMul = 1 + (player.blastChargeTime / CHARGE_MAX_TIME) * CHARGE_MAX_BONUS;
      const chargeCost = CHARGE_ENERGY_BASE + (chargeMul - 1) * CHARGE_ENERGY_SCALE;
      if (player.energy >= chargeCost) {
        player.energy -= chargeCost;
        updateEnergyUI();
      } else {
        chargeMul = 1; // not enough energy to sustain the charge bonus this pulse
      }
    }

    // Blast Chain: consecutive real taps (never the held-continuous
    // auto-repeat) fired within BLAST_CHAIN_WINDOW_MS of each other stack a
    // small travel-force bonus, rewarding tight tap timing instead of just
    // holding the button. Missing the window resets the chain.
    let chainMul = 1;
    if (!continuous) {
      const now = performance.now();
      blastChainCount = (now - lastDiscreteBlastAt < BLAST_CHAIN_WINDOW_MS)
        ? Math.min(blastChainCount + 1, BLAST_CHAIN_MAX_TIER)
        : 1;
      lastDiscreteBlastAt = now;
      chainMul = 1 + (blastChainCount - 1) * BLAST_CHAIN_FORCE_PER_TIER;
      if (blastChainCount >= 2) {
        addScore(blastChainCount * 5, player.x + player.w / 2, player.y - 20, `CHAIN x${blastChainCount}`, "#bfe8ff");
      }
    }

    // Recovery Blast: cutting a long freefall short instead of riding it
    // out - a real "get back in control" save, not just any old blast.
    if (!wasOnGround && fallTime > RECOVERY_FALL_TIME) {
      addScore(RECOVERY_SCORE, player.x + player.w / 2, player.y - 40, "RECOVERY!", "#8affc1");
      fallTime = 0;
    }

    player.blastTargetVX = dx * AIR_BLAST_FORCE * chargeMul * chainMul;
    player.blastTargetVY = dy * AIR_BLAST_FORCE * 1.15 * chargeMul * chainMul - 120;
    if (dy < 0.2 && dy > -0.2) player.blastTargetVY -= 200; // mostly-sideways blasts still get some lift

    // Wall Blast: if we're still inside the post-wall-touch grace window and
    // this blast pushes away from that wall, add an extra kick-off impulse —
    // a real wall-jump, on top of the normal recoil.
    let wallKicked = false;
    if (player.wallTime > 0 && dx !== 0 && Math.sign(dx) === -player.wallSide) {
      wallKicked = true;
      player.blastTargetVX += -player.wallSide * WALL_KICK_VX;
      player.blastTargetVY += WALL_KICK_VY;
      player.wallTime = 0;
    }
    if (chargeMul > 1.01 || wallKicked) {
      const glowR = wallKicked ? "#ffe38a" : "#eaf9ff";
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, glowR, Math.round(10 * chargeMul), 260, 0.4);
    }

    player.blastEase = 1;
    player.onGround = false;
    player.blastFx = 0.28;
    player.blastDirX = dx;
    player.blastDirY = dy;
    lastBlastAt = performance.now();
    blastPulseEvents.push(mirrorClock); // lets Mirror enemies echo this blast later
    if (dx !== 0) player.facing = dx > 0 ? 1 : -1;
    const cx = player.x + player.w / 2, cy = player.y + player.h / 2;
    // the air jet itself bursts out opposite to travel (i.e. toward aimX/aimY)
    // Held-repeat pulses are toned down (fewer particles, softer shake/sound)
    // so the sustained climb reads as one smooth flight, not a string of
    // separate "hits".
    const trailColor = getTrailColor();
    // nozzle sits BEHIND the travel direction (opposite of dx/dy) so the
    // exhaust reads as pushing the player forward, like a real thruster
    spawnParticles(cx - dx * 18, cy - dy * 18, trailColor, continuous ? 9 : 26, 320, 0.55);
    for (let i = 0; i < (continuous ? 3 : 6); i++) {
      spawnStreak(cx - dx * 16, cy - dy * 16, trailColor, -dx, -dy, 260, continuous ? 0.18 : 0.26, continuous ? 14 : 20);
    }
    screenShake = Math.max(screenShake, continuous ? 2 : 6);
    sfx.blast(continuous);
    vibrate(continuous ? 7 : 18);

    // Ground dust: a mostly-horizontal blast fired while still grounded
    // kicks up a puff of dust behind the player at their feet — the same
    // "something real just pushed off the ground" cue a jump would give,
    // but only when the blast is actually horizontal enough to plausibly
    // scrape the floor.
    if (wasOnGround && Math.abs(dx) > 0.35) {
      const footY = player.y + player.h - 2;
      const kickX = cx - dx * 12; // dust kicks up on the trailing side, behind the direction of travel
      spawnParticles(kickX, footY, "#aab8c2", continuous ? 3 : 7, 90, continuous ? 0.28 : 0.4, "dust");
    }

    // --- Air Blast combat interactions ---
    // 1) Deflect nearby incoming enemy projectiles back at whoever fired them.
    for (const pr of projectiles) {
      if (pr.friendly) continue;
      if (Math.hypot(pr.x - cx, pr.y - cy) < BLAST_PARRY_RADIUS) {
        pr.vx *= -1.15; pr.vy *= -1.15;
        pr.friendly = true;
        pr.dmg = 20;
        pr.life = Math.max(pr.life, 1.2);
        spawnParticles(pr.x, pr.y, "#7fe0ff", 10, 160, 0.3);
        sfx.hit();
      }
    }

    // 2) Hit enemies caught in the jet's path: break shields, and punch
    //    light enemies away. The enemy closest to the player, in front along
    //    the aim direction, flies into the air and gets shoved back hard;
    //    any others lined up behind it only get a lighter push — like a
    //    real gust hitting whoever's standing in the way first.
    const punchTargets = [];
    for (const e of level.enemies) {
      if (!e.alive) continue;
      const ex = e.x + e.w / 2, ey = e.y + e.h / 2;
      const edx = ex - cx, edy = ey - cy;
      const dist = Math.hypot(edx, edy);
      if (dist > BLAST_HIT_RADIUS) continue;
      if (e.type === "shield" && e.shielded) {
        e.shielded = false;
        e.shieldBreakFx = 0.4;
        spawnParticles(ex, ey, "#ffffff", 18, 220, 0.5);
        sfx.hit();
        continue;
      }
      // Legendary AI: elites are too heavy to be knocked back by Air Blast,
      // but a hit still teaches them something — each one remembers which
      // side it keeps getting blasted from, and reacts faster to that side
      // next time it attacks (see the "elite" branch in updateEnemies).
      if (e.type === "elite") {
        if (!e.hitSides) e.hitSides = { left: 0, right: 0 };
        if (cx < ex) e.hitSides.left++; else e.hitSides.right++;
        e.hitFlash = 0.15;
        spawnParticles(ex, ey, "#b98cff", 8, 140, 0.25);
        sfx.hit();
        continue;
      }
      // Cloner: bullets can't finish it off (see the projectile-hit loop),
      // but a close, direct Air Blast hit kills it outright — clones
      // included, since they're marked canSplit:false and never split again.
      if (e.type === "cloner" && dist < CLONER_DIRECT_HIT_RADIUS) {
        e.alive = false;
        spawnParticles(ex, ey, "#5cffb0", 20, 220, 0.5);
        sfx.hit();
        registerKill(SCORE_ENEMY, ex, ey, "#5cffb0");
        continue;
      }

      // Thief: handled entirely in updateEnemies (patrol/telegraph/dash
      // state machine) — a blast hit here just knocks it back like a
      // normal light enemy, same as walker/fast/chaser; it doesn't drop
      // or lose anything from being punched. See the "thief" branch in
      // updateEnemies for how the steal itself actually happens.

      if (e.type === "walker" || e.type === "fast" || e.type === "chaser" || e.type === "bomber" || e.type === "cloner" || e.type === "trapper" || e.type === "thief") {
        // must be roughly in front of the jet (aimed direction), not just
        // anywhere nearby, so the punch only lands on whoever's in the way
        const align = dist > 0.001 ? (edx * aimX + edy * aimY) / dist : 1;
        if (align < BLAST_CONE_DOT) {
          // Dodge reaction: a chaser that's alert and nearby but not lined up
          // to actually get hit has a chance to flinch/hop away on reflex,
          // instead of just standing there ignoring the gust that missed it.
          if (e.type === "chaser" && dist < BLAST_HIT_RADIUS * 1.4 && Math.random() < 0.55) {
            e.panicTime = 0.3;
            e.panicVX = Math.sign(ex - cx || 1) * 200;
            spawnParticles(ex, ey, "#ffffff", 5, 90, 0.2);
          }
          continue;
        }
        // Getting punched away always defuses a Bomber's fuse, even if it
        // had already armed — this is the intended safe counterplay.
        if (e.type === "bomber") { e.armed = false; e.fuseTimer = 0; }
        punchTargets.push({ e, ex, ey, dist });
      }
    }
    punchTargets.sort((a, b) => a.dist - b.dist);
    punchTargets.forEach((t, i) => {
      const e = t.e;
      const primary = i === 0;
      e.knockbackVX = aimX * (primary ? BLAST_LAUNCH_KNOCKBACK_SPEED : BLAST_CHAIN_KNOCKBACK_SPEED);
      e.knockbackVY = primary ? BLAST_LAUNCH_VY : BLAST_CHAIN_VY;
      e.knockbackGroundY = e.y;
      e.knockbackTime = BLAST_KNOCKBACK_TIME;
      e.hitFlash = primary ? 0.2 : 0.12;
      spawnParticles(t.ex, t.ey, "#ffffff", primary ? 16 : 8, primary ? 240 : 140, primary ? 0.4 : 0.25);
      // "feeds" the gust straight through the enemy in the blast direction —
      // reads as the air actually punching through them, not just a static burst
      const feedCount = primary ? 6 : 3;
      for (let k = 0; k < feedCount; k++) {
        spawnStreak(t.ex - aimX * 12, t.ey - aimY * 12, "#bfe8ff", aimX, aimY, 240, primary ? 0.24 : 0.18, primary ? 18 : 13);
      }
    });

    // 3) Versus mode: Air Blast also hits the opposing player at close range.
    if (mp.active && mp.mode === "versus" && mp.roundActive && player2.connected) {
      const p2x = player2.x + player2.w / 2, p2y = player2.y + player2.h / 2;
      if (Math.hypot(p2x - cx, p2y - cy) < BLAST_HIT_RADIUS) {
        const dmg = 16;
        MP.sendCtrl({ t: "hit", dmg });
        player2.health = Math.max(0, player2.health - dmg); // optimistic local prediction; corrected by next snapshot
        spawnParticles(p2x, p2y, "#ffffff", 14, 220, 0.4);
        sfx.hit();
      }
    }
    // PHASE 1 (FFA/Team): same close-range blast check, generalized over
    // every remote player instead of the single player2 mirror.
    if (mp.active && (mp.mode === "ffa" || mp.mode === "team") && mp.ffaAlive) {
      Object.keys(remotePlayers).forEach((id) => {
        const rp = remotePlayers[id];
        if (!rp.alive || !rp.connected) return;
        if (mp.mode === "team" && rp.team === myFfaTeam) return; // no friendly fire
        const rx = rp.x + PLAYER_W / 2, ry = rp.y + PLAYER_H / 2;
        if (Math.hypot(rx - cx, ry - cy) < BLAST_HIT_RADIUS) {
          const dmg = 16;
          sendFfaHit(id, dmg);
          rp.health = Math.max(0, rp.health - dmg); // optimistic; corrected by next host broadcast
          spawnParticles(rx, ry, "#ffffff", 14, 220, 0.4);
          sfx.hit();
        }
      });
    }
  }

  // ---- weapon selection ------------------------------------------------
  // Multiplayer keeps everyone on the machine gun: shots are hit-tested on
  // each client against remote players, and the pellet/beam rules were not
  // designed or balanced for PvP or the room-synced modes.
  function weaponUnlocked(id) {
    if (mp.active) return id === "gun";
    if (currentLevelNum < 1) return id === "gun";           // tutorial / story prologue: the scripted machine gun
    if (saveData.storyCompleted || specialSeedKind() === "legend") return true;
    return saveData.unlockedLevel >= (WEAPON_UNLOCK_LEVEL[id] || 999);
  }
  function availableWeapons() { return WEAPON_ORDER.filter(weaponUnlocked); }
  function activeWeapon() {
    if (mp.active || currentLevelNum < 1) return "gun";
    const w = saveData.weapon;
    if (weaponUnlocked(w)) return w;
    const av = availableWeapons();
    return av.length ? av[av.length - 1] : "melee";
  }
  // Tell the player when clearing a level earns a new weapon.
  function announceNewWeapons(prevUnlocked, nowUnlocked) {
    for (const id of WEAPON_ORDER) {
      const lv = WEAPON_UNLOCK_LEVEL[id];
      if (lv > prevUnlocked && lv <= nowUnlocked) {
        showSeedBanner(__t("weapon.new", { w: WEAPONS[id].icon + " " + WEAPONS[id].name }));
        if (saveData.weapon !== id) { saveData.weapon = id; }
        lastPulseLabel = "";
      }
    }
  }
  let laserBeams = []; // visual only — the damage comes from the beam's projectiles
  function selectWeapon(id) {
    if (isStoryAbilitiesRestricted()) return;
    if (!WEAPONS[id]) return;
    if (!mp.active && !weaponUnlocked(id)) return;
    if (mp.active) {
      spawnFloatText(player.x + player.w / 2, player.y - 34, __t("msg.soloWeapons"), "#ffcf5c");
      return;
    }
    if (saveData.weapon === id) return;
    saveData.weapon = id;
    writeSave();
    player.pulseCooldown = 0;
    spawnFloatText(player.x + player.w / 2, player.y - 34, `${WEAPONS[id].icon} ${WEAPONS[id].name}`, "#8affc1");
    vibrate(8);
    updateEnergyUI();
  }
  function cycleWeapon() {
    const av = availableWeapons();
    if (av.length < 2) return;
    const i = av.indexOf(activeWeapon());
    selectWeapon(av[(i + 1) % av.length]);
  }
  // same aim rule as the machine gun: toward the joystick/arrows, else facing
  function getWeaponAim() {
    let adx = joystick.aimDx, ady = joystick.aimDy;
    const amag = Math.hypot(adx, ady);
    if (!joystick.active || amag < 0.2) { adx = player.facing; ady = 0; }
    else { adx /= amag; ady /= amag; }
    return {
      adx, ady, aimAng: Math.atan2(ady, adx),
      mx: player.x + player.w / 2 + adx * (player.w / 2 + 4),
      my: player.y + player.h / 2 + ady * (player.h / 2 + 4)
    };
  }
  function fireActiveWeapon() {
    if (!canUseStoryShoot()) return;
    if (level && level.isStoryPrologue && level.prologueArea === 2 && level.story) {
      const st = level.story;
      if (st.ammoDepleted || st.ammoLeft <= 0) {
        const now = performance.now();
        if (now - st.lastEmptyClickAt > 650) {
          st.lastEmptyClickAt = now;
          playTone(130, 0.06, "square", 0.08, 90);
          spawnFloatText(player.x + player.w / 2, player.y - 28, __t("story.area2.noAmmoFloat"), "#ff5c7a");
        }
        return;
      }
      // Throttle ammo consumption in Area 2 to ~1 bullet per 95ms so 15 shots feel like a real burst that kills 2-3 monsters before running dry
      const now = performance.now();
      if (now - (st.lastShotAt || 0) < 95) return;
      st.lastShotAt = now;
      st.ammoLeft = Math.max(0, st.ammoLeft - 1);
      lastPulseLabel = ""; // refresh ammo counter on button
      if (st.ammoLeft === 0 && !st.ammoDepleted) {
        st.ammoDepleted = true;
        spawnFloatText(player.x + player.w / 2, player.y - 36, __t("story.area2.noAmmoFloat"), "#ff5c7a");
        showTutorialHint(__t("story.area2.noAmmo"));
        playTone(110, 0.25, "sawtooth", 0.14, 70);
      }
      updateButtonStates();
    }
    const w = activeWeapon();
    if (w === "shotgun") tryShotgun();
    else if (w === "laser") tryLaser();
    else if (w === "melee") tryMelee();
    else tryEnergyPulse();
  }
  function tryShotgun() {
    if (player.pulseCooldown > 0) return;
    if (ammoWeaponKey() === "shotgun") {
      if (level.ammo.shotgun <= 0) { noAmmoFeedback(); return; }
      level.ammo.shotgun--;
    }
    player.pulseCooldown = SHOTGUN_COOLDOWN;
    const { adx, ady, aimAng, mx, my } = getWeaponAim();
    const dmg = effPulseDamage() * SHOTGUN_DMG_MUL * (player.overchargeTime > 0 ? 2 : 1);
    const n = SHOTGUN_PELLETS + (player.rapidTime > 0 ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? (i / (n - 1)) * 2 - 1 : 0; // fanned evenly across the cone, plus a little jitter
      const ang = aimAng + t * SHOTGUN_SPREAD + rand(-0.04, 0.04);
      const sp = SHOTGUN_SPEED * rand(0.9, 1.1);
      projectiles.push({
        x: mx, y: my, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        life: SHOTGUN_RANGE / sp, friendly: true, r: 8, dmg,
        breaksShield: true, weapon: "shotgun"
      });
    }
    // recoil: a real shove opposite to the aim — usable as a short dash
    player.vx -= adx * SHOTGUN_RECOIL;
    player.vy -= ady * SHOTGUN_RECOIL * 0.7;
    if (ady < -0.3) player.onGround = false;
    if (Math.abs(adx) > 0.15) player.facing = adx > 0 ? 1 : -1;
    spawnParticles(mx, my, "#ffb347", 14, 200, 0.18);
    spawnParticles(mx, my, "#8a5a1f", 4, 80, 0.3);
    sfx.pulse(); sfx.hit();
    vibrate(22);
    screenShake = Math.min(9, screenShake + 5);
  }
  let laserLocked = false, laserLastAt = 0, laserFxAt = 0, laserSaveAcc = 0;
  function tryLaser() {
    const now = performance.now();
    // time since the previous shot, so the battery drain is frame-rate independent
    const ldt = (now - laserLastAt) < 120 ? Math.min(0.05, (now - laserLastAt) / 1000) : 1 / 60;
    if (!infBattery() && (!saveData.laserBatteryFound || saveData.laserBattery <= 0)) {
      if (now - laserFxAt > 700) {
        laserFxAt = now;
        spawnFloatText(player.x + player.w / 2, player.y - 28, __t("msg.noBattery"), "#7fe0ff");
      }
      return;
    }
    laserLastAt = now;
    if (!infBattery()) {
      saveData.laserBattery = Math.max(0, saveData.laserBattery - LASER_BATTERY_PER_SEC * ldt);
      laserSaveAcc += ldt;
      if (laserSaveAcc > 1.5 || saveData.laserBattery <= 0) { laserSaveAcc = 0; writeSave(); }
    }
    updateBatteryUI();
    player.pulseCooldown = LASER_COOLDOWN;
    const { adx, ady, mx, my } = getWeaponAim();
    // the beam stops at solid ground/platforms and at a still-shielded enemy
    let len = LASER_RANGE;
    for (let d = 10; d <= LASER_RANGE; d += 8) {
      const px = mx + adx * d, py = my + ady * d;
      let stop = false;
      for (const p of level.platforms) {
        if (px >= p.x && px <= p.x + p.w && py >= p.y && py <= p.y + p.h) { stop = true; break; }
      }
      if (!stop && level.gates) {
        for (const gt of level.gates) {
          if (!gt.open && px >= gt.x && px <= gt.x + gt.w && py >= gt.y) { stop = true; break; }
        }
      }
      if (!stop) {
        for (const e of level.enemies) {
          if (e.alive && e.type === "shield" && e.shielded &&
              Math.hypot(px - (e.x + e.w / 2), py - (e.y + e.h / 2)) < 24) { stop = true; break; }
        }
      }
      if (stop) { len = d; break; }
    }
    const dmg = effPulseDamage() * LASER_DMG_MUL * (player.overchargeTime > 0 ? 2 : 1);
    const hit = new Set(); // shared: each target is damaged once per beam
    const segs = Math.max(1, Math.floor(len / LASER_STEP));
    for (let s = 1; s <= segs; s++) {
      const d = s * LASER_STEP;
      projectiles.push({
        x: mx + adx * d, y: my + ady * d, vx: adx, vy: ady,
        life: LASER_LIFE, friendly: true, r: 14, dmg,
        pierce: true, hit, beam: true, weapon: "laser", noSplit: true
      });
    }
    laserBeams.push({ x1: mx, y1: my, x2: mx + adx * len, y2: my + ady * len, life: 0.07, max: 0.07 });
    if (Math.abs(adx) > 0.15) player.facing = adx > 0 ? 1 : -1;
    spawnParticles(mx, my, "#9ff6ff", 2, 150, 0.15);
    // sound / haptics are throttled: the beam fires every frame now
    if (now - laserFxAt > 90) { laserFxAt = now; sfx.pulse(); vibrate(8); }
    screenShake = Math.min(3, screenShake + 0.6);
    updateEnergyUI();
    lastPulseLabel = "";
  }

  // ---------------------------------------------------------
  // AIR PUSH — radial shockwave. Damage goes through the normal friendly-projectile
  // hit pipeline (the same one dash/melee use: shields, cloners, fixed-hit waves,
  // bosses, score/combo all stay consistent); the shove itself is a short animated
  // push handled in updateEnemies (never knocks an enemy off its patrol ledge to
  // its death, unlike Air Blast). Single-player only for now (no multiplayer sync).
  // ---------------------------------------------------------
  let airPushFx = []; // visual only
  function airPushAvailable() {
    return !mp.active && (AIRPUSH_DEV_UNLOCK || !!saveData.airPushUnlocked);
  }
  function airPushFree() { return player.infEnergyTime > 0 || player.legendTime > 0; }
  function airPushReady() {
    return airPushAvailable() && player.airPushCooldown <= 0 && (airPushFree() || player.energy >= AIRPUSH_ENERGY);
  }
  function tryAirPush() {
    if (state !== STATE.PLAYING || overviewMode || bagOpen || worldMapOpen || player.down) return false;
    if (level && level.isStoryPrologue && level.story && level.story.waitingForFirstAirPush && !level.story.airPushTriggered) {
      if (performance.now() < (level.story.promptArmedAt || 0)) return false; // arming delay: the scene must be seen, not skipped
      executeFirstSuperAirPush();
      return true;
    }
    if (!airPushReady()) return false;
    if (!airPushFree()) { player.energy = Math.max(0, player.energy - AIRPUSH_ENERGY); updateEnergyUI(); }
    player.airPushCooldown = AIRPUSH_COOLDOWN;
    const cx = player.x + player.w / 2, cy = player.y + player.h / 2;

    // 1) damage: invisible friendly hit-areas on both sides (each enemy / boss is hit once per cast)
    const hit = new Set();
    for (const side of [-1, 1]) {
      for (const d of [45, 85, 125]) {
        for (const yo of [-100, -55, -10, 35]) {
          if (Math.hypot(d, yo) > 140) continue; // keeps the hit area roughly circular, in line with AIRPUSH_RADIUS
          projectiles.push({
            x: cx + side * d, y: cy + yo, vx: side, vy: 0,
            life: 0.08, friendly: true, r: 34, dmg: AIRPUSH_DAMAGE,
            pierce: true, hit, beam: true, breaksShield: true, noSplit: true, push: 1, weapon: "airpush"
          });
        }
      }
    }

    // 2) shove: every pushable enemy inside the radius is thrown away from the player and briefly stunned.
    //    Elites and mini-bosses are heavy: tiny shove, almost no stun. (The final boss only takes damage.)
    for (const e of level.enemies) {
      if (!e.alive || e.dormant) continue;
      const ex = e.x + e.w / 2, ey = e.y + e.h / 2;
      if (Math.hypot(ex - cx, ey - cy) > AIRPUSH_RADIUS) continue;
      if (e.type === "bomber") { e.armed = false; e.fuseTimer = 0; } // like Air Blast: a shove defuses a lit Bomber
      if (!AIRPUSH_PUSHED_TYPES.has(e.type)) continue;
      const heavy = e.type === "elite" || e.type === "mboss";
      const dir = ex >= cx ? 1 : -1;
      e.apVX = dir * (heavy ? AIRPUSH_HEAVY_PUSH_SPEED : AIRPUSH_PUSH_SPEED);
      e.apTime = heavy ? AIRPUSH_HEAVY_STUN : AIRPUSH_STUN;
      e.hitFlash = 0.15;
      spawnParticles(ex, ey, "#ffffff", heavy ? 6 : 12, 220, 0.3);
    }

    // 3) feedback
    airPushFx.push({ x: cx, y: cy, life: 0.4, max: 0.4 });
    spawnParticles(cx, cy, "#bfe8ff", 22, 300, 0.45);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      spawnStreak(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26, "#d9f4ff", Math.cos(a), Math.sin(a), 320, 0.3, 16);
    }
    sfx.airpush();
    vibrate(18);
    screenShake = Math.max(screenShake, 5);
    if (level && level.isStoryPrologue && level.prologueArea === 2 && level.story && level.story.hordeSpawned) {
      level.story.airPushTriesAfterAmmo = (level.story.airPushTriesAfterAmmo || 0) + 1;
      // Keep the horde overwhelming in Area 2: any monster shoved by Air Push gets pushed back but reinforcements / health keep the horde too big to wipe out!
      for (const e of level.enemies) {
        if (e.alive && e.isHordeMonster && e.health < 40) e.health = 40;
      }
    }
    return true;
  }
  function drawAirPushFx() {
    for (const f of airPushFx) {
      const a = Math.max(0, f.life / f.max), t = 1 - a;
      const sx = f.x - camera.x;
      const rad = f.radius || AIRPUSH_RADIUS;
      ctx.save();
      ctx.lineCap = "round";
      if (f.superBlast) {
        // Super Awakening Air Push: multi-layered cyan/violet/gold shockwave rings + radial energy burst
        const rg = ctx.createRadialGradient(sx, f.y, 10, sx, f.y, 30 + t * rad);
        rg.addColorStop(0, `rgba(255,255,255,${0.75 * (1 - t)})`);
        rg.addColorStop(0.45, `rgba(47,224,255,${0.55 * (1 - t)})`);
        rg.addColorStop(0.8, `rgba(198,92,255,${0.35 * (1 - t)})`);
        rg.addColorStop(1, "rgba(198,92,255,0)");
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(sx, f.y, 30 + t * rad, 0, Math.PI * 2); ctx.fill();
        for (const [lag, col, wMul] of [[0, "#ffffff", 18], [0.14, "#2fe0ff", 14], [0.28, "#c65cff", 11], [0.42, "#ffd166", 8]]) {
          const tt = t - lag;
          if (tt <= 0 || tt >= 1) continue;
          ctx.globalAlpha = 0.9 * (1 - tt);
          ctx.strokeStyle = col;
          ctx.shadowColor = col;
          ctx.shadowBlur = 22;
          ctx.lineWidth = 4 + wMul * (1 - tt);
          ctx.beginPath(); ctx.arc(sx, f.y, 28 + tt * (rad - 28), 0, Math.PI * 2); ctx.stroke();
        }
      } else {
        for (const lag of [0, 0.25]) {
          const tt = t - lag;
          if (tt <= 0) continue;
          ctx.globalAlpha = 0.6 * (1 - tt);
          ctx.strokeStyle = lag ? "#7fe0ff" : "#eafcff";
          ctx.lineWidth = 3 + 9 * (1 - tt);
          ctx.beginPath(); ctx.arc(sx, f.y, 24 + tt * (rad - 24), 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  let slashFx = []; // visual only
  // Dash is its own action (Shift / E / X / the 🌀 button), independent of the
  // selected weapon and of the gun's fire button. Online it is a pure
  // mobility move: no damage and no i-frames (see updateDash).
  function tryDash() {
    if (isStoryAbilitiesRestricted()) return;
    if (state !== STATE.PLAYING || player.down) return;
    if (player.dashCooldown > 0 || player.dashTime > 0) return;
    player.dashCooldown = DASH_COOLDOWN;
    const { adx, ady } = getWeaponAim();
    player.dashDirX = adx; player.dashDirY = ady;
    player.dashTime = DASH_TIME;
    player.dashHit = new Set(); // each enemy / the boss is damaged once per dash
    player.onGround = false;
    player.blastEase = 0;
    if (Math.abs(adx) > 0.15) player.facing = adx > 0 ? 1 : -1;
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#bfe8ff", 14, 260, 0.3);
    sfx.blast(false);
    vibrate(14);
    screenShake = Math.max(screenShake, 4);
  }
  // runs every frame while dashing (from update): overrides velocity, grants
  // i-frames and drops invisible hit-areas along the path
  function updateDash(dt) {
    if (player.dashTime <= 0) return;
    player.dashTime -= dt;
    player.vx = player.dashDirX * DASH_SPEED;
    player.vy = player.dashDirY * DASH_SPEED;
    const cx = player.x + player.w / 2, cy = player.y + player.h / 2;
    if (!mp.active) {
      player.invuln = Math.max(player.invuln, 0.12);
      projectiles.push({
      x: cx, y: cy, vx: player.dashDirX, vy: player.dashDirY,
      life: 0.05, friendly: true, r: 26, dmg: effPulseDamage() * DASH_DMG_MUL * (player.overchargeTime > 0 ? 2 : 1),
      pierce: true, hit: player.dashHit, beam: true, breaksShield: true, noSplit: true, push: 30, weapon: "dash"
      });
    }
    spawnParticles(cx, cy, "#9ff6ff", 2, 120, 0.25);
    if (player.dashTime <= 0) { // keep a little momentum out of the dash, not the full 1000px/s
      player.dashTime = 0;
      player.vx *= 0.3; player.vy *= 0.3;
    }
  }
  function tryMelee() {
    if (player.pulseCooldown > 0) return;
    player.pulseCooldown = MELEE_COOLDOWN;
    const { adx, ady, aimAng } = getWeaponAim();
    const cx = player.x + player.w / 2, cy = player.y + player.h / 2;
    const dmg = effPulseDamage() * MELEE_DMG_MUL * (player.overchargeTime > 0 ? 2 : 1);
    const hit = new Set();
    for (const off of [-0.55, -0.27, 0, 0.27, 0.55]) {
      for (const d of [26, 52, 78]) {
        const a = aimAng + off;
        projectiles.push({
          x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, vx: adx, vy: ady,
          life: 0.09, friendly: true, r: 22, dmg, pierce: true, hit,
          beam: true, breaksShield: true, noSplit: true, push: MELEE_PUSH, weapon: "melee"
        });
      }
    }
    // deflect enemy projectiles that are inside the swing, back along the aim
    let deflected = 0;
    for (const p of projectiles) {
      if (p.friendly) continue;
      const dx = p.x - cx, dy = p.y - cy, dist = Math.hypot(dx, dy);
      if (dist > MELEE_REACH + 14) continue;
      if (dist > 8 && (dx * adx + dy * ady) / dist < -0.25) continue; // behind the swing
      const sp = Math.max(Math.hypot(p.vx, p.vy), 380) * 1.25;
      p.friendly = true; p.vx = adx * sp; p.vy = ady * sp;
      p.dmg = effPulseDamage(); p.life = Math.max(p.life, 0.9);
      deflected++;
    }
    if (deflected) spawnFloatText(cx, cy - 34, __t("msg.deflect"), "#ffe38a");
    slashFx.push({ x: cx, y: cy, ang: aimAng, life: 0.17, max: 0.17 });
    if (Math.abs(adx) > 0.15) player.facing = adx > 0 ? 1 : -1;
    spawnParticles(cx + adx * 50, cy + ady * 50, "#fff3c4", 8, 180, 0.2);
    sfx.pulse();
    vibrate(12);
    screenShake = Math.min(6, screenShake + 2.5);
  }

  let lastGunEmptyAt = 0;
  // Machine-gun ammo is finite on the final boss level (solo only, gun selected).
  function ammoWeaponKey() {
    if (!level || !level.ammo || mp.active || currentLevelNum < 1) return null;
    const w = activeWeapon();
    return (w === "gun" || w === "shotgun") ? w : null;
  }
  function gunAmmoLimited() { return ammoWeaponKey() === "gun"; }
  function noAmmoFeedback() {
    const nowE = performance.now();
    if (nowE - lastGunEmptyAt > 650) {
      lastGunEmptyAt = nowE;
      playTone(130, 0.06, "square", 0.08, 90);
      spawnFloatText(player.x + player.w / 2, player.y - 28, __t("story.area2.noAmmoFloat"), "#ff5c7a");
    }
  }
  function updateAmmoCrates() {
    if (level && level.batteries) {
      for (const bt of level.batteries) {
        if (bt.collected) continue;
        if (Math.hypot((player.x + player.w / 2) - bt.x, (player.y + player.h / 2) - bt.y) < bt.r + 24) {
          bt.collected = true;
          saveData.laserBatteryFound = true;
          saveData.laserBattery = bt.first ? 100 : Math.min(100, saveData.laserBattery + bt.amount);
          writeSave();
          spawnParticles(bt.x, bt.y, "#7fe0ff", 24, 240, 0.6);
          sfx.gem(); vibrate(30);
          spawnFloatText(bt.x, bt.y - 14, bt.first ? __t("msg.batteryFound") : `🔋 +${bt.amount}%`, "#7fe0ff");
          if (bt.first) showSeedBanner(__t("msg.batteryFound"));
          lastPulseLabel = ""; updateBatteryUI();
        }
      }
    }
    if (!level || !level.ammoCrates) return;
    for (const c of level.ammoCrates) {
      if (c.collected) continue;
      if (Math.hypot((player.x + player.w / 2) - c.x, (player.y + player.h / 2) - c.y) < c.r + 24) {
        c.collected = true;
        level.ammo.gun += BOSS_AMMO_CRATE; level.ammo.shotgun += 6;
        spawnParticles(c.x, c.y, "#ffcf5c", 16, 200, 0.45);
        sfx.gem(); vibrate(20);
        spawnFloatText(c.x, c.y - 10, "🔫 +" + BOSS_AMMO_CRATE + "  💥 +6", "#ffcf5c");
      }
    }
  }
  function drawAmmoCrates() {
    if (level && level.batteries) {
      const tb = performance.now() / 1000;
      for (const bt of level.batteries) {
        if (bt.collected) continue;
        const sx = bt.x - camera.x;
        if (sx < -40 || sx > VW + 40) continue;
        ctx.save();
        ctx.translate(sx, bt.y + Math.sin(tb * 3) * 4);
        ctx.shadowColor = "#7fe0ff"; ctx.shadowBlur = 20;
        ctx.fillStyle = "#0e2a36"; ctx.fillRect(-11, -16, 22, 32);
        ctx.fillRect(-5, -20, 10, 4);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "#7fe0ff"; ctx.lineWidth = 2; ctx.strokeRect(-11, -16, 22, 32);
        ctx.fillStyle = "#7fe0ff"; ctx.fillRect(-7, -10, 14, 20);
        ctx.fillStyle = "#0e2a36"; ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center"; ctx.fillText("⚡", 0, 6);
        ctx.restore();
      }
    }
    if (!level || !level.ammoCrates) return;
    const t = performance.now() / 1000;
    for (const c of level.ammoCrates) {
      if (c.collected) continue;
      const sx = c.x - camera.x;
      if (sx < -40 || sx > VW + 40) continue;
      const bob = Math.sin(t * 3 + c.x) * 3;
      ctx.save();
      ctx.translate(sx, c.y + bob);
      ctx.shadowColor = "#ffcf5c"; ctx.shadowBlur = 14;
      ctx.fillStyle = "#3a2a0e"; ctx.fillRect(-15, -12, 30, 24);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#ffcf5c"; ctx.lineWidth = 2; ctx.strokeRect(-15, -12, 30, 24);
      ctx.fillStyle = "#ffcf5c";
      for (let i = -9; i <= 9; i += 6) ctx.fillRect(i - 1.5, -7, 3, 12);
      ctx.restore();
    }
  }
  function tryEnergyPulse() {
    // Machine gun cooldown AND energy limit removed per request — it fires
    // nonstop for as long as the button/key is held, no downtime, no running out.
    if (gunAmmoLimited()) {
      // finite ammo -> a real fire rate (~14 rounds/s), otherwise a held button empties the clip in a second
      if (player.pulseCooldown > 0) return;
      if (level.ammo.gun <= 0) { noAmmoFeedback(); return; }
      level.ammo.gun--;
      player.pulseCooldown = GUN_FIRE_INTERVAL;
    } else player.pulseCooldown = 0;

    // auto-turret aim: fire toward wherever the joystick/arrows are
    // pointing (joystick.aimDx/aimDy keeps the last aimed direction even
    // after the stick is released); fall back to facing direction when
    // there's no active aim input at all.
    let adx = joystick.aimDx, ady = joystick.aimDy;
    const amag = Math.hypot(adx, ady);
    if (!joystick.active || amag < 0.2) { adx = player.facing; ady = 0; }
    else { adx /= amag; ady /= amag; }
    const aimAng = Math.atan2(ady, adx);

    const muzzleX = player.x + player.w / 2 + adx * (player.w / 2 + 4);
    const muzzleY = player.y + player.h / 2 + ady * (player.h / 2 + 4);
    const dmg = effPulseDamage() * (player.overchargeTime > 0 ? 2 : 1);
    const spreadAmt = player.rapidTime > 0 ? 0.09 : 0.05;
    const shots = player.rapidTime > 0 ? [-spreadAmt, spreadAmt] : [rand(-spreadAmt, spreadAmt)];
    for (const spread of shots) {
      const ang = aimAng + spread;
      projectiles.push({
        x: muzzleX, y: muzzleY,
        vx: Math.cos(ang) * PULSE_SPEED, vy: Math.sin(ang) * PULSE_SPEED,
        life: PULSE_RANGE / PULSE_SPEED, friendly: true, r: 9, dmg
      });
    }
    if (Math.abs(adx) > 0.15) player.facing = adx > 0 ? 1 : -1;
    spawnParticles(muzzleX, muzzleY, "#ffcf5c", 5, 90, 0.12); // muzzle flash
    spawnParticles(muzzleX, muzzleY, "#8a5a1f", 2, 60, 0.25); // ejected shell casing
    sfx.pulse();
    vibrate(10);
    screenShake = Math.min(4, screenShake + 1.5); // light recoil kick
    updateEnergyUI();
  }

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------
  let lastTime = performance.now();

  function worldDt(dt) {
    return (player.slowTime > 0 && !mp.active) ? dt * SLOW_FACTOR : dt;
  }
  // Pulls loose gems and power-ups toward the player. Secret gems are left
  // alone: they are placed as an exploration challenge.
  // gates are solid until their key is taken
  function resolveGates() {
    if (!level.gates) return;
    for (const gt of level.gates) {
      if (gt.open || !aabb(player, gt)) continue;
      const pc = player.x + player.w / 2, gc = gt.x + gt.w / 2;
      player.x = pc < gc ? gt.x - player.w : gt.x + gt.w;
      player.vx = 0; player.blastTargetVX = 0;
      const now = performance.now();
      if (now - gt.msgAt > 2500) {
        gt.msgAt = now;
        spawnFloatText(player.x + player.w / 2, player.y - 30, __t("msg.gateLocked"), gt.color);
      }
    }
  }
  function updateKeys(dt) {
    if (!level.keys) return;
    for (const k of level.keys) {
      if (k.collected) continue;
      if (Math.hypot(player.x + player.w / 2 - k.x, player.y + player.h / 2 - k.y) < k.r + 22) {
        k.collected = true;
        const gt = level.gates.find(q => q.id === k.gateId);
        if (gt) gt.open = true;
        spawnParticles(k.x, k.y, k.color, 20, 240, 0.6);
        if (gt) spawnParticles(gt.x + gt.w / 2, GROUND_Y - 60, gt.color, 24, 260, 0.7);
        sfx.gem(); vibrate([15, 25, 35]);
        spawnFloatText(k.x, k.y - 20, __t("msg.keyFound"), k.color);
        addScore(25, k.x, k.y, "+25", k.color);
      }
    }
    for (const gt of level.gates) if (gt.open && gt.fade < 1) gt.fade = Math.min(1, gt.fade + dt * 1.6);
  }

  function updateMagnet(dt) {
    if (player.magnetTime <= 0 || mp.active) return;
    const cx = player.x + player.w / 2, cy = player.y + player.h / 2;
    const pull = (o) => {
      const dx = cx - o.x, dy = cy - o.y, d = Math.hypot(dx, dy);
      if (d > MAGNET_RADIUS || d < 1) return;
      const sp = MAGNET_PULL * (1.15 - d / MAGNET_RADIUS);
      const step = Math.min(d, sp * dt);
      o.x += dx / d * step; o.y += dy / d * step;
    };
    for (const g of level.gems) if (!g.collected && !g.secret) pull(g);
    if (level.powerups) for (const p of level.powerups) if (!p.collected) pull(p);
  }

  function syncStoryMissionUI() {
    const live = state === STATE.PLAYING && level && level.story && level.story.m && level.prologueArea === 1;
    const pan = document.getElementById("storyMissions"), dlg = document.getElementById("storyDialog");
    if (!live) { if (pan) pan.classList.remove("show"); if (dlg) dlg.classList.remove("show"); }
    else if (level.story.scene !== 1 && pan) pan.classList.remove("show");
  }
  function update(dt) {
    syncStoryMissionUI();
    if (exitScene) updateExitScene(dt);
    dt = Math.min(dt, 1 / 30);
    if (state !== STATE.PLAYING) { if (overviewMode) setOverview(false); if (bagOpen) closeBag(); if (worldMapOpen) closeWorldMap(); return; }
    if (overviewMode) { updateOverview(dt); return; } // planner view: the game is frozen
    if ((bagOpen || worldMapOpen) && !mp.active) return; // solo: frozen while bag or world map is open
    if (level && level.isStoryPrologue && updateStoryProloguePrePhysics(dt)) return;
    updateActiveFxHud(dt);

    player.blastCooldown = Math.max(0, player.blastCooldown - dt);
    player.pulseCooldown = Math.max(0, player.pulseCooldown - dt);
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    player.airPushCooldown = Math.max(0, player.airPushCooldown - dt);
    if (bufferedDashUntil) {
      if (performance.now() > bufferedDashUntil) bufferedDashUntil = 0;
      else if (player.dashCooldown <= 0) { bufferedDashUntil = 0; tryDash(); }
    }
    if (bufferedPushUntil) {
      if (performance.now() > bufferedPushUntil) bufferedPushUntil = 0;
      else if (player.airPushCooldown <= 0) { bufferedPushUntil = 0; tryAirPush(); }
    }
    for (let i = laserBeams.length - 1; i >= 0; i--) { laserBeams[i].life -= dt; if (laserBeams[i].life <= 0) laserBeams.splice(i, 1); }
    for (let i = slashFx.length - 1; i >= 0; i--) { slashFx[i].life -= dt; if (slashFx[i].life <= 0) slashFx.splice(i, 1); }
    for (let i = airPushFx.length - 1; i >= 0; i--) { airPushFx[i].life -= dt; if (airPushFx[i].life <= 0) airPushFx.splice(i, 1); }
    player.invuln = Math.max(0, player.invuln - dt);
    player.blastFx = Math.max(0, player.blastFx - dt);
    player.shieldTime = Math.max(0, player.shieldTime - dt);
    player.rapidTime = Math.max(0, player.rapidTime - dt);
    player.overchargeTime = Math.max(0, player.overchargeTime - dt);
    player.magnetTime = Math.max(0, player.magnetTime - dt);
    player.slowTime = Math.max(0, player.slowTime - dt);
    player.legendTime = Math.max(0, player.legendTime - dt);
    player.speedTime = Math.max(0, player.speedTime - dt);
    player.infEnergyTime = Math.max(0, player.infEnergyTime - dt);
    applySeedAuras();
    const wdt = worldDt(dt); // dt for everything that is NOT the player (see SLOW_FACTOR)
    player.wallTime = Math.max(0, player.wallTime - dt);
    screenShake = Math.max(0, screenShake - dt * 20);

    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) { comboCount = 0; updateComboUI(); }
    }

    if (timeAttackMode) {
      timeAttackElapsed += dt;
      const taTimerEl = document.getElementById("timeAttackTimer");
      if (taTimerEl) taTimerEl.textContent = "⏱️ " + timeAttackElapsed.toFixed(1);
    }

    if (scoreAttackMode) {
      scoreAttackTimer -= dt;
      // only touch the DOM when the displayed second actually changes
      const saSec = Math.max(0, Math.ceil(scoreAttackTimer));
      if (saSec !== scoreAttackBadgeSec) { scoreAttackBadgeSec = saSec; updateSpecialModeBadge(); }
      if (scoreAttackTimer <= 0) {
        scoreAttackTimer = 0;
        endScoreAttackRun(true);
        return;
      }
    }

    if (player.infEnergyTime > 0 || player.legendTime > 0) {
      if (player.energy < player.maxEnergy) { player.energy = player.maxEnergy; updateEnergyUI(); }
      laserLocked = false;
    }
    if (player.legendTime > 0 && player.health < player.maxHealth) { player.health = player.maxHealth; updateHealthUI(); }
    if (player.energy < player.maxEnergy) {
      player.energy = Math.min(player.maxEnergy, player.energy + ENERGY_REGEN * dt);
      updateEnergyUI();
    }

    // Air Blast: the initial press fires one full-strength pulse immediately;
    // while the button stays held, keep re-firing softer sustained pulses at
    // a steady interval so the player glides upward smoothly and continuously
    // for as long as it's pressed, instead of a single hop.
    // PHASE 3 (co-op): a downed player is frozen — no blast, no shooting —
    // until a teammate revives them (see updateCoopRevive()).
    if (player.down) {
      input.blast = false; input.blastHeld = false; input.pulseHeld = false;
      player.blastHoldTimer = 0; player.blastChargeTime = 0;
    } else if (input.blast) {
      if (player.blastCooldown > 0 && player.blastCooldown <= INPUT_BUFFER && !player.blastStolen) {
        // the tap came a hair early: keep it pending, it fires the instant the cooldown ends
      } else {
        tryAirBlast(false);
        input.blast = false;
        player.blastHoldTimer = BLAST_HOLD_INTERVAL;
        player.blastChargeTime = 0;
      }
    } else if (input.blastHeld) {
      player.blastChargeTime = Math.min(CHARGE_MAX_TIME, player.blastChargeTime + dt);
      player.blastHoldTimer -= dt;
      if (player.blastHoldTimer <= 0) {
        tryAirBlast(true);
        player.blastHoldTimer = BLAST_HOLD_INTERVAL;
      }
    } else {
      player.blastHoldTimer = 0;
      player.blastChargeTime = 0;
    }
    if (input.pulseHeld && !player.down) { fireActiveWeapon(); }
    updateButtonStates();

    // Ease the Air Blast velocity in over a real, feel-able window instead
    // of snapping to it instantly, so it reads as flying/gliding rather
    // than a sudden hop.
    if (player.blastEase > 0) {
      const ease = clamp(dt * (touchUI() ? TOUCH_BLAST_EASE : 5), 0, 1);
      player.vx += (player.blastTargetVX - player.vx) * ease;
      player.vy += (player.blastTargetVY - player.vy) * ease;
      player.blastEase = Math.max(0, player.blastEase - dt * 3);

      // wind trail: directional streaks peeling off behind the player,
      // opposite to the direction of travel, for as long as the blast is
      // carrying them — this is what actually reads as "flying through
      // air" rather than a jump arc.
      const bcx = player.x + player.w / 2, bcy = player.y + player.h / 2;
      const speed = Math.hypot(player.vx, player.vy);
      if (speed > 30) {
        const tdx = -player.vx / speed, tdy = -player.vy / speed; // trailing = opposite of travel
        const tc = getTrailColor();
        if (Math.random() < 0.8) {
          spawnStreak(bcx + tdx * 6, bcy + tdy * 6, tc, tdx, tdy, 70, 0.28, 15);
        }
        if (Math.random() < 0.4) {
          spawnParticles(bcx + tdx * 4, bcy + tdy * 4, tc, 1, 40, 0.24);
        }
      }

      // low skim: if the blast is carrying the player close to the ground
      // (a horizontal dash rather than a climb), keep kicking up light dust
      // at their feet the whole time they're skimming, not just at launch.
      if (player.onGround === false && player.y + player.h > GROUND_Y - 26 && Math.abs(player.vx) > 80 && Math.random() < 0.5) {
        const tdx2 = player.vx > 0 ? -1 : 1;
        spawnParticles(player.x + player.w / 2 + tdx2 * 10, player.y + player.h - 2, "#aab8c2", 1, 70, 0.32, "dust");
      }
    }

    const jx = player.down ? 0 : (Math.abs(joystick.dx) > 0.15 ? joystick.dx : 0);
    // PHASE 7 — the Hunter moves faster, escalating over the round; every
    // step is announced (see checkHuntedEscalation), never a silent buff.
    const huntedSpeedMul = (mp.active && mp.mode === "hunted" && mp.huntedRole === "hunter")
      ? (1 + mp.huntedEscalation * HUNTED_SPEED_STEP) : 1;
    const speedPuMul = (player.speedTime > 0 || player.legendTime > 0) ? 2 : 1; // speed power-up / legendary mode: x2 movement
    const targetSpeed = (player.onGround ? MOVE_SPEED : AIR_MOVE_SPEED) * jx * huntedSpeedMul * speedPuMul;
    if (jx !== 0) {
      player.vx += (targetSpeed - player.vx) * clamp(dt * (touchUI() ? TOUCH_MOVE_ACCEL : 10), 0, 1);
      player.facing = jx > 0 ? 1 : -1;
    } else if (player.onGround) {
      const drop = FRICTION_GROUND * dt;
      if (Math.abs(player.vx) <= drop) player.vx = 0;
      else player.vx -= Math.sign(player.vx) * drop;
    }

    // lighten gravity while still riding out a blast, so it arcs through
    // the air like flight instead of gravity yanking it back down like a jump
    const gravityMul = player.blastEase > 0 ? 0.4 + 0.6 * (1 - player.blastEase) : 1;
    player.vy += GRAVITY * gravityMul * dt;
    player.vy = Math.min(player.vy, 1400);
    updateDash(dt); // dash overrides control + gravity for its short duration

    player.x += player.vx * dt;
    player.y += player.vy * dt;
    player.onGround = false;

    // update moving platforms first
    for (const m of level.movers) {
      m.t += wdt * m.speed;
      if (m.horizontal) m.x = m.baseX + Math.sin(m.t) * m.range;
      else m.y = m.baseY + Math.sin(m.t) * m.range;
    }

    for (const p of level.platforms) {
      if (aabb(player, p)) {
        const prevBottom = player.y - player.vy * dt + player.h;
        if (player.vy >= 0 && prevBottom <= p.y + 6) {
          player.y = p.y - player.h;
          player.vy = 0;
          player.onGround = true;
          if (p.type === "moving") {
            // carry player with moving platform
            player.x += (p.horizontal ? Math.cos(p.t) * p.range * p.speed * wdt : 0);
          }
        } else if (player.vy < 0 && player.y - player.vy * dt >= p.y + p.h - 6) {
          player.y = p.y + p.h;
          player.vy = 0;
        } else {
          if (player.x + player.w / 2 < p.x + p.w / 2) { player.x = p.x - player.w; player.wallSide = 1; }
          else { player.x = p.x + p.w; player.wallSide = -1; }
          player.vx = 0;
          player.wallTime = WALL_TOUCH_GRACE;
        }
      }
    }

    player.x = clamp(player.x,
      worldHasPrev() ? -player.w : 0,
      (worldHasNext() && level.worldCleared) ? level.length + player.w : level.length - player.w);

    // Recovery Blast tracking: counts continuous time spent airborne and
    // actually falling (not still rising from a blast) - grounding or a
    // fresh blast both clear it (see tryAirBlast).
    if (!player.onGround && player.vy > 40) fallTime += dt;
    else fallTime = 0;

    // trap contact
    for (const t of level.traps) {
      if (aabb(player, t)) damagePlayer(20, false);
    }

    if (player.y > GROUND_Y + 200) {
      // BUGFIX: currentLevelNum is only updated by loadLevel(), so it stays
      // stale at whatever single-player level was last loaded once a
      // Versus match starts (startVersusMatch/startVersusRound never touch
      // it). Without the `!mp.active` guard, falling off the small Versus
      // arena right after having played level 13 in single-player would
      // wrongly trigger THE HELL mid-duel instead of a normal respawn.
      if (currentLevelNum === 13 && !level.isHell && !level.isSing && !mp.active) {
        enterTheHell();
        return;
      }
      if (currentLevelNum === 26 && !level.isLevel26Gauntlet && !level.isSing && !mp.active) {
        enterLevel26Gauntlet();
        return;
      }
      damagePlayer(FALL_DAMAGE, true);
      respawnAtCheckpoint();
    }

    updateZone(dt);

    // THE HELL wave progression: once every enemy in the current wave is
    // dead, wait a beat then either spawn the next wave or, once all
    // waves are cleared, finish the level.
    if (level.isHell && !hellState.finished) {
      // ambient hellfire: embers keep drifting up near the player the
      // whole fight, so the arena reads as actively hostile, not static
      hellState.emberTimer = (hellState.emberTimer || 0) + dt;
      if (hellState.emberTimer > 0.12) {
        hellState.emberTimer = 0;
        const ex = player.x + player.w / 2 + rand(-260, 260);
        spawnParticles(ex, GROUND_Y + rand(-10, 10), Math.random() < 0.5 ? "#ff5c1a" : "#ff2f1a", 2, 60, rand(0.5, 0.9), "dust");
      }
      if (level.enemies.length && level.enemies.every(e => !e.alive)) {
        hellState.clearTimer += dt;
        if (hellState.clearTimer > 1.1) {
          if (hellState.phase < hellState.waves.length) spawnHellWave(hellState.phase);
          else completeHell();
        }
      } else {
        hellState.clearTimer = 0;
      }
    }

    // LEVEL 26 EASTER EGG — same wave-clear/advance loop as THE HELL above.
    if (level.isLevel26Gauntlet && !level26State.finished) {
      if (level.enemies.length && level.enemies.every(e => !e.alive)) {
        level26State.clearTimer += dt;
        if (level26State.clearTimer > 1.1) {
          if (level26State.phase < level26State.waves.length) spawnLevel26Wave(level26State.phase);
          else completeLevel26Gauntlet();
        }
      } else {
        level26State.clearTimer = 0;
      }
    }

    // غنيها يا معلم — completely separate loop, never touches hellState.
    // Gameplay timing runs off its own elapsed clock (advanced by dt below,
    // which already only flows while state === PLAYING) instead of the
    // <audio> element's currentTime - some browsers block autoplay outright,
    // and combat used to freeze completely (0 enemies, silence) whenever
    // that happened, since everything was gated on audio actually playing.
    // Now the fight always runs on schedule; the song plays alongside it
    // whenever the browser allows it (attemptSingAudioPlay/retrySingAudioOnce
    // handle getting sound going, including a retry on the next tap).
    if (level.isSing && singMode.active) {
      singMode.elapsed += dt;
      const t = singMode.elapsed;
      let spawnedThisFrame = false;
      while (singMode.beatIdx < singMode.beats.length && singMode.beats[singMode.beatIdx].t <= t) {
        spawnSingBeatEnemies(singMode.beats[singMode.beatIdx].strength);
        singMode.beatIdx++;
        spawnedThisFrame = true;
        singMode.nextBaselineAt = t + 1.4; // a real beat just fired - push the baseline back so it doesn't double up
      }
      if (t >= singMode.nextBaselineAt) {
        // Interval tightens as the song goes on (2.0s -> 0.9s), so the
        // fight ramps up over the track the way a survival mode would.
        // Strength ramps up right alongside it, same as a detected beat would.
        const progress = singMode.duration > 0 ? clamp(t / singMode.duration, 0, 1) : 0;
        const interval = 2.0 - progress * 1.1;
        spawnSingBeatEnemies(progress);
        singMode.nextBaselineAt = t + interval;
        spawnedThisFrame = true;
      }
      if (!spawnedThisFrame && Math.random() < dt * 1.2) {
        const ex = player.x + player.w / 2 + rand(-260, 260);
        spawnParticles(ex, GROUND_Y + rand(-10, 10), "#a86bff", 1, 50, rand(0.5, 0.9), "dust");
      }
      const audioDone = singMode.audioEl && singMode.audioStarted && singMode.audioEl.ended;
      if (audioDone || t >= singMode.duration - 0.05) {
        completeSingMode();
        return;
      }
    }

    const camMin = worldHasPrev() ? -visibleW() : 0;
    const camMax = worldHasNext() ? level.length : Math.max(0, level.length - visibleW());
    const targetCam = clamp(player.x - visibleW() / 2 + player.w / 2, camMin, Math.max(camMin, camMax));
    camera.x += (targetCam - camera.x) * clamp(dt * 6, 0, 1);
    // vertical follow: stays at the normal view until the player climbs above
    // the upper part of the screen, then tracks them as high as they go
    // (so the top danger zone is always visible).
    const targetCamY = Math.min(0, player.y + player.h / 2 - VH * 0.35);
    camera.y += (targetCamY - camera.y) * clamp(dt * 11, 0, 1);
    recordPlayerHistory(dt);

    updateMpSync(dt);
    updateRemoteFire(dt);
    if (mp.active && mp.mode === "versus") {
      if (mp.roundActive && MP.isHost() && performance.now() > mpNextPowerupAt) spawnVersusPowerup();
      updateVersusHud();
    }
    // PHASE 3 (co-op): only the host runs real enemy AI. The guest mirrors
    // host's enemies (via mpApplyIncomingState's "cw" branch) and only
    // checks contact damage against them — see updateCoopGuestContact().
    const coopIsGuest = mp.active && mp.mode === "coop" &&
      ((mp.coopTransport === "room" && !ffaIsHost) || (mp.coopTransport !== "room" && !MP.isHost()));
    if (coopIsGuest) {
      if (mp.coopTransport === "room") updateRoomCoopGuestContact();
      else updateCoopGuestContact();
    } else {
      updateEnemies(wdt);
      updateMBossUI();
    }
    if (mp.active && mp.mode === "coop") {
      if (mp.coopTransport === "room") {
        updateRoomCoopSync(dt);
        updateRoomCoopWaveProgress();
        updateRoomCoopRevive(dt);
      } else {
        updateCoopWaveProgress();
        updateCoopRevive(dt);
      }
    }
    if (mp.active && (mp.mode === "ffa" || mp.mode === "team")) {
      updateFfaSync(dt);
    }
    if (mp.active && mp.mode === "race") {
      updateRaceSync(dt);
    }
    if (mp.active && mp.mode === "bossrush") {
      updateBossRushSync(dt);
    }
    if (mp.active && mp.mode === "hunted") {
      updateHuntedSync(dt);
    }
    // PHASE 6 (Boss Rush): only the host runs the real boss AI — a guest
    // running its own copy against its own local `player` would fight a
    // second, conflicting boss (same reasoning as co-op's enemies above).
    if (level.boss && legendOn() && aabb(player, level.boss)) legendBossTouch(level.boss, dt);
    if (level.boss && !(mp.active && mp.mode === "bossrush" && !ffaIsHost)) updateBoss(wdt);
    else if (mp.active && mp.mode === "bossrush" && !ffaIsHost) updateBossRushGuestContact();
    updateProjectiles(dt);
    updateShockwaves(dt);
    resolveGates();
    updateKeys(dt);
    updateMagnet(dt);
    updateGems();
    updatePowerups();
    updateCheckpoints();
    updateParticles(dt);

    if (level && level.isStoryPrologue) updateStoryProloguePostPhysics(dt);
    if (!level.boss && !mp.active && level.goal) {
      if (aabb(player, level.goal) || (canGoNext() && player.x + player.w / 2 >= level.goal.x)) {
        if (milestoneBossAlive()) {
          const nowMs = performance.now();
          if (nowMs - goalBlockedAt > 1800) {
            goalBlockedAt = nowMs;
            spawnFloatText(player.x + player.w / 2, player.y - 50, __t("boss.blocked"), "#ff5c7a");
            sfx.hit();
          }
          player.vx = -Math.abs(player.vx || 0) - 180; // bounce off the sealed exit
        } else if (level.isStoryPrologue) {
          handleStoryYellowFlagReached();
        } else triggerLevelComplete();
      }
    }
    worldTick();
    worldCheckSwap();
    if (survivalMode) updateSurvivalWaveProgress(dt);
    if (mp.active && mp.mode === "race" && !mp.raceFinished && level.goal && aabb(player, level.goal)) {
      handleRaceFinish();
    }
    if (level.isTutorial) updateTutorialHints();

    updateHealthUI();
  }

  function updateGems() {
    for (const g of level.gems) {
      if (g.collected) continue;
      const dx = (player.x + player.w / 2) - g.x;
      const dy = (player.y + player.h / 2) - g.y;
      if (Math.hypot(dx, dy) < g.r + 20) {
        g.collected = true;
        collectedGemsTotal++;
        spawnParticles(g.x, g.y, "#ffe066", 14, 200, 0.5);
        sfx.gem();
        updateGemUI();
        if (g.secret) addScore(SCORE_SECRET_GEM, g.x, g.y, __t("msg.secret", { n: SCORE_SECRET_GEM }), "#ffd166");
        else addScore(SCORE_GEM, g.x, g.y, `+${SCORE_GEM}`, "#7fe0ff");
        addCoins(g.secret ? 5 : 1);
      }
    }
  }

  function applyPowerup(type) {
    if (type === "shield") {
      player.shieldTime = POWERUP_DURATION.shield;
    } else if (type === "rapid") {
      player.rapidTime = POWERUP_DURATION.rapid;
    } else if (type === "overcharge") {
      player.overchargeTime = POWERUP_DURATION.overcharge;
    } else if (type === "magnet") {
      player.magnetTime = POWERUP_DURATION.magnet;
    } else if (type === "slow") {
      player.slowTime = POWERUP_DURATION.slow;
    } else if (type === "legend") {
      player.legendTime = POWERUP_DURATION.legend;
      player.health = player.maxHealth; player.energy = player.maxEnergy;
      updateHealthUI(); updateEnergyUI();
      screenShake = 10;
    } else if (type === "speed") {
      player.speedTime = POWERUP_DURATION.speed;
    } else if (type === "heal") {
      player.health = player.maxHealth;
      updateHealthUI();
    } else if (type === "infenergy") {
      player.infEnergyTime = POWERUP_DURATION.infenergy;
      player.energy = player.maxEnergy; updateEnergyUI();
    }
  }

  function updatePowerups() {
    updateAmmoCrates();
    if (!level.powerups) return;
    for (const p of level.powerups) {
      if (p.collected) continue;
      const dx = (player.x + player.w / 2) - p.x;
      const dy = (player.y + player.h / 2) - p.y;
      if (Math.hypot(dx, dy) < p.r + 20) {
        p.collected = true;
        // solo-only types become a plain shield in any multiplayer match
        const eff = (mp.active && !POWERUP_TYPES.includes(p.type)) ? "shield" : p.type;
        applyPowerup(eff);
        const color = POWERUP_COLORS[eff];
        spawnParticles(p.x, p.y, color, 18, 220, 0.5);
        sfx.gem();
        vibrate(20);
        const labels = { shield: __t("pu.shield"), rapid: __t("pu.rapid"), overcharge: __t("pu.overcharge"), magnet: __t("pu.magnet"), slow: __t("pu.slow"),
          legend: __t("pu.legend"), speed: __t("pu.speed"), heal: __t("pu.heal"), infenergy: __t("pu.infenergy") };
        spawnFloatText(p.x, p.y, labels[eff], color);
        if (mp.active && mp.mode === "versus" && p.id !== undefined) {
          MP.sendCtrl({ t: "powerupTaken", id: p.id });
        }
      }
    }
  }



  // ---------------------------------------------------------
  // OVERVIEW / PLANNER VIEW (key T or the 🔍 button next to pause).
  // Zooms the camera out so the player can study the level and plan a route.
  // Gameplay is frozen while it is open (single-player only); arrows / A-D /
  // the on-screen stick or a mouse drag pan along the level.
  // ---------------------------------------------------------
  function setOverview(on) {
    const badge = document.getElementById("overviewBadge");
    if (on) {
      if (state !== STATE.PLAYING || !level || mp.active || player.down) return;
      overviewMode = true;
      overviewCamX = clamp(player.x + player.w / 2 - (VW / OVERVIEW_ZOOM) / 2, 0, Math.max(0, level.length - VW / OVERVIEW_ZOOM));
      input.pulseHeld = false; input.blastHeld = false; input.blast = false;
    } else {
      overviewMode = false;
    }
    if (badge) badge.classList.toggle("hidden", !overviewMode);
    const btn = document.getElementById("overviewBtn");
    if (btn) btn.classList.toggle("active", overviewMode);
  }
  function toggleOverview() { setOverview(!overviewMode); }
  function updateOverview(dt) {
    if (!level) return;
    const maxX = Math.max(0, level.length - VW / OVERVIEW_ZOOM);
    if (joystick.active && Math.abs(joystick.dx) > 0.1) overviewCamX += joystick.dx * 1100 * dt;
    overviewCamX = clamp(overviewCamX, 0, maxX);
  }
  // rings that make the player and the goal easy to find in the zoomed-out view
  function drawOverviewMarkers() {
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 220);
    const mark = (cx, cy, color, label) => {
      ctx.save();
      ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.globalAlpha = 0.6 + 0.4 * pulse;
      ctx.beginPath(); ctx.arc(cx, cy, 60 + pulse * 10, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillStyle = color; ctx.font = "bold 40px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(label, cx, cy - 78);
      ctx.restore();
    };
    mark(player.x + player.w / 2 - camera.x, player.y + player.h / 2, "#6fe9ff", "📍");
    if (level.goal) mark(level.goal.x + level.goal.w / 2 - camera.x, level.goal.y + level.goal.h / 2, "#5cff8a", "🏁");
  }
  canvas.addEventListener("mousemove", (e) => {
    if (overviewMode && (e.buttons & 1) && level) {
      overviewCamX = clamp(overviewCamX - e.movementX / (scaleFactor * OVERVIEW_ZOOM), 0, Math.max(0, level.length - VW / OVERVIEW_ZOOM));
    }
  });
  const overviewBtnEl = document.getElementById("overviewBtn");
  if (overviewBtnEl) overviewBtnEl.addEventListener("click", () => toggleOverview());

  // ---------------------------------------------------------
  // TOP DANGER ZONE — anti-cheat. Flying high above the whole level used to
  // be a way to skip stages. Above a line placed over the highest thing in
  // the level the player takes escalating damage until they come back down.
  // ---------------------------------------------------------
  const ZONE_MARGIN = 190;      // px above the highest platform/gem/key/goal where the zone begins
  const ZONE_MAX_Y = -80;       // the zone line is never lower than this (so the normal view is always safe)
  const ZONE_TICK = 0.35;       // seconds between damage ticks
  let zoneTime = 0, zoneTickTimer = 0, zoneMsgAt = 0;
  function getZoneY() {
    if (!level) return ZONE_MAX_Y;
    if (level._zoneY !== undefined) return level._zoneY;
    let top = GROUND_Y;
    const eat = (y) => { if (typeof y === "number" && isFinite(y) && y < top) top = y; };
    for (const p of level.platforms || []) { eat(p.y); if (p.baseY !== undefined && p.range) eat(p.baseY - p.range); }
    for (const g of level.gems || []) eat(g.y);
    for (const k of level.keys || []) eat(k.y);
    for (const gt of level.gates || []) eat(gt.y);
    if (level.goal) eat(level.goal.y);
    level._zoneY = Math.min(ZONE_MAX_Y, top - ZONE_MARGIN);
    return level._zoneY;
  }
  function updateZone(dt) {
    if (!level || player.down) { zoneTime = 0; zoneTickTimer = 0; return; }
    const zy = getZoneY();
    if (player.y < zy) {
      zoneTime += dt;
      zoneTickTimer -= dt;
      const now = performance.now();
      if (now - zoneMsgAt > 1600) {
        zoneMsgAt = now;
        spawnFloatText(player.x + player.w / 2, player.y + 100, __t("zone.warn"), "#ff5c5c");
      }
      if (zoneTickTimer <= 0) {
        zoneTickTimer = ZONE_TICK;
        const amount = Math.min(28, 7 + Math.floor(zoneTime / ZONE_TICK) * 3);
        const sh = player.shieldTime;
        player.shieldTime = 0; // a shield power-up must not make the zone safe
        zoneHit = true;
        damagePlayer(amount, true);
        zoneHit = false;
        player.shieldTime = sh;
        updateHealthUI();
      }
    } else {
      zoneTime = Math.max(0, zoneTime - dt * 2);
      zoneTickTimer = 0;
    }
  }
  function drawZone() {
    const zy = getZoneY();
    const top = camera.y - 60;
    if (zy <= top) return; // nothing of the zone is on screen yet
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
    ctx.save();
    const grad = ctx.createLinearGradient(0, zy, 0, top);
    grad.addColorStop(0, `rgba(255,40,40,${0.34 + 0.12 * pulse})`);
    grad.addColorStop(1, "rgba(120,0,20,0.55)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, top, VW, zy - top);
    // hazard stripes along the edge
    ctx.beginPath();
    ctx.rect(0, zy - 26, VW, 26);
    ctx.clip();
    ctx.fillStyle = "rgba(255,210,60,0.55)";
    const off = (performance.now() / 40) % 56;
    for (let x = -60 + off; x < VW + 60; x += 56) {
      ctx.beginPath();
      ctx.moveTo(x, zy); ctx.lineTo(x + 28, zy); ctx.lineTo(x + 54, zy - 26); ctx.lineTo(x + 26, zy - 26); ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = `rgba(255,90,90,${0.8 + 0.2 * pulse})`;
    ctx.lineWidth = 3;
    ctx.shadowColor = "#ff3030"; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.moveTo(0, zy); ctx.lineTo(VW, zy); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff";
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "center";
    if (zy - 60 > top) ctx.fillText("⚠️ " + __t("zone.label") + " ⚠️", VW / 2, zy - 40);
    ctx.restore();
  }
  // red pulse around the screen while the player is actually inside the zone
  function drawZoneVignette() {
    if (zoneTime <= 0 || !level) return;
    const a = Math.min(0.45, 0.15 + zoneTime * 0.1) * (0.7 + 0.3 * Math.sin(performance.now() / 120));
    const g = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.3, VW / 2, VH / 2, VH * 0.85);
    g.addColorStop(0, "rgba(255,0,0,0)"); g.addColorStop(1, `rgba(255,0,0,${a})`);
    ctx.save(); ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH); ctx.restore();
  }

  // PHASE 8 — activates a checkpoint the instant the player walks over it.
  // Single-player only: Co-op/FFA/Team/Race all build their own arena or
  // shared level fresh per match (see buildCoopArena / startRoomRaceMatch)
  // and don't route through level.checkpoints, so no "shared vs per-player"
  // checkpoint split is needed here.
  function updateCheckpoints() {
    if (!level.checkpoints || mp.active) return;
    for (const cp of level.checkpoints) {
      if (cp.activated) continue;
      if (Math.abs((player.x + player.w / 2) - cp.x) < 40 && player.y + player.h >= cp.y - 60) {
        cp.activated = true;
        player.activeCheckpoint = cp;
        spawnParticles(cp.x, cp.y - 30, "#5cff8a", 14, 200, 0.5);
        spawnFloatText(cp.x, cp.y - 60, __t("msg.checkpoint"), "#5cff8a");
        sfx.gem();
      }
    }
  }

  // Real checkpoint respawn: goes to the last checkpoint object the player
  // actually reached this level, not the nearest ground segment to wherever
  // they happened to be standing (the old, fake behavior).
  function respawnAtCheckpoint() {
    usedCheckpointThisLevel = true; // PHASE 12 — falling back on a checkpoint voids Perfect Run, even if the next segment is then played with no damage
    if (player.activeCheckpoint) {
      player.x = player.activeCheckpoint.x;
      player.y = player.activeCheckpoint.y - player.h;
    } else {
      player.x = level.startX;
      player.y = level.startY;
    }
    player.vx = 0;
    player.vy = 0;
    player.invuln = 1.0;
  }

  // killing the specific thief that stole the Air Blast is what gives it
  // back — killing any other enemy while it's stolen does nothing, since
  // the ability physically left with the one that took it
  function reclaimBlastIfStolenBy(e) {
    if (e.type === "thief" && e.hasStolenBlast) {
      e.hasStolenBlast = false;
      player.blastStolen = false;
      spawnFloatText(player.x + player.w / 2, player.y - 30, __t("msg.blastBack"), "#5cff8a");
      sfx.phase();
    }
  }

  let zoneHit = false; // set while the top danger zone applies its damage (legendary mode must not make it harmless)
  function damagePlayer(amount, ignoreInvuln) {
    if (player.legendTime > 0 && !zoneHit) return; // legendary mode: infinite health
    if (!ignoreInvuln && player.invuln > 0) return;
    if (player.shieldTime > 0) {
      // the shield power-up fully blocks damage but doesn't stop the knockback/fall trigger
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#6fe9ff", 10, 180, 0.35);
      sfx.hit();
      return;
    }
    // Perfect Dodge: an Air Blast fired in the last instant fully negates
    // this hit and grants a short bonus invulnerability + score reward.
    if (!ignoreInvuln && performance.now() - lastBlastAt < PERFECT_DODGE_WINDOW) {
      lastBlastAt = -999; // consume it so one blast can't dodge repeatedly
      player.invuln = Math.max(player.invuln, 0.5);
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ffffff", 16, 240, 0.4);
      // Perfect Dodges now chain into the same combo multiplier as kills,
      // rewarding stringing dodges and kills together into one hot streak.
      registerKill(30, player.x + player.w / 2, player.y - 10, "#ffffff");
      spawnFloatText(player.x + player.w / 2, player.y - 28, __t("msg.perfectDodge"), "#ffffff");
      sfx.hit();
      vibrate(15);
      return;
    }
    player.health -= amount;
    player.invuln = INVULN_TIME;
    levelNoDamage = false;
    comboCount = 0;
    updateComboUI();
    screenShake = 8;
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ff5c7a", 12, 200, 0.4);
    sfx.hurt();
    vibrate(35);
    if (player.health <= 0) {
      player.health = 0;
      updateHealthUI();
      vibrate([40, 60, 80]);
      if (practiceMode) {
        // no-fail training: full heal + drop back to the last checkpoint,
        // never a game-over screen, so a level can be drilled endlessly.
        player.health = player.maxHealth;
        spawnFloatText(player.x + player.w / 2, player.y - 20, __t("msg.practiceRespawn"), "#6fe9ff");
        respawnAtCheckpoint();
        updateHealthUI();
      } else if (survivalMode) {
        endSurvivalRun();
      // BUGFIX: same stale-currentLevelNum issue as the fall-off-arena
      // check above — must not fire while any multiplayer match is active.
      } else if (currentLevelNum === 13 && !level.isHell && !level.isSing && !mp.active) {
        enterTheHell();
      } else if (currentLevelNum === 26 && !level.isLevel26Gauntlet && !level.isSing && !mp.active) {
        enterLevel26Gauntlet();
      } else if (mp.active && mp.mode === "versus") {
        handleVersusRoundLoss();
      } else if (mp.active && mp.mode === "coop") {
        enterCoopDown();
      } else if (mp.active && (mp.mode === "ffa" || mp.mode === "team" || mp.mode === "bossrush")) {
        eliminateFfaPlayer();
      } else if (mp.active && mp.mode === "race") {
        // Race has no elimination — just a costly reset to the last
        // checkpoint, same as single-player, so the race stays alive.
        player.health = player.maxHealth;
        spawnFloatText(player.x + player.w / 2, player.y - 20, __t("msg.respawn"), "#ffcf5c");
        respawnAtCheckpoint();
        updateHealthUI();
      } else {
        if (level.isSing && singMode.active) {
          singMode.active = false;
          if (singMode.audioEl) singMode.audioEl.pause();
        }
        triggerGameOver();
      }
    }
  }

  // =========================================================
  // LEGENDARY: touch-kill + boss merge (solo only — legend can't exist in multiplayer)
  // =========================================================
  const legendOn = () => player.legendTime > 0 && !mp.active;
  const isLegendTouchKillable = (e) => LEGEND_TOUCH_KILL_TYPES.has(e.type) && !e.isHellBoss && !e.isLevel26Boss;
  // Instant kill through the SAME bookkeeping as a normal kill (particles, score+combo via registerKill, stolen-blast return).
  // `legendKilled` + `alive` make a second kill of the same enemy impossible.
  function legendTouchKill(e) {
    if (!e.alive || e.legendKilled) return false;
    e.legendKilled = true; e.health = 0; e.alive = false;
    spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#ff3b2f", 12, 240, 0.5);
    spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#fff3d0", 8, 180, 0.35);
    registerKill(SCORE_ENEMY, e.x + e.w / 2, e.y, "#ff6a3d");
    reclaimBlastIfStolenBy(e);
    screenShake = Math.max(screenShake, 3);
    return true;
  }
  // Contact damage to a boss while Legendary is on. It is a real friendly hit (a tiny projectile at the boss centre), so health bars,
  // round refills, invulnerability, score and the final-boss exit scene all go through the exact same code as a bullet hit.
  function legendBossTouch(b, dt) {
    if (!b.alive || b.dormant || (b.type === "mboss" && b.fade > 0.5)) return;
    if (b.legendTouchCD > 0) { b.legendTouchCD -= dt; return; }
    b.legendTouchCD = LEGEND_BOSS_TOUCH_GAP;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    projectiles.push({ x: cx, y: cy, vx: 0.01, vy: 0, life: 0.05, friendly: true, r: 6, dmg: LEGEND_BOSS_TOUCH_DMG, flat: true, push: 0, weapon: "legend" });
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ff3b2f", 6, 220, 0.35);
    spawnParticles(cx, cy, "#fff3d0", 4, 160, 0.3);
    screenShake = Math.max(screenShake, 3);
  }
  function updateEnemies(dt0) {
    for (const e of level.enemies) {
      if (!e.alive) continue;
      const dt = dt0;
      if (legendOn() && aabb(player, e)) {                  // real collision = the same AABB overlap the contact damage uses
        if (isLegendTouchKillable(e)) { legendTouchKill(e); continue; }
        if (e.type === "mboss") legendBossTouch(e, dt);
      }
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.shieldBreakFx > 0) e.shieldBreakFx -= dt;
      if (e.type === "mboss" && e.dormant) { updateMBossDormant(e); continue; }

      // Air Blast knockback overrides normal AI for a short window: enemy
      // gets shoved along the blast direction and can be knocked into a
      // trap, or clean off the edge of its patrol ledge (falls to its death).
      // A punched-in-front enemy also gets a vertical launch (knockbackVY)
      // so it visibly flies up and arcs back down, instead of just sliding.
      // AIR PUSH shove: thrown away from the player and stunned for a moment, but kept inside the enemy's
      // own patrol range (it is never knocked to its death — the damage comes from the hit pipeline).
      if (e.apTime > 0) {
        e.apTime -= dt;
        const apLo = e.w0 !== undefined ? e.w0 : -Infinity, apHi = e.w1 !== undefined ? e.w1 : Infinity;
        e.x = clamp(e.x + e.apVX * dt, apLo, apHi);
        e.apVX *= Math.pow(0.9, dt * 60);
        continue;
      }
      if (e.knockbackTime > 0) {
        e.knockbackTime -= dt;
        e.x += e.knockbackVX * dt;
        e.knockbackVX *= 0.9;

        if (e.knockbackVY) {
          e.y += e.knockbackVY * dt;
          e.knockbackVY += GRAVITY * 0.6 * dt; // arcs back down like a real launch
          const groundY = e.knockbackGroundY !== undefined ? e.knockbackGroundY : e.y;
          if (e.y >= groundY) { e.y = groundY; e.knockbackVY = 0; }
        }

        let dead = false;
        for (const t of level.traps) {
          if (aabb(e, t)) { dead = true; break; }
        }
        const lo = (e.w0 !== undefined ? e.w0 : -Infinity) - 46;
        const hi = (e.w1 !== undefined ? e.w1 : Infinity) + 46;
        if (e.x < lo || e.x > hi) dead = true;

        if (dead) {
          e.alive = false;
          spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#ff9142", 18, 240, 0.5);
          sfx.hit();
          registerKill(SCORE_ENEMY, e.x + e.w / 2, e.y, "#ff9142");
          reclaimBlastIfStolenBy(e);
          continue;
        }
        if (aabb(player, e)) damagePlayer(e.damage, false);
        continue;
      }

      if (e.type === "walker" || e.type === "shield" || e.type === "cloner") {
        e.x += e.dir * e.speed * dt;
        if (e.x < e.w0) { e.x = e.w0; e.dir = 1; }
        if (e.x > e.w1) { e.x = e.w1; e.dir = -1; }
      } else if (e.type === "bomber") {
        e.x += e.dir * e.speed * dt;
        if (e.x < e.w0) { e.x = e.w0; e.dir = 1; }
        if (e.x > e.w1) { e.x = e.w1; e.dir = -1; }
        const bdx = (player.x + player.w / 2) - (e.x + e.w / 2);
        const bdy = (player.y + player.h / 2) - (e.y + e.h / 2);
        const bdist = Math.hypot(bdx, bdy);
        if (bdist < BOMBER_FUSE_RANGE) {
          e.armed = true;
          e.fuseTimer += dt;
          if (Math.sin(e.fuseTimer * 26) > 0) e.hitFlash = 0.05; // rapid warning flicker
          if (e.fuseTimer >= BOMBER_ARM_TIME) {
            e.alive = false;
            spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#ff8a3d", 26, 260, 0.6);
            screenShake = Math.max(screenShake, 10);
            sfx.hit();
            vibrate([20, 30, 40]);
            const pdx = (player.x + player.w / 2) - (e.x + e.w / 2);
            const pdy = (player.y + player.h / 2) - (e.y + e.h / 2);
            if (Math.hypot(pdx, pdy) < BOMBER_EXPLOSION_RADIUS) damagePlayer(BOMBER_EXPLOSION_DAMAGE, false);
            registerKill(SCORE_ENEMY, e.x + e.w / 2, e.y, "#ff8a3d");
            continue;
          }
        } else if (bdist > BOMBER_DISARM_RANGE && e.armed) {
          // stepped/pushed out of range in time — fuse cancels
          e.armed = false;
          e.fuseTimer = 0;
        }
      } else if (e.type === "trapper") {
        const tdx = (player.x + player.w / 2) - (e.x + e.w / 2);
        if (Math.abs(tdx) < TRAPPER_FLEE_RANGE) {
          // flee: keep moving away from the player, staying within its patrol bounds
          e.dir = tdx > 0 ? -1 : 1;
          e.x += e.dir * e.speed * dt;
        } else {
          e.x += e.dir * e.speed * 0.3 * dt;
        }
        if (e.x < e.w0) { e.x = e.w0; e.dir = 1; }
        if (e.x > e.w1) { e.x = e.w1; e.dir = -1; }
        e.dropTimer -= dt;
        if (e.dropTimer <= 0 && e.dropsLeft > 0 && Math.abs(tdx) < TRAPPER_FLEE_RANGE) {
          e.dropTimer = TRAPPER_DROP_INTERVAL;
          e.dropsLeft--;
          level.traps.push({ x: e.x + e.w / 2 - 13, y: e.y + e.h - 14, w: 26, h: 14 });
          spawnParticles(e.x + e.w / 2, e.y + e.h - 8, "#ff2f5b", 8, 80, 0.3);
        }
      } else if (e.type === "thief") {
        const pcx = player.x + player.w / 2, pcy = player.y + player.h / 2;
        const ecx = e.x + e.w / 2, ecy = e.y + e.h / 2;
        const dx = pcx - ecx, dy = pcy - ecy;
        const dist = Math.hypot(dx, dy) || 1;

        if (e.hasStolenBlast) {
          // it's got what it came for — pure evasion from now on, at a
          // wider range and a bit faster, until the player kills it.
          e.state = "flee";
          const fx = -dx / dist, fy = -dy / dist;
          e.x = clamp(e.x + fx * THIEF_FLEE_SPEED * dt, e.w0, e.w1);
          e.y = clamp(e.y + fy * THIEF_FLEE_SPEED * 0.5 * dt, e.y - 4, e.y + 4);
          e.dir = fx >= 0 ? 1 : -1;
        } else if (e.telegraph > 0) {
          // wind-up before the dash: stands still and visibly charges
          // (see drawEnemy) so an alert player can react/dodge/attack first
          e.telegraph -= dt;
          if (e.telegraph <= 0) {
            // "learning": the more dashes that have actually landed, the
            // further ahead it leads its target — a thief that's stolen
            // once before reads the player's movement better next time.
            e.predictTime = Math.min(0.15 + e.dashesLanded * 0.06, 0.4);
            const targetX = pcx + player.vx * e.predictTime;
            const targetY = pcy + player.vy * e.predictTime * 0.4;
            const ddx = targetX - ecx, ddy = targetY - ecy;
            const dd = Math.hypot(ddx, ddy) || 1;
            e.dashVX = (ddx / dd) * THIEF_DASH_SPEED;
            e.dashVY = (ddy / dd) * THIEF_DASH_SPEED;
            e.dashTimer = 0.45; // dash duration
            e.state = "dash";
            e.dashesAttempted++;
            spawnParticles(ecx, ecy, "#ffcf5c", 10, 160, 0.25);
          }
        } else if (e.state === "dash") {
          e.dashTimer -= dt;
          e.x += e.dashVX * dt;
          e.y += e.dashVY * dt;
          e.dir = e.dashVX >= 0 ? 1 : -1;
          spawnStreak(ecx, ecy, "#ffcf5c", Math.sign(e.dashVX) || 1, 0, 200, 0.16, 12);
          if (e.dashTimer <= 0 || e.x < e.w0 - 40 || e.x > e.w1 + 40) {
            e.state = "patrol";
            e.x = clamp(e.x, e.w0, e.w1);
            e.dashTimer = rand(1.2, 2.0);
          }
        } else {
          // patrol/stalk: keeps roughly THIEF_KEEP_DIST away from the
          // player instead of walking into melee range like a normal enemy
          if (dist < THIEF_KEEP_DIST) {
            e.x = clamp(e.x - (dx / dist) * e.speed * dt, e.w0, e.w1);
          } else if (dist < THIEF_TRIGGER_DIST) {
            e.x = clamp(e.x + (dx / dist) * (e.speed * 0.3) * dt, e.w0, e.w1);
          } else {
            e.x += e.dir * (e.speed * 0.5) * dt;
            if (e.x < e.w0) { e.x = e.w0; e.dir = 1; }
            if (e.x > e.w1) { e.x = e.w1; e.dir = -1; }
          }
          e.dir = dx >= 0 ? 1 : -1;
          e.dashTimer -= dt;
          if (e.dashTimer <= 0 && dist < THIEF_TRIGGER_DIST) {
            e.telegraph = 0.35; // clear wind-up window before it commits
          }
        }

        // contact while dashing (not just standing near the player) is
        // what actually lands the steal — a passive graze while patrolling
        // does not
        if (e.state === "dash" && !e.hasStolenBlast && !player.blastStolen && aabb(player, e)) {
          player.blastStolen = true;
          e.hasStolenBlast = true;
          e.dashesLanded++;
          e.dashVX = 0; e.dashVY = 0;
          spawnParticles(pcx, pcy, "#ffcf5c", 22, 260, 0.5);
          spawnFloatText(pcx, player.y - 30, __t("msg.thiefStole2"), "#ffcf5c");
          sfx.hurt();
          vibrate([30, 40, 60]);
        }
      } else if (e.type === "mirror") {
        const delayed = getPlayerHistoryAt(mirrorClock - MIRROR_DELAY);
        if (delayed && Math.abs(delayed.vx) > 5) e.dir = delayed.vx > 0 ? 1 : -1;
        e.x += e.dir * e.speed * dt;
        if (e.x < e.w0) { e.x = e.w0; e.dir = 1; }
        if (e.x > e.w1) { e.x = e.w1; e.dir = -1; }
        // echo a blast the player fired MIRROR_DELAY seconds ago — cosmetic
        // only (it stays grounded), just a visible "it copied that too" beat
        while (e.nextBlastCheckIdx < blastPulseEvents.length &&
               blastPulseEvents[e.nextBlastCheckIdx] + MIRROR_DELAY <= mirrorClock) {
          spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#7fe0ff", 12, 160, 0.3);
          e.nextBlastCheckIdx++;
        }
      } else if (e.type === "fast") {
        e.flipTimer -= dt;
        e.x += e.dir * e.speed * dt;
        if (e.x < e.w0 || e.x > e.w1 || e.flipTimer <= 0) {
          e.dir *= -1;
          e.x = clamp(e.x, e.w0, e.w1);
          e.flipTimer = rand(0.4, 1.1);
        }
      } else if (e.type === "chaser") {
        if (e.panicTime > 0) {
          e.panicTime -= dt;
          e.x = clamp(e.x + e.panicVX * dt, e.w0, e.w1);
        } else {
          const dx = (player.x + player.w / 2) - (e.x + e.w / 2);
          if (Math.abs(dx) < e.aggroRange) {
            e.dir = dx > 0 ? 1 : -1;
            e.x += e.dir * e.speed * dt;
          } else {
            e.x += e.dir * (e.speed * 0.4) * dt;
          }
          e.x = clamp(e.x, e.w0, e.w1);
        }
      } else if (e.type === "flyer") {
        e.t += dt;
        e.x += Math.sin(e.t * 1.3) * e.speed * dt * 0.6;
        e.y = e.baseY + Math.sin(e.t * 2) * 40;
        // occasionally dive toward player
        if (Math.sin(e.t * 0.5) > 0.96) {
          e.y += Math.sign((player.y) - e.y) * 60 * dt;
        }
      } else if (e.type === "shooter") {
        e.x += e.dir * e.speed * dt;
        if (e.x < e.w0) { e.x = e.w0; e.dir = 1; }
        if (e.x > e.w1) { e.x = e.w1; e.dir = -1; }
        e.attackTimer -= dt;
        const distToPlayer = Math.hypot((player.x + player.w / 2) - (e.x + e.w / 2), (player.y + player.h / 2) - (e.y + e.h / 2));
        if (e.attackTimer <= 0 && distToPlayer < e.range) {
          e.attackTimer = rand(1.4, 2.2);
          const angle = Math.atan2((player.y + player.h / 2) - (e.y + e.h / 2), (player.x + player.w / 2) - (e.x + e.w / 2));
          projectiles.push({
            x: e.x + e.w / 2, y: e.y + e.h / 2,
            vx: Math.cos(angle) * 300, vy: Math.sin(angle) * 300,
            life: 2.2, friendly: false, r: 8
          });
          spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#5cff8a", 6, 100, 0.2);
          sfx.hit();
        }
      } else if (e.type === "elite") {
        if (e.telegraph > 0) {
          e.telegraph -= dt;
          if (e.telegraph <= 0) {
            e.chargeVX = Math.sign(player.x - e.x) * 260;
            e.chargeTime = 0.9;
          }
        } else if (e.chargeVX !== 0) {
          e.x += e.chargeVX * dt;
          e.x = clamp(e.x, e.w0, e.w1);
          e.chargeTime -= dt;
          if (e.chargeTime <= 0 || e.x <= e.w0 || e.x >= e.w1) e.chargeVX = 0;
        } else {
          e.x += e.dir * e.speed * dt;
          if (e.x < e.w0) { e.x = e.w0; e.dir = 1; }
          if (e.x > e.w1) { e.x = e.w1; e.dir = -1; }
          e.attackTimer -= dt;
          if (e.attackTimer <= 0 && Math.abs(player.x - e.x) < 400) {
            // Legendary AI: once it's taken a couple of blast hits, an elite
            // reacts noticeably faster (shorter telegraph) when the player
            // is currently approaching from whichever side it's mostly been
            // hit from — it's learned where the danger usually comes from.
            let telegraphTime = 0.5;
            if (e.hitSides) {
              const totalHits = e.hitSides.left + e.hitSides.right;
              if (totalHits >= 2) {
                const attackingFromLeft = player.x < e.x;
                const learnedSide = e.hitSides.left > e.hitSides.right ? "left" : "right";
                if ((attackingFromLeft && learnedSide === "left") || (!attackingFromLeft && learnedSide === "right")) {
                  telegraphTime = 0.35;
                }
              }
            }
            e.telegraph = telegraphTime;
            e.attackTimer = rand(1.8, 2.6);
            spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#ff2f5b", 10, 100, 0.4);
          }
        }
      } else if (e.type === "mboss") {
        updateMBoss(e, dt);
      } else if (e.type === "vacuum") {
        e.t += dt;
        const ex = e.x + e.w / 2, ey = e.y + e.h / 2;
        const dx = ex - (player.x + player.w / 2), dy = ey - (player.y + player.h / 2);
        const dist = Math.hypot(dx, dy);
        if (dist < VACUUM_RANGE && dist > 4) {
          const pull = VACUUM_PULL_FORCE * (1 - dist / VACUUM_RANGE);
          player.vx += (dx / dist) * pull * dt;
          player.vy += (dy / dist) * pull * dt * 0.6;
          if (Math.sin(e.t * 8) > 0.7) spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#c65cff", 1, 40, 0.2);
        }
      }

      if (aabb(player, e) && !(e.type === "mboss" && e.fade > 0.5)) damagePlayer(e.damage, false);
    }
  }

  // ---------------- MILESTONE BOSSES ----------------
  function wakeMBoss(e) {
    e.dormant = false;
    e.attackTimer = 1.0;
    screenShake = Math.max(screenShake, 8);
    flashScreen("rgba(255,47,91,0.3)", 0.4);
    sfx.phase();
    vibrate([30, 40, 60]);
    spawnParticles(e.x + e.w / 2, e.y + e.h / 2, MBOSS_COLORS[e.kind] || "#ff2f5b", 22, 220, 0.6);
    spawnFloatText(e.x + e.w / 2, e.y - 40, "⚠️ " + __t("boss.k." + e.kind), "#ff5c7a");
    setTimeout(() => { if (e.alive) spawnFloatText(e.x + e.w / 2, e.y - 66, __t("boss.weakHint"), "#ffe14d"); }, 900);
  }
  function updateMBossDormant(e) {
    e.hitFlash = Math.max(0, e.hitFlash - 0.016);
    const dx = Math.abs((player.x + player.w / 2) - (e.x + e.w / 2));
    const dy = Math.abs((player.y + player.h / 2) - (e.y + e.h / 2));
    if ((dx < e.wakeDist && dy < 420) || e.health < e.maxHealth) wakeMBoss(e);
  }
  function mbossFloorY(e) { return GROUND_Y - e.h; }
  function mbossFire(e, angle, speed, r) {
    projectiles.push({
      x: e.x + e.w / 2, y: e.y + e.h * 0.4,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      life: 2.6, friendly: false, r: r || 8
    });
  }
  function mbossShockwaves(e, speed, life) {
    const cx = e.x + e.w / 2;
    shockwaves.push({ x: cx, y: GROUND_Y, vx: speed, w: 20, h: 40, life, dir: -1 });
    shockwaves.push({ x: cx, y: GROUND_Y, vx: speed, w: 20, h: 40, life, dir: 1 });
  }
  function updateMBoss(e, dt) {
    e.t += dt;
    if (e.invulnT > 0) e.invulnT -= dt;
    e.attackTimer -= dt;
    let rage = e.health < e.maxHealth * 0.4 ? 0.7 : 1;       // enraged: faster attacks
    if (e.round > 1) rage *= 0.85;                           // round 2+: permanently faster
    const spd = e.speed * (rage < 1 ? 1.25 : 1) * (e.round > 1 ? 1.12 : 1);
    const ecx = e.x + e.w / 2, pcx = player.x + player.w / 2;
    const dir = pcx >= ecx ? 1 : -1;
    e.dir = dir;
    const walk = (toward, mult) => {
      e.x = clamp(e.x + dir * (toward ? 1 : -1) * spd * (mult || 1) * dt, e.w0, e.w1);
    };
    const dist = Math.abs(pcx - ecx);

    if (e.kind === "brute") {
      // heavy charger: telegraph -> long charge -> ground slam on impact
      if (e.telegraph > 0) {
        e.telegraph -= dt;
        if (e.telegraph <= 0) { e.chargeVX = dir * 420; e.chargeTime = 0.9; }
      } else if (e.chargeVX !== 0) {
        e.x += e.chargeVX * dt;
        const hitWall = e.x <= e.w0 || e.x >= e.w1;
        e.x = clamp(e.x, e.w0, e.w1);
        e.chargeTime -= dt;
        spawnParticles(e.x + e.w / 2, e.y + e.h, "#ffb36b", 1, 60, 0.2);
        if (e.chargeTime <= 0 || hitWall) {
          e.chargeVX = 0; e.attackTimer = 1.4 * rage;
          mbossShockwaves(e, 280, 1.3);
          screenShake = Math.max(screenShake, 8);
          spawnParticles(e.x + e.w / 2, e.y + e.h, "#ffd166", 14, 200, 0.4);
          sfx.hit();
        }
      } else {
        if (dist > 130) walk(true);
        if (e.attackTimer <= 0 && dist < 520) { e.telegraph = 0.6 * rage + 0.15; e.attackTimer = 2.2 * rage; }
      }
    } else if (e.kind === "gunner") {
      // keeps its distance and sprays spread volleys
      if (dist < 300) walk(false, 1.1); else if (dist > 460) walk(true, 0.9);
      if (e.attackTimer <= 0 && dist < 760) {
        e.volley++;
        const big = e.volley % 4 === 0;
        const n = big ? 5 : 3;
        const base = Math.atan2((player.y + player.h / 2) - (e.y + e.h * 0.4), pcx - ecx);
        for (let i = 0; i < n; i++) mbossFire(e, base + (i - (n - 1) / 2) * (big ? 0.2 : 0.17), 330, 8);
        spawnParticles(ecx + dir * e.w * 0.5, e.y + e.h * 0.4, "#7fc4ff", 8, 130, 0.25);
        sfx.hit();
        e.attackTimer = (big ? 2.1 : 1.4) * rage;
      }
    } else if (e.kind === "slammer") {
      // leaps at the player; every landing sends shockwaves both ways
      const floor = mbossFloorY(e);
      const airborne = e.y < floor - 0.5 || e.vy < 0;
      if (e.telegraph > 0 && !airborne) {
        e.telegraph -= dt;
        if (e.telegraph <= 0) { e.vy = -800; e.chargeVX = dir * clamp(dist * 1.1, 160, 360); }
      } else if (airborne) {
        e.vy += GRAVITY * dt;
        e.y += e.vy * dt;
        e.x = clamp(e.x + e.chargeVX * dt, e.w0, e.w1);
        if (e.y >= floor) {
          e.y = floor; e.vy = 0; e.chargeVX = 0; e.attackTimer = 1.5 * rage;
          mbossShockwaves(e, 320, 1.5);
          screenShake = Math.max(screenShake, 12);
          flashScreen("rgba(255,138,61,0.25)", 0.25);
          spawnParticles(e.x + e.w / 2, e.y + e.h, "#ffb36b", 20, 240, 0.5);
          sfx.hit();
        }
      } else {
        e.y = floor;
        if (dist > 160) walk(true, 0.8);
        if (e.attackTimer <= 0) e.telegraph = 0.5 * rage + 0.1;
      }
    } else if (e.kind === "summoner") {
      // stays back, calls fast minions, and pelts the player in between
      if (dist < 340) walk(false, 1.1); else if (dist > 560) walk(true, 0.8);
      e.summonT -= dt;
      if (e.telegraph > 0) {
        e.telegraph -= dt;
        if (e.telegraph <= 0) {
          let alive = 0;
          for (const o of level.enemies) if (o.alive && o.isMinion) alive++;
          const spawnN = Math.min(2, 3 - alive);
          for (let i = 0; i < spawnN; i++) {
            const side = i === 0 ? -1 : 1;
            const mx = clamp(ecx + side * 70 - 11, e.w0 - 60, e.w1 + e.w + 60);
            level.enemies.push({
              x: mx, y: GROUND_Y - 24, w: 22, h: 24,
              w0: e.w0 - 60, w1: e.w1 + e.w + 60,
              speed: 170, dir: side, health: 30, maxHealth: 30,
              damage: 10, alive: true, type: "fast", hitFlash: 0,
              flipTimer: rand(0.4, 1.2), isMinion: true
            });
            spawnParticles(mx + 11, GROUND_Y - 12, "#d28cff", 10, 140, 0.4);
          }
          sfx.hit();
        }
      } else if (e.summonT <= 0) {
        e.telegraph = 0.7; e.summonT = 5.5 * rage;
        spawnParticles(ecx, e.y - 10, "#d28cff", 12, 100, 0.5);
      }
      if (e.attackTimer <= 0 && dist < 700 && e.telegraph <= 0) {
        const base = Math.atan2((player.y + player.h / 2) - (e.y + e.h * 0.4), pcx - ecx);
        mbossFire(e, base, 250, 10);
        e.attackTimer = 2.0 * rage;
      }
    } else if (e.kind === "phantom") {
      // blinks next to the player, then explodes into a ring of bolts
      if (e.telegraph > 0) {
        e.telegraph -= dt;
        e.fade = Math.min(1, e.fade + dt * 3);
        if (e.telegraph <= 0) {
          const side = Math.random() < 0.5 ? -1 : 1;
          e.x = clamp(pcx + side * 230 - e.w / 2, e.w0, e.w1);
          spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#bff6ff", 16, 180, 0.4);
          const n = rage < 1 ? 12 : 8;
          const off = Math.random() * Math.PI;
          for (let i = 0; i < n; i++) mbossFire(e, off + (i / n) * Math.PI * 2, 240, 8);
          sfx.hit();
          e.attackTimer = 2.4 * rage;
        }
      } else {
        e.fade = Math.max(0, e.fade - dt * 3);
        if (dist > 220) walk(true, 0.7);
        if (e.attackTimer <= 0 && dist < 900) e.telegraph = 0.55;
      }
    }
    e.y = e.kind === "slammer" ? e.y : mbossFloorY(e);
    if (e.kind === "phantom") e.y = mbossFloorY(e) - 8 + Math.sin(e.t * 3) * 8;
  }

  // centralised death / UI handling for milestone bosses (kills come from many weapon paths)
  let mbossBarKind = null;
  function updateMBossUI() {
    if (!level || level.boss) return;
    let awake = null;
    for (const e of level.enemies) {
      if (!e.isMilestoneBoss) continue;
      if (!e.alive && !e.deathHandled) {
        e.deathHandled = true;
        spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#ffd166", 46, 320, 0.9);
        screenShake = Math.max(screenShake, 16);
        flashScreen("rgba(255,209,102,0.6)", 0.6);
        sfx.phase();
        spawnFloatText(e.x + e.w / 2, e.y - 30, __t("br.down"), "#ffd166");
        setTimeout(() => spawnFloatText(player.x + player.w / 2, player.y - 60, __t("boss.exitOpen"), "#7dffb0"), 900);
        // minions die with their summoner
        for (const o of level.enemies) if (o.isMinion && o.alive) { o.alive = false; spawnParticles(o.x + o.w / 2, o.y + o.h / 2, "#d28cff", 8, 120, 0.4); }
      }
      if (e.alive && !e.dormant) awake = e;
    }
    const wrap = document.getElementById("bossBarWrap");
    if (!wrap) return;
    if (!awake) {
      if (mbossBarKind !== null) { wrap.classList.add("hidden"); mbossBarKind = null; }
      return;
    }
    if (mbossBarKind !== awake.kind) {
      wrap.classList.remove("hidden");
      const nameEl = document.getElementById("bossName");
      const phaseEl = document.getElementById("bossPhaseText");
      if (nameEl) { nameEl.classList.remove("enraged"); nameEl.textContent = __t("boss.k." + awake.kind); }
      if (phaseEl) phaseEl.textContent = "";
      mbossBarKind = awake.kind;
    }
    const fill = document.getElementById("bossFill");
    if (fill) fill.style.width = clamp(awake.health / awake.maxHealth, 0, 1) * 100 + "%";
    const phEl = document.getElementById("bossPhaseText");
    if (phEl) phEl.textContent = bossLivesText(awake);
  }
  function milestoneBossAlive() {
    if (!level || !level.enemies) return false;
    for (const e of level.enemies) if (e.isMilestoneBoss && e.alive) return true;
    return false;
  }
  let goalBlockedAt = 0;

  // ---------------- BOSS ROUNDS (health bar refills) + HIT RESOLUTION ----------------
  // Solo bosses have several health bars: when one empties it is refilled for the next, harder round.
  // (Boss Rush multiplayer bosses have no `lives`, so they keep the old single-bar behaviour.)
  function bossLivesText(b) {
    if (!b || !b.lives) return "";
    let out = "";
    for (let i = 1; i <= b.lives; i++) out += i >= b.round ? "❤️" : "🖤";
    return out;
  }
  // returns true when the empty bar was refilled (the boss is NOT dead)
  function bossRefill(b) {
    if (!b.lives || b.round >= b.lives) return false;
    b.round++;
    b.health = b.maxHealth;
    b.invulnT = 1.6;
    b.telegraph = 0; b.dashVX = 0; b.chargeVX = 0; b.chargeTime = 0;
    b.attackTimer = Math.max(b.attackTimer || 0, 2.2);
    if (b.type === "mboss") b.damage = Math.round(b.damage * 1.15);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    spawnParticles(cx, cy, "#ffd166", 40, 320, 0.9);
    spawnParticles(cx, cy, "#ff2f5b", 24, 220, 0.7);
    screenShake = Math.max(screenShake, 14);
    flashScreen("rgba(255,60,60,0.45)", 0.5);
    sfx.phase(); vibrate([40, 50, 40, 50, 80]);
    spawnFloatText(cx, b.y - 36, __t("boss.round", { n: b.round }), "#ff5c7a");
    // minions die when their summoner's bar is refilled
    return true;
  }
  // WEAK POINT: every boss has one glowing spot. Hits on it do big damage, hits on the armoured body are weak.
  const WEAK_MUL = 2.5, ARMOR_MUL = 0.6;
  // returns {x, y, r} in world coordinates, or null while the weak point is hidden / the boss is asleep
  function bossWeakSpot(b) {
    if (!b || !b.alive || b.dormant || !b.lives) return null;
    const cx = b.x + b.w / 2;
    const face = (player.x + player.w / 2 >= cx) ? 1 : -1;
    if (b.type !== "mboss") return { x: cx, y: b.y + b.h * 0.45, r: Math.max(24, b.w * 0.16) };          // final boss: chest core
    switch (b.kind) {
      case "brute":    return { x: cx + face * b.w * 0.05, y: b.y + b.h * 0.16, r: b.w * 0.3 };          // head
      case "gunner":   return { x: cx + face * b.w * 0.18, y: b.y + b.h * 0.24, r: b.w * 0.27 };         // visor
      case "slammer":  return { x: cx, y: b.y + b.h * 0.62, r: b.w * 0.27 };                              // belly core
      case "summoner": return { x: cx, y: b.y - 20, r: 17 };                                              // floating crystal
      case "phantom":  return (b.fade || 0) > 0.3 ? null : { x: cx, y: b.y + b.h * 0.5, r: b.w * 0.32 }; // core, only exposed while not blinking
    }
    return { x: cx, y: b.y + b.h * 0.4, r: b.w * 0.3 };
  }
  // every friendly hit on a boss goes through here
  function bossHitDamage(b, pr, dmg) {
    if (b.invulnT > 0) return 0;
    if (pr && pr.flat) return dmg;   // Legendary contact: flat damage (no weak-point / armour multiplier)
    if (!b.lives) return dmg;   // Boss Rush (multiplayer) bosses keep the old plain damage
    const ws = bossWeakSpot(b);
    if (ws && Math.hypot(pr.x - ws.x, pr.y - ws.y) < ws.r + (pr.r || 0)) {
      if (!(b.weakFxT > 0)) { b.weakFxT = 0.35; spawnFloatText(ws.x, ws.y - ws.r - 8, __t("boss.weakHit"), "#ffe14d"); }
      spawnParticles(ws.x, ws.y, "#ffe14d", 8, 200, 0.3);
      return dmg * WEAK_MUL;
    }
    return dmg * ARMOR_MUL;
  }
  function drawBossWeakSpot(b, sx) {
    const ws = bossWeakSpot(b);
    if (b.weakFxT > 0) b.weakFxT -= 1 / 60;
    if (!ws) return;
    const t = performance.now() / 1000, x = ws.x - camera.x, y = ws.y;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const pulse = 1 + Math.sin(t * 7) * 0.12;
    const g = ctx.createRadialGradient(x, y, 2, x, y, ws.r * 1.3 * pulse);
    g.addColorStop(0, "rgba(255,240,120,0.95)"); g.addColorStop(0.5, "rgba(255,110,40,0.55)"); g.addColorStop(1, "rgba(255,60,20,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, ws.r * 1.3 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = "#ffe14d"; ctx.lineWidth = 2.5; ctx.setLineDash([6, 5]); ctx.lineDashOffset = -t * 30;
    ctx.beginPath(); ctx.arc(x, y, ws.r * pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    // refill pause: gold shield outline so the player knows hits do nothing right now
    if (b.invulnT > 0) {
      ctx.save(); ctx.strokeStyle = "rgba(255,225,77," + (0.4 + 0.4 * Math.sin(t * 20)) + ")"; ctx.lineWidth = 4;
      ctx.strokeRect(sx - 4, b.y - 4, b.w + 8, b.h + 8); ctx.restore();
    }
  }

  function bossPhaseFromPct(pct) {
    if (pct > 0.8) return 1;
    if (pct > 0.6) return 2;
    if (pct > 0.4) return 3;
    if (pct > 0.2) return 4;
    return 5;
  }
  const BOSS_PHASE_PATTERNS = {
    1: ["burst"],
    2: ["burst", "charge"],
    3: ["burst", "charge", "slam"],
    4: ["burst", "charge", "slam", "spiral"],
    5: ["burst", "charge", "slam", "spiral", "barrage", "recoilSlam"]
  };
  const BOSS_PHASE_TAUNT = {
    get 1() { return __t("boss.name"); },
    get 2() { return __t("boss.t2"); },
    get 3() { return __t("boss.t3"); },
    get 4() { return __t("boss.t4"); },
    get 5() { return __t("boss.t5"); }
  };

  function updateBoss(dt) {
    const b = level.boss;
    if (!b.alive) return;
    if (b.dormant) {
      // asleep in the arena until the player gets close (or shoots it)
      const near = Math.abs((player.x + player.w / 2) - (b.x + b.w / 2)) < (b.wakeDist || 700);
      if (!near && b.health >= b.maxHealth) { b.hitFlash = Math.max(0, b.hitFlash - dt); return; }
      b.dormant = false;
      const wrap = document.getElementById("bossBarWrap");
      if (wrap) wrap.classList.remove("hidden");
      sfx.phase(); vibrate([30, 40, 60]); screenShake = Math.max(screenShake, 10);
      flashScreen("rgba(255,47,91,0.35)", 0.5);
      spawnFloatText(b.x + b.w / 2, b.y - 40, "⚠️ " + __t("boss.name"), "#ff5c7a");
      setTimeout(() => { if (b.alive) spawnFloatText(b.x + b.w / 2, b.y - 66, __t("boss.weakHint"), "#ffe14d"); }, 900);
      updateBossUI();
    }
    b.hitFlash = Math.max(0, b.hitFlash - dt);
    b.timer += dt;
    if (b.invulnT > 0) {          // refill pause: no attacks, no contact damage, just the bobbing + the bar filling
      b.invulnT -= dt;
      b.y = b.baseY + Math.sin(b.timer * 1.5) * 26;
      updateBossUI();
      return;
    }
    const roundTempo = 1 + 0.18 * ((b.round || 1) - 1);   // later rounds act faster
    if (!b.stats) b.stats = { grounded: 0, airborne: 0, dashUses: 0, recentPatterns: [] };
    // PHASE 13 — passive behavior sampling: just accumulating simple,
    // already-available state (grounded vs airborne time) over the fight.
    if (player.onGround) b.stats.grounded += dt; else b.stats.airborne += dt;

    const hpPct = b.health / b.maxHealth;
    const wasPhase = b.phase;
    b.phase = Math.max(bossPhaseFromPct(hpPct), [1, 1, 3, 4][b.round || 1] || 1);   // later rounds start in a higher phase
    b.enraged = b.phase >= 5;
    if (b.phase !== wasPhase) {
      sfx.phase();
      vibrate([30, 40, 30, 40, 60]);
      flashScreen("rgba(255,47,91,0.35)", 0.5);
      const nameEl = document.getElementById("bossName");
      const phaseEl = document.getElementById("bossPhaseText");
      if (nameEl) {
        nameEl.classList.toggle("enraged", b.phase >= 4);
        nameEl.textContent = BOSS_PHASE_TAUNT[b.phase] || __t("boss.name");
      }
      if (phaseEl) phaseEl.textContent = bossLivesText(b);
      spawnParticles(b.x + b.w / 2, b.y + b.h / 2, "#ff2f5b", 24, 220, 0.6);
    }

    b.y = b.baseY + Math.sin(b.timer * 1.5) * 26;

    // combo enrage: a hot streak of kills right before/during the boss fight
    // makes the boss meaner too — real risk/reward for chaining combos here
    const comboEnrage = 1 + Math.min(comboCount, COMBO_MAX_TIER) * 0.05;

    if ((b.pattern === "charge" || b.pattern === "recoilSlam") && b.telegraph > 0) {
      // holding still while telegraphing
      b.telegraph -= dt;
      if (b.telegraph <= 0) {
        const mul = b.pattern === "recoilSlam" ? 1.45 : 1;
        b.dashVX = Math.sign(player.x - (b.x + b.w / 2)) * (520 + (1 - hpPct) * 260) * comboEnrage * mul;
      }
    } else if ((b.pattern === "charge" || b.pattern === "recoilSlam") && b.dashVX !== 0) {
      b.x += b.dashVX * dt;
      b.x = clamp(b.x, level.length - 940, level.length - 40 - b.w);
      if (b.pattern === "recoilSlam" && Math.random() < 0.6) {
        spawnStreak(b.x + b.w / 2 - Math.sign(b.dashVX) * b.w * 0.4, b.y + b.h / 2, "#ff2f5b", -Math.sign(b.dashVX), 0, 300, 0.2, 22);
      }
      if (Math.abs(b.dashVX) < 10 || b.timer > b._chargeEnd) {
        if (b.pattern === "recoilSlam") {
          // slams into the ground at the end of the dash — a shockwave in
          // both directions, mirroring the player's own Air Blast impact
          shockwaves.push({ x: b.x + b.w / 2, y: GROUND_Y, vx: 300, w: 20, h: 40, life: 1.2, dir: -1 });
          shockwaves.push({ x: b.x + b.w / 2, y: GROUND_Y, vx: 300, w: 20, h: 40, life: 1.2, dir: 1 });
          screenShake = 10;
        }
        b.dashVX = 0;
      }
    } else {
      const dx = player.x - (b.x + b.w / 2);
      const dist = Math.abs(dx);
      const chaseSpeed = (55 + (1 - hpPct) * 90) * comboEnrage * roundTempo;
      if (dist > b.w / 2 + 260) b.x += Math.sign(dx) * chaseSpeed * dt;
      else if (dist < b.w / 2 + 120) b.x -= Math.sign(dx) * chaseSpeed * dt;
      b.x = clamp(b.x, level.length - 940, level.length - 40 - b.w);
    }

    b.attackTimer -= dt * roundTempo / comboEnrage;
    if (b.attackTimer <= 0 && b.dashVX === 0 && b.telegraph <= 0) {
      chooseBossPattern(b, hpPct);
    }

    if (aabb(player, b)) damagePlayer(Math.round(22 * (1 + 0.15 * ((b.round || 1) - 1))), false);
    updateBossUI();
  }

  function chooseBossPattern(b, hpPct) {
    const options = BOSS_PHASE_PATTERNS[b.phase] || ["burst"];

    // PHASE 13 — fair, telegraph-based adaptation: this only re-weights
    // the odds between patterns that already exist and are already
    // telegraphed the same way regardless of who's chosen. No instant
    // attacks, no new patterns, no reading player input directly — just
    // simple behavior stats gathered passively during the fight.
    if (!b.stats) b.stats = { grounded: 0, airborne: 0, dashUses: 0, recentPatterns: [] };
    const st = b.stats;
    const totalGrounded = st.grounded + st.airborne;
    const airRatio = totalGrounded > 0 ? st.airborne / totalGrounded : 0.5;

    const weights = options.map((opt) => {
      let w = 1;
      // Player camps in the air a lot -> patterns that pressure airspace
      // get somewhat more likely, so hugging the sky stops being a free pass.
      if (airRatio > 0.65 && (opt === "spiral" || opt === "burst" || opt === "barrage")) w *= 1.6;
      // Player stays grounded a lot -> ground-pressure patterns get somewhat
      // more likely, for the same reason in reverse.
      if (airRatio < 0.35 && (opt === "charge" || opt === "slam" || opt === "recoilSlam")) w *= 1.6;
      // Spamming Air Blast nonstop (pure evasion) -> volley patterns that
      // fill more of the space get a bit more likely.
      if (st.dashUses > 8 && (opt === "burst" || opt === "barrage")) w *= 1.3;
      // Repeating the same pattern back-to-back gets predictable and easy
      // to read — damp it down so the fight stays varied, not because the
      // player did anything wrong, just so the boss doesn't get stale.
      const recentCount = st.recentPatterns.filter((p) => p === opt).length;
      if (recentCount >= 2) w *= 0.35;
      else if (recentCount === 1) w *= 0.75;
      return w;
    });

    const totalW = weights.reduce((a, w) => a + w, 0);
    let r = rand(0, totalW);
    let pick = options[options.length - 1];
    for (let i = 0; i < options.length; i++) {
      if (r < weights[i]) { pick = options[i]; break; }
      r -= weights[i];
    }
    st.recentPatterns.push(pick);
    if (st.recentPatterns.length > 4) st.recentPatterns.shift();

    b.pattern = pick;

    if (pick === "burst") {
      const burst = (hpPct < 0.4 ? 5 : 3) + ((b.round || 1) - 1);
      const genAtSchedule = levelGen;
      for (let i = 0; i < burst; i++) {
        setTimeout(() => {
          if (genAtSchedule !== levelGen) return; // level was reloaded/restarted meanwhile — drop stale attack
          if (!b.alive) return;
          const angle = Math.atan2((player.y + player.h / 2) - (b.y + b.h / 2), player.x - (b.x + b.w / 2)) + rand(-0.15, 0.15);
          projectiles.push({
            x: b.x + b.w / 2, y: b.y + b.h / 2,
            vx: Math.cos(angle) * 360, vy: Math.sin(angle) * 360,
            life: 3, friendly: false, r: 10
          });
        }, i * 150);
      }
      b.attackTimer = hpPct < 0.33 ? 1.0 : 1.6;
    } else if (pick === "charge") {
      b.telegraph = 0.6;
      b._chargeEnd = b.timer + 0.6 + 0.8;
      spawnParticles(b.x + b.w / 2, b.y + b.h / 2, "#ff2f5b", 14, 120, 0.5);
      b.attackTimer = hpPct < 0.33 ? 1.6 : 2.2;
    } else if (pick === "recoilSlam") {
      // The boss's own version of the player's Air Blast: a visible jet
      // bursts from its rear during the telegraph, then it rockets forward
      // faster than a normal charge and slams the ground at the end.
      b.telegraph = 0.5;
      b._chargeEnd = b.timer + 0.5 + 0.7;
      const jetDir = -Math.sign(player.x - b.x || 1);
      spawnParticles(b.x + b.w / 2 + jetDir * b.w * 0.4, b.y + b.h / 2, "#ff2f5b", 20, 200, 0.5);
      sfx.bossHit();
      b.attackTimer = 2.0;
    } else if (pick === "slam") {
      spawnParticles(b.x + b.w / 2, b.y + b.h, "#ffd166", 20, 200, 0.5);
      shockwaves.push({ x: b.x + b.w / 2, y: GROUND_Y, vx: 260, w: 20, h: 40, life: 1.6, dir: -1 });
      shockwaves.push({ x: b.x + b.w / 2, y: GROUND_Y, vx: 260, w: 20, h: 40, life: 1.6, dir: 1 });
      screenShake = 12;
      b.attackTimer = hpPct < 0.33 ? 1.3 : 1.9;
    } else if (pick === "spiral") {
      // phase 4+: a full ring of projectiles the player must dodge or gap through
      const ringCount = 12;
      spawnParticles(b.x + b.w / 2, b.y + b.h / 2, "#c65cff", 16, 160, 0.4);
      sfx.bossHit();
      for (let i = 0; i < ringCount; i++) {
        const angle = (Math.PI * 2 * i) / ringCount;
        projectiles.push({
          x: b.x + b.w / 2, y: b.y + b.h / 2,
          vx: Math.cos(angle) * 260, vy: Math.sin(angle) * 260,
          life: 2.6, friendly: false, r: 9
        });
      }
      b.attackTimer = 2.4;
    } else if (pick === "barrage") {
      // phase 5 finisher: rapid multi-angle volleys, the boss's most dangerous pattern
      const genAtSchedule = levelGen;
      const rounds = 4;
      for (let r = 0; r < rounds; r++) {
        setTimeout(() => {
          if (genAtSchedule !== levelGen || !b.alive) return;
          for (let i = -1; i <= 1; i++) {
            const angle = Math.atan2((player.y + player.h / 2) - (b.y + b.h / 2), player.x - (b.x + b.w / 2)) + i * 0.28;
            projectiles.push({
              x: b.x + b.w / 2, y: b.y + b.h / 2,
              vx: Math.cos(angle) * 420, vy: Math.sin(angle) * 420,
              life: 2.4, friendly: false, r: 9
            });
          }
          spawnParticles(b.x + b.w / 2, b.y + b.h / 2, "#ff2f5b", 8, 140, 0.25);
        }, r * 180);
      }
      screenShake = 8;
      b.attackTimer = 2.8;
    }
  }

  function updateShockwaves(dt) {
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const s = shockwaves[i];
      s.x += s.vx * s.dir * dt;
      s.life -= dt;
      if (aabb(player, { x: s.x - s.w / 2, y: s.y - s.h, w: s.w, h: s.h })) {
        damagePlayer(18, false);
      }
      if (s.life <= 0) shockwaves.splice(i, 1);
    }
  }

  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const pr = projectiles[i];
      const pdt = pr.friendly ? dt : worldDt(dt); // slow-motion slows enemy shots, never the player's
      pr.x += pr.vx * pdt;
      pr.y += pr.vy * pdt;
      pr.life -= pdt;
      let remove = pr.life <= 0;
      if (pr.remote) { if (remove) projectiles.splice(i, 1); continue; } // visual-only tracer of another player's shot
      if (!remove && level.gates) {
        for (const gt of level.gates) {
          if (!gt.open && pr.x > gt.x && pr.x < gt.x + gt.w && pr.y > gt.y) {
            remove = true;
            if (!pr.beam) spawnParticles(pr.x, pr.y, gt.color, 5, 100, 0.2);
            break;
          }
        }
      }

      if (pr.friendly) {
        if (mp.active && mp.mode === "versus" && mp.roundActive && player2.connected) {
          if (Math.hypot(pr.x - (player2.x + player2.w / 2), pr.y - (player2.y + player2.h / 2)) < pr.r + 18) {
            const dmg = pr.dmg || PULSE_DAMAGE;
            MP.sendCtrl({ t: "hit", dmg });
            player2.health = Math.max(0, player2.health - dmg);
            spawnParticles(pr.x, pr.y, "#fff3d0", 6, 140, 0.2);
            sfx.hit();
            projectiles.splice(i, 1);
            continue;
          }
        }
        // PHASE 1 (FFA/Team): same bullet-hit check, generalized over
        // every remote player instead of the single player2 mirror.
        if (mp.active && (mp.mode === "ffa" || mp.mode === "team") && mp.ffaAlive) {
          let hitSomeone = false;
          for (const id of Object.keys(remotePlayers)) {
            const rp = remotePlayers[id];
            if (!rp.alive || !rp.connected) continue;
            if (mp.mode === "team" && rp.team === myFfaTeam) continue;
            if (Math.hypot(pr.x - (rp.x + PLAYER_W / 2), pr.y - (rp.y + PLAYER_H / 2)) < pr.r + 18) {
              const dmg = pr.dmg || PULSE_DAMAGE;
              sendFfaHit(id, dmg);
              rp.health = Math.max(0, rp.health - dmg);
              spawnParticles(pr.x, pr.y, "#fff3d0", 6, 140, 0.2);
              sfx.hit();
              hitSomeone = true;
              break;
            }
          }
          if (hitSomeone) { projectiles.splice(i, 1); continue; }
        }
        for (let ei = 0; ei < level.enemies.length; ei++) {
          const e = level.enemies[ei];
          if (!e.alive) continue;
          if (pr.hit && pr.hit.has(e)) continue; // piercing beam: already damaged this one
          if (Math.hypot(pr.x - (e.x + e.w / 2), pr.y - (e.y + e.h / 2)) < pr.r + 18) {
            // shielded enemies ignore bullet damage entirely until their
            // shield is broken by an Air Blast hit (see tryAirBlast) — or by
            // a shotgun pellet (breaksShield)
            if (e.type === "shield" && e.shielded) {
              if (pr.breaksShield) {
                e.shielded = false;
                e.shieldBreakFx = 0.4;
                spawnParticles(pr.x, pr.y, "#ffffff", 18, 220, 0.5);
              } else {
                spawnParticles(pr.x, pr.y, "#7fe0ff", 8, 120, 0.2);
              }
              sfx.hit();
              remove = true;
              break;
            }
            // Cloner: the machine gun can't actually kill it. The first
            // hit splits it into two smaller, weaker copies (canSplit
            // false, so they can't split again); after that, bullets just
            // bounce off — only a direct close-range Air Blast (see
            // tryAirBlast) finishes it or its clones off.
            if (e.type === "cloner" && !pr.noSplit) { // laser / dash / sword hit a Cloner for damage instead of splitting it
              spawnParticles(pr.x, pr.y, "#5cffb0", 6, 120, 0.2);
              sfx.hit();
              remove = true;
              if (e.canSplit) {
                e.alive = false;
                const childHealth = Math.max(15, Math.round(e.maxHealth * 0.5));
                for (const side of [-1, 1]) {
                  const cx2 = clamp(e.x + side * (e.w * 0.6), e.w0, e.w1);
                  level.enemies.push({
                    x: cx2, y: e.y + 6, w: e.w * 0.7, h: e.h * 0.7,
                    w0: e.w0, w1: e.w1,
                    speed: e.speed * 1.15, dir: side,
                    health: childHealth, maxHealth: childHealth,
                    damage: e.damage, alive: true, type: "cloner", hitFlash: 0.15,
                    canSplit: false
                  });
                }
                spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#5cffb0", 16, 200, 0.4);
              }
              break;
            }
            // fixedHits enemies (THE HELL waves) always die after a fixed
            // number of hits, regardless of the player's actual weapon
            // damage/upgrades — 1 hit = -1, no more no less.
            const dmgDealt = (e.fixedHits ? 1 : (pr.dmg || PULSE_DAMAGE));
            // PHASE 3 (co-op): the guest predicts the hit locally for instant
            // feedback but isn't authoritative — tell the host, whose copy
            // of level.enemies is the real one (see the "enemyHit" handler).
            if (mp.active && mp.mode === "coop" && mp.coopTransport === "room" && !ffaIsHost) {
              sendRoomCoopEnemyHit(ei, dmgDealt);
            } else if (mp.active && mp.mode === "coop" && mp.coopTransport !== "room" && !MP.isHost()) {
              MP.sendCtrl({ t: "enemyHit", i: ei, dmg: dmgDealt });
            }
            const dmgReal = e.type === "mboss" ? bossHitDamage(e, pr, dmgDealt) : dmgDealt;
            e.health -= dmgReal;
            e.hitFlash = 0.15;
            if (e.showPhaseLabel && e.health > 0) {
              spawnFloatText(e.x + e.w / 2, e.y - 14, __t("enemy.phase", { a: e.health, b: e.maxHealth }), e.isLevel26Boss ? "#c98cff" : "#ffd166");
            }
            // knockback: nudge the enemy back along the bullet's travel direction
            const push = Math.sign(pr.vx) * (pr.push ?? 10);
            const lo = e.w0 !== undefined ? e.w0 : -Infinity;
            const hi = e.w1 !== undefined ? e.w1 : Infinity;
            e.x = clamp(e.x + push, lo, hi);
            spawnParticles(pr.x, pr.y, "#fff3d0", 6, 140, 0.2);
            sfx.hit();
            if (pr.pierce) pr.hit.add(e); else remove = true;
            if (e.health <= 0 && e.type === "mboss" && bossRefill(e)) {
              // empty bar refilled -> next round, not dead
            } else if (e.health <= 0) {
              e.alive = false;
              spawnParticles(e.x + e.w / 2, e.y + e.h / 2, "#ff9142", 16, 220, 0.5);
              const pts = e.type === "elite" ? SCORE_ELITE : e.type === "mboss" ? SCORE_BOSS : SCORE_ENEMY;
              registerKill(pts, e.x + e.w / 2, e.y, "#ff9142");
              reclaimBlastIfStolenBy(e);
            }
            if (!pr.pierce) break;
          }
        }
        if (level.boss && level.boss.alive) {
          const b = level.boss;
          if (aabbCircle(pr, b) && !(pr.hit && pr.hit.has(b))) {
            const dmg = pr.dmg || PULSE_DAMAGE;
            if (pr.pierce) pr.hit.add(b);
            if (mp.active && mp.mode === "bossrush" && !ffaIsHost) {
              // Guest: optimistic local prediction only (instant hit
              // feedback) — host owns the real fight and the kill/next-
              // boss progression, corrected by its next broadcast.
              sendBossRushHit(dmg);
              b.health = Math.max(0, b.health - dmg);
              b.hitFlash = 0.15;
              spawnParticles(pr.x, pr.y, "#fff3d0", 6, 140, 0.2);
              sfx.bossHit();
              remove = true;
              updateBossUI();
            } else {
              b.health -= bossHitDamage(b, pr, dmg);
              b.hitFlash = 0.15;
              spawnParticles(pr.x, pr.y, "#fff3d0", 6, 140, 0.2);
              sfx.bossHit();
              remove = true;
              if (b.health <= 0 && bossRefill(b)) {
                // empty bar refilled -> next round, not dead
              } else if (b.health <= 0) {
                b.alive = false;
                spawnParticles(b.x + b.w / 2, b.y + b.h / 2, "#ffd166", 46, 320, 0.9);
                screenShake = 16;
                flashScreen("rgba(255,209,102,0.7)", 0.7);
                addScore(SCORE_BOSS, b.x + b.w / 2, b.y, `+${SCORE_BOSS}`, "#ffd166");
                if (mp.active && mp.mode === "bossrush") {
                  handleBossRushKill();
                } else {
                  const genAtDeath = levelGen;
                  setTimeout(() => { if (genAtDeath === levelGen) startExitScene(); }, 900);
                }
              }
              updateBossUI();
            }
          }
        }
        if (pr.y < Math.min(-50, camera.y - 80) || pr.y > VH + 200) remove = true;
      } else {
        if (Math.hypot(pr.x - (player.x + player.w / 2), pr.y - (player.y + player.h / 2)) < pr.r + 16) {
          damagePlayer(12, false);
          remove = true;
        }
      }
      if (remove) projectiles.splice(i, 1);
    }
  }

  function aabbCircle(circle, box) {
    const cx = clamp(circle.x, box.x, box.x + box.w);
    const cy = clamp(circle.y, box.y, box.y + box.h);
    return Math.hypot(circle.x - cx, circle.y - cy) < circle.r;
  }


  // =========================================================
  // STORY PROLOGUE ENGINE (SCENES 1..9 + AREA TRANSITION)
  // =========================================================
  function triggerStoryScene2Anomaly() {
    if (!level || !level.story || level.story.scene !== 1) return;
    const st = level.story;
    st.scene = 2;
    st.explosionT = 0;
    showTutorialHint(__t("story.s2.anomaly"));
    playTone(85, 0.7, "sawtooth", 0.14, 48);
    vibrate([25, 40, 25]);
  }

  // Scene 8 Step A: Monster reaches right in front of the player -> FREEZE the game,
  // reveal the Air Push button for the first time with a pulsing glow, and prompt:
  // "دوس على الزرار عشان تعيش!" ("Press the button to survive!")
  // The discovery scene has two variants, both of which freeze the game and wait for the PLAYER to press the button:
  //  - "monster": the first monster has closed in ("press to survive")
  //  - "surge":   the monster is already dead / gone, so the dormant energy itself builds up and asks to be released
  // Air Push is never unlocked by anything except that press (see executeFirstSuperAirPush).
  function startStoryAirPushDiscovery() {
    if (!level || !level.story) return;
    const m = level.enemies.find(e => e.isFirstStoryMonster);
    triggerStoryAirPushFreezePrompt(m && m.alive ? "monster" : "surge");
  }
  function triggerStoryAirPushFreezePrompt(variant) {
    if (!level || !level.story) return;
    const st = level.story;
    if (st.waitingForFirstAirPush || st.airPushTriggered || st.discoveryStatus === "prompting" || st.discoveryStatus === "completed") return;
    st.discoveryStatus = "prompting";
    st.discoveryVariant = variant === "surge" ? "surge" : "monster";
    st.promptArmedAt = performance.now() + 700; // an already-held key must not skip the scene
    st.waitingForFirstAirPush = true;
    st.scene = 8;
    player.vx = 0; player.vy = 0;
    keys.left = keys.right = keys.up = keys.down = false;
    updateButtonStates();
    // Keep the tutorial prompt visible continuously until the player presses the button
    const el = document.getElementById("tutorialHint");
    if (el) {
      el.textContent = __t(st.discoveryVariant === "surge" ? "story.s8.surge" : "story.s8.pressToLive");
      el.classList.add("visible");
      if (tutorialHintTimer) { clearTimeout(tutorialHintTimer); tutorialHintTimer = null; }
    }
    if (st.discoveryVariant === "surge") { // the energy gathers around the hero before the prompt settles
      flashScreen("rgba(120,230,255,0.35)", 0.4);
      screenShake = Math.max(screenShake, 6);
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#7fe0ff", 24, 160, 0.7);
    }
    playTone(260, 0.35, "triangle", 0.14, 520);
  }

  // Scene 8 Step B: Player presses the Air Push button (or R) during the freeze!
  // Unleashes a MASSIVE super Air Push that obliterates the monster instantly with huge visual/audio impact.
  function executeFirstSuperAirPush() {
    if (!level || !level.story) return;
    const st = level.story;
    if (st.airPushTriggered || st.discoveryStatus === "completed") return;
    if (!st.waitingForFirstAirPush) return; // only ever fired from the discovery prompt, by the player's own press
    st.waitingForFirstAirPush = false;
    st.airPushTriggered = true;
    st.discoveryStatus = "completed";
    st.scene = 8;
    if (document.body) document.body.classList.remove("story-force-airpush-btn");

    // Unlock the ability permanently in saveData and persist immediately
    saveData.airPushUnlocked = true;
    writeSave();
    markStoryStage("a1_discovered", 2995); // ability unlocked != intro finished: only the checkpoint moves, the intro stays unfinished

    // Fire the standard Air Push pipeline first
    player.energy = Math.max(player.energy, AIRPUSH_ENERGY);
    player.airPushCooldown = 0;
    tryAirPush();

    // Now amplify it into a MASSIVE Super Awakening Blast that kills the monster outright!
    const cx = player.x + player.w / 2, cy = player.y + player.h / 2;
    airPushFx.push({ x: cx, y: cy, life: 0.95, max: 0.95, radius: 460, superBlast: true });
    flashScreen("rgba(180,245,255,0.95)", 0.85);
    screenShake = 28;
    playTone(55, 0.85, "sawtooth", 0.25, 22);
    playTone(320, 0.55, "sine", 0.18, 880);
    vibrate([60, 30, 100, 30, 140]);

    // Massive multi-color particle & wind-streak explosion
    spawnParticles(cx, cy, "#ffffff", 55, 520, 0.85);
    spawnParticles(cx, cy, "#2fe0ff", 50, 480, 0.8);
    spawnParticles(cx, cy, "#c65cff", 40, 420, 0.75);
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      spawnStreak(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20, k % 2 ? "#ffffff" : "#7fe0ff", Math.cos(a), Math.sin(a), 640, 0.55, 30);
    }

    // Obliterate the first monster immediately with a dramatic death burst!
    for (const e of level.enemies) {
      if (!e.alive) continue;
      const ex = e.x + e.w / 2, ey = e.y + e.h / 2;
      if (e.isFirstStoryMonster || Math.hypot(ex - cx, ey - cy) <= 460) {
        e.health = 0;
        e.alive = false;
        spawnParticles(ex, ey, "#ff5c7a", 42, 380, 0.8);
        spawnParticles(ex, ey, "#ffd166", 32, 320, 0.7);
        spawnParticles(ex, ey, "#ffffff", 24, 260, 0.6);
        registerKill(SCORE_ENEMY * 2, ex, ey, "#ffd166");
      }
    }

    updateButtonStates();
    st.airPushPauseT = 0.25; // brief cinematic hit-stop so the super blast frame registers
    showTutorialHint(__t(st.discoveryVariant === "surge" ? "story.s8.awakenedSurge" : "story.s8.awakened"));
    const genAtDiscover = levelGen;
    setTimeout(() => {
      if (genAtDiscover === levelGen && state === STATE.PLAYING) {
        showTutorialHint(__t("story.s8.howto"));
      }
    }, 3200);
  }

  function handleStoryYellowFlagReached() {
    if (!level || !level.story) return;
    const st = level.story;
    // Do not allow completing Area 1 before the mandatory Air Push discovery scene has completed!
    if (level.prologueArea === 1 && !st.airPushTriggered && st.discoveryStatus !== "completed") {
      // The exit stays sealed until the player has discovered Air Push by pressing the button themselves.
      player.x = Math.min(player.x, level.goal.x - player.w - 6);
      player.vx = 0;
      startStoryAirPushDiscovery();
      return;
    }
    if (st.flagReached) return;
    st.flagReached = true;
    st.scene = 9;
    st.flagTransitionT = 0;
    // Save progress immediately and transition seamlessly (invisible boundary — no visible flag!)
    if (level.prologueArea === 1) {
      markStoryStage("a2", 0); // Area 1 is finished; the intro itself is not
      prologueArea = 2;
      loadLevel(0);
      state = STATE.PLAYING;
      showScreen(null);
      updateButtonStates();
    } else {
      // End of Area 2: save tutorialDone and transition seamlessly into Level 1 (where full abilities unlock)
      completeStoryIntro();
      prologueArea = 1;
      collectedGemsTotal = 0; runTotalGemsPossible = 0; visitedLevels.clear();
      loadLevel(1);
      state = STATE.PLAYING;
      showScreen(null);
      updateButtonStates();
    }
  }

  // Returns true when gameplay physics should be paused (during Scene 3 logo cutscene,
  // end of Scene 2 knockout, start of Scene 4 awakening, or Scene 8 freeze prompt).

  // =========================================================
  // NORMAL-WORLD MISSIONS (Scene 1) + their echoes in the ruined city (Scenes 5+)
  // No new buttons: everything triggers by walking up to someone. Dialogue is a non-blocking text box.
  // =========================================================
  const STORY_NEAR = 78;   // px: how close counts as "talking to" someone
  function storyDlgEl() {
    let el = document.getElementById("storyDialog");
    if (!el) { el = document.createElement("div"); el.id = "storyDialog"; document.body.appendChild(el); }
    return el;
  }
  // Errand progress only ever moves forward and is written to the ACTIVE profile (rewards are tied to the same write, so they can't repeat).
  function saveMission(field, value) {
    const sm = saveData.storyMissions;
    if (!sm || !(value > sm[field])) return false;
    sm[field] = value;
    if (field === "pkg" && value > 0) sm.call = 2;
    return true;
  }
  // lines: [{ who: "ms.n.x" | null, text: "ms.d.x", ms?: number, done?: fn }]
  function queueStoryDialog(st, lines) { for (const l of lines) st.m.dlgQ.push(l); }
  function tickStoryDialog(dt) {
    const st = level && level.story; if (!st || !st.m) return;
    const m = st.m, el = storyDlgEl();
    if (m.dlgT > 0) { m.dlgT -= dt; if (m.dlgT > 0) return; }
    if (m.cur && m.cur.done) { const f = m.cur.done; m.cur = null; try { f(); } catch (e) {} }
    m.cur = null;
    const nx = m.dlgQ.shift();
    if (!nx) { el.classList.remove("show"); return; }
    m.cur = nx;
    const txt = __t(nx.text);
    el.innerHTML = "";
    if (nx.who) { const b = document.createElement("b"); b.textContent = __t(nx.who); el.appendChild(b); }
    const sp = document.createElement("span"); sp.textContent = txt; el.appendChild(sp);
    el.classList.add("show");
    m.dlgT = nx.ms || Math.max(2.3, txt.length * 0.055);
  }
  function hideStoryMissionsUI() {
    const a = document.getElementById("storyMissions"); if (a) a.classList.remove("show");
  }
  function updateStoryMissionsPanel(st) {
    let el = document.getElementById("storyMissions");
    if (!el) { el = document.createElement("div"); el.id = "storyMissions"; document.body.appendChild(el); }
    const m = st.m;
    const row = (done, key) => `<div class="${done ? "done" : ""}">${done ? "✅" : "⬜"} ${__t(key)}</div>`;
    let hint = "";
    if (m.call < 2) hint = "ms.h.call";
    else if (m.pkg === 0) hint = "ms.h.pkg0";
    else if (m.pkg === 1) hint = "ms.h.pkg1";
    else if (m.cat === 0) hint = "ms.h.cat";
    const html = `<h4>${__t("ms.title")}</h4>` + row(m.call === 2, "ms.t.call") + row(m.pkg === 2, "ms.t.pkg") + row(m.cat === 1, "ms.t.cat") + (hint ? `<p>${__t(hint)}</p>` : "");
    if (el._html !== html) { el._html = html; el.innerHTML = html; }
    el.classList.add("show");
  }
  function storyReward(coins, label) {
    const got = addCoins(coins);
    spawnFloatText(player.x + player.w / 2, player.y - 40, got ? `🪙 +${got}` : label, "#ffd166");
    sfx.gem(); vibrate(12);
  }
  function updateStoryMissionsScene1(dt) {
    const st = level.story, m = st.m;
    const px = player.x + player.w / 2;
    updateStoryMissionsPanel(st);
    // 1) the phone call from his brother, a moment after the story begins
    if (m.call === 0 && st.timer >= 2.0) {
      m.call = 1;
      playTone(880, 0.12, "sine", 0.1); setTimeout(() => playTone(880, 0.12, "sine", 0.1), 220);
      vibrate([60, 60, 60]);
      queueStoryDialog(st, [
        { who: "ms.n.yousef", text: "ms.d.call1" },
        { who: "ms.n.you",    text: "ms.d.call2" },
        { who: "ms.n.yousef", text: "ms.d.call3" },
        { who: "ms.n.yousef", text: "ms.d.call4" },
        { who: "ms.n.you",    text: "ms.d.call5", done: () => { m.call = 2; saveMission("call", 2); writeSave(); sfx.gem(); } }
      ]);
    }
    // 2) package: take it from Sobhy, hand it to Um Karim
    const sob = st.npcs[0], kar = st.npcs[1];
    if (m.call === 2 && m.pkg === 0 && Math.abs(px - sob.x) < STORY_NEAR && m.dlgQ.length === 0) {
      m.pkg = 1; if (saveMission("pkg", 1)) writeSave();
      queueStoryDialog(st, [
        { who: "ms.n.sobhy", text: "ms.d.sob1" },
        { who: "ms.n.you",   text: "ms.d.sob2", done: () => spawnFloatText(player.x + player.w / 2, player.y - 40, __t("ms.f.pkg"), "#7fe0ff") }
      ]);
    }
    if (m.pkg === 1 && Math.abs(px - kar.x) < STORY_NEAR && m.dlgQ.length === 0) {
      m.pkg = 2;
      queueStoryDialog(st, [
        { who: "ms.n.karim", text: "ms.d.kar1" },
        { who: "ms.n.karim", text: "ms.d.kar2", done: () => { if (saveMission("pkg", 2)) { storyReward(15, "📦 ✔"); writeSave(); } } }
      ]);
    }
    // 3) the street cat: stay close for a moment
    const cat = st.cat;
    if (m.cat === 0 && Math.abs(px - cat.x) < 64) {
      m.petT += dt;
      if (m.petT > 0.9 && Math.random() < dt * 5) spawnFloatText(cat.x, GROUND_Y - 34 - rand(0, 12), "❤️", "#ff7a9a");
      if (m.petT >= 1.6) {
        m.cat = 1;
        if (saveMission("cat", 1)) { storyReward(5, "🐱 ❤️"); writeSave(); }
        queueStoryDialog(st, [{ who: "ms.n.cat", text: "ms.d.cat1", ms: 2.2 }]);
      }
    } else if (m.cat === 0) m.petT = Math.max(0, m.petT - dt * 0.5);
    cat.facing = px >= cat.x ? 1 : -1;
  }
  // when the hero wakes up: everyone he met is now near him, in the ruined street
  function placeStoryEchoes() {
    const st = level.story; if (!st || !st.m) return;
    st.npcs[0].x = clamp(player.x - 150, 100, 900);
    st.npcs[0].facing = 1;
    st.cat.x = clamp(player.x + 140, 140, 1000);
    st.cat.mode = st.m.cat === 1 ? "idle" : "scared";
    st.m.dlgQ.length = 0; st.m.dlgT = 0; st.m.cur = null;
  }
  function updateStoryMissionsRuined(dt) {
    const st = level.story, m = st.m, cat = st.cat; if (!m) return;
    const px = player.x + player.w / 2;
    if (m.wakeEchoT > 0) {
      m.wakeEchoT -= dt;
      if (m.wakeEchoT <= 0) {
        vibrate([40, 60, 40, 60, 40]);
        queueStoryDialog(st, [
          { who: "ms.n.phone", text: "ms.d.echo1" },
          { who: "ms.n.phone", text: "ms.d.echo2" }
        ]);
      }
    }
    const sob = st.npcs[0];
    if (!m.echoSobhy && m.wakeEchoT <= 0 && Math.abs(px - sob.x) < STORY_NEAR + 20) {
      m.echoSobhy = true;
      queueStoryDialog(st, [{ who: "ms.n.sobhy", text: m.pkg === 2 ? "ms.d.sobEchoOk" : "ms.d.sobEcho" }]);
    }
    if (cat.mode === "idle" && Math.abs(px - cat.x) < 110) {
      cat.mode = "follow";
      if (!m.echoCat) { m.echoCat = true; queueStoryDialog(st, [{ who: null, text: "ms.d.catFollow", ms: 2.8 }]); }
    } else if (cat.mode === "scared" && Math.abs(px - cat.x) < 100) {
      cat.mode = "fled"; cat.vx = -200;
      if (!m.echoCat) { m.echoCat = true; queueStoryDialog(st, [{ who: null, text: "ms.d.catScared", ms: 2.8 }]); }
    }
    if (cat.mode === "follow") {
      const tx = clamp(px - (player.facing || 1) * 42, 0, 2840);
      const d = tx - cat.x;
      cat.vx = Math.abs(d) > 14 ? clamp(d * 3, -300, 300) : 0;
      cat.x += cat.vx * dt;
      if (Math.abs(cat.vx) > 10) cat.facing = cat.vx > 0 ? 1 : -1;
    } else if (cat.mode === "fled") {
      cat.x += cat.vx * dt; cat.facing = -1;
      if (cat.x < -80) { cat.mode = "gone"; }
    }
  }
  function drawStoryCat(cat, sx, ruined) {
    if (cat.mode === "gone") return;
    const t = performance.now() / 1000;
    const f = cat.facing || 1, y = GROUND_Y;
    const run = (cat.mode === "follow" && Math.abs(cat.vx) > 10) || cat.mode === "fled";
    const bob = run ? Math.abs(Math.sin(t * 14)) * 3 : 0;
    ctx.save();
    ctx.translate(sx, y - bob);
    ctx.scale(f, 1);
    const col = ruined ? "#b9824a" : "#f0a050", dark = "#7a4a22";
    // tail
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-12, -12); ctx.quadraticCurveTo(-24, -20 + Math.sin(t * 3) * 6, -20, -32 + Math.sin(t * 3) * 5); ctx.stroke();
    // body
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, -11, 15, 9, 0, 0, Math.PI * 2); ctx.fill();
    // legs
    ctx.fillStyle = dark; const lg = run ? Math.sin(t * 14) * 4 : 0;
    ctx.fillRect(-9 + lg, -4, 4, 4); ctx.fillRect(6 - lg, -4, 4, 4);
    // head
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(13, -18, 8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(8, -24); ctx.lineTo(10, -33); ctx.lineTo(14, -25); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(14, -25); ctx.lineTo(18, -33); ctx.lineTo(20, -23); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#1b1b1b"; ctx.fillRect(14, -20, 2, 3); ctx.fillRect(18, -20, 2, 3);
    ctx.restore();
  }
  function drawStoryMissionProps(st, ruined) {
    const m = st.m; if (!m) return;
    // NPCs
    if (!ruined) {
      for (const n of st.npcs) {
        const nx = n.x - camera.x; if (nx < -60 || nx > VW + 60) continue;
        drawHumanoid(nx, GROUND_Y - PLAYER_H, PLAYER_W, PLAYER_H, n.facing, 0, 0, true, n.color, false);
        ctx.save(); ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,0.7)"; ctx.fillStyle = "#fff";
        const nm = __t(n.nameKey), ny = GROUND_Y - PLAYER_H - 8;
        ctx.strokeText(nm, nx + PLAYER_W / 2, ny); ctx.fillText(nm, nx + PLAYER_W / 2, ny); ctx.restore();
      }
    } else {
      const sob = st.npcs[0], nx = sob.x - camera.x;
      if (nx > -60 && nx < VW + 60) {
        ctx.save(); ctx.globalAlpha = 0.85;
        drawHumanoid(nx, GROUND_Y - PLAYER_H - 4, PLAYER_W, PLAYER_H, sob.facing, 0, 0, true, sob.color, false);
        ctx.restore();
      }
    }
    // cat
    const cx = st.cat.x - camera.x;
    if (cx > -60 && cx < VW + 60) drawStoryCat(st.cat, cx, ruined);
    // bouncing marker over the current objective
    if (!ruined) {
      let tx = null;
      if (m.call === 2 && m.pkg === 0) tx = st.npcs[0].x + PLAYER_W / 2;
      else if (m.pkg === 1) tx = st.npcs[1].x + PLAYER_W / 2;
      else if (m.call === 2 && m.pkg === 2 && m.cat === 0) tx = st.cat.x;
      if (tx !== null) {
        const t = performance.now() / 1000, mx = tx - camera.x, my = GROUND_Y - PLAYER_H - 34 + Math.sin(t * 5) * 5;
        ctx.save(); ctx.fillStyle = "#ffd166"; ctx.strokeStyle = "rgba(0,0,0,0.7)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(mx - 9, my - 10); ctx.lineTo(mx + 9, my - 10); ctx.lineTo(mx, my + 4); ctx.closePath(); ctx.stroke(); ctx.fill();
        ctx.restore();
      }
    }
  }

  function updateStoryProloguePrePhysics(dt) {
    const st = level.story;
    if (!st) return false;
    st.timer += dt;
    if (level.prologueArea === 1) tickStoryDialog(dt);

    // Area 2: pause physics while waiting for the player to press the newly revealed Air Blast (Flight) button!
    if (level.prologueArea === 2) {
      if (st.waitingForFirstFly && !st.flyUnlocked) {
        updateButtonStates();
        if (input.blast || input.blastHeld) {
          input.blast = false;
          tryAirBlast(false);
          return false;
        }
        return true;
      }
      return false;
    }

    // Scene 8 freeze: game stays paused while waiting for the player to press the Air Push button for the first time
    if (st.waitingForFirstAirPush && !st.airPushTriggered) {
      updateButtonStates();
      return true;
    }

    // Brief dramatic hit-stop right after the Super Air Push fires
    if (st.airPushPauseT > 0) {
      st.airPushPauseT = Math.max(0, st.airPushPauseT - dt);
      updateParticles(dt);
      for (let i = airPushFx.length - 1; i >= 0; i--) { airPushFx[i].life -= dt; if (airPushFx[i].life <= 0) airPushFx.splice(i, 1); }
      return true;
    }

    // SCENE 1: Peaceful Modern City (lasts at least 10 seconds!)
    if (st.scene === 1) {
      for (const c of st.civilians) {
        c.x += c.dir * c.speed * dt;
        if (c.x < c.w0) { c.x = c.w0; c.dir = 1; }
        if (c.x > c.w1) { c.x = c.w1; c.dir = -1; }
      }
      updateStoryMissionsScene1(dt);
      const mm = st.m;
      const allDone = mm.call === 2 && mm.pkg === 2 && mm.cat === 1;
      if (allDone && mm.doneAt < 0) mm.doneAt = st.timer;
      // the anomaly starts once every errand is done (after the last line was read), or after 150 s no matter what
      if ((allDone && st.timer >= 10 && st.timer - mm.doneAt >= 3.2 && mm.dlgQ.length === 0) || st.timer >= 150) {
        hideStoryMissionsUI();
        triggerStoryScene2Anomaly();
      }
      return false;
    }

    // SCENE 2: Anomaly & Explosion at the Research Facility
    if (st.scene === 2) {
      const prevT = st.explosionT;
      st.explosionT += dt;
      // Civilians panic and run left away from the facility
      for (const c of st.civilians) {
        c.dir = -1;
        c.x = Math.max(40, c.x - c.speed * 2.1 * dt);
      }
      if (st.explosionT < 1.1) {
        // Facility warning tremors & strange light
        screenShake = Math.max(screenShake, 3 + st.explosionT * 4);
        if (Math.random() < 0.45) {
          spawnParticles(player.x + rand(120, 420), GROUND_Y - rand(40, 180), "#c65cff", 2, 90, 0.35);
        }
      } else {
        // 1.1s: Massive explosion erupts!
        if (prevT < 1.1) {
          showTutorialHint(__t("story.s2.blast"));
          flashScreen("rgba(255,240,255,0.95)", 0.9);
          screenShake = 18;
          playTone(65, 0.9, "sawtooth", 0.22, 28);
          playTone(240, 0.5, "square", 0.14, 55);
          vibrate([60, 40, 90, 40, 120]);
          st.waveX = player.x + 680;
          // Shatter storefront glass into flying debris
          for (let i = 0; i < 36; i++) {
            st.debris.push({
              x: player.x + rand(-180, 520),
              y: GROUND_Y - rand(30, 190),
              vx: rand(-320, -60),
              vy: rand(-220, 40),
              size: rand(4, 9),
              color: i % 3 === 0 ? "#c65cff" : (i % 2 === 0 ? "#7fe0ff" : "#dceeff")
            });
          }
        }
        screenShake = Math.max(screenShake, 12);
        st.waveX -= 620 * dt;
        for (const d of st.debris) {
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.vy += 480 * dt;
        }
        if (Math.random() < 0.65) {
          spawnParticles(player.x + rand(-160, 320), GROUND_Y - rand(10, 120), "#8a99ad", 3, 120, 0.55, "dust");
        }
        // Energy wave hits the hero -> hero loses consciousness and screen fades to darkness
        if (st.waveX <= player.x + 40 || st.explosionT > 2.1) {
          player.down = true;
          player.vx = 0; player.vy = 0;
          { const k = clamp((st.explosionT - 1.9) / 2.1, 0, 1); st.blackoutAlpha = k * k * (3 - 2 * k); }   // smooth gradual blackout (~2 s)
        }
        if (st.explosionT >= 4.2) {
          // Transition directly into SCENE 3 (Mandatory Logo Cutscene)
          st.scene = 3;
          st.logoT = 0;
          st.logoShownCount++;
          st.blackoutAlpha = 1;
          player.down = true;
          input.blast = false; input.blastHeld = false; input.pulseHeld = false;
          const hintEl = document.getElementById("tutorialHint");
          if (hintEl) hintEl.classList.remove("visible");
          playTone(110, 1.1, "triangle", 0.16, 220);
        }
        return st.explosionT >= 2.0;
      }
      return false;
    }

    // SCENE 3: Mandatory Game Logo Cutscene (AIR BLAST / ADVENTURE)
    // Directly between hero losing consciousness and waking up in the ruined street.
    if (st.scene === 3) {
      const prevLogoT = st.logoT;
      st.logoT += dt;
      // Pulse sound + subtle shake when logo reaches full fade-in
      if (prevLogoT < 1.65 && st.logoT >= 1.65) {
        screenShake = Math.max(screenShake, 6);
        playTone(196, 0.55, "sine", 0.15, 392);
        vibrate([20, 30, 20]);
      }
      if (st.logoT >= st.logoDuration) {
        // Transition automatically into SCENE 4 (Hero Wakes Up in Ruined Street)
        st.scene = 4;
        st.wakeT = 0;
        st.cityRuined = true;
        st.clampMaxX = level.length; // unlock full street & facility exploration
        st.blurAmount = 1;
        // Hero wakes up in the exact same street where they were knocked out (far from the Research Facility at 2820+)
        player.x = clamp(player.x, 60, 950);
        player.y = GROUND_Y - PLAYER_H;
        player.vx = 0; player.vy = 0;
        player.down = true;
        placeStoryEchoes();
        showTutorialHint(__t("story.s4.wake"));
      }
      return true; // freeze normal player physics while logo cutscene plays
    }

    // SCENE 4: Hero Wakes Up Gradually in the Ruined Street
    if (st.scene === 4) {
      st.wakeT += dt;
      st.blackoutAlpha = clamp(1 - st.wakeT / 1.2, 0, 1);
      st.blurAmount = clamp(1 - st.wakeT / 1.8, 0, 1);
      // Camera gently settles onto the player
      const targetCam = clamp(player.x - visibleW() / 2 + player.w / 2, 0, Math.max(0, level.length - visibleW()));
      camera.x += (targetCam - camera.x) * clamp(dt * 4, 0, 1);
      if (st.wakeT < 1.15) {
        player.down = true;
        return true; // hero is still lying down regaining consciousness
      }
      // Hero stands up and player regains full control!
      player.down = false;
      if (st.wakeT >= 1.8) {
        st.scene = 5;
        st.blackoutAlpha = 0;
        st.blurAmount = 0;
        st.m.wakeEchoT = 3.2;                      // the missed-call echo comes shortly after the hero is back on his feet
        showTutorialHint(__t("story.s5.explore"));
        markStoryStage("a1_ruined", player.x);
      }
      return false;
    }

    return false;
  }

  function updateStoryProloguePostPhysics(dt) {
    const st = level.story;
    if (!st) return;
    if (level.prologueArea === 2) {
      updateStoryArea2PostPhysics(dt);
      return;
    }

    // Keep hero within the city street during Scene 1..2 before the catastrophe
    if (st.scene <= 2 && player.x > st.clampMaxX) {
      player.x = st.clampMaxX;
      player.vx = 0;
    }

    if (st.scene >= 5) updateStoryMissionsRuined(dt);

    // Ambient smoke/ash in the ruined city (Scenes 4..9)
    if (st.cityRuined && Math.random() < dt * 4.5) {
      spawnParticles(camera.x + rand(40, VW - 40), GROUND_Y - rand(4, 90), Math.random() < 0.35 ? "#ff8a3d" : "#6c7a89", 1, 45, rand(0.5, 0.95), "dust");
    }

    // SCENE 5 -> SCENE 6: Approaching Research Facility fence & sign (now far east at x >= 2650)
    if (st.scene === 5 && player.x >= 2650) {
      st.scene = 6;
      showTutorialHint(__t("story.s6.fence"));
      playTone(150, 0.25, "sine", 0.08, 110);
      markStoryStage("a1_facility", 2660);
    }

    // SCENE 6 -> SCENE 7: Entering through the breached fence into the Research Facility (x >= 2980)
    if ((st.scene === 5 || st.scene === 6) && player.x >= 2980 && !st.monsterSpawned) {
      st.scene = 7;
      markStoryStage("a1_facility", 2660); // leaving mid-fight resumes just before the breach (the monster respawns)
      st.monsterSpawned = true;
      st.encounterStarted = true;
      st.discoveryStatus = "pending";
      // Spawn the first mutated monster ahead of the player with audio/visual danger cue
      const mx = 3240;
      level.enemies.push({
        x: mx, y: GROUND_Y - 34, w: 32, h: 34,
        w0: 2980, w1: 3550,
        speed: 130, dir: -1,
        health: 45, maxHealth: 45,
        damage: 8, alive: true, type: "chaser", hitFlash: 0, aggroRange: 520,
        isFirstStoryMonster: true
      });
      spawnParticles(mx + 16, GROUND_Y - 20, "#c65cff", 22, 220, 0.6);
      screenShake = Math.max(screenShake, 7);
      sfx.phase();
      showTutorialHint(__t("story.s7.monster"));
    }

    // SCENE 7 -> SCENE 8: Track ability discovery by story progression, NOT merely by whether the monster is still alive!
    // 1) As soon as the player enters the encounter (st.encounterStarted), we track st.discoveryStatus.
    // 2) If the monster is still alive and closes in (dist <= 115), freeze & prompt the player to press Air Push.
    // 3) If the player kills the monster early before the scene triggers (or walks past x >= 3320), automatically trigger
    //    the discovery scene right after the battle so Air Push never stays locked!
    // 4) Once st.discoveryStatus === "completed" (or st.airPushTriggered === true), it never repeats.
    if (st.encounterStarted && st.discoveryStatus === "pending" && !st.airPushTriggered && !st.waitingForFirstAirPush) {
      if (player.health < 45) { player.health = 45; updateHealthUI(); }
      const m = level.enemies.find(e => e.isFirstStoryMonster);
      if (m && m.alive) {
        const dist = Math.hypot((player.x + player.w / 2) - (m.x + m.w / 2), (player.y + player.h / 2) - (m.y + m.h / 2));
        if (dist <= 115) {
          triggerStoryAirPushFreezePrompt("monster");
        }
      } else {
        // Monster died (or was removed) before closing in: alternative discovery scene. The game freezes and the
        // player must press Air Push themselves; nothing is unlocked automatically.
        triggerStoryAirPushFreezePrompt("surge");
      }
      // Safety progression guard: prevent walking to the exit without discovering Air Push
      if (st.discoveryStatus === "pending" && player.x >= 3420) {
        player.x = 3420;
        player.vx = 0;
        startStoryAirPushDiscovery();
      }
    }
  }

  function triggerStoryArea2FlightRealization() {
    if (!level || !level.story) return;
    const st = level.story;
    if (st.waitingForFirstFly || st.flyUnlocked || st.flyDiscoveryStatus === "prompting" || st.flyDiscoveryStatus === "completed") return;
    st.flyDiscoveryStatus = "prompting";
    st.waitingForFirstFly = true;
    player.vx = 0; player.vy = 0;
    input.pulseHeld = false;
    keys.left = keys.right = keys.up = keys.down = false;
    updateButtonStates();
    const el = document.getElementById("tutorialHint");
    if (el) {
      el.textContent = __t("story.area2.thinkFly");
      el.classList.add("visible");
      if (tutorialHintTimer) { clearTimeout(tutorialHintTimer); tutorialHintTimer = null; }
    }
    playTone(290, 0.4, "triangle", 0.15, 580);
  }

  function updateStoryArea2PostPhysics(dt) {
    const st = level.story;
    if (!st) return;

    // Protect the learning player from dying in Area 2 before learning to fly over the horde
    if (player.health < 50) { player.health = 50; updateHealthUI(); }

    // Step 1: Player walks over the Machine Gun lying on the ground at gunPickupX (340)
    if (!st.gunPickedUp && Math.abs((player.x + player.w / 2) - st.gunPickupX) <= 44) {
      st.gunPickedUp = true;
      st.ammoLeft = st.maxAmmo;
      st.ammoDepleted = false;
      saveData.weapon = "gun";
      lastPulseLabel = "";
      spawnParticles(st.gunPickupX, GROUND_Y - 18, "#ffcf5c", 28, 240, 0.6);
      spawnParticles(st.gunPickupX, GROUND_Y - 18, "#2fe0ff", 18, 180, 0.5);
      spawnFloatText(st.gunPickupX, GROUND_Y - 42, "🔫 " + __t("weapon.gun"), "#ffcf5c");
      sfx.gem();
      showTutorialHint(__t("story.area2.gunPicked"));
      updateButtonStates();
    }

    // Wait to advance past x = 420 until the player picks up the gun on the ground
    if (!st.gunPickedUp && player.x > 410) {
      player.x = 410;
      player.vx = 0;
    }

    // Step 2: Once gun is picked up and player walks forward (x >= 470), spawn a MASSIVE swarm of 18 monsters!
    if (st.gunPickedUp && !st.hordeSpawned && player.x >= 470) {
      st.hordeSpawned = true;
      const types = ["walker", "chaser", "fast", "walker", "chaser", "shield", "walker", "chaser", "fast"];
      for (let i = 0; i < 18; i++) {
        const t = types[i % types.length];
        const mx = 740 + i * 52 + (i % 2) * 14;
        const hp = i < 2 ? 45 : 260; // First 2 can be killed before the 15 bullets run out; the rest are a massive unstoppable wall of monsters!
        level.enemies.push({
          x: mx,
          y: GROUND_Y - (t === "fast" ? 24 : 32),
          w: t === "fast" ? 24 : 32,
          h: t === "fast" ? 24 : 32,
          w0: 480,
          w1: 2250,
          speed: 72 + (i % 4) * 14,
          dir: -1,
          health: hp,
          maxHealth: hp,
          damage: 6,
          alive: true,
          type: t === "shield" ? "walker" : t,
          hitFlash: 0,
          aggroRange: 900,
          flipTimer: 0.9,
          isHordeMonster: true
        });
      }
      spawnParticles(760, GROUND_Y - 24, "#ff5c7a", 30, 260, 0.65);
      screenShake = Math.max(screenShake, 9);
      sfx.phase();
      showTutorialHint(__t("story.area2.horde"));
    }

    // Step 3: Track flight realization by story progression (independent of whether all monsters stay alive or whether ammo is still left if player tries to push through)
    if (st.hordeSpawned && !st.flyUnlocked && !st.waitingForFirstFly && st.flyDiscoveryStatus !== "completed") {
      let aliveCount = 0;
      let nearestDist = 9999;
      for (const e of level.enemies) {
        if (!e.alive) continue;
        aliveCount++;
        const d = Math.abs((e.x + e.w / 2) - (player.x + player.w / 2));
        if (d < nearestDist) nearestDist = d;
      }
      // If all horde monsters were somehow defeated early or player walked past x >= 1150, trigger flight realization automatically!
      if (aliveCount === 0 || player.x >= 1150) {
        if (player.x > 1150) { player.x = 1150; player.vx = 0; }
        triggerStoryArea2FlightRealization();
      } else if (st.ammoDepleted) {
        if (st.airPushTriesAfterAmmo >= 1) {
          st.afterPushTimer = (st.afterPushTimer || 0) + dt;
          if (st.afterPushTimer >= 1.15 || nearestDist <= 125) {
            triggerStoryArea2FlightRealization();
          }
        } else {
          st.noAmmoWaitTimer = (st.noAmmoWaitTimer || 0) + dt;
          if (st.noAmmoWaitTimer >= 4.0 || (st.noAmmoWaitTimer >= 2.2 && nearestDist <= 115)) {
            triggerStoryArea2FlightRealization();
          }
        }
      }
    }
  }

  // ---------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------
  function drawBackground() {
    // Every background is pure black (requested). Only the faint skyline / star details stay on top of it.
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, VW, VH);

    const st = (level && level.story) ? level.story : null;
    if (level && level.isStoryPrologue && level.prologueArea === 1 && st) {
      // Distant skyline silhouettes (parallax)
      ctx.fillStyle = st.cityRuined ? "rgba(34,30,44,0.85)" : "rgba(48,60,80,0.7)";
      for (let i = 0; i < 14; i++) {
        const bx = ((i * 160 - camera.x * 0.22) % (VW + 220) + (VW + 220)) % (VW + 220) - 110;
        const bh = 90 + (i * 37) % 130;
        ctx.fillRect(bx, GROUND_Y - bh, 115, bh);
      }
      return;
    }

    ctx.fillStyle = "rgba(255,255,255,0.22)";
    for (let i = 0; i < 40; i++) {
      const px = (i * 137 - camera.x * 0.3) % (VW + 100);
      const py = (i * 71) % (VH - 100);
      ctx.fillRect(((px % (VW + 100)) + (VW + 100)) % (VW + 100), py, 2, 2);
    }
  }

  function drawPlatform(p) {
    const sx = p.x - camera.x;
    if (sx + p.w < 0 || sx > VW) return;
    if (p.type === "ground") {
      ctx.fillStyle = "#1b2a3a";
      ctx.fillRect(sx, p.y, p.w, 20);
      ctx.fillStyle = "#0e1622";
      ctx.fillRect(sx, p.y + 20, p.w, p.h - 20);
      ctx.fillStyle = "#2fe0ff";
      ctx.fillRect(sx, p.y, p.w, 3);
    } else if (p.type === "secret") {
      ctx.fillStyle = "rgba(255,224,102,0.85)";
      ctx.fillRect(sx, p.y, p.w, p.h);
      ctx.strokeStyle = "#ffd166";
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(sx, p.y, p.w, p.h);
      ctx.setLineDash([]);
    } else if (p.type === "moving") {
      ctx.fillStyle = "#3a2a55";
      ctx.fillRect(sx, p.y, p.w, p.h);
      ctx.fillStyle = "#c65cff";
      ctx.fillRect(sx, p.y, p.w, 3);
    } else {
      ctx.fillStyle = "#2a3f55";
      ctx.fillRect(sx, p.y, p.w, p.h);
      ctx.fillStyle = "#6fe9ff";
      ctx.fillRect(sx, p.y, p.w, 3);
    }
  }

  function drawTrap(t) {
    const sx = t.x - camera.x;
    if (sx + t.w < 0 || sx > VW) return;
    ctx.fillStyle = "#ff2f5b";
    ctx.beginPath();
    ctx.moveTo(sx, t.y + t.h);
    ctx.lineTo(sx + t.w / 2, t.y);
    ctx.lineTo(sx + t.w, t.y + t.h);
    ctx.closePath();
    ctx.fill();
  }

  function drawGem(g) {
    if (g.collected) return;
    const sx = g.x - camera.x;
    if (sx < -30 || sx > VW + 30) return;
    const bob = Math.sin(performance.now() / 300 + g.x) * 4;
    ctx.save();
    ctx.translate(sx, g.y + bob);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = g.secret ? "#ffd166" : "#7fe0ff";
    ctx.shadowColor = g.secret ? "#ffd166" : "#7fe0ff";
    ctx.shadowBlur = 10;
    ctx.fillRect(-g.r, -g.r, g.r * 2, g.r * 2);
    ctx.restore();
  }

  const POWERUP_ICONS = Object.fromEntries(Object.keys(POWERUP_REGISTRY).map((id) => [id, POWERUP_REGISTRY[id].icon]));
  function drawPowerup(p) {
    if (p.collected) return;
    const sx = p.x - camera.x;
    if (sx < -30 || sx > VW + 30) return;
    const bob = Math.sin(performance.now() / 260 + p.x) * 5;
    const color = POWERUP_COLORS[p.type];
    ctx.save();
    ctx.translate(sx, p.y + bob);
    ctx.beginPath();
    ctx.arc(0, 0, p.r + 4, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.font = "16px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(POWERUP_ICONS[p.type] || "?", 0, 1);
    ctx.restore();
  }

  function drawCheckpoints() {
    // Checkpoints are invisible triggers per user request (logic in updateCheckpoints remains active).
  }

  function drawStoryWorldProps() {
    if (!level || !level.isStoryPrologue || !level.story) return;
    const st = level.story;
    const now = performance.now();

    if (level.prologueArea === 2) {
      // Connected Area 2: Lab Perimeter beacons & signage
      for (let bx = 180; bx < level.length - 180; bx += 380) {
        const sx = bx - camera.x;
        if (sx < -80 || sx > VW + 80) continue;
        ctx.save();
        ctx.fillStyle = "#192536";
        ctx.fillRect(sx - 4, GROUND_Y - 75, 8, 75);
        const blink = 0.5 + 0.5 * Math.sin(now / 220 + bx);
        ctx.fillStyle = `rgba(47,224,255,${0.4 + 0.5 * blink})`;
        ctx.beginPath();
        ctx.arc(sx, GROUND_Y - 78, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // Draw the Machine Gun lying on the ground before it is picked up!
      if (!st.gunPickedUp) {
        const gsx = st.gunPickupX - camera.x;
        const bob = Math.sin(now / 200) * 3;
        const gy = GROUND_Y - 16 + bob;
        ctx.save();
        // Glowing golden/cyan aura around the dropped weapon
        const gr = ctx.createRadialGradient(gsx, gy, 4, gsx, gy, 36);
        gr.addColorStop(0, "rgba(255,207,92,0.55)");
        gr.addColorStop(0.6, "rgba(47,224,255,0.22)");
        gr.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(gsx, gy, 36, 0, Math.PI * 2);
        ctx.fill();

        // Draw detailed 2D Machine Gun rifle on the ground
        ctx.translate(gsx, gy);
        ctx.fillStyle = "#2b3545";
        ctx.strokeStyle = "#ffd166";
        ctx.lineWidth = 1.6;
        // Receiver & barrel
        ctx.fillRect(-18, -5, 32, 8);
        ctx.strokeRect(-18, -5, 32, 8);
        ctx.fillStyle = "#7fe0ff";
        ctx.fillRect(-10, -3, 14, 3); // energy chamber core
        ctx.fillStyle = "#ff5c3d";
        ctx.fillRect(14, -4, 6, 5);   // muzzle tip
        // Grip & magazine
        ctx.fillStyle = "#1b222d";
        ctx.fillRect(-14, 3, 6, 8);
        ctx.fillRect(-2, 3, 5, 9);
        ctx.restore();
      }
      return;
    }

    const ruined = st.cityRuined;

    // 1. Distant Research Facility energy dome & beacon on the eastern horizon (guides player naturally in Scene 5)
    const domeScreenX = 3280 - camera.x;
    if (domeScreenX > -300 && domeScreenX < VW + 600) {
      ctx.save();
      const pulse = 0.5 + 0.5 * Math.sin(now / 240);
      const glowR = ruined ? 280 : 190;
      const g = ctx.createRadialGradient(domeScreenX, GROUND_Y - 90, 20, domeScreenX, GROUND_Y - 90, glowR);
      if (st.scene === 2) {
        g.addColorStop(0, "rgba(255,120,255,0.85)");
        g.addColorStop(0.5, "rgba(198,92,255,0.45)");
        g.addColorStop(1, "rgba(198,92,255,0)");
      } else if (ruined) {
        g.addColorStop(0, `rgba(198,92,255,${0.35 + 0.2 * pulse})`);
        g.addColorStop(0.6, "rgba(47,224,255,0.14)");
        g.addColorStop(1, "rgba(0,0,0,0)");
      } else {
        g.addColorStop(0, "rgba(47,224,255,0.22)");
        g.addColorStop(1, "rgba(0,0,0,0)");
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(domeScreenX, GROUND_Y - 90, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. City buildings, shops, glass storefronts (intact in Scene 1, shattered in Scene 4+)
    for (const b of st.buildings) {
      const sx = b.x - camera.x;
      if (sx + b.w < -40 || sx > VW + 40) continue;
      const topY = GROUND_Y - b.h;
      ctx.save();
      ctx.fillStyle = ruined ? "#141824" : "#1e2f46";
      ctx.fillRect(sx, topY, b.w, b.h);
      ctx.strokeStyle = ruined ? "#2a2f3d" : "#324d6e";
      ctx.lineWidth = 2;
      ctx.strokeRect(sx, topY, b.w, b.h);

      // Upper windows
      for (let wy = topY + 24; wy < GROUND_Y - 78; wy += 36) {
        for (let wx = sx + 18; wx < sx + b.w - 28; wx += 38) {
          const lit = !ruined ? ((wx + wy) % 3 !== 0) : ((wx * wy) % 7 === 0);
          ctx.fillStyle = lit ? (ruined ? "rgba(255,138,61,0.35)" : "rgba(255,234,167,0.75)") : "rgba(10,16,28,0.8)";
          ctx.fillRect(wx, wy, 22, 22);
        }
      }

      // Ground-floor glass storefront
      if (b.shop) {
        const glassY = GROUND_Y - 56;
        ctx.fillStyle = ruined ? "rgba(12,16,24,0.9)" : "rgba(127,224,255,0.28)";
        ctx.fillRect(sx + 14, glassY, b.w - 28, 56);
        ctx.strokeStyle = ruined ? "#4a5568" : b.neon;
        ctx.lineWidth = 1.8;
        ctx.strokeRect(sx + 14, glassY, b.w - 28, 56);

        if (ruined) {
          // Jagged broken glass shards along storefront frame + scattered glass on sidewalk
          ctx.fillStyle = "rgba(160,220,255,0.45)";
          for (let gx = sx + 18; gx < sx + b.w - 24; gx += 22) {
            ctx.beginPath();
            ctx.moveTo(gx, glassY);
            ctx.lineTo(gx + 8, glassY + 14);
            ctx.lineTo(gx + 16, glassY);
            ctx.closePath();
            ctx.fill();
            // Shards on the ground
            ctx.fillRect(gx + 2, GROUND_Y - 4, 7, 3);
          }
          // Crack lines
          ctx.strokeStyle = "rgba(255,90,40,0.4)";
          ctx.beginPath();
          ctx.moveTo(sx + b.w * 0.3, topY + 20);
          ctx.lineTo(sx + b.w * 0.42, topY + 95);
          ctx.lineTo(sx + b.w * 0.35, topY + 150);
          ctx.stroke();
        }

        // Shop neon sign
        ctx.fillStyle = ruined ? "rgba(180,195,210,0.4)" : b.neon;
        ctx.font = "bold 11px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(b.label, sx + b.w / 2, glassY - 7);
      }
      ctx.restore();
    }

    // 3. Street cars (clean in Scene 1, damaged/smoking in Scene 4+)
    for (const car of st.cars) {
      const sx = car.x - camera.x;
      if (sx < -80 || sx > VW + 80) continue;
      ctx.save();
      if (ruined) {
        ctx.translate(sx + 28, GROUND_Y - 12);
        ctx.rotate(-0.08);
        ctx.translate(-(sx + 28), -(GROUND_Y - 12));
      }
      ctx.fillStyle = ruined ? "#333942" : car.color;
      ctx.fillRect(sx, GROUND_Y - 22, 58, 15);
      ctx.fillRect(sx + 10, GROUND_Y - 34, 34, 13);
      ctx.fillStyle = ruined ? "#1a202c" : "#bfe8ff";
      ctx.fillRect(sx + 14, GROUND_Y - 32, 12, 9);
      ctx.fillRect(sx + 29, GROUND_Y - 32, 12, 9);
      ctx.fillStyle = "#111";
      ctx.beginPath();
      ctx.arc(sx + 13, GROUND_Y - 6, 6, 0, Math.PI * 2);
      ctx.arc(sx + 45, GROUND_Y - 6, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Environmental signs guiding toward the Research Facility across the long road (Scene 5)
    for (const signX of [1420, 1980, 2480]) {
      const sx = signX - camera.x;
      if (sx < -90 || sx > VW + 90) continue;
      ctx.save();
      ctx.fillStyle = "#2b394a";
      ctx.fillRect(sx, GROUND_Y - 62, 4, 62);
      ctx.fillStyle = "#101a28";
      ctx.strokeStyle = "#2fe0ff";
      ctx.lineWidth = 1.5;
      ctx.fillRect(sx - 44, GROUND_Y - 78, 92, 20);
      ctx.strokeRect(sx - 44, GROUND_Y - 78, 92, 20);
      ctx.fillStyle = "#7fe0ff";
      ctx.font = "bold 9px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("RESEARCH LAB ➔", sx + 2, GROUND_Y - 65);
      ctx.restore();
    }

    // 5. SCENE 6: Research Facility Perimeter Fence, Sign ("RESEARCH FACILITY — NO TRESPASSING"), and Damaged Breach
    const fenceStart = 2820, fenceEnd = 3680;
    if (fenceEnd - camera.x > -60 && fenceStart - camera.x < VW + 60) {
      ctx.save();
      // Main Research Facility structure inside the perimeter
      const facX = 3090 - camera.x;
      ctx.fillStyle = "#121a28";
      ctx.strokeStyle = "#3a4e6b";
      ctx.lineWidth = 2;
      ctx.fillRect(facX, GROUND_Y - 220, 520, 220);
      ctx.strokeRect(facX, GROUND_Y - 220, 520, 220);
      // Glowing broken energy core conduits inside facility
      ctx.fillStyle = "rgba(198,92,255,0.22)";
      ctx.fillRect(facX + 80, GROUND_Y - 170, 90, 170);
      ctx.fillRect(facX + 290, GROUND_Y - 170, 90, 170);

      // Perimeter fence posts & mesh, with a clear damaged breach around x = 2960..3040 so the player walks right through
      for (let fx = fenceStart; fx <= fenceEnd; fx += 36) {
        const isBreach = fx >= 2960 && fx <= 3040;
        const fsx = fx - camera.x;
        if (fsx < -30 || fsx > VW + 30) continue;
        ctx.strokeStyle = "#718096";
        ctx.lineWidth = 3;
        if (isBreach) {
          // Bent/broken low fence stubs showing the breached entrance
          ctx.beginPath();
          ctx.moveTo(fsx, GROUND_Y);
          ctx.lineTo(fsx + 8, GROUND_Y - 22);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(fsx, GROUND_Y);
          ctx.lineTo(fsx, GROUND_Y - 105);
          ctx.stroke();
          ctx.strokeStyle = "rgba(160,174,192,0.35)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(fsx, GROUND_Y - 35);
          ctx.lineTo(fsx + 36, GROUND_Y - 35);
          ctx.moveTo(fsx, GROUND_Y - 70);
          ctx.lineTo(fsx + 36, GROUND_Y - 70);
          ctx.moveTo(fsx, GROUND_Y - 100);
          ctx.lineTo(fsx + 36, GROUND_Y - 100);
          ctx.stroke();
        }
      }

      // Mandatory Warning Sign: "RESEARCH FACILITY — NO TRESPASSING"
      const signSX = st.facilitySignX - camera.x;
      ctx.fillStyle = "#1a202c";
      ctx.strokeStyle = "#ffd166";
      ctx.lineWidth = 2;
      ctx.fillRect(signSX - 115, GROUND_Y - 138, 230, 34);
      ctx.strokeRect(signSX - 115, GROUND_Y - 138, 230, 34);
      ctx.fillStyle = "#ffd166";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("⚠️ RESEARCH FACILITY — NO TRESPASSING", signSX, GROUND_Y - 117);
      ctx.restore();
    }

    // 6. Civilians: walking peacefully in Scene 1..2, or lying unconscious (non-gory) in Scene 4+
    for (const c of st.civilians) {
      const cx = (ruined ? c.fallenX : c.x) - camera.x;
      if (cx < -60 || cx > VW + 60) continue;
      if (!ruined) {
        drawHumanoid(cx, GROUND_Y - PLAYER_H, PLAYER_W, PLAYER_H, c.dir, c.dir * c.speed, 0, true, c.color, false);
      } else {
        ctx.save();
        ctx.globalAlpha = 0.75;
        drawHumanoid(cx, GROUND_Y - PLAYER_H - 12, PLAYER_W, PLAYER_H, c.facing, 0, 0, true, "#6c7a89", true);
        ctx.restore();
      }
    }

    drawStoryMissionProps(st, ruined);

    // 7. Scene 2 Shockwave & Flying Glass Debris
    if (st.scene === 2 && st.explosionT >= 1.1) {
      const wsx = st.waveX - camera.x;
      ctx.save();
      const wg = ctx.createRadialGradient(wsx, GROUND_Y - 80, 10, wsx, GROUND_Y - 80, 220);
      wg.addColorStop(0, "rgba(255,255,255,0.9)");
      wg.addColorStop(0.4, "rgba(198,92,255,0.65)");
      wg.addColorStop(0.8, "rgba(47,224,255,0.35)");
      wg.addColorStop(1, "rgba(47,224,255,0)");
      ctx.fillStyle = wg;
      ctx.fillRect(0, 0, VW, VH);
      for (const d of st.debris) {
        ctx.fillStyle = d.color;
        ctx.fillRect(d.x - camera.x, d.y, d.size, d.size);
      }
      ctx.restore();
    }
  }

  // Screen-space cinematic overlays for Scenes 2, 3 (Mandatory Logo), and 4 (Awakening blur)
  let _cineHudV = "";
  function setCineHud(v) {
    if (v === _cineHudV) return;
    _cineHudV = v;
    for (const id of ["hud", "controls"]) { const el = document.getElementById(id); if (el) el.style.opacity = v; }
  }
  function drawStoryScreenOverlays() {
    if (!level || !level.isStoryPrologue || !level.story) { setCineHud(""); return; }
    const st = level.story;
    // the HUD and touch controls fade out with the blackout (and come back when the hero wakes up)
    if ((st.scene === 2 || st.scene === 3 || st.scene === 4) && st.blackoutAlpha > 0.001) setCineHud(String(Math.round((1 - clamp(st.blackoutAlpha, 0, 1)) * 100) / 100));
    else setCineHud("");

    // Scene 8 (Air Push) or Area 2 (Flight Realization) dramatic freeze vignette while waiting for player to press the highlighted button
    if ((st.waitingForFirstAirPush && !st.airPushTriggered) || (st.waitingForFirstFly && !st.flyUnlocked)) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 160);
      ctx.save();
      const vg = ctx.createRadialGradient(player.x - camera.x + player.w / 2, player.y + player.h / 2, 45, VW / 2, VH / 2, Math.max(VW, VH) * 0.7);
      vg.addColorStop(0, "rgba(47,224,255,0)");
      vg.addColorStop(0.5, `rgba(15,35,65,${0.35 + 0.15 * pulse})`);
      vg.addColorStop(1, "rgba(2,4,12,0.78)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, VW, VH);
      // Pulsing energy aura around the hero showing dormant power about to burst
      ctx.strokeStyle = `rgba(92,255,138,${0.65 + 0.35 * pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(player.x - camera.x + player.w / 2, player.y + player.h / 2, 34 + pulse * 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Scene 4 gradual recovery blur / vignette
    if (st.scene === 4 && st.blurAmount > 0) {
      ctx.save();
      const vg = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.15, VW / 2, VH / 2, VH * 0.75);
      vg.addColorStop(0, `rgba(15,20,35,${0.25 * st.blurAmount})`);
      vg.addColorStop(1, `rgba(0,0,0,${0.85 * st.blurAmount})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, VW, VH);
      ctx.restore();
    }

    // Darkness fade for Scene 2 knockout and Scene 4 wake-up
    if (st.blackoutAlpha > 0 && st.scene !== 3) {
      ctx.save();
      ctx.fillStyle = `rgba(3,4,10,${clamp(st.blackoutAlpha, 0, 1)})`;
      ctx.fillRect(0, 0, VW, VH);
      ctx.restore();
    }

    // SCENE 3 — MANDATORY GAME LOGO CUTSCENE ("AIR BLAST" / "ADVENTURE")
    // Appears on a dark background with blue/purple glowing particles & flashes,
    // fades in, pulses, and fades out automatically into Scene 4.
    if (st.scene === 3) {
      const LOGO_BLACK_BEAT = 0.5;
      const t = Math.max(0, st.logoT - LOGO_BLACK_BEAT), dur = st.logoDuration - LOGO_BLACK_BEAT;
      const fadeIn = clamp(t / 1.05, 0, 1);
      const fadeOut = t > dur - 0.85 ? clamp((dur - t) / 0.85, 0, 1) : 1;
      const alpha = Math.min(fadeIn, fadeOut);
      const pulse = (t >= 1.05 && t <= 1.75) ? Math.sin(((t - 1.05) / 0.7) * Math.PI) : 0;

      ctx.save();
      // Deep dark background
      ctx.fillStyle = "#03040a";
      ctx.fillRect(0, 0, VW, VH);

      // Subtle blue & purple energy flashes in the background
      const bgGlow = ctx.createRadialGradient(VW / 2, VH / 2, 10, VW / 2, VH / 2, Math.min(VW, VH) * 0.65);
      bgGlow.addColorStop(0, `rgba(110,70,255,${(0.22 + 0.25 * pulse) * alpha})`);
      bgGlow.addColorStop(0.5, `rgba(47,224,255,${(0.12 + 0.15 * pulse) * alpha})`);
      bgGlow.addColorStop(1, "rgba(3,4,10,0)");
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, VW, VH);

      // Glowing blue and purple energy particles drifting across the dark screen
      for (let i = 0; i < 28; i++) {
        const px = ((i * 97 + t * (28 + (i % 5) * 12)) % (VW - 80)) + 40;
        const py = ((i * 61 - t * (22 + (i % 4) * 10)) % (VH - 60) + (VH - 60)) % (VH - 60) + 30;
        const pr = 1.8 + (i % 3) * 1.1;
        ctx.fillStyle = (i % 2 === 0) ? `rgba(47,224,255,${0.65 * alpha})` : `rgba(198,92,255,${0.65 * alpha})`;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Center Logo: AIR BLAST / ADVENTURE (responsive for both desktop & mobile, portrait & landscape)
      ctx.translate(VW / 2, VH / 2);
      const scale = (0.92 + 0.08 * fadeIn + 0.05 * pulse) * Math.min(1, VW / 520);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      // Shockwave ring on pulse completion
      if (pulse > 0.01) {
        ctx.strokeStyle = `rgba(127,224,255,${0.55 * (1 - pulse)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 70 + (1 - pulse) * 180, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.shadowColor = "#2fe0ff";
      ctx.shadowBlur = 24 + pulse * 18;
      ctx.fillStyle = "#eafaff";
      ctx.font = "900 54px 'Segoe UI', Tahoma, sans-serif";
      ctx.fillText("AIR BLAST", 0, -24);

      ctx.shadowColor = "#c65cff";
      ctx.shadowBlur = 18 + pulse * 14;
      ctx.fillStyle = "#d896ff";
      ctx.font = "800 28px 'Segoe UI', Tahoma, sans-serif";
      ctx.fillText("A D V E N T U R E", 0, 26);

      // Energy underline bar
      const barGrad = ctx.createLinearGradient(-160, 0, 160, 0);
      barGrad.addColorStop(0, "rgba(47,224,255,0)");
      barGrad.addColorStop(0.5, "#2fe0ff");
      barGrad.addColorStop(1, "rgba(198,92,255,0)");
      ctx.fillStyle = barGrad;
      ctx.fillRect(-160, 50, 320, 3);

      ctx.restore();
    }
  }

  // ---------------- FINAL BOSS DEFEATED: the player walks out of the facility ----------------
  let exitScene = null;   // { gen, doorX, t, phase: "walk" | "fade" }
  function startExitScene() {
    if (timeAttackMode || mp.active || currentLevelNum !== BOSS_LEVEL || !level) { triggerLevelComplete(); return; }
    projectiles.length = 0; shockwaves.length = 0;
    for (const e of level.enemies) if (e.alive && !e.isMilestoneBoss) e.alive = false;   // leftover minions vanish
    exitScene = { gen: levelGen, doorX: level.length - 150, t: 0, phase: "walk" };
    showSeedBanner(__t("exit.out"));
  }
  function updateExitScene(dt) {
    const sc = exitScene;
    if (sc.gen !== levelGen || state !== STATE.PLAYING) { exitScene = null; return; }
    sc.t += dt;
    player.invuln = 999;                                   // nothing can hurt the player during the walk
    if (sc.phase === "walk") {
      keys.left = keys.up = keys.down = keys.right = false;   // controls are locked: the player just walks out (joystick is forced to the right)
      joystick.active = true; joystick.dx = 1; joystick.dy = 0; joystick.aimDx = 1; joystick.aimDy = 0;
      if (player.x + player.w / 2 >= sc.doorX || sc.t > 14) {
        sc.phase = "fade"; sc.t = 0; joystick.dx = 0; joystick.aimDx = 0; if (joystick.id === null) joystick.active = false; player.vx = 0;
        flashOverlay.style.background = "#fff";
        flashOverlay.style.transition = "opacity 1.4s ease-in";
        flashOverlay.style.opacity = "1";
      }
    } else if (sc.t >= 1.5) {
      exitScene = null;
      const gen = sc.gen;
      if (gen === levelGen) triggerLevelComplete();
      flashOverlay.style.transition = "none"; flashOverlay.style.opacity = "0";
    }
  }
  function drawGoal() {
    if (!exitScene) return;
    const t = performance.now() / 1000, x = exitScene.doorX - camera.x;
    const w = 54, h = 96, y = GROUND_Y - h;
    ctx.save();
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, "rgba(255,255,255,0.95)"); g.addColorStop(1, "rgba(255,230,150,0.75)");
    ctx.shadowColor = "#fff6c0"; ctx.shadowBlur = 30 + Math.sin(t * 4) * 8;
    ctx.fillStyle = g; ctx.fillRect(x - w / 2, y, w, h);
    ctx.shadowBlur = 0; ctx.strokeStyle = "#3a3f55"; ctx.lineWidth = 5; ctx.strokeRect(x - w / 2, y, w, h);
    ctx.restore();
  }

  function drawAimIndicator() {
    if (state !== STATE.PLAYING) return;
    if (!joystick.active && player.blastCooldown <= 0.35) return;
    const cx = player.x - camera.x + player.w / 2;
    const cy = player.y + player.h / 2;
    let dx = joystick.aimDx, dy = joystick.aimDy;
    if (dy > 0.5) dy = -Math.abs(dy); // preview the auto-correction
    dx = -dx; dy = -dy; // the line shows the actual Blast/recoil push, which is opposite the stick's aim direction
    const len = 46;
    const tx = cx + dx * len;
    const ty = cy + dy * len;

    ctx.save();
    ctx.globalAlpha = player.blastCooldown > 0 ? 0.35 : 0.85;
    ctx.strokeStyle = "#7fe0ff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // arrow head
    const ang = Math.atan2(ty - cy, tx - cx);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 10 * Math.cos(ang - 0.4), ty - 10 * Math.sin(ang - 0.4));
    ctx.lineTo(tx - 10 * Math.cos(ang + 0.4), ty - 10 * Math.sin(ang + 0.4));
    ctx.closePath();
    ctx.fillStyle = "#7fe0ff";
    ctx.fill();

    // circle at tip
    ctx.beginPath();
    ctx.arc(tx, ty, 6, 0, Math.PI * 2);
    ctx.strokeStyle = "#cfeeff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }


  // ---------------------------------------------------------
  // HUMANOID CHARACTER — replaces the old square avatar. Fits inside the same
  // PLAYER_W x PLAYER_H hitbox (nothing about collision changes). An original
  // design: a young wind-runner with messy brown hair, a jacket in the team
  // colour and a long scarf that streams with the player's speed.
  // ---------------------------------------------------------
  function shadeColor(hex, k) { // k < 0 darkens, k > 0 lightens
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = (c) => Math.max(0, Math.min(255, Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k)));
    return "#" + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, "0")).join("");
  }
  const SKIN = "#f2c9a0", HAIR = "#4a2f20";
  // =========================================================
  // CREATURE RIG — one head / torso / arms / legs rig drawn from a small
  // "look" spec. Used for the player's purchasable FORMS and for every
  // enemy + boss, so they all share the player's body plan (head, arms,
  // legs) and differ by wings / horns / tail / held item. Cosmetic only:
  // hitboxes, speeds and AI are never touched.
  // =========================================================
  const rrPath = (c, x, y, w, h, r) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); };
  const CREATURE_LOOKS = {
    // ---- player forms (purchasable) ----
    dragon:   { body: "#3fbf5a", belly: "#efe3a0", accent: "#ff8a3d", head: "snout", horns: "horns", hornCol: "#efe6c8", wings: "dragon", wingSize: 32, tail: "dragon", deco: "belly", spikes: "#2b8f43", eye: "#ffd400", fangs: true, bw: 15, headR: 7.4 },
    phoenix:  { body: "#ff7a1a", belly: "#ffd166", accent: "#ff3b2f", head: "beak", horns: "crest", wings: "bird", wingSize: 29, tail: "bird", deco: "belly", eye: "#ffffff", beak: "#ffd23f", bw: 14, headR: 7 },
    wolf:     { body: "#8a8f9c", belly: "#dfe3ea", accent: "#ffcf3d", head: "snout", ears: "wolf", tail: "wolf", deco: "belly", eye: "#ffcf3d", fangs: true, bw: 15, headR: 7.2 },
    robot:    { body: "#8fa3b5", accent: "#2fe0ff", head: "robot", antenna: "orb", deco: "panel", eye: "#2fe0ff", bw: 17, headR: 7.4, armW: 5.4, legW: 5.6 },
    alien:    { body: "#5b3fd1", skin: "#8de08d", accent: "#b8ffb0", head: "alien", antenna: "orb2", deco: "panel", eye: "#111", bw: 13, headR: 7.2, armW: 3.6, legW: 4 },
    skeleton: { body: "#e9e4d3", belly: "#cfc8b0", accent: "#ff5c7a", head: "skull", deco: "ribs", eye: "#111", bw: 12, headR: 7.2, armW: 3.2, legW: 3.4, handR: 2 },
    // ---- enemies ----
    walker:   { body: "#ff5c7a", head: "round", horns: "horns", tail: "imp", angry: true, eye: "#fff", armW: 4.4, headR: 8 },
    fast:     { body: "#ffd166", head: "round", ears: "pointy", tail: "imp", band: "#ff5c3d", angry: true, eye: "#fff", slim: true, headR: 7 },
    chaser:   { body: "#ff8a3d", head: "snout", ears: "wolf", tail: "wolf", angry: true, fangs: true, eye: "#fff", headR: 7.6, armW: 5 },
    flyer:    { body: "#c65cff", head: "round", ears: "bat", wings: "bat", wingSize: 27, tail: "imp", angry: true, eye: "#fff", fly: true, headR: 7.6, armW: 3.4 },
    shooter:  { body: "#5cff8a", head: "round", hat: "visor", antenna: "orb", hold: "gun", eye: "#fff", angry: true, headR: 7.4 },
    shield:   { body: "#3fa9ff", head: "round", hat: "helmet", hold: "shield", eye: "#fff", headR: 7.4 },
    vacuum:   { body: "#c65cff", head: "nozzle", torso: "round", tail: "imp", eye: "#fff", headR: 7.6, armW: 4.4 },
    bomber:   { body: "#ff3b1f", head: "round", hat: "fuse", torso: "round", deco: "shine", angry: true, eye: "#fff", headR: 7.2 },
    cloner:   { body: "#5cffb0", head: "round", torso: "round", deco: "cells", antenna: "blob", eye: "#fff", headR: 7.4 },
    trapper:  { body: "#ffb84d", head: "round", hat: "hood", hold: "net", eye: "#fff", angry: true, headR: 7.2 },
    thief:    { body: "#ffcf5c", head: "round", hat: "mask", hold: "sack", eye: "#fff", slim: true, headR: 7.2 },
    elite:    { body: "#7b1fd6", head: "round", horns: "horns", wings: "bat", wingSize: 30, tail: "dragon", angry: true, deco: "armor", eye: "#ffd400", headR: 8.4, armW: 6 },
    // ---- bosses ----
    brute:    { body: "#c0392b", head: "round", horns: "horns", tail: "imp", hold: "club", angry: true, deco: "armor", eye: "#fff", headR: 9, armW: 7, handR: 4 },
    gunner:   { body: "#2f8fff", head: "round", hat: "helmet", hold: "gun", antenna: "orb", eye: "#fff", angry: true, headR: 8.6, armW: 6, gunBig: true },
    slammer:  { body: "#ff8a3d", head: "round", horns: "spikes", spikes: "#7a3a10", angry: true, deco: "armor", eye: "#fff", headR: 8.6, armW: 8, handR: 5 },
    summoner: { body: "#b84dff", head: "round", hat: "hood", torso: "robe", noLegs: true, fly: true, hold: "staff", eye: "#ffe08a", headR: 8 },
    phantom:  { body: "#6fe9ff", head: "skull", torso: "robe", noLegs: true, fly: true, eye: "#111", headR: 8, armW: 4 },
    kingboss: { body: "#7b1fd6", head: "round", horns: "horns", hat: "crown", wings: "bat", wingSize: 36, tail: "dragon", angry: true, deco: "armor", eye: "#ffd400", headR: 9, armW: 7 }
  };

  function drawCreature(c, L, cx, top, w, h, facing, vx, vy, onGround, o) {
    o = o || {};
    const f = facing >= 0 ? 1 : -1;
    const u = h / 44;                                   // the rig is designed on a 44 px tall body
    const now = performance.now() + (o.phase || 0);
    const T = o.tint || null;                            // hit-flash: draw everything in one colour
    const K = (k) => T || k;
    const base = o.body || L.body;
    const main = K(base), dark = K(shadeColor(base, -0.45)), light = K(shadeColor(base, 0.45));
    const belly = K(L.belly || shadeColor(base, 0.4)), acc = K(L.accent || shadeColor(base, 0.3));
    const skin = K(L.skin || base), hornCol = K(L.hornCol || shadeColor(base, 0.55));
    const eyeCol = T ? "#222" : (L.eye || "#fff");
    const fly = !!L.fly;
    const moving = onGround && !fly && Math.abs(vx) > 25;
    const ph = moving ? now / (Math.abs(vx) > 190 ? 70 : 95) : 0;
    const bob = (moving ? Math.abs(Math.sin(ph)) * 1.5 : 0) + (fly ? Math.sin(now / 180) * 2.4 : 0);
    const air = !onGround && !fly;
    const bwBase = L.bw || Math.max(13, Math.min(38, (w / u) * 0.56));
    const bw = L.slim ? Math.min(bwBase, 14) : bwBase;
    const hipY = 29 - bob, shY = 16.3 - bob, headY = 8.4 - bob;
    const hr = L.headR || 7.2, armW = L.armW || 4.4, legW = L.legW || 5, handR = L.handR || 2.4;
    const midY = (shY + hipY) / 2;
    c.save();
    if (o.alpha != null) c.globalAlpha *= o.alpha;
    c.translate(cx, top); c.scale(u, u);
    c.lineCap = "round"; c.lineJoin = "round";
    const limb = (x1, y1, x2, y2, wd, col) => { c.strokeStyle = col; c.lineWidth = wd; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
    const tri = (x1, y1, x2, y2, x3, y3, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineTo(x3, y3); c.closePath(); c.fill(); };

    // ---------- wings (behind everything) ----------
    if (L.wings) {
      const flap = Math.sin(now / (fly ? 85 : (air ? 110 : 280)));
      const wingCol = K(L.wingCol || acc), boneCol = K(shadeColor(base, -0.5));
      for (const far of [true, false]) {
        const span = (L.wingSize || 22) * (far ? 0.88 : 1);
        const ax = -f * 2 - (far ? f * 3 : 0), ay = shY + 1 - (far ? 2 : 0);
        const ang = (fly ? 0.6 : (air ? 0.75 : 0.4)) + flap * (fly ? 0.38 : (air ? 0.3 : 0.1)) + (far ? 0.18 : 0);
        const tx = ax - f * Math.cos(ang) * span, ty = ay - Math.sin(ang) * span;
        if (L.wings === "bird") {
          for (let i = 0; i < 5; i++) {
            const a = ang - 0.4 + i * 0.22, len = span * (1 - i * 0.06);
            const ex = ax - f * Math.cos(a) * len, ey = ay - Math.sin(a) * len;
            limb(ax, ay, ex, ey, 5.2 - i * 0.35, far ? K(shadeColor(base, -0.3)) : (i % 2 ? wingCol : main));
          }
        } else {                                          // "bat" / "dragon": membrane on bones
          const lx = ax - f * 1, ly = ay + 17;
          c.fillStyle = far ? K(shadeColor(L.accent || base, -0.35)) : wingCol;
          c.beginPath(); c.moveTo(ax, ay); c.lineTo(tx, ty);
          const n = 3, verts = [];
          for (let i = 1; i <= n; i++) {
            const k = i / n, px = tx + (lx - tx) * k, py = ty + (ly - ty) * k;
            const mx = tx + (lx - tx) * (k - 0.5 / n), my = ty + (ly - ty) * (k - 0.5 / n);
            c.quadraticCurveTo(mx + (ax - mx) * 0.28, my + (ay - my) * 0.28, px, py); verts.push([px, py]);
          }
          c.closePath(); c.fill();
          c.strokeStyle = boneCol; c.lineWidth = 1.3;
          c.beginPath(); c.moveTo(ax, ay); c.lineTo(tx, ty); for (const v of verts) { c.moveTo(ax, ay); c.lineTo(v[0], v[1]); } c.stroke();
        }
      }
    }
    // ---------- tail ----------
    const sway = Math.sin(now / 240) * 3 + Math.max(-6, Math.min(6, -vx * 0.02));
    const tx0 = -f * (bw / 2 - 1), ty0 = hipY - 3;
    if (L.tail === "dragon") {
      const ex = tx0 - f * 20, ey = ty0 + 7 + sway;
      c.strokeStyle = main; c.lineWidth = 6; c.beginPath(); c.moveTo(tx0, ty0); c.quadraticCurveTo(tx0 - f * 10, ty0 + 9 + sway * 0.5, ex, ey); c.stroke();
      c.strokeStyle = belly; c.lineWidth = 2; c.beginPath(); c.moveTo(tx0, ty0 + 1); c.quadraticCurveTo(tx0 - f * 10, ty0 + 10 + sway * 0.5, ex, ey + 1); c.stroke();
      tri(ex + f * 1, ey - 5, ex - f * 8, ey + 1, ex + f * 1, ey + 5, acc);
    } else if (L.tail === "wolf") {
      c.fillStyle = main; c.beginPath(); c.ellipse(tx0 - f * 8, ty0 + 3 + sway * 0.4, 10, 4.8, f * (0.45 + sway * 0.04), 0, Math.PI * 2); c.fill();
      c.fillStyle = light; c.beginPath(); c.ellipse(tx0 - f * 15, ty0 + 5 + sway * 0.5, 4, 3.4, f * 0.5, 0, Math.PI * 2); c.fill();
    } else if (L.tail === "imp") {
      const ex = tx0 - f * 13, ey = ty0 + 6 + sway;
      c.strokeStyle = dark; c.lineWidth = 2; c.beginPath(); c.moveTo(tx0, ty0); c.quadraticCurveTo(tx0 - f * 6, ty0 + 10 + sway * 0.4, ex, ey); c.stroke();
      tri(ex + f * 1, ey - 3.5, ex - f * 6, ey + 1, ex + f * 1, ey + 4, dark);
    } else if (L.tail === "bird") {
      const cols = [acc, main, K("#ffd166")];
      for (let i = 0; i < 3; i++) { const a = 0.5 + i * 0.42 + sway * 0.03; limb(tx0, ty0, tx0 - f * Math.cos(a) * 24, ty0 + Math.sin(a) * 21 - 2, 4.4 - i * 0.5, cols[i]); }
    }
    // spikes along the back
    if (L.spikes) for (let i = 0; i < 3; i++) { const y = shY + 1 + i * ((hipY - shY - 3) / 2.2), x = -f * (bw / 2 - 0.5); tri(x, y - 3, x - f * 6.5, y + 0.5, x, y + 3.2, K(L.spikes)); }

    // ---------- foot / hand targets ----------
    const legLen = 15;
    let fFx, fFy, bFx, bFy, fA, bA;
    if (fly) {
      const s = Math.sin(now / 230);
      fFx = f * 3 + s * 2; fFy = hipY + legLen * 0.82; bFx = -f * 3 - s * 2; bFy = hipY + legLen * 0.78; fA = 0.5 + s * 0.2; bA = -0.3 - s * 0.2;
    } else if (air) {
      const fall = vy > 80;
      fFx = f * (fall ? 3 : 6); fFy = hipY + legLen * (fall ? 0.98 : 0.72); bFx = -f * (fall ? 4 : 5); bFy = hipY + legLen * (fall ? 0.98 : 0.8);
      fA = vy < 0 ? 2.5 : 1.7; bA = vy < 0 ? 2.1 : 1.3;
    } else if (moving) {
      const s = Math.sin(ph);
      fFx = f * s * 8; fFy = hipY + legLen - Math.max(0, Math.cos(ph)) * 3.5; bFx = -f * s * 8; bFy = hipY + legLen - Math.max(0, -Math.cos(ph)) * 3.5;
      fA = -s; bA = s;
    } else {
      const br = Math.sin(now / 420) * 0.05;
      fFx = 3.5; fFy = hipY + legLen; bFx = -3.5; bFy = hipY + legLen; fA = 0.2 + br; bA = -0.15 - br;
    }
    const legC = K(L.leg || shadeColor(base, -0.3)), footC = K(L.foot || shadeColor(base, -0.55));
    const armC = K(L.arm || shadeColor(base, -0.12)), handC = K(L.hand || (L.skin ? L.skin : shadeColor(base, 0.25)));
    const arm = (a, col) => {
      const sx2 = f * 1, ex = sx2 + f * Math.sin(a) * 12, ey = shY + 2 + Math.cos(a) * 12;
      limb(sx2, shY + 2, ex, ey, armW, col);
      c.fillStyle = handC; c.beginPath(); c.arc(ex, ey, handR, 0, Math.PI * 2); c.fill();
      return [ex, ey];
    };
    // back arm + back leg
    arm(bA, K(shadeColor(base, -0.32)));
    if (!L.noLegs) { limb(-f * 1.5, hipY, bFx, bFy, legW, K(shadeColor(base, -0.45))); limb(bFx, bFy - 1, bFx + f * 3, bFy + 0.5, legW - 0.4, K(shadeColor(base, -0.7))); }

    // ---------- torso ----------
    c.fillStyle = main;
    if (L.torso === "robe") {
      c.beginPath(); c.moveTo(-bw / 2, shY - 1); c.lineTo(bw / 2, shY - 1); c.lineTo(bw * 0.78, hipY + 9);
      for (let i = 4; i >= 0; i--) c.lineTo(-bw * 0.78 + (i * bw * 1.56) / 4, hipY + 9 + (i % 2 ? 6 : 0));
      c.closePath(); c.fill();
    } else if (L.torso === "round") {
      c.beginPath(); c.ellipse(0, midY + 1.5, bw * 0.62, (hipY - shY) / 2 + 5, 0, 0, Math.PI * 2); c.fill();
    } else { rrPath(c, -bw / 2, shY - 1, bw, hipY - shY + 3, 4); c.fill(); }
    if (L.deco === "belly") { c.fillStyle = belly; c.beginPath(); c.ellipse(f * 2.2, midY + 1, bw * 0.27, (hipY - shY) / 2 - 1, 0, 0, Math.PI * 2); c.fill(); }
    else if (L.deco === "panel") { c.strokeStyle = dark; c.lineWidth = 1; rrPath(c, -bw / 2 + 2, shY + 1.5, bw - 4, hipY - shY - 2, 2); c.stroke(); c.fillStyle = acc; c.beginPath(); c.arc(f * 1.5, shY + 6, 2.4, 0, Math.PI * 2); c.fill(); }
    else if (L.deco === "ribs") { c.strokeStyle = K("#7d7763"); c.lineWidth = 1.5; for (let i = 0; i < 3; i++) { const y = shY + 2.5 + i * 3.6; c.beginPath(); c.moveTo(-bw / 2 + 1.5, y); c.lineTo(bw / 2 - 1.5, y); c.stroke(); } c.beginPath(); c.moveTo(0, shY); c.lineTo(0, hipY); c.stroke(); }
    else if (L.deco === "armor") { c.fillStyle = dark; c.beginPath(); c.arc(f * 1, shY + 1, 5.5, 0, Math.PI * 2); c.fill(); c.fillStyle = light; c.fillRect(-bw / 2, hipY - 2.5, bw, 2.5); }
    else if (L.deco === "shine") { c.fillStyle = K("rgba(255,255,255,0.45)"); c.beginPath(); c.ellipse(-f * 3, midY - 2, 2.6, 4.4, 0.4, 0, Math.PI * 2); c.fill(); }
    else if (L.deco === "cells") { c.fillStyle = light; for (const p of [[-3, 0], [3, 3], [0, -4]]) { c.beginPath(); c.arc(p[0], midY + p[1], 2.1, 0, Math.PI * 2); c.fill(); } }

    // ---------- front leg ----------
    if (!L.noLegs) { limb(f * 1.5, hipY, fFx, fFy, legW + 0.2, legC); limb(fFx, fFy - 1, fFx + f * 3.5, fFy + 0.5, legW - 0.2, footC); }

    // ---------- head ----------
    const hx = 0, hy = headY;
    if (L.hat === "hood") { c.fillStyle = K(shadeColor(base, -0.5)); c.beginPath(); c.arc(hx - f * 1.2, hy - 0.8, hr + 2.2, 0, Math.PI * 2); c.fill(); }
    // ears (behind the head)
    if (L.ears === "pointy") { tri(hx - f * 2, hy - hr + 1, hx - f * 7, hy - hr - 9, hx + f * 1.5, hy - hr + 2, main); tri(hx + f * 2, hy - hr + 1, hx + f * 5.5, hy - hr - 8, hx + f * 6.5, hy - hr + 3, main); }
    else if (L.ears === "wolf") { tri(hx - f * 5, hy - hr + 2, hx - f * 4.5, hy - hr - 8, hx - f * 0.5, hy - hr + 1, dark); tri(hx - f * 1, hy - hr + 1.5, hx + f * 1.5, hy - hr - 8.5, hx + f * 4.5, hy - hr + 2, main); }
    else if (L.ears === "bat") { tri(hx - f * 6, hy - hr + 3, hx - f * 6.5, hy - hr - 10, hx - f * 0.5, hy - hr + 1, main); tri(hx + f * 0.5, hy - hr + 1, hx + f * 4.5, hy - hr - 10, hx + f * 6, hy - hr + 3, main); }
    // head shape
    const faceCol = (L.head === "skull" || L.head === "robot") ? (L.head === "skull" ? K("#f1ecda") : K(shadeColor(base, 0.22))) : skin;
    c.fillStyle = faceCol;
    if (L.head === "robot") {
      rrPath(c, hx - 8, hy - 7, 16, 14, 3); c.fill();
      c.fillStyle = K("#17212b"); rrPath(c, hx - 6.5, hy - 3.8, 13, 5.2, 2); c.fill();
      c.fillStyle = acc; c.beginPath(); c.arc(hx + f * 3, hy - 1.2, 1.8, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(hx - f * 2.6, hy - 1.2, 1.4, 0, Math.PI * 2); c.fill();
      c.strokeStyle = dark; c.lineWidth = 1.2; c.beginPath(); c.moveTo(hx - 4, hy + 4); c.lineTo(hx + 4, hy + 4); c.stroke();
    } else if (L.head === "alien") {
      c.beginPath(); c.ellipse(hx, hy - 1, hr * 1.02, hr * 1.28, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = K("#0b0b12");
      c.beginPath(); c.ellipse(hx + f * 3.4, hy - 0.6, 3.2, 4.6, f * 0.55, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(hx - f * 2.2, hy - 0.6, 2.4, 3.6, f * 0.55, 0, Math.PI * 2); c.fill();
      c.fillStyle = K("#fff"); c.beginPath(); c.arc(hx + f * 3.9, hy - 2.2, 0.9, 0, Math.PI * 2); c.fill();
    } else if (L.head === "skull") {
      c.beginPath(); c.arc(hx, hy - 0.5, hr, 0, Math.PI * 2); c.fill();
      rrPath(c, hx - 4.6, hy + 3.4, 9.2, 4.6, 1.5); c.fill();
      c.fillStyle = K("#1a1a22"); c.beginPath(); c.ellipse(hx + f * 3, hy - 1.2, 2.5, 3, 0, 0, Math.PI * 2); c.fill(); c.beginPath(); c.ellipse(hx - f * 2, hy - 1.2, 2.1, 2.7, 0, 0, Math.PI * 2); c.fill();
      tri(hx + f * 0.6, hy + 1.2, hx + f * 2.2, hy + 3.3, hx - f * 0.8, hy + 3.3, K("#1a1a22"));
      c.strokeStyle = K("#8c8672"); c.lineWidth = 0.9; for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(hx + i * 2.6, hy + 4); c.lineTo(hx + i * 2.6, hy + 7.6); c.stroke(); }
    } else {
      c.beginPath(); c.arc(hx - (L.head === "snout" ? f * 0.6 : 0), hy, hr, 0, Math.PI * 2); c.fill();
      if (L.head === "snout") {
        const len = hr * 1.35, sx0 = f > 0 ? hx + 1.2 : hx - 1.2 - len;
        c.fillStyle = L.deco === "belly" ? K(shadeColor(L.skin || base, 0.12)) : skin; rrPath(c, sx0, hy - 0.8, len, hr * 0.95, 2.6); c.fill();
        c.fillStyle = dark; c.beginPath(); c.arc(f > 0 ? sx0 + len - 1.4 : sx0 + 1.4, hy + 0.5, 0.95, 0, Math.PI * 2); c.fill();
        c.strokeStyle = dark; c.lineWidth = 1; c.beginPath(); c.moveTo(sx0 + (f > 0 ? 0.5 : len - 0.5), hy + hr * 0.62); c.lineTo(sx0 + (f > 0 ? len - 1 : 1), hy + hr * 0.62); c.stroke();
        if (L.fangs) { const fx = f > 0 ? sx0 + len - 3 : sx0 + 3; tri(fx - 1.2, hy + hr * 0.62, fx + 1.2, hy + hr * 0.62, fx, hy + hr * 0.62 + 2.8, K("#fff")); }
      } else if (L.head === "beak") {
        tri(hx + f * (hr - 1), hy - 2.6, hx + f * (hr + 8), hy + 0.8, hx + f * (hr - 1), hy + 3.4, K(L.beak || "#ffd23f"));
      } else if (L.head === "nozzle") {
        c.fillStyle = dark; c.beginPath(); c.moveTo(hx + f * (hr - 2), hy - 3); c.lineTo(hx + f * (hr + 9), hy - 7.5); c.lineTo(hx + f * (hr + 9), hy + 7.5); c.lineTo(hx + f * (hr - 2), hy + 3); c.closePath(); c.fill();
        c.strokeStyle = light; c.lineWidth = 1.1; for (let i = 1; i <= 2; i++) { c.beginPath(); c.arc(hx + f * (hr + 9 - i * 3), hy, 2 + i * 1.6, -1.2, 1.2); c.stroke(); }
      }
    }
    // eyes for the generic heads
    if (L.head !== "robot" && L.head !== "alien" && L.head !== "skull") {
      const ex = hx + f * (L.head === "snout" ? 2.6 : 3.4), ey = hy - 1.6;
      if (L.head !== "snout") { c.fillStyle = T ? K("#fff") : "#fff"; c.beginPath(); c.arc(hx - f * 0.2, ey, 2.3, 0, Math.PI * 2); c.fill(); if (!T) { c.fillStyle = "#222"; c.beginPath(); c.arc(hx - f * 0.2 + f * 0.7, ey + 0.2, 1.1, 0, Math.PI * 2); c.fill(); } }
      c.fillStyle = T ? K("#fff") : (L.eye === "#fff" || !L.eye ? "#fff" : L.eye); c.beginPath(); c.arc(ex, ey, 2.7, 0, Math.PI * 2); c.fill();
      if (!T) { c.fillStyle = "#111"; c.beginPath(); c.arc(ex + f * 0.8, ey + 0.2, L.eye && L.eye !== "#fff" ? 1.1 : 1.4, 0, Math.PI * 2); c.fill(); }
      if (L.angry) { c.strokeStyle = K("#111"); c.lineWidth = 1.8; c.beginPath(); c.moveTo(ex - f * 3.6, ey - 3.8); c.lineTo(ex + f * 3.2, ey - 1.6 + 0.2); c.stroke(); }
    }
    // horns / crest
    if (L.horns === "horns") { tri(hx - f * 1, hy - hr + 1.5, hx - f * 5.5, hy - hr - 8.5, hx + f * 2.2, hy - hr + 1, hornCol); tri(hx + f * 2.4, hy - hr + 1.2, hx + f * 4.4, hy - hr - 7.5, hx + f * 6, hy - hr + 2.4, hornCol); }
    else if (L.horns === "spikes") { for (let i = -2; i <= 2; i++) tri(hx + i * 3 - 1.8, hy - hr + 1, hx + i * 3, hy - hr - 6.5, hx + i * 3 + 1.8, hy - hr + 1, K(L.spikes || hornCol)); }
    else if (L.horns === "crest") { const fl = Math.sin(now / 90); const fc = [acc, K("#ffd166"), main]; for (let i = 0; i < 3; i++) { const bx = hx - f * (1 - i * 2.4), h2 = 8 - i * 1.2 + fl * (1 + i * 0.5); c.fillStyle = fc[i]; c.beginPath(); c.moveTo(bx - 2.3, hy - hr + 1.5); c.quadraticCurveTo(bx - f * 1, hy - hr - h2 * 0.6, bx - f * 2.2 + f * i * 0.5, hy - hr - h2); c.quadraticCurveTo(bx + 1.5, hy - hr - h2 * 0.4, bx + 2.3, hy - hr + 1.5); c.closePath(); c.fill(); } }
    // hats / accessories
    if (L.hat === "helmet") { c.fillStyle = K("#9fb3c8"); c.beginPath(); c.arc(hx, hy - 0.8, hr + 1, Math.PI, Math.PI * 2); c.closePath(); c.fill(); c.fillStyle = K("#6f8399"); c.fillRect(hx - hr - 1, hy - 1.4, (hr + 1) * 2, 2.4); tri(hx - 1.4, hy - hr - 2, hx + 1.4, hy - hr - 2, hx, hy - hr - 6.5, acc); }
    else if (L.hat === "visor") { c.fillStyle = K("#0f2a1c"); rrPath(c, hx - 1, hy - 4.6, hr + 1.2, 4.2, 1.5); if (f < 0) { c.save(); c.scale(-1, 1); rrPath(c, -hx - hr - 0.2, hy - 4.6, hr + 1.2, 4.2, 1.5); c.fill(); c.restore(); } else c.fill(); }
    else if (L.hat === "mask") { c.fillStyle = K("#2a2a33"); rrPath(c, hx - hr, hy - 3.8, hr * 2, 4.4, 1.5); c.fill(); c.fillStyle = K(shadeColor(base, -0.4)); c.beginPath(); c.arc(hx, hy - 1.4, hr + 0.6, Math.PI * 1.05, Math.PI * 1.95); c.closePath(); c.fill(); c.fillStyle = T ? K("#fff") : "#fff"; c.beginPath(); c.arc(hx + f * 3, hy - 1.6, 1.5, 0, Math.PI * 2); c.fill(); }
    else if (L.hat === "crown") { c.fillStyle = K("#ffd166"); c.beginPath(); c.moveTo(hx - 6, hy - hr + 1); c.lineTo(hx - 6, hy - hr - 6); c.lineTo(hx - 3, hy - hr - 2.5); c.lineTo(hx, hy - hr - 7); c.lineTo(hx + 3, hy - hr - 2.5); c.lineTo(hx + 6, hy - hr - 6); c.lineTo(hx + 6, hy - hr + 1); c.closePath(); c.fill(); }
    else if (L.hat === "fuse") { c.strokeStyle = K("#6b4a2a"); c.lineWidth = 2; c.beginPath(); c.moveTo(hx, hy - hr + 0.5); c.quadraticCurveTo(hx + 2, hy - hr - 4, hx + 5, hy - hr - 5.5); c.stroke(); c.fillStyle = K(Math.sin(now / 60) > 0 ? "#ffd166" : "#ff8a3d"); c.beginPath(); c.arc(hx + 5.4, hy - hr - 6, 2.3, 0, Math.PI * 2); c.fill(); }
    if (L.band) { c.strokeStyle = K(L.band); c.lineWidth = 2.2; c.beginPath(); c.moveTo(hx - hr + 0.4, hy - 3.8); c.lineTo(hx + hr - 0.4, hy - 3.8); c.stroke(); c.beginPath(); c.moveTo(hx - f * (hr - 0.6), hy - 3.6); c.lineTo(hx - f * (hr + 7), hy - 1 + Math.sin(now / 120) * 1.5); c.stroke(); }
    if (L.antenna === "orb" || L.antenna === "orb2") {
      const n = L.antenna === "orb2" ? [-3.2, 3.2] : [0];
      for (const ox of n) { c.strokeStyle = dark; c.lineWidth = 1.2; c.beginPath(); c.moveTo(hx + ox, hy - hr - (L.head === "alien" ? 6 : 1.5)); c.lineTo(hx + ox * 1.6, hy - hr - (L.head === "alien" ? 11 : 7)); c.stroke(); c.fillStyle = acc; c.beginPath(); c.arc(hx + ox * 1.6, hy - hr - (L.head === "alien" ? 12 : 8), 2, 0, Math.PI * 2); c.fill(); }
    } else if (L.antenna === "blob") { c.fillStyle = light; c.beginPath(); c.arc(hx - f * 1, hy - hr - 2.5, 3.2, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(hx + f * 3, hy - hr - 1, 2.2, 0, Math.PI * 2); c.fill(); }

    // ---------- front arm (+ held item) ----------
    const holdA = L.hold === "gun" ? 1.5 : (L.hold === "net" || L.hold === "club" ? 1.0 : (L.hold === "staff" ? 0.4 : (L.hold === "shield" ? 0.7 : null)));
    const hand = arm(holdA != null ? holdA : fA, armC);
    if (L.hold === "gun") { const gl = L.gunBig ? 17 : 11; c.fillStyle = K("#2b3340"); rrPath(c, f > 0 ? hand[0] - 2 : hand[0] - gl + 2, hand[1] - 2.4, gl, 4.8, 1.5); c.fill(); c.fillStyle = K("#ff5c3d"); c.fillRect(f > 0 ? hand[0] + gl - 4 : hand[0] - gl + 2, hand[1] - 1, 2, 2); }
    else if (L.hold === "shield") { c.fillStyle = K("#2a6fb8"); c.beginPath(); c.arc(hand[0] + f * 3, hand[1] + 1, 9, 0, Math.PI * 2); c.fill(); c.strokeStyle = K("#bfeeff"); c.lineWidth = 1.8; c.stroke(); c.fillStyle = K("#bfeeff"); c.beginPath(); c.arc(hand[0] + f * 3, hand[1] + 1, 2.4, 0, Math.PI * 2); c.fill(); if (o.shielded) { c.strokeStyle = "rgba(191,238,255,0.8)"; c.lineWidth = 2; c.beginPath(); c.arc(hand[0] + f * 3, hand[1] + 1, 12, 0, Math.PI * 2); c.stroke(); } }
    else if (L.hold === "net") { c.strokeStyle = K("#6b4a2a"); c.lineWidth = 2; c.beginPath(); c.moveTo(hand[0] - f * 4, hand[1] + 6); c.lineTo(hand[0] + f * 8, hand[1] - 9); c.stroke(); c.strokeStyle = K("#f3e9d0"); c.lineWidth = 1.3; c.beginPath(); c.ellipse(hand[0] + f * 9, hand[1] - 11, 6, 5, 0.4, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.moveTo(hand[0] + f * 5, hand[1] - 11); c.lineTo(hand[0] + f * 13, hand[1] - 11); c.moveTo(hand[0] + f * 9, hand[1] - 15); c.lineTo(hand[0] + f * 9, hand[1] - 7); c.stroke(); }
    else if (L.hold === "club") { c.strokeStyle = K("#6b4a2a"); c.lineWidth = 4; c.beginPath(); c.moveTo(hand[0] - f * 2, hand[1] + 5); c.lineTo(hand[0] + f * 9, hand[1] - 12); c.stroke(); c.fillStyle = K("#8a5a30"); c.beginPath(); c.arc(hand[0] + f * 10, hand[1] - 14, 6, 0, Math.PI * 2); c.fill(); }
    else if (L.hold === "staff") { c.strokeStyle = K("#6b4a2a"); c.lineWidth = 2.4; c.beginPath(); c.moveTo(hand[0] + f * 1, hand[1] + 12); c.lineTo(hand[0] + f * 1, hand[1] - 22); c.stroke(); c.fillStyle = K(o.casting ? "#fff" : "#e0a8ff"); c.beginPath(); c.arc(hand[0] + f * 1, hand[1] - 25 + Math.sin(now / 200) * 1.5, 5, 0, Math.PI * 2); c.fill(); }
    if (L.hold === "sack") { c.fillStyle = K("#8a6a3a"); c.beginPath(); c.arc(hand[0] + f * 1, hand[1] + 6, 5.4, 0, Math.PI * 2); c.fill(); c.strokeStyle = K("#d9b77a"); c.lineWidth = 1.5; c.beginPath(); c.moveTo(hand[0] - 1.5, hand[1] + 1); c.lineTo(hand[0] + 3.5, hand[1] + 1); c.stroke(); }
    c.restore();
  }

  function currentForm() {
    const id = saveData.form;
    return (id && FORM_REGISTRY[id] && saveData.forms && saveData.forms[id]) ? id : "default";
  }
  function enemyLookKey(e) { return e.type === "mboss" ? e.kind : e.type; }
  function drawEnemyBody(e, sx, color, flash) {
    const key = enemyLookKey(e), L = CREATURE_LOOKS[key] || CREATURE_LOOKS.walker;
    const dir = e.dir ? Math.sign(e.dir) : (e.vx ? Math.sign(e.vx) : (player.x > e.x ? 1 : -1));
    const faceP = (e.type === "shooter" || e.type === "chaser" || e.type === "thief" || e.type === "bomber" || e.type === "elite" || e.type === "trapper" || e.type === "vacuum" || e.type === "mboss" || e.type === "shield");
    const facing = faceP && !(e.type === "chaser" && e.aggro === false) ? (player.x + player.w / 2 > e.x + e.w / 2 ? 1 : -1) : dir;
    const vx = e.vx != null ? e.vx : (e.dir || 0) * (e.speed || 0);
    const onGround = !(e.vy < -60 || e.vy > 90);
    const hv = 44 * Math.max(e.h / 44, e.w / 38);                       // drawn height (never smaller than the hitbox)
    const topY = L.fly ? e.y + e.h / 2 - hv / 2 : e.y + e.h - hv;      // feet sit on the hitbox bottom
    drawCreature(ctx, L, sx + e.w / 2, topY, e.w, hv, facing, vx, e.vy || 0, onGround,
      { body: color, tint: flash ? "#ffffff" : null, shielded: !!e.shielded, casting: e.telegraph > 0, phase: (e.x * 7) % 1000 });
  }

  function drawHumanoid(cx, top, w, h, facing, vx, vy, onGround, mainColor, lying) {
    const f = facing > 0 ? 1 : -1;
    const main = mainColor, dark = shadeColor(mainColor, -0.45), light = shadeColor(mainColor, 0.55);
    const now = performance.now();
    const moving = onGround && Math.abs(vx) > 25;
    const ph = moving ? now / (Math.abs(vx) > 190 ? 70 : 95) : 0;
    const bob = moving ? Math.abs(Math.sin(ph)) * 1.5 : 0;
    const air = !onGround;
    ctx.save();
    if (lying) { ctx.translate(cx, top + h); ctx.rotate(f * Math.PI / 2); cx = 0; top = -h; }
    ctx.lineCap = "round"; ctx.lineJoin = "round";

    const hipY = top + h * 0.66 - bob, shY = top + h * 0.37 - bob, headY = top + h * 0.19 - bob;
    const limb = (x1, y1, x2, y2, wd, col) => { ctx.strokeStyle = col; ctx.lineWidth = wd; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
    const legLen = h * 0.34;
    // foot targets for both legs (front = the one on the facing side)
    let fFootX, fFootY, bFootX, bFootY, fHandA, bHandA;
    if (air) {
      const fall = vy > 80;
      fFootX = cx + f * (fall ? 3 : 6); fFootY = hipY + legLen * (fall ? 0.98 : 0.72);
      bFootX = cx - f * (fall ? 4 : 5); bFootY = hipY + legLen * (fall ? 0.98 : 0.8);
      fHandA = f * 0 + (vy < 0 ? 2.5 : 1.7); bHandA = vy < 0 ? 2.1 : 1.3; // arms thrown up/out while flying
    } else if (moving) {
      const s = Math.sin(ph);
      fFootX = cx + f * s * 8; fFootY = hipY + legLen - Math.max(0, Math.cos(ph)) * 3.5;
      bFootX = cx - f * s * 8; bFootY = hipY + legLen - Math.max(0, -Math.cos(ph)) * 3.5;
      fHandA = -s * 1.0; bHandA = s * 1.0;
    } else {
      fFootX = cx + 3.5; fFootY = hipY + legLen; bFootX = cx - 3.5; bFootY = hipY + legLen;
      const br = Math.sin(now / 420) * 0.05;
      fHandA = 0.2 + br; bHandA = -0.15 - br;
    }
    const pants = "#1d2840", boot = shadeColor(main, -0.6);
    // arm helper: angle measured from "hanging down", positive = swung toward the front
    const arm = (a, col, hand) => {
      const sx2 = cx + f * 1, ex = sx2 + f * Math.sin(a) * h * 0.27, ey = shY + 2 + Math.cos(a) * h * 0.27;
      limb(sx2, shY + 2, ex, ey, 4.4, col);
      ctx.fillStyle = hand; ctx.beginPath(); ctx.arc(ex, ey, 2.4, 0, Math.PI * 2); ctx.fill();
    };

    // --- back layer: far arm + far leg + scarf tail ---
    arm(bHandA, shadeColor(main, -0.3), shadeColor(SKIN, -0.12));
    limb(cx - f * 1.5, hipY, bFootX, bFootY, 5, shadeColor(pants, -0.25));
    limb(bFootX, bFootY - 1, bFootX + f * 3, bFootY + 0.5, 4.6, shadeColor(boot, -0.2));
    // scarf tail: streams opposite to travel
    const flow = Math.max(-1, Math.min(1, -vx / 260));
    const ndx = cx - f * 1, ndy = shY - 1;
    const tailLen = 12 + Math.min(14, Math.abs(vx) * 0.045) + (air ? 4 : 0);
    const dirX = (flow !== 0 ? Math.sign(flow) : -f) * (0.35 + Math.abs(flow) * 0.65);
    const flutter = Math.sin(now / 110) * 2.2;
    const tx = ndx + dirX * tailLen, ty = ndy + 5 + flutter - Math.max(-8, Math.min(8, vy * 0.012));
    ctx.strokeStyle = light; ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.moveTo(ndx, ndy + 1); ctx.quadraticCurveTo((ndx + tx) / 2, ndy + 6 + flutter * 0.4, tx, ty); ctx.stroke();
    ctx.strokeStyle = main; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ndx, ndy + 1); ctx.quadraticCurveTo((ndx + tx) / 2, ndy + 6 + flutter * 0.4, tx, ty); ctx.stroke();

    // --- torso (jacket) ---
    ctx.fillStyle = main;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - 7.5, shY - 1, 15, hipY - shY + 3, 4) : ctx.rect(cx - 7.5, shY - 1, 15, hipY - shY + 3); ctx.fill();
    ctx.fillStyle = dark; ctx.fillRect(cx - 7.5, hipY - 2, 15, 3); // belt
    ctx.fillStyle = light; ctx.fillRect(cx + f * 2 - 0.7, shY + 1, 1.4, hipY - shY - 4); // zipper line
    ctx.fillStyle = shadeColor(main, 0.25); ctx.beginPath(); ctx.arc(cx - f * 3.5, shY + 5, 1.6, 0, Math.PI * 2); ctx.fill(); // chest emblem dot

    // --- near leg ---
    limb(cx + f * 1.5, hipY, fFootX, fFootY, 5.2, pants);
    limb(fFootX, fFootY - 1, fFootX + f * 3.5, fFootY + 0.5, 4.8, boot);

    // --- head ---
    ctx.fillStyle = SKIN;
    ctx.beginPath(); ctx.arc(cx, headY, 7.2, 0, Math.PI * 2); ctx.fill();
    // neck collar / scarf wrap
    ctx.strokeStyle = light; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(cx - 6, shY - 1); ctx.lineTo(cx + 6, shY - 1); ctx.stroke();
    // hair: cap + messy fringe pointing slightly back, bangs over the forehead
    ctx.fillStyle = HAIR;
    ctx.beginPath(); ctx.arc(cx, headY - 0.6, 7.6, Math.PI * 1.02, Math.PI * 1.98); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - f * 7.4, headY - 2);
    ctx.lineTo(cx - f * 11.5, headY - 4.5 + Math.sin(now / 160) * 0.6);
    ctx.lineTo(cx - f * 7, headY - 6.5);
    ctx.lineTo(cx - f * 9.5, headY - 9.5);
    ctx.lineTo(cx - f * 3.5, headY - 8);
    ctx.lineTo(cx, headY - 11);
    ctx.lineTo(cx + f * 3, headY - 7.6);
    ctx.lineTo(cx + f * 7.5, headY - 4);
    ctx.lineTo(cx + f * 6, headY - 1.2);
    ctx.closePath(); ctx.fill();
    // face (3/4 view toward facing)
    const ex = cx + f * 3.4, ey = headY + 0.6;
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.ellipse(ex, ey, 2.4, 2.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#10222c"; ctx.beginPath(); ctx.arc(ex + f * 0.7, ey + 0.2, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = HAIR; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(ex - 2.6, ey - 3.6); ctx.lineTo(ex + 2.4, ey - 3.2 - (air ? 0.8 : 0)); ctx.stroke(); // eyebrow
    ctx.strokeStyle = "#a8573d"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(cx + f * 2.4, headY + 4.4); ctx.lineTo(cx + f * 5.4, headY + 4.1); ctx.stroke(); // mouth
    ctx.fillStyle = shadeColor(SKIN, -0.1); ctx.beginPath(); ctx.arc(cx - f * 3.2, headY + 1.4, 1.5, 0, Math.PI * 2); ctx.fill(); // ear

    // --- near arm on top ---
    arm(fHandA, main, SKIN);
    // scarf knot
    ctx.fillStyle = light; ctx.beginPath(); ctx.arc(ndx, ndy + 1, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }


  // Legendary mode: the whole character glows red with a flickering flame aura.
  function drawLegendAura(cx, cy) {
    const now = performance.now();
    const left = player.legendTime;
    const flick = left < 2.5 ? (Math.floor(now / 90) % 2 ? 0.55 : 1) : 1; // blinks when about to end
    ctx.save();
    ctx.globalAlpha = flick;
    const r = 40 + Math.sin(now / 90) * 4;
    const g = ctx.createRadialGradient(cx, cy, 6, cx, cy, r);
    g.addColorStop(0, "rgba(255,220,120,0.55)"); g.addColorStop(0.45, "rgba(255,70,40,0.45)"); g.addColorStop(1, "rgba(255,30,20,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    // flame tongues
    ctx.fillStyle = "rgba(255,90,40,0.55)";
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI / 2 + (i - 2.5) * 0.42 + Math.sin(now / 130 + i) * 0.12;
      const len = 30 + Math.sin(now / 80 + i * 1.7) * 9;
      const bx = cx + Math.cos(ang) * 14, by = cy + Math.sin(ang) * 18;
      ctx.beginPath();
      ctx.moveTo(bx - 5, by + 6); ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * (len + 6)); ctx.lineTo(bx + 5, by + 6);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    if (Math.random() < 0.7) spawnParticles(cx + rand(-12, 12), cy + rand(-8, 20), Math.random() < 0.5 ? "#ff4a2a" : "#ffb347", 1, 70, rand(0.35, 0.7));
    // remaining-time bar above the head
    const bw = 34, frac = clamp(left / POWERUP_DURATION.legend, 0, 1);
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(cx - bw / 2, player.y - 18, bw, 4);
    ctx.fillStyle = "#ff5030"; ctx.fillRect(cx - bw / 2, player.y - 18, bw * frac, 4);
    ctx.restore();
  }

  function drawPlayer() {
    const sx = player.x - camera.x;
    const flashing = player.invuln > 0 && Math.floor(player.invuln * 12) % 2 === 0;
    ctx.save();
    ctx.globalAlpha = flashing ? 0.4 : 1;

    // PHASE 7 — the Hunter is visibly marked (red pulsing ring) at all
    // times, on every client, including their own screen: no stealth, the
    // visibility itself is the "telegraph" the spec asks for.
    if (mp.active && mp.mode === "hunted" && mp.huntedRole === "hunter") {
      const pulse = 6 + Math.sin(performance.now() / 150) * 3;
      ctx.strokeStyle = "rgba(255,92,122,0.85)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sx + player.w / 2, player.y + player.h / 2, player.w / 2 + pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (player.blastFx > 0) {
      ctx.fillStyle = "rgba(127,224,255,0.35)";
      ctx.beginPath();
      ctx.arc(sx + player.w / 2, player.y + player.h / 2, 30 + (0.28 - player.blastFx) * 60, 0, Math.PI * 2);
      ctx.fill();
    }

    // Small thick "nozzle" mark showing where the air is actually blasting
    // from — sits on the exhaust side (opposite the direction the player is
    // being pushed), in front of or behind the player depending on aim, and
    // fades in/out with the current thrust so it only shows while blasting.
    if (player.blastEase > 0) {
      const nax = player.blastDirX, nay = player.blastDirY; // stripe/nozzle now points opposite the analog stick, same as the recoil push
      const ang = Math.atan2(nay, nax);
      const ncx = sx + player.w / 2 + nax * (player.w / 2 + 9);
      const ncy = player.y + player.h / 2 + nay * (player.h / 2 + 9);
      ctx.save();
      ctx.translate(ncx, ncy);
      ctx.rotate(ang);
      ctx.fillStyle = `rgba(191,232,255,${(0.35 + 0.5 * player.blastEase).toFixed(2)})`;
      ctx.fillRect(-11, -4, 22, 8);
      ctx.restore();
    }

    // PHASE 3 (co-op): a downed player is drawn flattened/greyed-out and
    // lying down, so a teammate can spot them at a glance across the arena.
    if (player.down) {
      ctx.globalAlpha *= 0.55;
      drawHumanoid(sx + player.w / 2, player.y, player.w, player.h, player.facing, 0, 0, true, "#7a8a94", true);
      ctx.fillStyle = "#ff5c7a";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("SOS", sx + player.w / 2, player.y - 10);
    } else {
      if (player.legendTime > 0) drawLegendAura(sx + player.w / 2, player.y + player.h / 2);
      const form = currentForm();
      if (form !== "default") drawCreature(ctx, CREATURE_LOOKS[form], sx + player.w / 2, player.y, player.w, player.h, player.facing, player.vx, player.vy, player.onGround, {});
      else drawHumanoid(sx + player.w / 2, player.y, player.w, player.h, player.facing, player.vx, player.vy, player.onGround,
        player.legendTime > 0 ? "#ff3b2f" : (saveData.goldSkinActive ? "#ffd166" : "#2fe0ff"), false);
    }

    if (player.shieldTime > 0) {
      ctx.strokeStyle = "#6fe9ff";
      ctx.shadowColor = "#6fe9ff";
      ctx.shadowBlur = 12;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx + player.w / 2, player.y + player.h / 2, player.w * 0.8, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (player.rapidTime > 0 || player.overchargeTime > 0) {
      ctx.fillStyle = player.overchargeTime > 0 ? "#ff8a3d" : "#ffd166";
      ctx.beginPath();
      ctx.arc(sx + player.w / 2, player.y - 12, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (player.magnetTime > 0 && !mp.active) {
      // faint dashed ring = the pull radius, so the range is readable
      ctx.save();
      ctx.globalAlpha = 0.18 + 0.07 * Math.sin(performance.now() / 180);
      ctx.strokeStyle = "#ff6fa8"; ctx.lineWidth = 2; ctx.setLineDash([8, 10]);
      ctx.beginPath(); ctx.arc(sx + player.w / 2, player.y + player.h / 2, MAGNET_RADIUS, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#ff6fa8";
      ctx.beginPath(); ctx.arc(sx + player.w / 2 - 8, player.y - 12, 4, 0, Math.PI * 2); ctx.fill();
    }
    if (player.slowTime > 0 && !mp.active) {
      ctx.fillStyle = "#8ab6ff";
      ctx.beginPath(); ctx.arc(sx + player.w / 2 + 8, player.y - 12, 4, 0, Math.PI * 2); ctx.fill();
    }
    if (player.speedTime > 0 && player.legendTime <= 0) {
      ctx.fillStyle = "#7dff9a";
      ctx.beginPath(); ctx.arc(sx + player.w / 2 + 16, player.y - 12, 4, 0, Math.PI * 2); ctx.fill();
      if (Math.abs(player.vx) > 120 && Math.random() < 0.6) spawnStreak(player.x + player.w / 2 - Math.sign(player.vx) * 8, player.y + player.h * 0.55, "#7dff9a", -Math.sign(player.vx), 0, 60, 0.22, 10);
    }
    if (player.infEnergyTime > 0) {
      ctx.fillStyle = "#4aa8ff";
      ctx.beginPath(); ctx.arc(sx + player.w / 2 - 16, player.y - 12, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    drawEmoteBubble(sx + player.w / 2, player.y, localEmoteIcon, localEmoteUntil);
  }

  // The remote peer's avatar — same silhouette as the local player but
  // tinted differently so the two are never confused on screen.
  function drawPlayer2() {
    const sx = player2.x - camera.x;
    if (sx + player2.w < -30 || sx > VW + 30) return; // off-screen, skip
    const flashing = player2.invuln > 0 && Math.floor(player2.invuln * 12) % 2 === 0;
    ctx.save();
    ctx.globalAlpha = flashing ? 0.4 : 1;

    if (player2.blastFx > 0) {
      ctx.fillStyle = "rgba(255,142,94,0.35)";
      ctx.beginPath();
      ctx.arc(sx + player2.w / 2, player2.y + player2.h / 2, 30 + (0.28 - player2.blastFx) * 60, 0, Math.PI * 2);
      ctx.fill();
    }

    if (player2.down) {
      ctx.globalAlpha *= 0.55;
      drawHumanoid(sx + player2.w / 2, player2.y, player2.w, player2.h, player2.facing, 0, 0, true, "#7a8a94", true);
      ctx.fillStyle = "#ff5c7a";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("SOS", sx + player2.w / 2, player2.y - 10);
    } else {
      drawHumanoid(sx + player2.w / 2, player2.y, player2.w, player2.h, player2.facing, player2.vx || 0, player2.vy || 0,
        player2.onGround !== undefined ? player2.onGround : true, "#ff8a3d", false);
    }

    ctx.restore();
    drawEmoteBubble(sx + player2.w / 2, player2.y, peerEmoteIcon, peerEmoteUntil);
  }

  // Small floating emoji bubble above a player's head, active for a
  // couple of seconds after mpSendEmote()/an incoming "emote" ctrl msg.
  function drawEmoteBubble(centerX, topY, icon, untilTs) {
    if (!icon) return;
    const now = performance.now();
    if (now > untilTs) return;
    const remaining = untilTs - now;
    const fade = remaining < 300 ? remaining / 300 : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.font = "22px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(10,15,25,0.55)";
    ctx.beginPath();
    ctx.arc(centerX, topY - 26, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(icon, centerX, topY - 26);
    ctx.restore();
  }

  function drawMBoss(e, sx) {
    const col = MBOSS_COLORS[e.kind] || "#ff2f5b";
    const asleep = !!e.dormant;
    ctx.save();
    ctx.globalAlpha = asleep ? 0.6 : (e.kind === "phantom" ? 1 - (e.fade || 0) * 0.7 : 1);
    drawEnemyBody(e, sx, col, e.hitFlash > 0 || e.telegraph > 0);   // same head/arms/legs rig as every enemy
    ctx.restore();
    if (asleep) { ctx.save(); ctx.font = "22px sans-serif"; ctx.textAlign = "center"; ctx.fillText("💤", sx + e.w / 2, e.y - 14); ctx.restore(); }
  }

  function drawEnemy(e) {
    if (!e.alive) return;
    const sx = e.x - camera.x;
    if (sx + e.w < -30 || sx > VW + 30) return;
    if (e.type === "mboss") { drawMBoss(e, sx); drawBossWeakSpot(e, sx); return; }
    let color = "#ff5c7a";
    if (e.type === "flyer") color = "#c65cff";
    else if (e.type === "fast") color = "#ffd166";
    else if (e.type === "chaser") color = "#ff8a3d";
    else if (e.type === "shooter") color = "#5cff8a";
    else if (e.type === "shield") color = "#3fa9ff";
    else if (e.type === "vacuum") color = "#c65cff";
    else if (e.type === "bomber") color = (e.armed && Math.sin(e.fuseTimer * 26) > 0) ? "#ffffff" : "#ff3b1f";
    else if (e.type === "cloner") color = e.canSplit ? "#5cffb0" : "#2fae7f";
    else if (e.type === "trapper") color = "#ffb84d";
    else if (e.type === "thief") color = e.hasStolenBlast ? "#6fe9ff" : (e.telegraph > 0 ? "#ffffff" : "#ffcf5c");
    else if (e.type === "elite") color = e.telegraph > 0 ? "#ffffff" : (e.isHellBoss ? "#ff3b1f" : "#7b1fd6");
    const flashNow = e.hitFlash > 0 || color === "#ffffff";
    if (e.type === "mirror") drawHumanoid(sx + e.w / 2, e.y, e.w, e.h, e.dir || (player.x > e.x ? 1 : -1), e.vx || 0, e.vy || 0, !(e.vy < -60 || e.vy > 90), flashNow ? "#ffffff" : "#9aa8ff", false);
    else drawEnemyBody(e, sx, color, flashNow);
    if (e.type === "thief" && e.hasStolenBlast) {
      // carrying the stolen Air Blast: a pulsing cyan ring so it reads at
      // a glance as "the one you need to kill", from anywhere on screen
      ctx.save();
      ctx.strokeStyle = "rgba(111,233,255,0.6)";
      ctx.shadowColor = "#6fe9ff";
      ctx.shadowBlur = 12;
      ctx.lineWidth = 2;
      ctx.strokeRect(sx - 5, e.y - 5, e.w + 10, e.h + 10);
      ctx.restore();
    }
    if (e.type === "bomber" && e.armed) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,59,31,0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx + e.w / 2, e.y + e.h / 2, BOMBER_FUSE_RANGE * (e.fuseTimer / BOMBER_ARM_TIME), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (e.type === "vacuum") {
      ctx.save();
      ctx.strokeStyle = "rgba(198,92,255,0.35)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx + e.w / 2, e.y + e.h / 2, VACUUM_RANGE, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (e.type === "shield" && e.shielded) {
      ctx.save();
      ctx.strokeStyle = "#bfeeff";
      ctx.shadowColor = "#7fe0ff";
      ctx.shadowBlur = 10;
      ctx.lineWidth = 2;
      ctx.strokeRect(sx - 4, e.y - 4, e.w + 8, e.h + 8);
      ctx.restore();
    }
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(sx, e.y - 8, e.w, 4);
    ctx.fillStyle = "#ff9142";
    ctx.fillRect(sx, e.y - 8, e.w * clamp(e.health / e.maxHealth, 0, 1), 4);
  }

  function drawBoss() {
    const b = level.boss;
    if (!b || !b.alive) return;
    const sx = b.x - camera.x;
    const phaseColors = { 1: "#7b1fd6", 2: "#9a2fd0", 3: "#c22fa8", 4: "#e02f70", 5: "#ff2f5b" };
    let color = phaseColors[b.phase] || "#7b1fd6";
    if (b.telegraph > 0) color = "#ffffff";
    ctx.save();
    if (b.dormant) ctx.globalAlpha = 0.6;
    const bhv = 44 * Math.max(b.h / 44, b.w / 38);
    drawCreature(ctx, CREATURE_LOOKS.kingboss, sx + b.w / 2, b.y + b.h - bhv, b.w, bhv, player.x + player.w / 2 > b.x + b.w / 2 ? 1 : -1, b.vx || 0, b.vy || 0, !(b.vy < -60 || b.vy > 90),
      { body: color, tint: (b.hitFlash > 0 || b.telegraph > 0) ? "#ffffff" : null });
    ctx.restore();
    drawBossWeakSpot(b, sx);
    if (b.dormant) { ctx.save(); ctx.font = "22px sans-serif"; ctx.textAlign = "center"; ctx.fillText("💤", sx + b.w / 2, b.y - 8); ctx.restore(); }
  }

  function drawShockwaves() {
    for (const s of shockwaves) {
      const sx = s.x - camera.x;
      ctx.fillStyle = "rgba(255,209,102,0.8)";
      ctx.fillRect(sx - s.w / 2, s.y - s.h, s.w, s.h);
    }
  }

  // slow-motion: a cool blue wash + vignette; flickers during the last second
  function drawGatesAndKeys() {
    if (!level.gates || !level.gates.length) return;
    const t = performance.now() / 1000;
    for (const gt of level.gates) {
      if (gt.open && gt.fade >= 1) continue;
      const sx = gt.x - camera.x;
      if (sx + gt.w < -20 || sx > VW + 20) continue;
      const k = gt.open ? 1 - gt.fade : 1;       // crumbles from the top down once opened
      const hh = Math.min(VH, gt.h) * k;
      ctx.save();
      ctx.globalAlpha = 0.5 * k + 0.1;
      const grad = ctx.createLinearGradient(sx, 0, sx + gt.w, 0);
      grad.addColorStop(0, gt.color); grad.addColorStop(0.5, "#ffffff"); grad.addColorStop(1, gt.color);
      ctx.fillStyle = grad;
      ctx.shadowColor = gt.color; ctx.shadowBlur = 16;
      ctx.fillRect(sx, GROUND_Y - hh, gt.w, hh);
      ctx.shadowBlur = 0; ctx.globalAlpha = 0.55 * k;
      ctx.fillStyle = "#0a1420";
      for (let yy = GROUND_Y - hh + ((t * 40) % 24); yy < GROUND_Y; yy += 24) ctx.fillRect(sx, yy, gt.w, 5);
      ctx.restore();
      if (!gt.open) {
        ctx.font = "26px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("🔒", sx + gt.w / 2, GROUND_Y - 110);
      }
    }
    for (const k of level.keys) {
      if (k.collected) continue;
      const sx = k.x - camera.x;
      if (sx < -30 || sx > VW + 30) continue;
      const bob = Math.sin(performance.now() / 260 + k.gateId) * 5;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.15 * Math.sin(performance.now() / 200);
      ctx.fillStyle = k.color; ctx.shadowColor = k.color; ctx.shadowBlur = 18;
      ctx.beginPath(); ctx.arc(sx, k.y + bob, k.r + 6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.font = "22px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("🗝️", sx, k.y + bob);
    }
    // keys-collected counter (top-right, under the pause button)
    const got = level.keys.filter(q => q.collected).length;
    ctx.save();
    ctx.font = "bold 16px sans-serif"; ctx.textAlign = "right"; ctx.textBaseline = "top";
    ctx.fillStyle = got === level.keys.length ? "#8affc1" : "#ffd166";
    ctx.fillText(`🗝️ ${got}/${level.keys.length}`, VW - 14, 62);
    ctx.restore();
  }

  function drawSlowTint() {
    if (player.slowTime <= 0 || mp.active || overviewMode) return;
    const fade = player.slowTime < 1 ? (Math.floor(player.slowTime * 10) % 2 ? 0.5 : 1) : 1;
    ctx.save();
    ctx.translate(0, camera.y); // screen-space overlay: cancel the world camera offset
    ctx.globalAlpha = 0.16 * fade; ctx.fillStyle = "#4a7bff"; ctx.fillRect(0, 0, VW, VH);
    const grad = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.35, VW / 2, VH / 2, VH * 0.85);
    grad.addColorStop(0, "rgba(40,80,200,0)"); grad.addColorStop(1, "rgba(20,40,140,0.45)");
    ctx.globalAlpha = fade; ctx.fillStyle = grad; ctx.fillRect(0, 0, VW, VH);
    ctx.restore();
  }

  function drawSlashFx() {
    for (const s of slashFx) {
      const a = Math.max(0, s.life / s.max);
      ctx.save();
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.5 * a; ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(s.x - camera.x, s.y, 62 + (1 - a) * 22, s.ang - 0.85, s.ang + 0.85); ctx.stroke();
      ctx.globalAlpha = 0.95 * a; ctx.strokeStyle = "#fffbe8"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(s.x - camera.x, s.y, 62 + (1 - a) * 22, s.ang - 0.85, s.ang + 0.85); ctx.stroke();
      ctx.restore();
    }
  }

  function drawLaserBeams() {
    for (const b of laserBeams) {
      const a = Math.max(0, b.life / b.max);
      ctx.save();
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.35 * a; ctx.strokeStyle = "#47d9ff"; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.moveTo(b.x1 - camera.x, b.y1); ctx.lineTo(b.x2 - camera.x, b.y2); ctx.stroke();
      ctx.globalAlpha = 0.9 * a; ctx.strokeStyle = "#d9fbff"; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(b.x1 - camera.x, b.y1); ctx.lineTo(b.x2 - camera.x, b.y2); ctx.stroke();
      ctx.restore();
    }
  }

  function drawProjectiles() {
    for (const pr of projectiles) {
      if (pr.beam) continue; // laser segments are invisible hit-areas; the beam is drawn separately
      if (pr.remote) {
        const rx = pr.x - camera.x;
        ctx.save();
        ctx.lineCap = "round"; ctx.strokeStyle = pr.color; ctx.fillStyle = pr.color;
        ctx.globalAlpha = 0.55; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(rx, pr.y); ctx.lineTo(rx - pr.vx * 0.03, pr.y - pr.vy * 0.03); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(rx, pr.y, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        continue;
      }
      const sx = pr.x - camera.x;
      if (pr.friendly) {
        // bullet tracer: a short bright streak pointing along its travel direction
        const ang = Math.atan2(pr.vy, pr.vx);
        ctx.save();
        ctx.translate(sx, pr.y);
        ctx.rotate(ang);
        const grad = ctx.createLinearGradient(-14, 0, 4, 0);
        grad.addColorStop(0, "rgba(255,207,92,0)");
        grad.addColorStop(1, "#fff3d0");
        ctx.fillStyle = grad;
        ctx.fillRect(-14, -1.5, 18, 3);
        ctx.fillStyle = "#fff3d0";
        ctx.beginPath();
        ctx.arc(3, 0, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = "#ff5c7a";
        ctx.beginPath();
        ctx.arc(sx, pr.y, pr.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function render() {
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scaleFactor, scaleFactor);
    ctx.beginPath();
    ctx.rect(0, 0, VW, VH);
    ctx.clip();

    let shakeX = 0, shakeY = 0;
    if (screenShake > 0) { shakeX = rand(-screenShake, screenShake); shakeY = rand(-screenShake, screenShake); }
    ctx.save();
    ctx.translate(shakeX, shakeY);

    drawBackground();
    drawWorldNeighbours();

    if (level) {
      const ov = overviewMode && state === STATE.PLAYING;
      const sVW = VW, sVH = VH, sCx = camera.x, sCy = camera.y;
      if (ov) { // planner view: temporarily widen the "screen" so culling + zone drawing cover the larger area
        VW = sVW / OVERVIEW_ZOOM; VH = sVH / OVERVIEW_ZOOM;
        camera.x = overviewCamX; camera.y = Math.min(0, GROUND_Y - VH * 0.78);
      }
      ctx.save();
      if (ov) ctx.scale(OVERVIEW_ZOOM, OVERVIEW_ZOOM);
      ctx.translate(0, -camera.y); // world layer follows the vertical camera
      drawStoryWorldProps();
      for (const p of level.platforms) drawPlatform(p);
      for (const t of level.traps) drawTrap(t);
      for (const g of level.gems) drawGem(g);
      drawGatesAndKeys();
      if (level.powerups) for (const p of level.powerups) drawPowerup(p);
    drawAmmoCrates();
      drawCheckpoints();
      drawGoal();
      drawZone();
      drawShockwaves();
      for (const e of level.enemies) drawEnemy(e);
      drawBoss();
      drawProjectiles();
      drawLaserBeams();
      drawSlashFx();
      drawAirPushFx();
      drawSlowTint();
      drawParticles();
      drawAimIndicator();
      drawPlayer();
      if (mp.active && player2.connected) drawPlayer2();
      if (mp.active && (mp.mode === "ffa" || mp.mode === "team" || mp.mode === "bossrush" || mp.mode === "hunted" || (mp.mode === "coop" && mp.coopTransport === "room"))) drawRemotePlayers();
      if (mp.active && mp.mode === "race") drawRacePlayers();
      if (ov) drawOverviewMarkers();
      ctx.restore();
      if (ov) { VW = sVW; VH = sVH; camera.x = sCx; camera.y = sCy; }
      drawZoneVignette();
      drawStoryScreenOverlays();
    }

    ctx.restore();
    ctx.restore();
  }

  // ---------------------------------------------------------
  // PHASE 15 — debug panel refresh (own timer, ~4/s — never touches
  // gameplay state, purely reads it for display)
  // ---------------------------------------------------------
  function updateDebugPanel(dt) {
    if (!netDebugPanel) return;
    debugFrameCount++;
    debugFpsAccum += dt;
    if (debugFpsAccum >= 0.5) { debugFps = Math.round(debugFrameCount / debugFpsAccum); debugFrameCount = 0; debugFpsAccum = 0; }
    debugTick++;
    debugRefreshAccum += dt;
    if (debugRefreshAccum < 0.25) return;
    debugRefreshAccum = 0;

    const isRoomMode = mp.active && (mp.mode === "ffa" || mp.mode === "team" || mp.mode === "race" || mp.mode === "bossrush" || mp.mode === "hunted" || (mp.mode === "coop" && mp.coopTransport === "room"));
    const isDuelCoop = mp.active && (mp.mode === "versus" || (mp.mode === "coop" && mp.coopTransport !== "room"));

    let connCount = "-";
    if (isRoomMode) {
      // +1 counts this client itself alongside its connected room peers.
      const peerCount = ffaIsHost && MPRoomNet.hostConnectedPeerIds ? MPRoomNet.hostConnectedPeerIds().length : Object.keys(remotePlayers).length;
      connCount = 1 + peerCount;
    } else if (isDuelCoop) {
      connCount = player2.connected ? 2 : 1;
    }

    let ping = "-";
    if (isDuelCoop) {
      const p = MP.getPing();
      ping = p === null ? "..." : Math.round(p) + "ms";
    }

    const lines = [
      `DEBUG  fps:${debugFps}  tick:${debugTick}`,
      `mode: ${mp.active ? mp.mode : "single"}`,
      `role: ${mp.active ? (isRoomMode ? (ffaIsHost ? "host" : "client") : (mp.role || "-")) : "-"}`,
      `status: ${mp.active ? mp.status : "-"}`,
      `players: ${connCount}`,
      `ping: ${ping}`,
      `room: ${debugRoomId || "-"}`,
      `seed: ${debugLevelSeed !== null && debugLevelSeed !== undefined ? debugLevelSeed : "-"}`
    ];
    netDebugPanel.textContent = lines.join("\n");
  }

  // ---------------------------------------------------------
  // MAIN LOOP
  // ---------------------------------------------------------
  // ADAPTIVE RESOLUTION (touch devices, while playing): if the phone averages worse than ~45fps for a few
  // seconds, step the canvas pixel ratio down 2 -> 1.5 -> 1.25 -> 1. Frame time is what limits how fast the
  // controls feel. Steps down only, remembered across sessions (localStorage).
  const DPR_STEPS = [2, 1.5, 1.25, 1];
  let perfSum = 0, perfN = 0, slowWindows = 0, perfHoldUntil = 0;
  function adaptResolution(dt) {
    if (state !== STATE.PLAYING || !document.documentElement.classList.contains("has-touch")) { perfSum = 0; perfN = 0; slowWindows = 0; return; }
    const t = performance.now();
    if (t < perfHoldUntil) { perfSum = 0; perfN = 0; return; }
    if (!(dt > 0) || dt > 0.25) return; // tab switch / one-off hitch: ignore
    perfSum += dt; perfN++;
    if (perfN < 90) return;
    const avg = perfSum / perfN; perfSum = 0; perfN = 0;
    slowWindows = avg > 0.022 ? slowWindows + 1 : 0;
    if (slowWindows >= 2) {
      const next = DPR_STEPS.find((s) => s < dprCap);
      slowWindows = 0;
      if (next === undefined) return;
      dprCap = next; perfHoldUntil = t + 2500; // let the new size settle before measuring again
      try { localStorage.setItem("airBlastHero_dprCap", String(dprCap)); } catch (_) {}
      resize();
    }
  }

  function loop(now) {
    const dt = (now - lastTime) / 1000;
    lastTime = now;
    adaptResolution(dt);
    update(dt);
    render();
    if (DEBUG) updateDebugPanel(dt);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  initProfileUI();

  // Bridge for mp-lobby.js (FFA/Team use mp-room-net.js directly, a
  // separate module from mp.js's Duel/Co-op connection — mp-lobby.js
  // can't reach into this closure otherwise, so it calls this instead).
  window.ABH_startRoomMatch = function (info) {
    if (info.mode === "race") startRoomRaceMatch(info);
    else if (info.mode === "bossrush") startRoomBossRushMatch(info);
    else if (info.mode === "hunted") startRoomHuntedMatch(info);
    else if (info.mode === "coop") startRoomCoopMatch(info);
    else startRoomPvpMatch(info);
  };

  // Read-only facts for the in-game encyclopedia. Keep prices, durations,
  // stack limits and translated names sourced from the live registries.
  window.ABH_ENCYCLOPEDIA = Object.freeze({
    powerups: Object.freeze(Object.keys(POWERUP_REGISTRY).map((id) => {
      const d = POWERUP_REGISTRY[id];
      return Object.freeze({
        id, get name() { return d.name; }, get desc() { return d.desc; },
        get rarity() { return d.rarityLabel; }, price: d.price,
        duration: d.duration, stackLimit: d.stackLimit,
        get restrict() { return d.restrict; }, get multiplayer() { return d.mpRule; }
      });
    })),
    weapons: Object.freeze(WEAPON_ORDER.map((id) => Object.freeze({
      id, get name() { return WEAPONS[id].name; }
    }))),
    forms: Object.freeze(Object.keys(FORM_REGISTRY).map((id) => {
      const d = FORM_REGISTRY[id];
      return Object.freeze({ id, price: d.price, get name() { return d.name; }, get desc() { return d.desc; } });
    }))
  });


  // =========================================================
  // SAVE PROFILES UI
  // =========================================================
  function initProfileUI() {
    const $ = (id) => document.getElementById(id);
    if (activeProfileId) {
      const dn = $("devNotice"); if (dn) dn.classList.add("hidden"); // already acknowledged before the profile hand-off reload
      showScreen("menuScreen");
      const entry = readProfileIndex().find((p) => p.id === activeProfileId);
      const lbl = $("activeProfileLabel");
      if (lbl && entry) { lbl.textContent = __t("prof.current", { n: entry.name }); lbl.classList.remove("hidden"); }
      $("switchProfileBtn").addEventListener("click", () => { writeSave(); try { window.name = ""; } catch (e) {} location.reload(); });
      window.addEventListener("abh-langchange", () => { if (entry && lbl) lbl.textContent = __t("prof.current", { n: entry.name }); });
      return;
    }
    $("switchProfileBtn").classList.add("hidden");
    let selectedId = null;
    try { selectedId = localStorage.getItem(LAST_PROFILE_KEY); } catch (e) {}

    function dialog(opts) {
      return new Promise((resolve) => {
        const modal = $("profModal"), inp = $("profModalInput"), err = $("profModalErr"), ok = $("profModalOk"), cancel = $("profModalCancel");
        $("profModalTitle").textContent = opts.title;
        $("profModalText").textContent = opts.text || "";
        inp.classList.toggle("hidden", !opts.input);
        if (opts.input) { inp.value = opts.value || ""; inp.maxLength = PROFILE_NAME_MAX; inp.placeholder = __t("prof.namePh"); }
        err.textContent = "";
        ok.textContent = opts.okLabel || __t("prof.ok");
        cancel.textContent = __t("prof.cancel");
        ok.classList.toggle("danger", !!opts.danger);
        modal.classList.remove("hidden");
        if (opts.input) { inp.focus(); inp.select(); } else cancel.focus();
        const close = (v) => { modal.classList.add("hidden"); ok.onclick = cancel.onclick = inp.onkeydown = null; resolve(v); };
        const submit = () => {
          if (!opts.input) return close(true);
          const v = normalizeProfileName(inp.value);
          const e = opts.validate ? opts.validate(v) : null;
          if (e) { err.textContent = __t(e); return; }
          close(v);
        };
        ok.onclick = submit;
        cancel.onclick = () => close(null);
        inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); submit(); } else if (e.key === "Escape") close(null); };
      });
    }
    const isDamaged = (raw) => { if (raw === null) return false; try { const o = JSON.parse(raw); return !o || typeof o !== "object" || Array.isArray(o); } catch (e) { return true; } };
    function areaName(sm) {
      if (sm.intro) return __t("prof.areaLevel", { n: sm.level });
      if (sm.stage === "a2") return __t("wmap.node.perimeter");
      if (sm.stage === "a1_facility" || sm.stage === "a1_discovered") return __t("wmap.node.facility");
      return __t("wmap.node.city");
    }
    function renderProfiles() {
      const list = readProfileIndex().sort((a, b) => (b.lastPlayed - a.lastPlayed) || (b.created - a.created));
      if (!list.some((p) => p.id === selectedId)) selectedId = list.length ? list[0].id : null;
      const box = $("profList");
      box.innerHTML = "";
      $("profEmpty").classList.toggle("hidden", list.length > 0);
      for (const p of list) {
        let damaged = false;
        try { damaged = isDamaged(localStorage.getItem(profileKey(p.id))); } catch (e) {}
        const card = document.createElement("button");
        card.type = "button";
        card.className = "profCard" + (p.id === selectedId ? " selected" : "");
        card.setAttribute("aria-pressed", p.id === selectedId ? "true" : "false");
        const add = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; card.appendChild(d); };
        add("profName", p.name);
        if (damaged) add("profMeta profWarn", __t("prof.damaged"));
        else {
          add("profMeta", __t("prof.lastPlayed", { t: p.lastPlayed ? new Date(p.lastPlayed).toLocaleString(window.ABH_I18N.getLang(), { dateStyle: "medium", timeStyle: "short" }) : __t("prof.never") }));
          add("profMeta", __t("prof.story", { p: p.summary.pct }) + "  •  " + __t("prof.area", { a: areaName(p.summary) }));
        }
        const bar = document.createElement("div"); bar.className = "profBar";
        const fill = document.createElement("i"); fill.style.width = p.summary.pct + "%"; bar.appendChild(fill); card.appendChild(bar);
        card.addEventListener("click", () => { selectedId = p.id; renderProfiles(); });
        box.appendChild(card);
      }
      const sel = list.find((p) => p.id === selectedId);
      $("profPlayBtn").textContent = __t(sel && (sel.lastPlayed || sel.summary.pct > 0) ? "prof.continue" : "prof.play");
      for (const id of ["profPlayBtn", "profRenameBtn", "profDeleteBtn"]) $(id).disabled = !sel;
    }
    async function enter() {
      const sel = readProfileIndex().find((p) => p.id === selectedId);
      if (!sel) return;
      let raw = null;
      try { raw = localStorage.getItem(profileKey(sel.id)); } catch (e) {}
      if (isDamaged(raw)) {
        const go = await dialog({ title: __t("prof.damaged"), text: __t("prof.damagedText", { n: sel.name }), okLabel: __t("prof.play"), danger: true });
        if (!go) return;
      }
      try { localStorage.setItem(LAST_PROFILE_KEY, sel.id); } catch (e) {}
      const list = readProfileIndex(); const e = list.find((p) => p.id === sel.id); if (e) { e.lastPlayed = Date.now(); writeProfileIndex(list); }
      try { sessionStorage.setItem(ENTER_PROFILE_KEY, sel.id); } catch (err) { window.name = "abh_enter:" + sel.id; }
      location.reload();
    }
    $("profPlayBtn").addEventListener("click", enter);
    $("profCreateBtn").addEventListener("click", async () => {
      const name = await dialog({ title: __t("prof.newTitle"), text: __t("prof.newText", { n: PROFILE_NAME_MAX }), input: true, validate: (n) => profileNameError(n, null), okLabel: __t("prof.create") });
      if (!name) return;
      const id = createProfile(name);
      if (id) selectedId = id; else await dialog({ title: __t("prof.newTitle"), text: __t("prof.errStorage") });
      renderProfiles();
    });
    $("profRenameBtn").addEventListener("click", async () => {
      const sel = readProfileIndex().find((p) => p.id === selectedId);
      if (!sel) return;
      const name = await dialog({ title: __t("prof.renameTitle"), text: __t("prof.newText", { n: PROFILE_NAME_MAX }), input: true, value: sel.name, validate: (n) => profileNameError(n, sel.id), okLabel: __t("prof.rename") });
      if (name) renameProfile(sel.id, name);
      renderProfiles();
    });
    $("profDeleteBtn").addEventListener("click", async () => {
      const sel = readProfileIndex().find((p) => p.id === selectedId);
      if (!sel) return;
      const yes = await dialog({ title: __t("prof.deleteTitle"), text: __t("prof.deleteText", { n: sel.name }), okLabel: __t("prof.delete"), danger: true });
      if (yes) { deleteProfile(sel.id); selectedId = null; }
      renderProfiles();
    });
    window.addEventListener("abh-langchange", renderProfiles);
    showScreen("profileScreen");
    renderProfiles();
  }

  document.getElementById("infoBtn").addEventListener("click", () => {
    document.getElementById("menuScreen").classList.add("hidden");
    document.getElementById("infoScreen").classList.remove("hidden");
  });
  document.getElementById("closeInfoBtn").addEventListener("click", () => {
    document.getElementById("infoScreen").classList.add("hidden");
    document.getElementById("menuScreen").classList.remove("hidden");
  });
})();

// PWA: register the external service worker (index.html / style.css /
// game.js / manifest.json / icons) so the game also works offline.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

