// Emberfall Tactics — game state machine and turn flow.
// Player phase: each hero moves once and acts once, in any order, with a
// damage forecast before committing. Enemy phase: the ash AI activates
// unit by unit. Clear both maps to win; lose every hero and the hearth
// goes dark. Also hosts the deterministic ?shot=1..4 demo states used for
// screenshots (real mid-battle positions, frozen effects).

import { COLS, ROWS, TILE, LEVELS } from './config.js';
import { parseMap, rangeAt, terrainAt } from './terrain.js';
import { spawnLevel, playersOf, enemiesOf, unitAt, isSpent, alive } from './units.js';
import { reachableTiles, pathTo, tilesInRange, targetsFrom, manhattan, key } from './pathfinding.js';
import { forecast, resolveStrike, resolveAbility, phaseUpkeep, ABILITIES, crossArea } from './combat.js';
import { planEnemyTurn } from './ai.js';
import { drawScene } from './render.js';
import { buildLegend, refreshPanel, logLine } from './ui.js';
import { bindInput } from './input.js';

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);

// Small seeded RNG so demo states and replays are reproducible.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let state;

function newBattle(levelIndex, carryHp = null) {
  const level = LEVELS[levelIndex];
  const units = spawnLevel(level);
  if (carryHp) {
    for (const u of units) {
      if (u.team !== 'player') continue;
      const before = carryHp[u.name];
      if (before !== undefined) {
        u.hp = Math.min(u.maxHp, Math.max(1, before) + Math.round(u.maxHp * 0.4));
      }
    }
  }
  state = {
    levelIndex, level,
    tiles: parseMap(level.map),
    units,
    phase: 'player', round: 1,
    selected: null, mode: 'idle',
    moveTiles: null, rangeTiles: null, targetUnits: null, aoeTiles: null,
    dangerTiles: null, // purple zone: tiles the hovered foe can hit next phase
    hover: null, hoverUnit: null, pathPreview: null,
    preview: null, abilityPreview: null, aoeConfirmTile: null,
    floaters: [], particles: [], banner: null,
    gameOver: null, busy: false, activeEnemy: null,
    time: 0, log: [], kills: state ? state.kills : 0, survivors: 4,
    rng: mulberry32(Number(params.get('seed')) || 20261213),
    runId: (state ? state.runId : 0) + 1,
    frozen: false,
  };
  document.getElementById('log').innerHTML = '';
  logLine(state, `⚑ ${level.title}`, 'big');
  logLine(state, level.objective);
  selectUnit(playersOf(state)[0]);
  showBanner(level.title.split('—')[1]?.trim() || level.title, 'Rout the ash — protect the flame');
  refresh();
}

function refresh() {
  refreshOverlays();
  refreshPanel(state, handlers);
}

function showBanner(text, sub = '') {
  state.banner = { text, sub, t: 1.7, total: 1.7 };
}

// ------------------------------------------------------------- selection

function selectUnit(unit) {
  state.selected = unit;
  state.preview = null;
  state.abilityPreview = null;
  state.aoeConfirmTile = null;
  state.mode = unit && !unit.hasActed ? 'attack' : 'idle';
  refresh();
}

/**
 * Danger zone for a hovered foe: every tile it could attack on its next
 * phase — union of weapon range (hill bonus included) over every tile it
 * can reach. A stunned foe skips its phase, so it threatens nothing.
 * Returns a Set of tile keys for the renderer's boundary outline.
 */
function computeDangerTiles(enemy) {
  const danger = new Set();
  if (enemy.stun > 0) return danger;
  for (const dest of reachableTiles(state, enemy).values()) {
    const range = rangeAt(state, enemy, dest.x, dest.y);
    for (const t of tilesInRange(dest.x, dest.y, range.min, range.max)) {
      danger.add(key(t.x, t.y));
    }
  }
  return danger;
}

function refreshOverlays() {
  const u = state.selected;
  state.moveTiles = null;
  state.rangeTiles = null;
  state.targetUnits = null;
  state.aoeTiles = null;
  // Danger zone tracks the hovered foe even when no hero can act, so it
  // is computed before the early returns below.
  const foe = state.hoverUnit;
  state.dangerTiles = (foe && foe.team === 'enemy' && alive(foe)
    && state.phase === 'player' && !state.gameOver && !state.busy)
    ? computeDangerTiles(foe)
    : null;
  if (!u || state.phase !== 'player' || state.gameOver || state.busy) return;
  if (!u.hasMoved) state.moveTiles = reachableTiles(state, u);
  if (u.hasActed || state.mode === 'idle') return;
  if (state.mode === 'attack') {
    const range = rangeAt(state, u, u.x, u.y);
    state.rangeTiles = tilesInRange(u.x, u.y, range.min, range.max);
    state.targetUnits = targetsFrom(state, u, u.x, u.y, range);
  } else if (state.mode === 'ability') {
    const ab = ABILITIES[u.classKey];
    state.rangeTiles = tilesInRange(u.x, u.y, ab.min, ab.max);
    if (ab.mode === 'enemy') {
      state.targetUnits = enemiesOf(state).filter(
        (e) => manhattan(u.x, u.y, e.x, e.y) >= ab.min && manhattan(u.x, u.y, e.x, e.y) <= ab.max,
      );
    } else if (ab.mode === 'ally') {
      state.targetUnits = playersOf(state).filter(
        (p) => manhattan(u.x, u.y, p.x, p.y) <= ab.max,
      );
    } else if (state.hover && inAbilityRange(u, state.hover)) {
      state.aoeTiles = crossArea(state.hover.x, state.hover.y);
    }
  }
}

function inAbilityRange(u, tile) {
  const ab = ABILITIES[u.classKey];
  const d = manhattan(u.x, u.y, tile.x, tile.y);
  return d >= ab.min && d <= ab.max;
}

// ---------------------------------------------------------------- input

const handlers = {
  onAction(action) {
    if (!state.selected || state.busy || state.phase !== 'player') return;
    if (action === 'wait') return waitUnit(state.selected);
    state.mode = action;
    state.preview = null;
    state.abilityPreview = null;
    state.aoeConfirmTile = null;
    if (action === 'ability') {
      const u = state.selected;
      const hints = {
        knight: '🛡 Shield Bash: click an adjacent foe — 60% damage and it loses its next phase.',
        archer: '🏹 Volley: hover a tile 2–4 away to see the cross, click twice (or Enter) to loose.',
        mage: '🔥 Fireball: hover a tile 1–3 away to see the cross, click twice (or Enter) to cast. Survivors Burn.',
        cleric: '✦ Bless: click an ally within 2 tiles for +3 ATK over 2 rounds.',
      };
      state.abilityPreview = hints[u.classKey];
    }
    refresh();
  },
  onConfirm() {
    if (state.preview) executePreview();
    else if (state.aoeConfirmTile) executeAreaAbility(state.aoeConfirmTile);
  },
  onCancel() {
    if (state.preview || state.mode === 'ability') {
      state.preview = null;
      state.abilityPreview = null;
      state.aoeConfirmTile = null;
      state.mode = state.selected && !state.selected.hasActed ? 'attack' : 'idle';
      refresh();
    }
  },
  onTile(x, y) {
    if (state.busy || state.gameOver || state.phase !== 'player') return;
    const clicked = unitAt(state, x, y);
    const u = state.selected;

    if (state.preview) {
      if (clicked === state.preview.defender) executePreview();
      else handlers.onCancel();
      return;
    }
    // Ability targeting first: it may legitimately target allies/self.
    if (u && state.mode === 'ability' && !u.hasActed) {
      const ab = ABILITIES[u.classKey];
      if (ab.mode === 'tile' && inAbilityRange(u, { x, y })) {
        if (state.aoeConfirmTile && state.aoeConfirmTile.x === x && state.aoeConfirmTile.y === y) {
          executeAreaAbility({ x, y });
        } else {
          state.aoeConfirmTile = { x, y };
          state.hover = { x, y };
          updateAreaPreview(u, { x, y });
          refresh();
        }
        return;
      }
      if (clicked && state.targetUnits && state.targetUnits.includes(clicked)) {
        if (u.classKey === 'knight') {
          const f = forecast(state, u, clicked);
          state.preview = {
            attacker: u, defender: clicked, kind: 'bash',
            f: { dmg: Math.max(1, Math.round(f.dmg * 0.6)), hit: Math.min(95, f.hit + 5), crit: 0, counter: null },
          };
          state.abilityPreview = '🛡 Shield Bash — a hit also <b>Stuns</b>: the foe skips its next phase.';
          refresh();
        } else {
          executeAbilityOn(u, clicked);
        }
        return;
      }
    }
    // Basic attack / mend target?
    if (u && state.mode === 'attack' && clicked && state.targetUnits?.includes(clicked)) {
      state.preview = { attacker: u, defender: clicked, kind: 'attack', f: forecast(state, u, clicked) };
      refresh();
      return;
    }
    // Select another hero?
    if (clicked && clicked.team === 'player') {
      selectUnit(clicked);
      return;
    }
    // Move?
    if (u && !u.hasMoved && state.moveTiles?.has(key(x, y)) && !(x === u.x && y === u.y)) {
      moveUnit(u, pathTo(state.moveTiles, x, y));
      return;
    }
    if (clicked) { // inspect an enemy
      state.hoverUnit = clicked;
      refresh();
    }
  },
  onHover(tile) {
    state.hover = tile;
    state.hoverUnit = tile ? unitAt(state, tile.x, tile.y) : null;
    const u = state.selected;
    state.pathPreview = null;
    if (tile && u && state.phase === 'player' && !state.busy
        && state.moveTiles?.has(key(tile.x, tile.y)) && !(tile.x === u.x && tile.y === u.y)) {
      state.pathPreview = pathTo(state.moveTiles, tile.x, tile.y);
    }
    if (u && state.mode === 'ability' && ABILITIES[u.classKey].mode === 'tile'
        && tile && inAbilityRange(u, tile) && !state.aoeConfirmTile) {
      updateAreaPreview(u, tile);
    }
    refresh();
  },
  onCommand(cmd) {
    if (state.busy) return;
    if (cmd === 'confirm') handlers.onConfirm();
    else if (cmd === 'cancel') handlers.onCancel();
    else if (cmd === 'end-turn') endPlayerPhase();
    else if (cmd === 'attack') handlers.onAction('attack');
    else if (cmd === 'ability') handlers.onAction('ability');
    else if (cmd === 'wait' && state.selected && state.phase === 'player') waitUnit(state.selected);
    else if (cmd === 'next-unit' && state.phase === 'player') {
      const heroes = playersOf(state);
      const ready = heroes.filter((h) => !isSpent(h));
      const pool = ready.length ? ready : heroes;
      const idx = pool.indexOf(state.selected);
      selectUnit(pool[(idx + 1) % pool.length]);
    }
  },
};

function updateAreaPreview(u, tile) {
  const victims = crossArea(tile.x, tile.y)
    .map((t) => unitAt(state, t.x, t.y))
    .filter((v) => v && v.team !== u.team);
  const name = u.classKey === 'mage' ? '🔥 Fireball' : '🏹 Volley';
  const scale = u.classKey === 'mage' ? '80% damage + Burn' : '70% damage, never misses';
  state.abilityPreview = victims.length
    ? `${name} — ${scale}. Catches <b>${victims.map((v) => v.name).join(', ')}</b>. Click again or press Enter to unleash.`
    : `${name} — ${scale}. No foe in the cross; pick a better tile.`;
}

// --------------------------------------------------------------- actions

async function animatePath(unit, path) {
  for (const step of path.slice(1)) {
    const fromX = unit.px, fromY = unit.py;
    const frames = 7;
    for (let i = 1; i <= frames; i++) {
      unit.px = fromX + (step.x - fromX) * (i / frames);
      unit.py = fromY + (step.y - fromY) * (i / frames);
      await sleep(16);
    }
  }
  unit.px = unit.x; unit.py = unit.y;
}

async function moveUnit(unit, path) {
  const run = state.runId;
  state.busy = true;
  state.pathPreview = null;
  const dest = path[path.length - 1];
  unit.x = dest.x; unit.y = dest.y;
  unit.hasMoved = true;
  refresh();
  await animatePath(unit, path);
  if (run !== state.runId) return;
  state.busy = false;
  logLine(state, `${unit.name} moves to ${terrainAt(state, unit.x, unit.y).name}.`);
  afterActivation(unit);
}

function waitUnit(unit) {
  unit.hasMoved = true;
  unit.hasActed = true;
  logLine(state, `${unit.name} holds position.`);
  afterActivation(unit);
}

function floater(unit, text, color, big = false) {
  state.floaters.push({
    x: (unit.px + 0.5) * TILE, y: unit.py * TILE + 6,
    text, color, big, t: 1.25,
  });
}

function burst(unit, color = '#ffb347', n = 16) {
  const cx = (unit.px + 0.5) * TILE, cy = (unit.py + 0.5) * TILE;
  for (let i = 0; i < n; i++) {
    const a = state.rng() * Math.PI * 2, sp = 30 + state.rng() * 90;
    state.particles.push({
      x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      r: 1.6 + state.rng() * 2.6, alpha: 0.95, hue: state.rng(), life: 0.7,
    });
  }
}

function reportEvents(attacker, events) {
  for (const ev of events) {
    const v = ev.unit;
    if (ev.type === 'miss') {
      floater(v, 'MISS', '#e8dcc0', true);
      logLine(state, `${ev.counter ? '↩ ' : ''}${ev.attacker.name} swings at ${v.name} — MISS!`, 'bad');
    } else if (ev.type === 'hit' || ev.type === 'crit') {
      floater(v, `${ev.type === 'crit' ? 'CRIT ' : ''}-${ev.amount}`, ev.type === 'crit' ? '#ffe066' : '#ff8a70', ev.type === 'crit');
      burst(v);
      logLine(state,
        `${ev.counter ? '↩ ' : ''}${ev.attacker.name} hits ${v.name} for ${ev.amount}${ev.type === 'crit' ? ' (CRITICAL!)' : ''}.`,
        v.team === 'player' ? 'bad' : 'good');
      if (!alive(v)) {
        floater(v, 'FELLED', '#f2c14e', true);
        logLine(state, `☠ ${v.name} is felled!`, 'big');
        if (v.team === 'enemy') state.kills++;
      }
    } else if (ev.type === 'heal') {
      floater(v, `+${ev.amount} HP`, '#7be495');
      logLine(state, ev.source === 'fort'
        ? `🏰 The fort mends ${v.name} (+${ev.amount} HP).`
        : `✚ ${attacker.name} mends ${v.name} (+${ev.amount} HP).`, 'good');
    } else if (ev.type === 'stun') {
      floater(v, 'STUNNED', '#ffe066', true);
      logLine(state, `✦ ${v.name} is stunned and will skip its phase!`, 'good');
    } else if (ev.type === 'burn') {
      floater(v, 'BURNING', '#ff7a2f');
      logLine(state, `🔥 ${v.name} catches fire (Burn).`, 'good');
    } else if (ev.type === 'burnTick') {
      floater(v, `-${ev.amount} 🔥`, '#ff7a2f');
      logLine(state, `🔥 Burn scorches ${v.name} for ${ev.amount}.`, v.team === 'player' ? 'bad' : 'good');
      if (!alive(v)) { logLine(state, `☠ ${v.name} burns away!`, 'big'); if (v.team === 'enemy') state.kills++; }
    } else if (ev.type === 'bless') {
      floater(v, '+3 ATK', '#7be495', true);
      burst(v, '#7be495', 10);
      logLine(state, `✦ ${attacker.name} blesses ${v.name} (+3 ATK, 2 rounds).`, 'good');
    } else if (ev.type === 'whiff') {
      logLine(state, `${attacker.name}'s ability scorches empty ground.`, 'bad');
    }
  }
}

async function lunge(unit, target) {
  const dx = Math.sign(target.x - unit.x) * 0.22;
  const dy = Math.sign(target.y - unit.y) * 0.22;
  unit.px += dx; unit.py += dy;
  await sleep(130);
  unit.px = unit.x; unit.py = unit.y;
}

async function executePreview() {
  const { attacker, defender, kind } = state.preview;
  const run = state.runId;
  state.preview = null;
  state.abilityPreview = null;
  state.busy = true;
  refresh();
  await lunge(attacker, defender);
  const events = kind === 'bash'
    ? resolveAbility(state, attacker, defender, state.rng)
    : resolveStrike(state, attacker, defender, state.rng);
  reportEvents(attacker, events);
  attacker.hasActed = true;
  await sleep(420);
  if (run !== state.runId) return;
  state.busy = false;
  if (!checkBattleEnd()) afterActivation(attacker);
}

async function executeAbilityOn(unit, target) {
  const run = state.runId;
  state.busy = true;
  state.abilityPreview = null;
  refresh();
  await sleep(160);
  reportEvents(unit, resolveAbility(state, unit, target, state.rng));
  unit.hasActed = true;
  await sleep(380);
  if (run !== state.runId) return;
  state.busy = false;
  if (!checkBattleEnd()) afterActivation(unit);
}

async function executeAreaAbility(tile) {
  const unit = state.selected;
  const run = state.runId;
  state.busy = true;
  state.aoeConfirmTile = null;
  state.abilityPreview = null;
  state.aoeTiles = crossArea(tile.x, tile.y);
  refreshPanel(state, handlers);
  await sleep(240);
  // Ember burst on every tile of the cross.
  for (const t of crossArea(tile.x, tile.y)) {
    burst({ px: t.x, py: t.y }, '#ff7a2f', 12);
  }
  reportEvents(unit, resolveAbility(state, unit, tile, state.rng));
  unit.hasActed = true;
  await sleep(460);
  if (run !== state.runId) return;
  state.busy = false;
  if (!checkBattleEnd()) afterActivation(unit);
}

function afterActivation(unit) {
  if (state.gameOver) { refresh(); return; }
  const ready = playersOf(state).filter((h) => !isSpent(h));
  if (ready.length === 0) {
    refresh();
    setTimeout(() => { if (state.phase === 'player' && !state.busy) endPlayerPhase(); }, 650);
    return;
  }
  if (isSpent(unit) || unit.team !== 'player') selectUnit(ready[0]);
  else {
    state.mode = unit.hasActed ? 'idle' : 'attack';
    refresh();
  }
}

// ------------------------------------------------------------ phase flow

async function endPlayerPhase() {
  if (state.phase !== 'player' || state.busy || state.gameOver) return;
  const run = state.runId;
  state.phase = 'enemy';
  state.selected = null;
  state.preview = null;
  state.abilityPreview = null;
  showBanner('ENEMY PHASE', 'The ash-pack strikes back');
  logLine(state, '— Enemy phase —', 'big');
  refresh();
  await sleep(950);
  if (run !== state.runId) return;

  reportEvents(null, phaseUpkeep(state, 'enemy'));
  if (checkBattleEnd()) return;
  await sleep(350);

  for (const enemy of enemiesOf(state)) {
    if (run !== state.runId || state.gameOver) return;
    if (!alive(enemy)) continue;
    if (enemy.stun > 0) {
      enemy.stun = 0;
      enemy.hasActed = true;
      floater(enemy, 'STUNNED', '#ffe066', true);
      logLine(state, `✦ ${enemy.name} is stunned and cannot act.`, 'good');
      refresh();
      await sleep(650);
      continue;
    }
    state.activeEnemy = enemy;
    refresh();
    const plan = planEnemyTurn(state, enemy);
    const dest = plan.dest;
    if (dest.x !== enemy.x || dest.y !== enemy.y) {
      const path = pathTo(plan.reach, dest.x, dest.y);
      enemy.x = dest.x; enemy.y = dest.y;
      await animatePath(enemy, path);
      if (run !== state.runId) return;
    }
    if (plan.target && alive(plan.target)) {
      await lunge(enemy, plan.target);
      reportEvents(enemy, resolveStrike(state, enemy, plan.target, state.rng));
      refresh();
      await sleep(520);
      if (checkBattleEnd()) return;
    } else {
      logLine(state, `${enemy.name} advances through the ash.`);
      await sleep(300);
    }
    enemy.hasActed = true;
    enemy.hasMoved = true;
  }
  state.activeEnemy = null;
  if (run !== state.runId || checkBattleEnd()) return;

  // New round: heroes refresh, upkeep ticks.
  state.round++;
  state.phase = 'player';
  for (const u of state.units) { u.hasMoved = false; u.hasActed = false; }
  showBanner(`ROUND ${state.round}`, 'Your phase — command the hearth-guard');
  logLine(state, `— Round ${state.round}: your phase —`, 'big');
  reportEvents(null, phaseUpkeep(state, 'player'));
  if (checkBattleEnd()) return;
  const ready = playersOf(state).filter((h) => !isSpent(h));
  selectUnit(ready[0] || playersOf(state)[0]);
}

/** Returns true when the battle ended (win, loss, or level advance). */
function checkBattleEnd() {
  if (state.gameOver) return true;
  if (playersOf(state).length === 0) {
    state.gameOver = 'lost';
    state.survivors = 0;
    showBanner('THE EMBERS FADE', 'The guard has fallen');
    logLine(state, '☠ The hearth-guard has fallen. The ash wins… this time.', 'big');
    refresh();
    return true;
  }
  if (enemiesOf(state).length === 0) {
    if (state.levelIndex + 1 < LEVELS.length) {
      const carry = {};
      for (const u of playersOf(state)) carry[u.name] = u.hp;
      showBanner('MAP CLEARED!', 'The guard mends and presses on…');
      logLine(state, '⚑ Map cleared! Heroes recover 40% HP.', 'big');
      state.busy = true;
      refresh();
      const run = state.runId;
      setTimeout(() => { if (run === state.runId) newBattle(state.levelIndex + 1, carry); }, 1900);
    } else {
      state.gameOver = 'won';
      state.survivors = playersOf(state).length;
      showBanner('THE HEARTH ENDURES', 'The Ember Warden is broken');
      logLine(state, '👑 The Ember Warden falls — the last flame endures!', 'big');
      refresh();
    }
    return true;
  }
  return false;
}

// ------------------------------------------------------------ demo shots
// ?shot=1..4 builds a deterministic mid-battle tableau (positions, HP,
// statuses, log, selection, frozen floaters) for screenshots. It is the
// real game state, just dealt from a stacked deck.

function place(name, x, y, hp, extra = {}) {
  const u = state.units.find((v) => v.name === name);
  u.x = x; u.y = y; u.px = x; u.py = y;
  if (hp !== undefined) u.hp = hp;
  Object.assign(u, extra);
  return u;
}

function setupShot(n) {
  state.frozen = true;
  state.banner = null;
  if (n === 4) {
    newBattle(1);
    state.frozen = true;
    state.banner = null;
    state.round = 9;
    state.kills = 13;
    for (const e of enemiesOf(state)) e.hp = 0;
    place('Bram', 8, 4, 14);
    place('Sella', 7, 2, 16);
    place('Ivo', 7, 6, 11);
    place('Maren', 8, 5, 19);
    state.gameOver = 'won';
    state.survivors = 4;
    state.selected = state.units.find((v) => v.name === 'Bram');
    logLine(state, '👑 The Ember Warden falls — the last flame endures!', 'big');
    refresh();
    return;
  }
  state.round = 3;
  const bram = place('Bram', 6, 4, 22, { bless: 2 });
  const sella = place('Sella', 4, 1, 20);
  place('Ivo', 4, 6, 13);
  place('Maren', 3, 4, 18);
  const ghor = place('Ghor', 7, 4, 17, { burn: 1 });
  place('Vex', 6, 3, 11);
  place('Rill', 8, 6, 19);
  place('Mother Cind', 9, 3, 17);
  place('Ulag', 9, 5, 28);
  place('Sef', 10, 6, 14);
  logLine(state, '⚔ Bram hits Ghor for 7.', 'good');
  logLine(state, '🔥 Ivo\'s Fireball catches Ghor — Burning!', 'good');
  logLine(state, '↩ Ghor hits Bram for 5.', 'bad');
  logLine(state, '✚ Maren mends Bram (+8 HP).', 'good');
  logLine(state, '🏹 Sella takes the high ashwood edge.');

  if (n === 1) {
    // Cover: knight selected mid-battle, movement + range overlays live,
    // with Ghor hovered so his purple danger zone shows what he threatens.
    selectUnit(bram);
    state.hover = { x: 7, y: 4 };
    state.hoverUnit = ghor;
    state.pathPreview = [{ x: 6, y: 4 }, { x: 5, y: 4 }];
  } else if (n === 2) {
    // Damage forecast: archer in the ashwood lining up the hexer.
    place('Sella', 5, 2, 20);
    place('Mother Cind', 7, 3, 12);
    place('Ghor', 7, 5, 17, { burn: 1 });
    selectUnit(sella);
    const hexer = state.units.find((v) => v.name === 'Mother Cind');
    state.preview = { attacker: sella, defender: hexer, kind: 'attack', f: forecast(state, sella, hexer) };
    state.hover = { x: 7, y: 3 };
  } else if (n === 3) {
    // Enemy phase: brute active, damage floater frozen mid-air.
    state.phase = 'enemy';
    state.selected = null;
    const ulag = state.units.find((v) => v.name === 'Ulag');
    const ivo = state.units.find((v) => v.name === 'Ivo');
    state.activeEnemy = ulag;
    state.rangeTiles = tilesInRange(ulag.x, ulag.y, 1, 1);
    showBanner('ENEMY PHASE', 'The ash-pack strikes back');
    state.banner.t = 999; state.banner.total = 1000;
    floater(ivo, '-7', '#ff8a70', true);
    state.floaters[0].t = 999;
    floater(sella, 'MISS', '#e8dcc0', true);
    state.floaters[1].t = 999;
    logLine(state, '— Enemy phase —', 'big');
    logLine(state, '⚔ Ghor hits Bram for 9.', 'bad');
    logLine(state, '✦ Sef hexes Ivo for 7.', 'bad');
  }
  refresh();
}

// ----------------------------------------------------------------- loop

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.time += dt;
  for (const u of state.units) if (u.flash > 0) u.flash -= dt;
  if (!state.frozen) {
    for (const f of state.floaters) { f.t -= dt; f.y -= 34 * dt; }
    state.floaters = state.floaters.filter((f) => f.t > 0);
    if (state.banner) {
      state.banner.t -= dt;
      if (state.banner.t <= 0) state.banner = null;
    }
    // Ambient drifting embers.
    if (state.particles.length < 46 && state.rng() < 0.35) {
      state.particles.push({
        x: state.rng() * COLS * TILE, y: ROWS * TILE + 4,
        vx: -6 - state.rng() * 14, vy: -16 - state.rng() * 26,
        r: 1 + state.rng() * 2.2, alpha: 0.35 + state.rng() * 0.5,
        hue: state.rng(), life: 6,
      });
    }
    for (const p of state.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy -= 26 * dt; p.life -= dt;
      if (p.life < 0.7) p.alpha = Math.max(0, p.alpha - dt);
    }
    state.particles = state.particles.filter((p) => p.life > 0 && p.y > -8);
  }
  drawScene(ctx, state);
  requestAnimationFrame(frame);
}

// ----------------------------------------------------------------- boot

buildLegend();
bindInput(canvas, handlers);
document.getElementById('end-turn').addEventListener('click', () => endPlayerPhase());
document.getElementById('restart').addEventListener('click', () => {
  state.kills = 0;
  newBattle(0);
});
document.getElementById('help-btn').addEventListener('click', () => {
  document.getElementById('help-panel').classList.toggle('show');
});

newBattle(0);
const shot = Number(params.get('shot'));
if (shot >= 1 && shot <= 4) setupShot(shot);
requestAnimationFrame(frame);
