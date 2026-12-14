# Emberfall Tactics

[![make.fun bounty](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Hellboys87/emberfall-tactics-20261213/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Hellboys87/emberfall-tactics-20261213/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

A complete turn-based tactics game in the browser: four hearth-guard heroes
hold a 12×9 ember-and-ash grid against the ash-pack — and, on the second
map, against the Ember Warden itself. Pure static HTML/CSS/JS with canvas
vector art, zero dependencies, zero network requests.

![Emberfall Tactics mid-battle](screenshots/1-cover.jpg)

## The battle

- **Four hero classes**, each with its own silhouette and special move:
  Knight (Shield Bash — damage + Stun), Archer (Volley — cross-shaped AoE
  at range 2–4), Mage (Fireball — AoE + Burn), Cleric (mend allies, Bless
  for +3 ATK).
- **Seven ash foes** across two maps: brutes, skirmishers, hexers, and the
  boss Ember Warden (46 HP, range 1–2, crown of flame).
- **Real tactics**: movement points with terrain costs (Dijkstra
  pathfinding), weapon-range outlines, a **damage forecast** showing exact
  damage / hit% / crit% / counterattack before you commit, misses, crits,
  counterattacks, and status effects (Burn, Stun, Bless).
- **Terrain that matters**: Ashwood cover (−20% enemy hit), Cinder Hills
  (ranged units +1 range, +10 hit, +2 damage), Hearth Fort (heals and
  armours its holder), meltwater and basalt block movement.
- **An AI that thinks**: ash units score every reachable tile × target by
  expected damage, kill security, target value (it hunts your cleric and
  mage), counterattack risk, and cover — then advance in formation when
  nothing is in reach.
- **Polish**: turn-order panel by speed, floating damage/MISS/CRIT text,
  hit flashes, ember particles, phase banners, battle log, victory/defeat
  screens with stats, and a second, harder map (heroes mend 40% between
  battles).

## How to play

Each hero may **move once** (blue tiles) and **act once** per phase, in any
order. Click a hero, click a blue tile to move, click a bracketed foe to
see the forecast, then confirm. Dimmed heroes are spent; end your phase
when everyone has acted (or press `E`).

| Input | Action |
|---|---|
| Click | Select / move / target |
| Right-click, `Esc` | Cancel |
| `Tab` | Next ready hero |
| `A` / `Q` | Attack / class ability |
| `Enter` | Confirm forecast or AoE |
| `W` / `Space` | Wait |
| `E` | End phase |

Combos to try: stun the Warden with Shield Bash, Bless the Knight before a
lethal swing, park the Archer on a hill for range 4, and Fireball a
clustered pack so Burn finishes what the blast started.

## Run it

Any static server works — the game is `game/index.html` plus ES modules:

```sh
cd game && python3 -m http.server 8080
# then open http://localhost:8080
```

Deterministic demo tableaux (used for the screenshots) are built in:
`?shot=1` cover mid-battle, `?shot=2` damage forecast, `?shot=3` enemy
phase, `?shot=4` victory. Add `&seed=N` to reseed the combat RNG.

## Source layout

One job per file under `game/src/`:

| File | Job |
|---|---|
| `config.js` | Board, terrain rules, class stats, both maps, palette |
| `terrain.js` | Map parsing, cover/defense/high-ground queries |
| `units.js` | Unit construction, initiative order, status helpers |
| `pathfinding.js` | Dijkstra movement over terrain costs, range tiles |
| `combat.js` | Forecasts, strikes + counters, abilities, upkeep |
| `ai.js` | Enemy target scoring and advance logic |
| `render.js` | Procedural terrain, unit silhouettes, overlays, effects |
| `ui.js` | Turn-order chips, unit card, forecast panel, log, legend |
| `input.js` | Mouse/keyboard → tiles and commands |
| `main.js` | State machine, phase flow, animation, demo shots |

`main.ts` (repo root) is the make.fun entry program: it copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` via the
vendored library in `vendor/`.

## License

MIT — see [LICENSE](LICENSE).

---

Entered on [make.fun](https://make.fun/r/9xcq3bkm) · ref `9xcq3bkm`
