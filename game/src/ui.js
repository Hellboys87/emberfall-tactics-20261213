// DOM side-panel: turn-order chips, selected-unit card, action buttons,
// damage forecast, terrain legend and the battle log. The canvas shows the
// board; everything a tactician needs to *decide* lives here.

import { TERRAIN, CLASSES } from './config.js';
import { terrainSummary, terrainAt } from './terrain.js';
import { classOf, initiativeOrder, isSpent, alive } from './units.js';

const $ = (id) => document.getElementById(id);

export function buildLegend() {
  const el = $('legend');
  el.innerHTML = '';
  const swatch = {
    plain: '#c79a5e', forest: '#4c6234', hill: '#b57e46',
    water: '#3d7d8c', rock: '#574a42', fort: '#c9b18a',
  };
  for (const [keyName, t] of Object.entries(TERRAIN)) {
    const row = document.createElement('div');
    row.className = 'legend-row';
    row.innerHTML = `<span class="swatch" style="background:${swatch[keyName]}"></span>
      <b>${t.name}</b><span>${terrainSummary(keyName)}</span>`;
    el.appendChild(row);
  }
  // Overlay legend: the purple danger zone shown while hovering a foe.
  const danger = document.createElement('div');
  danger.className = 'legend-row';
  danger.innerHTML = `<span class="swatch" style="background:rgba(168,85,247,0.25);border:2px solid #c084fc"></span>
    <b>Danger zone</b><span>hover a foe: tiles it can attack next phase</span>`;
  el.appendChild(danger);
}

export function logLine(state, text, kind = '') {
  state.log.push({ text, kind });
  if (state.log.length > 60) state.log.shift();
  const el = $('log');
  el.innerHTML = state.log
    .map((l) => `<div class="log-line ${l.kind}">${escapeHtml(l.text)}</div>`)
    .join('');
  el.scrollTop = el.scrollHeight;
}

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function refreshPanel(state, handlers) {
  $('level-label').textContent = state.level.title;
  $('objective').textContent = state.level.objective;
  $('round-label').textContent = `Round ${state.round}`;
  const phaseEl = $('phase-label');
  if (state.gameOver) {
    phaseEl.textContent = state.gameOver === 'won' ? 'Victory' : 'Defeat';
    phaseEl.className = 'phase ' + state.gameOver;
  } else if (state.phase === 'player') {
    phaseEl.textContent = 'Your phase — command the hearth-guard';
    phaseEl.className = 'phase player';
  } else {
    phaseEl.textContent = 'Enemy phase — the ash moves…';
    phaseEl.className = 'phase enemy';
  }
  renderTurnOrder(state);
  renderUnitCard(state);
  renderActions(state, handlers);
  renderForecast(state);
  $('end-turn').disabled = state.phase !== 'player' || !!state.gameOver || state.busy;
  $('restart').textContent = state.gameOver ? '▶ Play again' : '↺ Restart battle';
}

function renderTurnOrder(state) {
  const el = $('turn-order');
  el.innerHTML = '';
  for (const u of initiativeOrder(state)) {
    const chip = document.createElement('div');
    const spent = u.team === 'player' && isSpent(u);
    chip.className = 'chip ' + u.team
      + (state.selected === u ? ' selected' : '')
      + (state.activeEnemy === u ? ' active' : '')
      + (spent ? ' spent' : '');
    chip.title = `${u.name} — ${classOf(u).name}, SPD ${u.spd}, HP ${u.hp}/${u.maxHp}`;
    chip.innerHTML = `<span class="dot" style="background:${classOf(u).color}"></span>
      <span class="chip-name">${u.name}</span>
      <span class="chip-hp">${u.hp}♥</span>`;
    el.appendChild(chip);
  }
}

function statusText(u) {
  const bits = [];
  if (u.burn > 0) bits.push(`🔥 Burn ${u.burn}`);
  if (u.stun > 0) bits.push('✦ Stunned');
  if (u.bless > 0) bits.push(`↑ Blessed +3 ATK (${u.bless})`);
  return bits.length ? `<div class="status">${bits.join(' · ')}</div>` : '';
}

function renderUnitCard(state) {
  const el = $('unit-card');
  const u = state.selected || state.hoverUnit;
  if (!u) {
    el.innerHTML = `<div class="card-title">No unit selected</div>
      <p class="hint">Click a blue-ringed hero. Blue tiles are movement,
      red outlines are weapon range. <b>Tab</b> cycles heroes,
      <b>E</b> ends your phase.</p>`;
    return;
  }
  const c = classOf(u);
  const tile = terrainAt(state, u.x, u.y);
  const ap = u.team === 'player'
    ? `<div class="ap">Move ${u.hasMoved ? '✗ used' : '✓ ready'} · Action ${u.hasActed ? '✗ used' : '✓ ready'}</div>`
    : '';
  el.innerHTML = `
    <div class="card-title"><span class="dot big" style="background:${c.color}"></span>
      ${u.name} <span class="class-name">${c.name}${u.boss ? ' 👑' : ''}</span></div>
    <div class="hpbar"><div style="width:${Math.max(0, (u.hp / u.maxHp) * 100)}%"></div></div>
    <div class="stats">
      <span>HP <b>${u.hp}/${u.maxHp}</b></span><span>ATK <b>${u.atk}${u.bless ? '+3' : ''}</b></span>
      <span>DEF <b>${u.def}</b></span><span>MOV <b>${u.move}</b></span>
      <span>RNG <b>${u.minRange}–${u.maxRange}</b></span><span>SPD <b>${u.spd}</b></span>
    </div>
    <div class="terrain-line">Standing on <b>${tile.name}</b> — ${terrainSummary(state.tiles[u.y * 12 + u.x])}</div>
    ${statusText(u)}${ap}
    <p class="blurb">${c.blurb}${c.ability ? `<br><b>${c.ability}:</b> ${c.abilityHint}` : ''}</p>`;
}

function renderActions(state, handlers) {
  const el = $('actions');
  el.innerHTML = '';
  const u = state.selected;
  const add = (label, fn, opts = {}) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = 'action-btn' + (opts.primary ? ' primary' : '') + (opts.active ? ' active' : '');
    b.disabled = !!opts.disabled;
    b.title = opts.title || '';
    b.addEventListener('click', fn);
    el.appendChild(b);
    return b;
  };
  if (state.preview) {
    add('⚔ Confirm (Enter)', () => handlers.onConfirm(), { primary: true });
    add('✗ Cancel (Esc)', () => handlers.onCancel());
    return;
  }
  if (!u || state.phase !== 'player' || state.gameOver) return;
  const c = CLASSES[u.classKey];
  add(u.healer ? '✚ Mend ally' : '⚔ Attack', () => handlers.onAction('attack'), {
    disabled: u.hasActed || state.busy,
    active: state.mode === 'attack',
    title: u.healer ? 'Heal an ally in range 1–2' : 'Strike a foe inside the red range outline',
  });
  add(`✦ ${c.ability}`, () => handlers.onAction('ability'), {
    disabled: u.hasActed || state.busy,
    active: state.mode === 'ability',
    title: c.abilityHint,
  });
  add('⏳ Wait', () => handlers.onAction('wait'), { disabled: state.busy });
  if (state.mode === 'ability') add('✗ Cancel (Esc)', () => handlers.onCancel());
}

function renderForecast(state) {
  const el = $('forecast');
  if (state.abilityPreview) {
    el.className = 'forecast show ability';
    el.innerHTML = state.abilityPreview;
    return;
  }
  const p = state.preview;
  if (!p) {
    el.className = 'forecast';
    el.innerHTML = '';
    return;
  }
  const { attacker, defender, f } = p;
  el.className = 'forecast show';
  if (f.heal !== undefined) {
    el.innerHTML = `<div class="fc-title">✚ ${attacker.name} mends ${defender.name}</div>
      <div class="fc-row"><span>Restores</span><b class="good">${Math.min(f.heal, defender.maxHp - defender.hp)} HP</b></div>
      <div class="fc-row"><span>${defender.name}</span><b>${defender.hp} → ${Math.min(defender.maxHp, defender.hp + f.heal)} HP</b></div>`;
    return;
  }
  const kill = f.dmg >= defender.hp;
  const counter = f.counter
    ? `<div class="fc-row counter"><span>↩ Counter</span><b>${f.counter.dmg} dmg · ${f.counter.hit}% hit · ${f.counter.crit}% crit</b></div>`
    : '<div class="fc-row counter"><span>↩ Counter</span><b class="good">none — out of reach</b></div>';
  el.innerHTML = `
    <div class="fc-title">⚔ ${attacker.name} → ${defender.name}${kill ? ' <span class="lethal">LETHAL</span>' : ''}</div>
    <div class="fc-row"><span>Damage</span><b class="${kill ? 'bad' : ''}">${f.dmg} <small>(${defender.hp} → ${Math.max(0, defender.hp - f.dmg)} HP)</small></b></div>
    <div class="fc-row"><span>Hit / Crit</span><b>${f.hit}% / ${f.crit}%</b></div>
    ${counter}`;
}

export { alive };
