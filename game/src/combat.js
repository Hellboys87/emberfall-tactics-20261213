// Combat rules: damage forecasts, attack resolution with counters,
// class abilities (Shield Bash / Volley / Fireball / Bless) and the
// status effects they leave behind (Stun, Burn, Bless).

import { terrainAt, rangeAt } from './terrain.js';
import { manhattan } from './pathfinding.js';
import { effectiveAtk, alive } from './units.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Forecast a basic attack from the attacker's current tile. Pure: the UI
 * shows exactly these numbers in the preview, and resolution rolls against
 * them. `counter` is the defender's reply forecast, or null when the
 * defender cannot reach the attacker (or is a healer).
 */
export function forecast(state, attacker, defender) {
  if (attacker.healer) {
    return { heal: attacker.atk, hit: 100, crit: 0, counter: null };
  }
  const atkTile = terrainAt(state, attacker.x, attacker.y);
  const defTile = terrainAt(state, defender.x, defender.y);
  const highBonus = atkTile.high && attacker.maxRange > 1;
  const dmg = Math.max(1, effectiveAtk(attacker) + (highBonus ? 2 : 0) - defender.def - defTile.defense);
  const hit = clamp(attacker.hit + (highBonus ? 10 : 0) - defTile.cover, 30, 100);
  let counter = null;
  if (!defender.healer) {
    const r = rangeAt(state, defender, defender.x, defender.y);
    const d = manhattan(attacker.x, attacker.y, defender.x, defender.y);
    if (d >= r.min && d <= r.max) {
      const cHigh = defTile.high && defender.maxRange > 1;
      counter = {
        dmg: Math.max(1, effectiveAtk(defender) + (cHigh ? 2 : 0) - attacker.def - atkTile.defense),
        hit: clamp(defender.hit + (cHigh ? 10 : 0) - atkTile.cover, 30, 100),
        crit: defender.crit,
      };
    }
  }
  return { dmg, hit, crit: attacker.crit, counter };
}

/**
 * Resolve one strike. Returns an event list the caller animates/logs:
 * {type:'hit'|'miss'|'crit'|'heal', unit, amount}. `rng` is injectable so
 * screenshot demo states stay deterministic.
 */
export function resolveStrike(state, attacker, defender, rng) {
  const f = forecast(state, attacker, defender);
  if (attacker.healer) {
    const healed = Math.min(f.heal, defender.maxHp - defender.hp);
    defender.hp += healed;
    return [{ type: 'heal', unit: defender, amount: healed }];
  }
  const events = [rollHit(rng, attacker, defender, f)];
  // Counterattack: only if the defender survived and can reach back.
  if (alive(defender) && f.counter) {
    events.push(rollHit(rng, defender, attacker, f.counter, true));
  }
  return events;
}

function rollHit(rng, attacker, defender, f, isCounter = false) {
  if (rng() * 100 >= f.hit) {
    return { type: 'miss', unit: defender, attacker, amount: 0, counter: isCounter };
  }
  const crit = rng() * 100 < f.crit;
  const amount = crit ? Math.round(f.dmg * 1.5) : f.dmg;
  defender.hp = Math.max(0, defender.hp - amount);
  defender.flash = 0.35;
  return { type: crit ? 'crit' : 'hit', unit: defender, attacker, amount, counter: isCounter };
}

/**
 * Ability targeting rules per class. `mode` tells the input layer what a
 * click means: 'enemy' (single foe), 'ally' (single friend), 'tile'
 * (ground target with cross-shaped area of effect).
 */
export const ABILITIES = {
  knight: { mode: 'enemy', min: 1, max: 1 },
  archer: { mode: 'tile', min: 2, max: 4 },
  mage: { mode: 'tile', min: 1, max: 3 },
  cleric: { mode: 'ally', min: 0, max: 2 },
};

/** Cross-shaped area (centre + 4 neighbours) around a tile. */
export function crossArea(x, y) {
  return [
    { x, y }, { x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 },
  ].filter((t) => t.x >= 0 && t.y >= 0 && t.x < 12 && t.y < 9);
}

/**
 * Resolve a class ability. `target` is a unit (knight/cleric) or a tile
 * {x, y} (archer/mage). Area abilities never miss and never draw counters,
 * but they also hit nobody outside the cross — positioning is the skill.
 */
export function resolveAbility(state, unit, target, rng) {
  const events = [];
  if (unit.classKey === 'knight') {
    // Shield Bash: reduced damage, guaranteed stun on a hit.
    const f = forecast(state, unit, target);
    const bash = { dmg: Math.max(1, Math.round(f.dmg * 0.6)), hit: Math.min(95, f.hit + 5), crit: 0 };
    const ev = rollHit(rng, unit, target, bash);
    events.push(ev);
    if (ev.type !== 'miss' && alive(target)) {
      target.stun = 1;
      events.push({ type: 'stun', unit: target, amount: 0 });
    }
  } else if (unit.classKey === 'cleric') {
    target.bless = 2;
    events.push({ type: 'bless', unit: target, amount: 3 });
  } else {
    const scale = unit.classKey === 'mage' ? 0.8 : 0.7;
    for (const tile of crossArea(target.x, target.y)) {
      const victim = state.units.find(
        (u) => alive(u) && u.team !== unit.team && u.x === tile.x && u.y === tile.y,
      );
      if (!victim) continue;
      const defTile = terrainAt(state, victim.x, victim.y);
      const amount = Math.max(1, Math.round((effectiveAtk(unit) - victim.def - defTile.defense) * scale));
      victim.hp = Math.max(0, victim.hp - amount);
      victim.flash = 0.35;
      events.push({ type: 'hit', unit: victim, attacker: unit, amount, counter: false });
      if (unit.classKey === 'mage' && alive(victim)) {
        victim.burn = 2;
        events.push({ type: 'burn', unit: victim, amount: 0 });
      }
    }
    if (!events.length) events.push({ type: 'whiff', unit, amount: 0 });
  }
  return events;
}

/**
 * Start-of-phase upkeep for one side: fort healing, burn ticks, and
 * stun/bless countdowns. Returns events for floating text and the log.
 */
export function phaseUpkeep(state, team) {
  const events = [];
  for (const u of state.units) {
    if (!alive(u) || u.team !== team) continue;
    const tile = terrainAt(state, u.x, u.y);
    if (tile.heal && u.hp < u.maxHp) {
      const healed = Math.min(tile.heal, u.maxHp - u.hp);
      u.hp += healed;
      events.push({ type: 'heal', unit: u, amount: healed, source: 'fort' });
    }
    if (u.burn > 0) {
      u.burn--;
      u.hp = Math.max(0, u.hp - 3);
      u.flash = 0.35;
      events.push({ type: 'burnTick', unit: u, amount: 3 });
    }
    if (u.bless > 0) u.bless--;
  }
  return events;
}
