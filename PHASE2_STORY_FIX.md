# Phase 2 — Story fix (v22.11)
- New save fields: storyIntroCompleted (bool), storyProgress {stage, x}. SAVE_VERSION 3 -> 4 (backup key airBlastHero_save_v2_backup_pre_v4).
- Stages (forward only): a1_start, a1_ruined, a1_facility, a1_discovered, a2, done.
- airPushUnlocked is now only an ability flag. Routing (Story + Continue) uses storyIntroCompleted + storyProgress.
- Migration: intro counts as done only if tutorialDone && airPushUnlocked; airPush-only saves resume at end of Area 1.
- Scenes 1-3 (short cinematic) replay if the game is closed during them; scene 4+ resumes at a checkpoint.
- New i18n key mode.continueIntro (5 languages). sw.js cache 22.11.
