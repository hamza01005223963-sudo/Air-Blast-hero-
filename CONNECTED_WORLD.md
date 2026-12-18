# Connected world — levels 1..30 play as one continuous world

What the player sees: no loading, no fade, no results screen. The next region is visible ahead, you walk into it, the HUD switches to "Region n/30 - name", and you can walk back too. Health carries over (+50% of max when entering a NEW region), energy is refilled.

How it works (so nothing else had to be rewritten): the player always lives inside ONE active segment (the old level object), so physics, AI, bosses, checkpoints, gems and saves are untouched. The neighbouring segments are only drawn (frozen) beside it. Crossing the boundary swaps the segment objects and shifts player + camera by the segment length, so the picture does not move. Segments are cached for the run, so walking back shows the same layout and clearing a region never pays twice.

Rules
- A segment is "cleared" when you reach its flag line (rewards, medal, unlock and save happen then, once). A mini-boss alive keeps the exit sealed, as before.
- Right/left edges open only toward a neighbour that exists; otherwise they are walls like before.
- The next segment is built once you are 35% through the current one (build time measured at ~1 ms, so no hitch).
- Unchanged on purpose: practice, time attack, survival, hardcore and multiplayer keep their own flow; THE HELL (level 13) and the level-26 gauntlet are still entered by falling/dying there, and those arenas are not part of the connected world. Dying and pressing Retry reloads that region (the neighbours reconnect afterwards).
- Not connected yet: the story intro (Area 1 -> Area 2 -> Level 1) is still a quick hard load.

Tunables: WORLD_SEGMENT_HEAL, WORLD_BUILD_AT (next to loadLevel in game.js). New i18n key hud.world (5 languages). sw.js cache v64.

Tested (headless): crossing 1->2 with frame-to-frame screen jump measured (0px), walking back (same layout, no double reward), sealed exit on level 5, every boundary 1->30 walked automatically, death/retry, THE HELL entry on 13, planner view near a boundary, practice mode unchanged, full automated run prologue -> level 1, regression suites (discovery 24, Air Push 20, routing 10, touch response). Not tested: real phones, boss fights end to end on levels 10/20/30.
