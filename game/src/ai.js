// Enemy AI. For each ash unit it searches every reachable tile × every
// player in range from there and scores the strike by expected value:
// damage dealt, a fat bonus for a kill, extra weight on wounded or
// high-value targets (cleric/mage), minus the expected counter damage.
// If nothing is in reach it advances toward the nearest player, preferring
// cover (forest/fort/hill) and avoiding tiles where it would be surrounded.

import { reachableTiles, manhattan } from './pathfinding.js';
import { rangeAt, terrainAt } from './terrain.js';
import { forecast } from './combat.js';
import { playersOf, alive } from './units.js';

const CLASS_VALUE = { cleric: 14, mage: 12, archer: 10, knight: 8 };

/**
 * Plan one enemy's whole activation.
 * Returns { path: [{x,y}...], target: unit|null } — path includes the
 * start tile; target null means "move only" (or hold position).
 */
export function planEnemyTurn(state, unit) {
  const reach = reachableTiles(state, unit);
  const players = playersOf(state);
  let best = null;

  for (const node of reach.values()) {
    const range = rangeAt(state, unit, node.x, node.y);
    for (const target of players) {
      const d = manhattan(node.x, node.y, target.x, target.y);
      if (d < range.min || d > range.max) continue;
      const score = strikeScore(state, unit, node, target);
      if (!best || score > best.score) best = { score, node, target };
    }
  }
  if (best) return { reach, dest: best.node, target: best.target };

  // Nothing in range: close the distance to the nearest player. Ties go to
  // the tile with the best cover, then the cheapest move.
  let advance = null;
  for (const node of reach.values()) {
    const nearest = Math.min(...players.map((p) => manhattan(node.x, node.y, p.x, p.y)));
    const tile = terrainAt(state, node.x, node.y);
    const coverBonus = tile.cover / 10 + tile.defense;
    // Don't walk into a pocket where three players can hit back next phase.
    const threats = players.filter(
      (p) => manhattan(node.x, node.y, p.x, p.y) <= p.move + p.maxRange,
    ).length;
    const score = -nearest * 10 + coverBonus - Math.max(0, threats - 2) * 6 - node.cost * 0.1;
    if (!advance || score > advance.score) advance = { score, node };
  }
  return { reach, dest: advance.node, target: null };
}

function strikeScore(state, unit, node, target) {
  // Forecast as if the unit already stood on the candidate tile.
  const savedX = unit.x, savedY = unit.y;
  unit.x = node.x; unit.y = node.y;
  const f = forecast(state, unit, target);
  unit.x = savedX; unit.y = savedY;

  const expected = (f.dmg * f.hit) / 100;
  let score = expected * 2;
  if (f.dmg >= target.hp) score += 40 + (f.hit / 100) * 30; // secure the kill
  score += (1 - target.hp / target.maxHp) * 12;              // finish the wounded
  score += CLASS_VALUE[target.classKey] || 8;                // hunt supports first
  if (f.counter) {
    const counterExpected = (f.counter.dmg * f.counter.hit) / 100;
    score -= counterExpected * 1.4;
    if (f.counter.dmg >= unit.hp) score -= 35;               // don't suicide
  }
  const tile = terrainAt(state, node.x, node.y);
  score += tile.cover / 12 + tile.defense;                   // end in cover
  if (unit.boss) score += 4;                                 // the Warden presses
  return score;
}

/** Living enemies that still owe an activation this phase. */
export function pendingEnemies(state) {
  return state.units.filter((u) => u.team === 'enemy' && alive(u) && !u.hasActed);
}
