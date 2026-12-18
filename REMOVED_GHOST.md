# Ghost rival removed

The best-run ghost (recording, saving, replay sprite, "you are ahead" toast, "new ghost record" lines) is gone:
- game.js: whole engine block, its hooks in loadLevel / connected-world swap / survival / level complete / update / draw.
- i18n.js: keys vic.ghost, lc.ghost, msg.ahead removed (5 languages).
- encyclopedia.js: the sentences that mentioned the ghost reworded (5 languages).
- index.html: unused ghostRecordText line removed. (The element id victoryGhostText stays: it is reused for the hardcore victory line.)
Old recordings that may exist in a browser (localStorage key airBlastHero_ghosts_v1) are simply never read or written again; they are harmless and can be cleared from the browser's site data.
sw.js cache v65.

# How the world is generated (measured)
Today every region is built randomly each time it is built: building level 5 twice gives two different layouts. Inside one run a region is cached, so walking back shows the same layout. Dying (health 0) and pressing Retry rebuilds that region (new layout); falling into a pit respawns at the last checkpoint in the SAME layout. The generator already supports a fixed seed (same seed -> identical layout, verified), so a fixed world is a small change if wanted.
