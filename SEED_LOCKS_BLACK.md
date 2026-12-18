# Seed screen, locked modes, black backgrounds, new contact link

- Story button ("لعب فردي (قصة)") now opens a Seed screen. Typed text is hashed to a 32-bit number; every story level is built from (seed, level number), so the same seed gives the same world. Empty box -> a random 9-digit seed is written into the box and used. The seed is saved (save field `storySeed`) and "Continue" re-uses it. Other modes stay random (resetModeFlags clears the run seed).
- All modes except Story (and Continue, which resumes the story) are locked until level 30 is finished. New save flag `storyCompleted`, set at the victory screen. Old saves that already had Time Attack unlocked count as finished. Locked buttons show a lock, are greyed out and shake when tapped (capture-phase guard, also covers the rooms button wired in mp-lobby.js).
- Every background is pure black: CSS screens/overlays/container, theme-color, manifest, canvas sky, world-map canvas. Only the faint stars / city skyline silhouettes stay drawn on top of the black.
- Contact link changed to https://www.tiktok.com/@1_obito_uchiha_08?is_from_webapp=1&sender_device=pc
- New i18n keys (5 languages): seed.title, seed.sub, seed.placeholder, seed.start, seed.last, mode.lockHint, vic.modesUnlocked. sw.js cache v66.

Tested headless: seed determinism (same seed identical in a new session, different seed differs), gates still generated under a seed, Continue re-arms the saved seed, all 8 modes locked on a fresh save and unlocked after victory / for old finished saves, locked taps do nothing, canvas pixel black. Not tested: real phones.
