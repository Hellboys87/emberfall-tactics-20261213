// Terrain helpers: parse a level's glyph map and answer rule questions
// about a tile (movement cost, cover, healing, high ground).

import { COLS, ROWS, TERRAIN, GLYPH_TO_TERRAIN } from './config.js';

/** Parse glyph rows into a flat array of terrain keys, row-major. */
export function parseMap(rows) {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      tiles.push(GLYPH_TO_TERRAIN[rows[y][x]] || 'plain');
    }
  }
  return tiles;
}

export function inBounds(x, y) {
  return x >= 0 && y >= 0 && x < COLS && y < ROWS;
}

export function terrainKeyAt(state, x, y) {
  return state.tiles[y * COLS + x];
}

export function terrainAt(state, x, y) {
  return TERRAIN[terrainKeyAt(state, x, y)];
}

/** Movement points needed to enter a tile (Infinity when impassable). */
export function moveCost(state, x, y) {
  return terrainAt(state, x, y).cost;
}

export function isPassable(state, x, y) {
  return inBounds(x, y) && moveCost(state, x, y) !== Infinity;
}

/**
 * Effective attack range of a unit standing at (x, y): ranged units on a
 * Cinder Hill reach one tile farther. Melee range never grows.
 */
export function rangeAt(state, unit, x, y) {
  const bonus = terrainAt(state, x, y).high && unit.maxRange > 1 ? 1 : 0;
  return { min: unit.minRange, max: unit.maxRange + bonus };
}

/** Short human summary used by the legend and tile inspector. */
export function terrainSummary(key) {
  const t = TERRAIN[key];
  const bits = [];
  bits.push(t.cost === Infinity ? 'impassable' : `move cost ${t.cost}`);
  if (t.cover) bits.push(`-${t.cover}% enemy hit`);
  if (t.defense) bits.push(`+${t.defense} defense`);
  if (t.heal) bits.push(`heals ${t.heal} HP/round`);
  if (t.high) bits.push('ranged: +1 range, +10 hit, +2 dmg');
  return bits.join(' · ');
}
