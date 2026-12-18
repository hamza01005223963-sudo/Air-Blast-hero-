# Merge Phase 1 — Analysis (no code changed)

Base = v22.12 FINAL (byte-identical to the delivered FINAL). Source = v22.14 missions.
v22.14 was built on top of the ORIGINAL v22.10 (not on v22.12), so it does NOT contain Save Profiles. The true feature delta was isolated
by diffing v22.10 -> v22.14 (game.js 34 hunks / 487 lines, i18n.js 39 lines, style.css 13 lines, sw.js cache name only, index.html + all assets: no change).
No new image/audio/data files exist in v22.14 (everything is canvas-drawn + i18n). Nothing else needs copying.

## Feature delta found in v22.14 (by reading the code)
A. Intro missions (Area 1 / Scene 1): `story.m` state, NPCs Sobhy + Um Karim, street cat, Yousef call (5 dialogue lines),
   package (+15 coins), cat (+5 coins), HUD panel #storyMissions, dialog box #storyDialog, anomaly (explosion) now waits until all 3 errands are done (or 150 s).
   clampMaxX 1320 -> 1580 so the street is long enough.
B. Echoes after the explosion: wake-up "11 missed calls — Yousef" (always shown), Sobhy appears again (different line if package delivered),
   cat follows (if petted) or runs away (if not).
C. Boss system: final boss 3 bars (1200 each), area bosses 2 bars (hp x1.3), harder rounds, weak points (x2.5 / body x0.6), glowing marker, hint text, refill invulnerability.
D. Exit scene after the final boss: enemies vanish, forced walk to a glowing door, white fade, then triggerLevelComplete (guarded by levelGen).
E. i18n: ~35 new keys x 5 languages (boss.round/weakHint/weakHit, exit.out, ms.*).

## Findings that need a decision / adaptation
1. v22.14 REMOVES the Legendary "boss merge" mechanic (and changes pu.b.legend text, deletes legend.merge/mergeTag keys). It is not in the requested list and
   the rules forbid deleting base features -> merge keeps it (those 6 hunks are excluded). Boss lives/weak-spot code is compatible with it.
2. Mission state lives only in `level.story.m` (memory). Required by the brief: persist per active profile -> new `saveData.storyMissions`
   (call/pkg/cat, safe defaults, sanitized on load), rewards granted exactly once per profile, restored on Story resume (a1_ruined etc.).
3. The "missed call" echo in v22.14 is unconditional (the call is auto-played, it cannot be ignored). Ported as is; will be reported.
4. Boss rounds are not persisted (boss is rebuilt on level reload) -> no conflict with save/profile data. Exit scene needs a guard so it cannot start from a loaded save/level restart.

## Merge method
Filtered patch (patches/game_filtered.diff: 28 of 34 hunks) applied onto v22.12 game.js; dry-run: all 28 apply (2 with small fuzz, to be reviewed).
Excluded hunks: Legend-merge removal x6. i18n/css: additive only. sw.js: cache bump only.
