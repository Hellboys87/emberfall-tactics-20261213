// Canvas renderer: procedural ember-ash terrain, vector unit silhouettes
// (each class a different shape, not just a different colour), movement /
// range / AoE overlays, HP bars, status pips, floating combat text and
// ambient drifting embers. Pure drawing — it never mutates game rules.

import { COLS, ROWS, TILE, PALETTE } from './config.js';
import { terrainKeyAt } from './terrain.js';
import { classOf, alive, isSpent } from './units.js';
import { key } from './pathfinding.js';

const W = COLS * TILE;
const H = ROWS * TILE;

// Deterministic per-tile hash so speckles don't shimmer between frames.
function hash(x, y, i) {
  let h = (x * 374761393 + y * 668265263 + i * 1274126177) | 0;
  h = (h ^ (h >> 13)) | 0;
  return ((h * 1103515245) >>> 0) / 4294967296;
}

const TILE_BASE = {
  plain: ['#c79a5e', '#bd9054'],
  forest: ['#66713f', '#5d6839'],
  hill: ['#b57e46', '#aa7440'],
  water: ['#3d7d8c', '#35707f'],
  rock: ['#6f6259', '#66584f'],
  fort: ['#c9b18a', '#bfa67f'],
};

export function drawScene(ctx, state) {
  ctx.clearRect(0, 0, W, H);
  drawTerrain(ctx, state);
  drawOverlays(ctx, state);
  drawPathPreview(ctx, state);
  // Units sorted by row so southern units overlap northern ones naturally.
  const units = state.units.filter(alive).slice().sort((a, b) => a.py - b.py);
  for (const u of units) drawUnit(ctx, state, u);
  drawParticles(ctx, state);
  drawFloaters(ctx, state);
  if (state.banner) drawBanner(ctx, state);
  if (state.gameOver) drawGameOver(ctx, state);
}

function drawTerrain(ctx, state) {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const kind = terrainKeyAt(state, x, y);
      const px = x * TILE, py = y * TILE;
      ctx.fillStyle = TILE_BASE[kind][(x + y) % 2];
      ctx.fillRect(px, py, TILE, TILE);
      // Procedural speckle texture.
      ctx.fillStyle = 'rgba(60,35,20,0.16)';
      for (let i = 0; i < 5; i++) {
        const sx = px + 6 + hash(x, y, i) * (TILE - 12);
        const sy = py + 6 + hash(x, y, i + 9) * (TILE - 12);
        ctx.fillRect(sx, sy, 3, 2);
      }
      if (kind === 'forest') drawTrees(ctx, x, y);
      else if (kind === 'hill') drawHill(ctx, px, py);
      else if (kind === 'water') drawWater(ctx, state, px, py, x, y);
      else if (kind === 'rock') drawRock(ctx, px, py, x, y);
      else if (kind === 'fort') drawFort(ctx, px, py);
      ctx.strokeStyle = 'rgba(46,28,18,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
    }
  }
}

function drawTrees(ctx, x, y) {
  const spots = [[0.3, 0.62], [0.62, 0.45], [0.45, 0.78]];
  for (const [fx, fy] of spots) {
    const cx = x * TILE + fx * TILE, base = y * TILE + fy * TILE;
    ctx.fillStyle = '#4a3520';
    ctx.fillRect(cx - 2, base - 6, 4, 7);
    ctx.fillStyle = '#3f5a2e';
    for (let tier = 0; tier < 3; tier++) {
      const w = 22 - tier * 6, top = base - 12 - tier * 9;
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, top + 10);
      ctx.lineTo(cx, top - 6);
      ctx.lineTo(cx + w / 2, top + 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,150,70,0.5)'; // ember-lit tips
    ctx.beginPath(); ctx.arc(cx, base - 38, 2.2, 0, Math.PI * 2); ctx.fill();
  }
}

function drawHill(ctx, px, py) {
  ctx.strokeStyle = 'rgba(90,55,25,0.65)';
  ctx.lineWidth = 3;
  for (const r of [10, 18, 26]) {
    ctx.beginPath();
    ctx.arc(px + TILE / 2, py + TILE * 0.78, r, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a5a30';
  ctx.beginPath();
  ctx.moveTo(px + 18, py + 44); ctx.lineTo(px + 32, py + 18); ctx.lineTo(px + 46, py + 44);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8d9b8';
  ctx.beginPath();
  ctx.moveTo(px + 27, py + 27); ctx.lineTo(px + 32, py + 18); ctx.lineTo(px + 37, py + 27);
  ctx.closePath(); ctx.fill();
}

function drawWater(ctx, state, px, py, x, y) {
  ctx.strokeStyle = 'rgba(200,240,245,0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const wy = py + 16 + i * 16;
    const off = Math.sin(state.time * 1.6 + x * 1.3 + y + i) * 4;
    ctx.beginPath();
    ctx.moveTo(px + 8 + off, wy);
    ctx.quadraticCurveTo(px + 20 + off, wy - 5, px + 32 + off, wy);
    ctx.quadraticCurveTo(px + 44 + off, wy + 5, px + 56 + off, wy);
    ctx.stroke();
  }
}

function drawRock(ctx, px, py, x, y) {
  const j = (i) => (hash(x, y, i) - 0.5) * 8;
  ctx.fillStyle = '#574a42';
  ctx.beginPath();
  ctx.moveTo(px + 8, py + 52);
  ctx.lineTo(px + 16 + j(1), py + 24);
  ctx.lineTo(px + 32 + j(2), py + 10);
  ctx.lineTo(px + 50 + j(3), py + 28);
  ctx.lineTo(px + 56, py + 52);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7d6c60';
  ctx.beginPath();
  ctx.moveTo(px + 16 + j(1), py + 24);
  ctx.lineTo(px + 32 + j(2), py + 10);
  ctx.lineTo(px + 38, py + 34);
  ctx.lineTo(px + 24, py + 40);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,122,47,0.75)'; // glowing crack
  ctx.fillRect(px + 30, py + 30, 3, 14);
}

function drawFort(ctx, px, py) {
  ctx.fillStyle = '#a68d63';
  ctx.fillRect(px + 6, py + 14, TILE - 12, TILE - 20);
  ctx.fillStyle = '#8a7150';
  for (let i = 0; i < 4; i++) ctx.fillRect(px + 8 + i * 13, py + 6, 9, 12);
  ctx.fillStyle = '#b0483a'; // banner
  ctx.beginPath();
  ctx.moveTo(px + 32, py + 18); ctx.lineTo(px + 46, py + 23); ctx.lineTo(px + 32, py + 28);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a4632';
  ctx.fillRect(px + 26, py + 38, 12, 20);
  ctx.fillStyle = PALETTE.gold;
  ctx.beginPath(); ctx.arc(px + 32, py + 33, 3.4, 0, Math.PI * 2); ctx.fill();
}

function drawOverlays(ctx, state) {
  const pulse = 0.72 + Math.sin(state.time * 5) * 0.28;
  // Draw order matters: danger zone first (it is background information),
  // then movement fill, then range/AoE outlines and target brackets on
  // top, so no overlay ever hides another.
  // Danger zone (purple): tiles the hovered foe can attack next phase.
  // Faint fill on every threatened tile, outline only on the zone's outer
  // boundary — a per-tile grid would drown the board in purple lines.
  if (state.dangerTiles && state.dangerTiles.size) {
    ctx.fillStyle = 'rgba(168,85,247,0.13)';
    for (const k of state.dangerTiles) {
      ctx.fillRect((k % COLS) * TILE + 1, Math.floor(k / COLS) * TILE + 1, TILE - 2, TILE - 2);
    }
    ctx.strokeStyle = `rgba(192,132,252,${0.55 + 0.35 * pulse})`;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const k of state.dangerTiles) {
      const x = k % COLS, y = Math.floor(k / COLS);
      const px = x * TILE, py = y * TILE;
      // Bounds guards matter: key(-1, y) would alias the previous row's
      // last tile, so off-board neighbours are checked explicitly.
      if (y === 0 || !state.dangerTiles.has(key(x, y - 1))) { ctx.moveTo(px + 1, py + 1); ctx.lineTo(px + TILE - 1, py + 1); }
      if (y === ROWS - 1 || !state.dangerTiles.has(key(x, y + 1))) { ctx.moveTo(px + 1, py + TILE - 1); ctx.lineTo(px + TILE - 1, py + TILE - 1); }
      if (x === 0 || !state.dangerTiles.has(key(x - 1, y))) { ctx.moveTo(px + 1, py + 1); ctx.lineTo(px + 1, py + TILE - 1); }
      if (x === COLS - 1 || !state.dangerTiles.has(key(x + 1, y))) { ctx.moveTo(px + TILE - 1, py + 1); ctx.lineTo(px + TILE - 1, py + TILE - 1); }
    }
    ctx.stroke();
  }
  // Movement reach (translucent blue) with a brighter rim.
  if (state.moveTiles) {
    for (const node of state.moveTiles.values()) {
      if (state.selected && node.x === state.selected.x && node.y === state.selected.y) continue;
      ctx.fillStyle = PALETTE.moveBlue;
      ctx.fillRect(node.x * TILE + 2, node.y * TILE + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = PALETTE.moveEdge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(node.x * TILE + 2.5, node.y * TILE + 2.5, TILE - 5, TILE - 5);
    }
  }
  // Weapon-range outline (red) — outline only, never hides the board.
  if (state.rangeTiles) {
    ctx.strokeStyle = `rgba(255,70,45,${0.5 * pulse + 0.3})`;
    ctx.lineWidth = 2.5;
    for (const t of state.rangeTiles) {
      ctx.strokeRect(t.x * TILE + 3, t.y * TILE + 3, TILE - 6, TILE - 6);
    }
  }
  // Area-of-effect preview (orange) for Volley / Fireball.
  if (state.aoeTiles) {
    for (const t of state.aoeTiles) {
      ctx.fillStyle = PALETTE.aoeOrange;
      ctx.fillRect(t.x * TILE + 2, t.y * TILE + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = '#ffb347';
      ctx.lineWidth = 2;
      ctx.strokeRect(t.x * TILE + 2.5, t.y * TILE + 2.5, TILE - 5, TILE - 5);
    }
  }
  // Targetable units get corner brackets: red for foes, green for heals.
  if (state.targetUnits) {
    for (const u of state.targetUnits) {
      const heal = state.selected && state.selected.healer && state.mode === 'attack';
      drawBrackets(ctx, u.x * TILE, u.y * TILE, heal ? PALETTE.healGreen : PALETTE.dangerRed, pulse);
    }
  }
  if (state.previewTarget) {
    drawBrackets(ctx, state.previewTarget.x * TILE, state.previewTarget.y * TILE, '#ffffff', 1);
  }
  if (state.hover && !state.gameOver) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(state.hover.x * TILE + 1.5, state.hover.y * TILE + 1.5, TILE - 3, TILE - 3);
  }
}

function drawBrackets(ctx, px, py, color, pulse) {
  const m = 4 + (1 - pulse) * 3, len = 14;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  const corners = [
    [px + m, py + m, 1, 1], [px + TILE - m, py + m, -1, 1],
    [px + m, py + TILE - m, 1, -1], [px + TILE - m, py + TILE - m, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * len, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * len);
    ctx.stroke();
  }
}

function drawPathPreview(ctx, state) {
  if (!state.pathPreview || state.pathPreview.length < 2) return;
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (const step of state.pathPreview.slice(1)) {
    ctx.beginPath();
    ctx.arc(step.x * TILE + TILE / 2, step.y * TILE + TILE / 2, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------------------------------------------------------------- units

function drawUnit(ctx, state, u) {
  const cx = (u.px + 0.5) * TILE;
  const bob = state.selected === u ? Math.sin(state.time * 6) * 2 : 0;
  const cy = (u.py + 0.5) * TILE + bob;
  const s = u.boss ? 1.28 : 1;
  const spent = u.team === 'player' && state.phase === 'player' && isSpent(u);

  // Ground shadow + team ring.
  ctx.fillStyle = 'rgba(30,18,12,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 24 * s, 20 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = u.team === 'player' ? '#57b6ff' : '#ff5340';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, cy + 24 * s, 20 * s, 7 * s, 0, 0, Math.PI * 2); ctx.stroke();
  if (state.selected === u || state.activeEnemy === u) {
    ctx.strokeStyle = state.selected === u ? PALETTE.gold : '#ff8a70';
    ctx.lineWidth = 3;
    const r = 26 + Math.sin(state.time * 6) * 2.5;
    ctx.beginPath(); ctx.ellipse(cx, cy + 24 * s, r, r * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  if (spent) ctx.globalAlpha = 0.55;
  SILHOUETTES[u.classKey](ctx, classOf(u));
  if (u.flash > 0) {
    ctx.globalAlpha = Math.min(0.75, u.flash * 2);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, -4, 24, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  drawHpBar(ctx, u, cx, cy - 36 * s);
  drawStatusPips(ctx, u, cx, cy - 46 * s);
  // Name label with dark halo for readability over any terrain.
  ctx.font = 'bold 10.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(30,18,12,0.85)';
  const label = u.boss ? u.name : u.name;
  ctx.strokeText(label, cx, cy + 40 * s);
  ctx.fillStyle = u.team === 'player' ? '#dff1ff' : '#ffd9cf';
  ctx.fillText(label, cx, cy + 40 * s);
}

function drawHpBar(ctx, u, cx, top) {
  const w = 42, h = 6;
  ctx.fillStyle = 'rgba(20,12,8,0.8)';
  ctx.fillRect(cx - w / 2 - 1, top - 1, w + 2, h + 2);
  const frac = Math.max(0, u.hp / u.maxHp);
  ctx.fillStyle = frac > 0.5 ? '#62d96b' : frac > 0.25 ? '#f2c14e' : '#ff5340';
  ctx.fillRect(cx - w / 2, top, w * frac, h);
  ctx.font = 'bold 9px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(20,12,8,0.9)';
  const text = `${u.hp}/${u.maxHp}`;
  ctx.strokeText(text, cx, top - 2.5);
  ctx.fillText(text, cx, top - 2.5);
}

function drawStatusPips(ctx, u, cx, top) {
  const pips = [];
  if (u.burn > 0) pips.push(['BURN', '#ff7a2f']);
  if (u.stun > 0) pips.push(['STUN', '#ffe066']);
  if (u.bless > 0) pips.push(['+ATK', '#7be495']);
  pips.forEach(([text, color], i) => {
    const x = cx + (i - (pips.length - 1) / 2) * 34;
    ctx.fillStyle = 'rgba(20,12,8,0.85)';
    ctx.beginPath(); ctx.roundRect(x - 16, top - 9, 32, 12, 4); ctx.fill();
    ctx.fillStyle = color;
    ctx.font = 'bold 8.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, x, top + 0.5);
  });
}

// Each silhouette is drawn in a 48×56 box centred on the tile centre.
// Shapes differ first, colours second — readable even in greyscale.
const SILHOUETTES = {
  knight(ctx, c) {
    ctx.fillStyle = c.color; // broad armoured torso
    ctx.beginPath();
    ctx.moveTo(-14, 24); ctx.lineTo(-16, -6); ctx.lineTo(-7, -14);
    ctx.lineTo(7, -14); ctx.lineTo(16, -6); ctx.lineTo(14, 24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d7dee8'; // great helm
    ctx.beginPath(); ctx.roundRect(-9, -30, 18, 18, 5); ctx.fill();
    ctx.fillStyle = '#2c3440';
    ctx.fillRect(-7, -21, 14, 3.5); // visor slit
    ctx.fillStyle = c.trim; // plume
    ctx.beginPath();
    ctx.moveTo(0, -30); ctx.quadraticCurveTo(14, -38, 16, -24);
    ctx.quadraticCurveTo(7, -28, 0, -26);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8fa8c8'; // tower shield
    ctx.beginPath();
    ctx.moveTo(-24, -10); ctx.lineTo(-8, -14); ctx.lineTo(-8, 12);
    ctx.quadraticCurveTo(-16, 24, -24, 16);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = c.trim; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = c.trim;
    ctx.beginPath(); ctx.arc(-16, 0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e8edf4'; ctx.lineWidth = 4; ctx.lineCap = 'round'; // sword
    ctx.beginPath(); ctx.moveTo(15, 6); ctx.lineTo(26, -16); ctx.stroke();
  },
  archer(ctx, c) {
    ctx.fillStyle = c.color; // slim hooded cloak
    ctx.beginPath();
    ctx.moveTo(-10, 24); ctx.quadraticCurveTo(-13, -8, 0, -16);
    ctx.quadraticCurveTo(13, -8, 10, 24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#33502e'; // pointed hood
    ctx.beginPath();
    ctx.moveTo(-10, -14); ctx.quadraticCurveTo(-2, -36, 9, -30);
    ctx.quadraticCurveTo(12, -18, 9, -12); ctx.lineTo(-8, -10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath(); ctx.arc(0, -17, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7a4a26'; ctx.lineWidth = 3.5; ctx.lineCap = 'round'; // longbow
    ctx.beginPath(); ctx.arc(16, -2, 21, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = '#f3e5cf'; ctx.lineWidth = 1.4;
    const bx = 16 + Math.cos(1.25) * 21, by = Math.sin(1.25) * 21;
    ctx.beginPath(); ctx.moveTo(bx, -by); ctx.lineTo(bx, by); ctx.stroke();
    ctx.strokeStyle = '#d9c9a3'; ctx.lineWidth = 2; // nocked arrow
    ctx.beginPath(); ctx.moveTo(2, -2); ctx.lineTo(24, -2); ctx.stroke();
    ctx.fillStyle = c.trim;
    ctx.fillRect(-10, 4, 20, 4); // belt
  },
  mage(ctx, c) {
    ctx.fillStyle = c.color; // flowing robe
    ctx.beginPath();
    ctx.moveTo(-15, 25); ctx.quadraticCurveTo(-9, -6, 0, -12);
    ctx.quadraticCurveTo(9, -6, 15, 25);
    ctx.quadraticCurveTo(0, 19, -15, 25);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath(); ctx.arc(0, -16, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5e35a8'; // tall bent wizard hat
    ctx.beginPath();
    ctx.moveTo(-13, -20); ctx.quadraticCurveTo(-4, -34, 8, -42);
    ctx.quadraticCurveTo(4, -30, 12, -20);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(-15, -22, 30, 4.5);
    ctx.fillStyle = c.trim;
    ctx.beginPath(); ctx.arc(8, -42, 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 3.5; ctx.lineCap = 'round'; // staff
    ctx.beginPath(); ctx.moveTo(15, 24); ctx.lineTo(19, -22); ctx.stroke();
    const glow = ctx.createRadialGradient(19, -27, 1, 19, -27, 13);
    glow.addColorStop(0, 'rgba(255,210,120,0.95)');
    glow.addColorStop(1, 'rgba(255,122,47,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(19, -27, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb347';
    ctx.beginPath(); ctx.arc(19, -27, 5, 0, Math.PI * 2); ctx.fill();
  },
  cleric(ctx, c) {
    ctx.fillStyle = c.color; // pale bell robe
    ctx.beginPath();
    ctx.moveTo(-14, 25); ctx.quadraticCurveTo(-11, -8, 0, -13);
    ctx.quadraticCurveTo(11, -8, 14, 25);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = c.trim; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-13, 22); ctx.quadraticCurveTo(0, 16, 13, 22); ctx.stroke();
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath(); ctx.arc(0, -18, 7.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,0.9)'; ctx.lineWidth = 2.5; // halo
    ctx.beginPath(); ctx.ellipse(0, -30, 10, 3.6, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#8a6a35'; ctx.lineWidth = 3.5; ctx.lineCap = 'round'; // cross staff
    ctx.beginPath(); ctx.moveTo(15, 24); ctx.lineTo(15, -24); ctx.stroke();
    ctx.strokeStyle = c.trim; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(15, -30); ctx.lineTo(15, -14);
    ctx.moveTo(7, -24); ctx.lineTo(23, -24);
    ctx.stroke();
    ctx.fillStyle = '#b0483a'; // sash
    ctx.fillRect(-8, 0, 16, 5);
  },
  brute(ctx, c) {
    ctx.fillStyle = c.color; // hunched massive frame
    ctx.beginPath();
    ctx.moveTo(-19, 24); ctx.quadraticCurveTo(-24, -10, -8, -18);
    ctx.quadraticCurveTo(10, -24, 18, -8);
    ctx.quadraticCurveTo(22, 10, 17, 24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7c3327'; // belly plate
    ctx.beginPath(); ctx.ellipse(0, 8, 12, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#caa27e';
    ctx.beginPath(); ctx.arc(0, -20, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 4; ctx.lineCap = 'round'; // horns
    ctx.beginPath(); ctx.moveTo(-8, -25); ctx.quadraticCurveTo(-19, -30, -20, -19); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, -25); ctx.quadraticCurveTo(19, -30, 20, -19); ctx.stroke();
    ctx.fillStyle = '#ff5340'; // eyes
    ctx.fillRect(-5.5, -22, 3.4, 3); ctx.fillRect(2.5, -22, 3.4, 3);
    ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 6; // club
    ctx.beginPath(); ctx.moveTo(17, 8); ctx.lineTo(27, -18); ctx.stroke();
    ctx.fillStyle = '#6e5638';
    ctx.beginPath(); ctx.arc(27, -20, 7.5, 0, Math.PI * 2); ctx.fill();
  },
  skirmisher(ctx, c) {
    ctx.fillStyle = c.color; // lean crouched body
    ctx.beginPath();
    ctx.moveTo(-9, 24); ctx.quadraticCurveTo(-14, -2, -4, -13);
    ctx.quadraticCurveTo(9, -14, 11, 2); ctx.lineTo(8, 24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a2c26'; // ash mask hood
    ctx.beginPath();
    ctx.moveTo(-9, -12); ctx.quadraticCurveTo(-6, -30, 4, -31);
    ctx.quadraticCurveTo(12, -24, 9, -11);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f3e5cf'; // mask
    ctx.beginPath(); ctx.ellipse(1, -19, 6, 7.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#241a16';
    ctx.fillRect(-3.5, -22, 3, 3.4); ctx.fillRect(2.5, -22, 3, 3.4);
    ctx.strokeStyle = '#d7dee8'; ctx.lineWidth = 3; ctx.lineCap = 'round'; // twin daggers
    ctx.beginPath(); ctx.moveTo(10, 4); ctx.lineTo(23, -6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-10, 8); ctx.lineTo(-21, 16); ctx.stroke();
    ctx.fillStyle = c.trim; // red scarf tail
    ctx.beginPath();
    ctx.moveTo(-6, -10); ctx.quadraticCurveTo(-20, -4, -22, 6);
    ctx.quadraticCurveTo(-12, 2, -5, -2);
    ctx.closePath(); ctx.fill();
  },
  hexer(ctx, c) {
    ctx.fillStyle = c.color; // tattered tall robe
    ctx.beginPath();
    ctx.moveTo(-13, 25); ctx.lineTo(-8, 14); ctx.lineTo(-4, 25); ctx.lineTo(0, 15);
    ctx.lineTo(5, 25); ctx.lineTo(9, 14); ctx.lineTo(13, 25);
    ctx.quadraticCurveTo(10, -10, 0, -14);
    ctx.quadraticCurveTo(-10, -10, -13, 25);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d9c2b0';
    ctx.beginPath(); ctx.arc(0, -18, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#40243a'; // drooping pointed hat
    ctx.beginPath();
    ctx.moveTo(-14, -21); ctx.quadraticCurveTo(-2, -30, -12, -44);
    ctx.quadraticCurveTo(6, -36, 13, -21);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(-16, -23, 32, 4);
    ctx.fillStyle = c.trim; // hex eyes
    ctx.fillRect(-4.5, -20, 3, 3); ctx.fillRect(2, -20, 3, 3);
    ctx.strokeStyle = '#3a2c26'; ctx.lineWidth = 3; ctx.lineCap = 'round'; // crooked wand
    ctx.beginPath(); ctx.moveTo(13, 10); ctx.lineTo(20, -12); ctx.lineTo(25, -16); ctx.stroke();
    ctx.fillStyle = '#e05a8a';
    ctx.beginPath(); ctx.arc(25, -17, 4, 0, Math.PI * 2); ctx.fill();
  },
  warden(ctx, c) {
    ctx.fillStyle = c.color; // colossal mantle
    ctx.beginPath();
    ctx.moveTo(-21, 26); ctx.quadraticCurveTo(-24, -12, -9, -20);
    ctx.quadraticCurveTo(0, -25, 9, -20);
    ctx.quadraticCurveTo(24, -12, 21, 26);
    ctx.quadraticCurveTo(0, 18, -21, 26);
    ctx.closePath(); ctx.fill();
    // Ember core in the chest.
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 17);
    glow.addColorStop(0, 'rgba(255,220,140,1)');
    glow.addColorStop(0.45, 'rgba(255,122,47,0.9)');
    glow.addColorStop(1, 'rgba(255,60,30,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2c1c1e';
    ctx.beginPath(); ctx.arc(0, -22, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb347'; // burning eyes
    ctx.fillRect(-6, -24, 4, 3.4); ctx.fillRect(2.5, -24, 4, 3.4);
    ctx.fillStyle = c.trim; // crown of flame spikes
    for (let i = -2; i <= 2; i++) {
      const bx = i * 7, hgt = 17 - Math.abs(i) * 3.5;
      ctx.beginPath();
      ctx.moveTo(bx - 3.6, -29); ctx.lineTo(bx, -29 - hgt); ctx.lineTo(bx + 3.6, -29);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#1d1214'; ctx.lineWidth = 6; ctx.lineCap = 'round'; // great maul
    ctx.beginPath(); ctx.moveTo(18, 16); ctx.lineTo(27, -16); ctx.stroke();
    ctx.fillStyle = '#574a42';
    ctx.beginPath(); ctx.roundRect(18, -28, 18, 14, 3); ctx.fill();
    ctx.fillStyle = '#ff7a2f';
    ctx.fillRect(25, -25, 3.5, 8);
  },
};

// ------------------------------------------------------------ effects

function drawParticles(ctx, state) {
  for (const p of state.particles) {
    ctx.fillStyle = `rgba(255,${140 + Math.floor(p.hue * 80)},60,${p.alpha})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
}

function drawFloaters(ctx, state) {
  ctx.textAlign = 'center';
  for (const f of state.floaters) {
    const alpha = Math.max(0, Math.min(1, f.t / 0.45));
    ctx.font = `bold ${f.big ? 25 : 19}px system-ui, sans-serif`;
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = `rgba(30,16,10,${alpha})`;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.globalAlpha = alpha;
    ctx.fillText(f.text, f.x, f.y);
    ctx.globalAlpha = 1;
  }
}

function drawBanner(ctx, state) {
  const b = state.banner;
  const alpha = Math.max(0, Math.min(1, b.t / 0.4)) * Math.min(1, (b.total - b.t) / 0.25 + 0.4);
  ctx.fillStyle = `rgba(30,18,14,${0.62 * alpha})`;
  ctx.fillRect(0, H / 2 - 46, W, 92);
  ctx.fillStyle = `rgba(255,122,47,${alpha})`;
  ctx.fillRect(0, H / 2 - 46, W, 3);
  ctx.fillRect(0, H / 2 + 43, W, 3);
  ctx.font = 'bold 40px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgba(243,229,207,${alpha})`;
  ctx.fillText(b.text, W / 2, H / 2 + 4);
  if (b.sub) {
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillStyle = `rgba(242,193,78,${alpha})`;
    ctx.fillText(b.sub, W / 2, H / 2 + 30);
  }
}

function drawGameOver(ctx, state) {
  ctx.fillStyle = 'rgba(24,14,10,0.78)';
  ctx.fillRect(0, 0, W, H);
  const won = state.gameOver === 'won';
  ctx.textAlign = 'center';
  ctx.font = 'bold 54px Georgia, serif';
  ctx.fillStyle = won ? PALETTE.gold : '#ff6a55';
  ctx.fillText(won ? 'THE HEARTH ENDURES' : 'THE EMBERS FADE', W / 2, H / 2 - 54);
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.parchment;
  const lines = won
    ? ['The ash-pack is scattered and the last flame still burns.',
       `Victory in ${state.round} rounds · ${state.kills} foes felled · ${state.survivors} heroes standing`]
    : ['The guard has fallen and the ash takes the crossing.',
       `Survived ${state.round} rounds · ${state.kills} foes felled`];
  ctx.fillText(lines[0], W / 2, H / 2 - 12);
  ctx.fillStyle = '#cdb894';
  ctx.fillText(lines[1], W / 2, H / 2 + 20);
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.ember;
  ctx.fillText('Use the “Play again” button to rekindle the fight →', W / 2, H / 2 + 66);
}

export { key as tileKey };
