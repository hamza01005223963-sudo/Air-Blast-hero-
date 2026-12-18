# Phase 3+4 — Save Profiles (v22.12)
Keys: abh_profiles_index, abh_profile_<id>, abh_active_profile (last used, pre-select only), abh_device_settings (sound/vibration/touch, shared),
sessionStorage abh_enter_profile (hand-off). A profile is chosen on the profile screen -> page reloads -> memory starts clean for that player;
the active id never changes inside a page lifecycle, so data can't leak/write across profiles. Legacy key airBlastHero_save_v2 is migrated once
(backup airBlastHero_save_v2_backup_pre_profiles, flag abh_legacy_migrated) and left untouched.
Name rules: trimmed, whitespace collapsed, control chars and < > removed, max 20, case-insensitive unique, non-empty.
Debug hook (?debug=1): window.__debugSave {get, write, activeId}. sw.js cache 22.12. 26 new i18n keys (prof.*) x 5 languages.
