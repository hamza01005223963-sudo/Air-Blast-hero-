# Air Blast Adventure v22.15 — Phase 2 audit (INTERIM, not final)

Status: audit + partial testing. Boss / Legendary / exit-scene tests are NOT done yet. This is not the FINAL build.
Update: a follow-up patch (game.js only, the Legendary push fix below) has been applied and is reflected in this report.

## Fixed in this build
- F-1: mission hint `ms.h.cat` (5 languages) said the cat is "by CITY BOOKS" (x 530-730) but the cat stands at x=905 in front of PLAZA TOWER (x 760-1000). Text now says PLAZA TOWER. Only file changed: i18n.js (that single line).

## Legendary push issue — confirmed and fixed (follow-up patch, game.js only)
- Confirmed: the suspicion below was REAL. The Legendary boss-touch projectile (created in `legendBossTouch` with `push: 0`, so a boss takes contact damage but must not be nudged) was read by the shared enemy-hit knockback at game.js:9811 as `pr.push || 10`. `0` is falsy, so it became `10` — a boss was shifted 10 px per Legendary touch hit. Only bosses were affected: normal-enemy touch kills go through `legendTouchKill` (no projectile / no knockback path), and the main `level.boss` path has no knockback at all.
- Fix: `pr.push || 10` → `pr.push ?? 10` at game.js:9811 (one line, nothing else in game.js or any other game-logic file changed). `0` is now honoured (zero knockback); a missing/`undefined` push still falls back to the default 10; every other weapon sets a truthy push (airpush beam 1, dash beam 30, melee beam 38) and behaves exactly as before.
- Tests actually executed (Node.js, against the patched game.js):
  - `node --check game.js`: OK.
  - Behavioural harness replicating the exact patched line against stub enemy/boss objects on a patrol ledge (w0/w1 limits): 11 assertions, 11 passed / 0 failed — `push: 0` with vx>0 and vx<0 gives 0 px displacement (boss stays put, health untouched by the knockback path); airpush/dash/melee/normal-bullet pushes (1/30/38/15 px, both travel directions) unchanged; no `push` property / `push: undefined` still defaults to 10 px.
  - Scope of these tests: unit-level verification of the knockback computation only. They are NOT in-browser runs of the real game loop.
- Still pending (not executed): in-browser real-game-loop verification of Legendary vs a live boss, Legendary vs every enemy type + Hell/Level 26, and every item under "Not tested yet" below. The `push: 0` fix itself is code-verified and unit-tested, but no full gameplay session with Legendary active has been run.

## Tests actually executed (headless Chromium, real UI / real game loop)
- JS syntax check, all .js files: OK.
- i18n static audit: 589 keys, 5 values each, no duplicates, placeholder parity OK, 48 new keys (ms.*, boss.*, exit.out) complete.
- Missions: call / package (+15) / cat (+5) work; rewards never repeat, also after restart; saved inside the active profile; 10 corrupt storyMissions shapes sanitized; truncated save preserved as backup; 150 s timeout does not soft-lock; delivering at the timeout pays once.
- Profiles via the real UI: create, duplicate/empty/sanitized names, switch, rename, delete, Continue; data fully independent; no global mission storage.

## Open / not yet verified
- Area boss (mboss) contact damage during the refill-protection window: not yet verified.
- Known/by design: the "missed call" echo is unconditional; the call auto-plays and cannot be ignored.

## Not tested yet
Boss bars/rounds/weak points/body damage, Legendary vs every enemy type + Hell/Level 26, exit scene, story / Continue / AIR PUSH discovery, phone/desktop/orientation layouts, RTL clipping, legacy save migration, PWA run-time behaviour, performance.
