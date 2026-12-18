# Merge Phase 2 — Missions + choices + persistence (v22.15, in progress)
- v22.14 game.js delta applied onto v22.12 (all 34 hunks, incl. removal of the Legendary boss "merge"; user decision).
- Legendary now HURTS bosses on touch: flat 40 dmg every 0.4 s (LEGEND_BOSS_TOUCH_DMG/GAP), via a real friendly hit so bars/refills/death/exit scene share the bullet code path. Applies to the final boss and area bosses (mboss).
  Hell / Level-26 bosses are not touched by Legendary any more (they used to be merged).
- New save field saveData.storyMissions {call 0|2, pkg 0|1|2, cat 0|1}; sanitized on load; defaults safe; SAVE_VERSION stays 4 (additive field).
  Rewards (15 / 5 coins) are paid exactly once per profile (flag set before the reward, written immediately).
- Resume (Continue/Story) restores Sobhy/cat consequences from the active profile. Mission UI hidden outside the playing state.
- i18n: +35 keys x5 (ms.*, boss.*, exit.out), pu.b.legend rewritten (old legend.merge/mergeTag keys kept, now unused). CSS additive. sw cache 22.15.
- Known: the "missed call" echo is unconditional (as in v22.14).
