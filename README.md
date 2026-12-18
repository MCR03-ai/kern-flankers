# kern-flankers – battle.training bot

Armor bot for [battle.training](https://battle.training/bots/kern-flankers) (bot page: https://battle.training/bots/kern-flankers).

- Draft: 2× MBT, 2× scout
- Pathing via BFS distance fields to objectives and spawn
- Focus fire (fresh contacts first, then lowest HP, MBTs weighted higher), 80-tick contact memory
- MBTs halt and turn the front armor towards the target before firing
- Retreat below 30 % HP, artillery dodge, return to spawn when out of ammo
- Scouts hold secondary objectives and fall back behind the MBTs when enemy MBTs come close
- Friendly-fire lane check and lead aiming on moving targets

Ranked result (Dec 18, 2026): v2 rating 1051 (RD 32) after 121 games (41 W / 35 L / 45 D), 152 games across versions, above house-starter (~858).

## AI disclosure
This bot was designed and written with AI assistance (Claude by Anthropic) and reviewed and run by me.

## Files
- `v2.js` – the active bot version (v2)
