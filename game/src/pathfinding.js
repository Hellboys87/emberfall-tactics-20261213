// Grid movement: Dijkstra over terrain costs (forest/hill cost 2, water
// and basalt block), plus Manhattan range helpers for attacks.

import { COLS, ROWS } from './config.js';
import { inBounds, moveCost } from './terrain.js';
import { unitAt, alive } from './units.js';

export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const key = (x, y) => y * COLS + x;

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Every tile `unit` can reach this phase. Allies may be passed through but
 * not stopped on; enemies block entirely. Returns a Map from tile key to
 * {x, y, cost, prev} where prev chains back to the start for path drawing.
 */
export function reachableTiles(state, unit) {
  const start = key(unit.x, unit.y);
  const best = new Map([[start, { x: unit.x, y: unit.y, cost: 0, prev: null }]]);
  const frontier = [{ x: unit.x, y: unit.y, cost: 0 }];
  while (frontier.length) {
    // Tiny board (108 tiles): a linear-scan priority queue is plenty.
    let bi = 0;
    for (let i = 1; i < frontier.length; i++) if (frontier[i].cost < frontier[bi].cost) bi = i;
    const cur = frontier.splice(bi, 1)[0];
    if (cur.cost > best.get(key(cur.x, cur.y)).cost) continue;
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const step = moveCost(state, nx, ny);
      if (step === Infinity) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.team !== unit.team) continue; // enemies block
      const cost = cur.cost + step;
      if (cost > unit.move) continue;
      const k = key(nx, ny);
      if (!best.has(k) || cost < best.get(k).cost) {
        best.set(k, { x: nx, y: ny, cost, prev: key(cur.x, cur.y) });
        frontier.push({ x: nx, y: ny, cost });
      }
    }
  }
  // Cannot end the move on an occupied tile (own start tile excepted).
  for (const [k, node] of best) {
    const occupant = unitAt(state, node.x, node.y);
    if (occupant && occupant !== unit) best.delete(k);
  }
  return best;
}

/** Reconstruct the tile-by-tile path to a reachable node, start included. */
export function pathTo(reachable, x, y) {
  const path = [];
  let node = reachable.get(key(x, y));
  while (node) {
    path.unshift({ x: node.x, y: node.y });
    node = node.prev === null ? null : reachable.get(node.prev);
  }
  return path;
}

/** All tiles whose Manhattan distance from (x, y) lies in [min, max]. */
export function tilesInRange(x, y, min, max) {
  const out = [];
  for (let ty = Math.max(0, y - max); ty <= Math.min(ROWS - 1, y + max); ty++) {
    for (let tx = Math.max(0, x - max); tx <= Math.min(COLS - 1, x + max); tx++) {
      const d = manhattan(x, y, tx, ty);
      if (d >= min && d <= max) out.push({ x: tx, y: ty });
    }
  }
  return out;
}

/** Living units of `team` that `unit` could target from tile (fx, fy). */
export function targetsFrom(state, unit, fx, fy, range) {
  return state.units.filter((u) => {
    if (!alive(u)) return false;
    const wantTeam = unit.healer ? unit.team : (unit.team === 'player' ? 'enemy' : 'player');
    if (u.team !== wantTeam) return false;
    if (unit.healer && u === unit) return false;
    const d = manhattan(fx, fy, u.x, u.y);
    return d >= range.min && d <= range.max;
  });
}
