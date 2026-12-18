# Final report — Air Blast Adventure v22.12 (Story fix + Save Profiles)

## Problems found
1. Story routing used airPushUnlocked (an ability) to decide whether the intro is needed -> leaving after the Air Push scene skipped the rest of Area 1 and the intro never replayed.
2. Intro scene progress was never saved (memory only).
3. tutorialDone was the only "intro finished" signal and Continue bypassed an unfinished intro.
4. One shared save key + one global saveData for all players.

## Files changed
game.js, index.html, i18n.js, style.css, sw.js (cache 22.12). New: docs/PHASE1_ANALYSIS.md, PHASE2_STORY_FIX.md, PHASE3_4_SAVE_PROFILES.md, this report.

## Story (Phase 2)
storyIntroCompleted + storyProgress {stage, x}; stages a1_start, a1_ruined, a1_facility, a1_discovered, a2, done (forward only).
Story and Continue both resume an unfinished intro from the checkpoint. Scenes 1-3 (about 20 s cinematic) replay if closed during them.

## Save Profiles (Phase 3-5)
Keys: abh_profiles_index, abh_profile_<id>, abh_active_profile, abh_device_settings (sound/vibration/touch shared). SAVE_VERSION 4.
A profile is chosen on the profile screen -> sessionStorage hand-off -> page reload -> clean memory. Active id is fixed for the page's life.
writeSave refuses when no profile is active or the profile was deleted elsewhere. Legacy save migrated once (backup *_backup_pre_profiles,
flag abh_legacy_migrated), legacy key left untouched. Corrupt profile -> flagged, confirm dialog, raw copy kept. Corrupt/missing index -> rebuilt.

## Tests executed (real Chromium, Playwright) — 36 profile checks, 18 story checks, 11 migration/safety/completion checks, all PASS
Multi-player isolation, story resume (Continue + Story), Air Push without skipping, legacy migrations (full, partial, corrupt, idempotent x3,
index deleted), blank-name/duplicate/long names, delete cancel/confirm, rename, damaged profile, no profiles, reload, deleted-in-other-tab.
## Not tested
Real touch device / Safari / Firefox; Area 2 played by hand (its scripted gates were skipped with a debug-only hook, the end-of-intro code path itself ran);
service-worker update behaviour in an installed PWA; very large saves / full-quota storage; multiplayer (mp*.js) with profiles.
## Remaining notes
- Switching profile reloads the page (intentional, guarantees isolation).
- Profile screen has no language picker (language is device-wide, set from the menu settings).
- Debug-only hooks exist only with ?debug=1.
