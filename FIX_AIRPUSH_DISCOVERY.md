# Fix — Air Push discovery scene can no longer be skipped or auto-unlocked

## Rules now enforced
1. Monster closes in -> usual freeze + "press to survive" prompt (variant "monster").
2. Monster died early / was removed -> alternative freeze prompt (variant "surge"): the dormant energy builds up and asks to be released. Same button, new text (story.s8.surge / story.s8.awakenedSurge, 5 languages).
3. Air Push is unlocked ONLY by the player's own press during the prompt: executeFirstSuperAirPush() refuses to run unless the prompt is active, and nothing else sets saveData.airPushUnlocked (removed from both yellow-flag handlers).
4. Reaching the end of the street (the exit flag) before discovering it pulls the player back and starts the discovery prompt instead of skipping to Area 2. The old guard at x=3420 now starts the prompt too.
5. Unlock is written to the save at the moment of the press; it survives reloads (Story then resumes in Area 2).

## Small hardening that came with it
- 0.7s arming delay after the prompt appears, and keyboard auto-repeat of R is ignored while it is up, so a key that is already held cannot skip the scene.
- The four window.__* test helpers (one of them unlocked Air Push from the console) now exist only with ?debug=1.
- sw.js cache bumped to v61.

## Tested (headless Chromium)
monster close / early death / end-of-street skip (both entry paths) / reload after unlock / reload during prompt / held-key and instant-press cases / debug hooks hidden / full automated playthrough to Level 1 / Air Push regression suite (20) / i18n 515 keys x 5 languages.

## Not tested
Real touch device, sound, balance feel.
