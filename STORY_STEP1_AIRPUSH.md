# Story Intro (Scenes 1–9) + Air Push Discovery + Open World Foundation

## Status
Implemented and verified via automated syntax/i18n checks (`node --check`, 506 keys × 5 languages) and headless Chromium (Selenium) on both desktop (`960x540`) and mobile portrait (`390x844`).

## Summary of Changes
1. **Air Push Story Unlock (`game.js`):**
   - Changed `AIRPUSH_DEV_UNLOCK` from `true` to `DEBUG` (`?debug=1`), so normal new players start with `Air Push` locked (`saveData.airPushUnlocked === false`) until they discover it in Scene 8 of the Story Intro, while developer testing via `?debug=1` remains available.
2. **9-Scene Cinematic & Interactive Story Prologue (`game.js`):**
   - **Scene 1 (Peaceful Modern City):** Intact buildings, neon shopfronts (`METRO CAFE`, `NOVA MART`, `CITY BOOKS`, `PLAZA TOWER`, etc.), glass windows, parked cars, and walking civilians. Player can move and explore freely with zero monsters or destruction.
   - **Scene 2 (Anomaly & Explosion):** Strange tremors and violet/cyan energy light emanate from the Research Facility ahead, followed by a massive explosion, screen shake, shattering storefront glass, flying debris, dust, and an expanding shockwave that knocks the hero unconscious as the screen fades to darkness.
   - **Scene 3 (Mandatory Logo Cutscene — `AIR BLAST / ADVENTURE`):** Plays directly after the hero loses consciousness and before waking up in the ruined street, on a dark background with glowing blue/purple energy particles and flashes, smooth Fade-In, energy pulse, and automatic Fade-Out into Scene 4 (no menu screen, no button prompt, no page reload).
   - **Scene 4 (Awakening in Ruined Street):** Hero wakes up in the exact same street, now devastated (shattered storefronts, glass shards, damaged cars, dark crimson/purple sky, non-gory unconscious civilians, gradual blur clearing), and regains full control automatically.
   - **Scene 5 (Exploring the Ruined City):** Environmental cues (distant facility energy dome, warning signs `RESEARCH LAB ➔`, smoke/ash) guide the player naturally toward the Research Facility.
   - **Scene 6 (Research Facility Perimeter):** Surrounded by a perimeter fence with a clear warning sign `⚠️ RESEARCH FACILITY — NO TRESPASSING` and a damaged breach in the fence that the player walks through naturally.
   - **Scene 7 (First Monster Encounter):** A mutated monster (`chaser`) appears inside the facility courtyard with visual/audio danger cues, balanced so it cannot instakill a learning player.
   - **Scene 8 (Air Push Discovery):** When the monster closes in (or if defeated from afar), the hero instinctively unleashes the real `tryAirPush()` radial shockwave, triggering a brief 0.45s dramatic pause, unlocking `saveData.airPushUnlocked = true` and persisting via `writeSave()`, revealing the green `#airPushBtn` touch button, and displaying tutorial hints explaining `R` / the green button and its `25` energy cost (`2.5s` cooldown).
   - **Scene 9 (Yellow Flag & Auto-Transition):** Reaching the yellow flag at the end of Area 1 saves progress, plays visual/audio confirmation, and automatically transitions the player to **Connected Area 2 (Eastern Lab Perimeter)**, which in turn connects to Sector 1 (Level 1).
3. **Open World Foundation & Connected World Map (`index.html`, `style.css`, `game.js`, `i18n.js`):**
   - Added the `🗺️` World Map button in the HUD (`#worldMapBtn`, keyboard shortcut `M`) and `#worldMapOverlay` showing discovered regions, yellow checkpoint flags, secret/ability-gated side paths, and dark/shrouded undiscovered regions.
   - Added visual rendering for mid-level yellow checkpoint flags (`drawCheckpoints()`).
   - Bumped `sw.js` cache version from `v54` to `v55`.
