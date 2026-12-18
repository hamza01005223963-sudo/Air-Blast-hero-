# Fix — players without Air Push are no longer locked out

Air Push is only ever unlocked by the discovery scene in Area 1 (by the player's own press). The Story button used to send anyone with `tutorialDone` straight to Level 1, so saves from before the story intro could never get it.

Story button now:
- no Air Push yet (new player OR old save) -> intro, Area 1 (discovery scene), then Area 2, then Level 1
- Air Push unlocked, tutorial not finished -> resume in Area 2
- both done -> Level 1
Progress (unlocked level, coins, ...) is never touched; Continue still loads the saved level.

Left unchanged on purpose (both marked as deliberate in the code): invisible exit flag (drawGoal: "invisible per user request") and the scene-8 blast that destroys the first monster.
sw.js cache v63. Tested: 10 routing cases, discovery suite (24), Air Push suite (20), full automated run to Level 1.
