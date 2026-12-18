# Weapon progression, finite ammo, laser battery (v22.6)

Order and unlock (a weapon is usable from the level after you clear the previous one; banner "New weapon" shows):
1. Sword - level 1 (never runs out)
2. Machine gun - level 4
3. Shotgun - level 10
4. Laser - level 18
The switch button (and keys 1-4 / Q) only exists once 2+ weapons are unlocked. Keys: 1 sword, 2 gun, 3 shotgun, 4 laser. Finishing the story or the legendary seed unlocks all.

Ammo (per region, refilled whenever the region is built fresh, kept while you walk back and forth):
- Machine gun: 150 + 6*level rounds, fires ~14/s (GUN_FIRE_INTERVAL).
- Shotgun: 12 + level/2 shells.
- Region 30 also has 12 ammo crates (+40 rounds, +6 shells each).
- Laser: no ammo. Battery 0-100 % shown under the energy bar, drains LASER_BATTERY_PER_SEC (4 %/s of beam). The first battery (100 %) lies near the start of the first region >= 18 you enter until found; after that every region >= 18 has 2 refill batteries (+35 %, BATTERY_REFILL). Saved: laserBattery, laserBatteryFound.
Tutorial / story prologue keep their scripted machine gun. Multiplayer: unchanged (gun, unlimited).
Tunables are next to WEAPON_ORDER in game.js.
