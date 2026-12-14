// Unit construction and small queries over the unit list.

import { CLASSES } from './config.js';

let nextId = 1;

/** Build a fresh unit from a class key at a spawn tile. */
export function makeUnit(classKey, x, y, name) {
  const c = CLASSES[classKey];
  return {
    id: nextId++,
    classKey,
    name,
    team: c.team,
    x, y,
    // Render position in tile units; lags behind x/y while animating.
    px: x, py: y,
    hp: c.hp, maxHp: c.hp,
    atk: c.atk, def: c.def, move: c.move, spd: c.spd,
    minRange: c.minRange, maxRange: c.maxRange,
    hit: c.hit, crit: c.crit,
    healer: !!c.healer, boss: !!c.boss,
    hasMoved: false, hasActed: false,
    // Status timers in rounds remaining; 0 = inactive.
    burn: 0, stun: 0, bless: 0,
    flash: 0, // white hit-flash timer for the renderer
  };
}

export function spawnLevel(level) {
  const units = [];
  for (const [cls, x, y, name] of level.players) units.push(makeUnit(cls, x, y, name));
  for (const [cls, x, y, name] of level.enemies) units.push(makeUnit(cls, x, y, name));
  return units;
}

export const alive = (u) => u.hp > 0;
export const playersOf = (state) => state.units.filter((u) => u.team === 'player' && alive(u));
export const enemiesOf = (state) => state.units.filter((u) => u.team === 'enemy' && alive(u));

export function unitAt(state, x, y) {
  return state.units.find((u) => alive(u) && u.x === x && u.y === y) || null;
}

/** A player unit is spent once it has both moved and acted (or waited). */
export const isSpent = (u) => u.hasMoved && u.hasActed;

/** Effective attack including the Bless bonus. */
export const effectiveAtk = (u) => u.atk + (u.bless > 0 ? 3 : 0);

export function classOf(unit) {
  return CLASSES[unit.classKey];
}

/** Turn-order panel order: fastest first, players win ties. */
export function initiativeOrder(state) {
  return state.units
    .filter(alive)
    .slice()
    .sort((a, b) => b.spd - a.spd || (a.team === b.team ? a.id - b.id : a.team === 'player' ? -1 : 1));
}
