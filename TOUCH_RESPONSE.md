# Touch response tuning (phones)

Measured first: touch -> Air Blast effect takes ~8ms (one frame) even with the CPU throttled 4x, so the button code itself was not the delay.
What actually made controls feel late on phones, and what changed:

1. Frame time (heavy scenes on weaker phones). Canvas pixel ratio now adapts on touch devices while playing: if the average stays under ~45fps for ~3-4s it steps 2 -> 1.5 -> 1.25 -> 1 (down only, remembered in localStorage "airBlastHero_dprCap"). Fast phones and desktop are never touched. Headless test with the CPU throttled 6x: city scene 31fps -> 46fps.
2. Early taps were dropped. A tap on Air Blast / Dash / Air Push up to INPUT_BUFFER (0.15s) before its cooldown ends is now kept and fires the instant it ends. Earlier taps are still dropped as before.
3. Eased movement. On touch only (and never in multiplayer): horizontal response TOUCH_MOVE_ACCEL 16 (was 10) and Air Blast thrust ramp TOUCH_BLAST_EASE 9 (was 5). Desktop keeps 10 / 5. Measured: 90% walking speed in ~127ms instead of ~212ms; Air Blast vertical speed 130ms after the press -638 instead of -404.
4. Joystick base no longer glides 80ms behind the finger (CSS transition on left/top removed).

Tunable constants: INPUT_BUFFER, TOUCH_MOVE_ACCEL, TOUCH_BLAST_EASE (next to the AIRPUSH constants in game.js); DPR_STEPS and the 0.022s threshold in adaptResolution().
sw.js cache v62.
Not tested: real phones (all numbers above are headless Chromium with emulated touch and throttled CPU).
