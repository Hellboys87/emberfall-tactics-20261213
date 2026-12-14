// Emberfall Tactics — static configuration: board size, terrain rules,
// unit class statistics, the two battle maps and the colour palette.
// Everything tunable lives here so the rule modules stay small and readable.

export const COLS = 12;
export const ROWS = 9;
export const TILE = 64;

// Terrain table. `cost` is movement points to enter (Infinity = impassable),
// `cover` subtracts from an attacker's hit chance against a unit standing
// there, `defense` subtracts from incoming damage, `heal` restores HP at
// the start of the owner's phase, `high` grants ranged units +1 range,
// +10 hit and +2 damage when attacking from it.
export const TERRAIN = {
  plain:  { name: 'Ember Plain', glyph: '.', cost: 1,        cover: 0,  defense: 0, heal: 0, high: false },
  forest: { name: 'Ashwood',     glyph: 'F', cost: 2,        cover: 20, defense: 1, heal: 0, high: false },
  hill:   { name: 'Cinder Hill', glyph: 'H', cost: 2,        cover: 10, defense: 1, heal: 0, high: true },
  water:  { name: 'Meltwater',   glyph: '~', cost: Infinity, cover: 0,  defense: 0, heal: 0, high: false },
  rock:   { name: 'Basalt',      glyph: '#', cost: Infinity, cover: 0,  defense: 0, heal: 0, high: false },
  fort:   { name: 'Hearth Fort', glyph: '+', cost: 1,        cover: 15, defense: 2, heal: 4, high: false },
};

export const GLYPH_TO_TERRAIN = Object.fromEntries(
  Object.entries(TERRAIN).map(([key, t]) => [t.glyph, key]),
);

// Unit classes. minRange/maxRange are Manhattan distances for the basic
// attack (clerics "attack" by mending an ally). `ability` names the special
// move; its rules live in combat.js. `spd` only orders the turn-order panel
// and breaks AI ties — phases are side-based, Fire-Emblem style.
export const CLASSES = {
  knight: {
    name: 'Knight', team: 'player', hp: 30, atk: 11, def: 5, move: 4, spd: 5,
    minRange: 1, maxRange: 1, hit: 90, crit: 8,
    ability: 'Shield Bash', abilityHint: 'Adjacent foe: 60% dmg + Stun (skips its next phase)',
    color: '#5b8dd9', trim: '#f2c14e', blurb: 'Armoured wall of the hearth-guard.',
  },
  archer: {
    name: 'Archer', team: 'player', hp: 20, atk: 10, def: 2, move: 5, spd: 8,
    minRange: 2, maxRange: 3, hit: 88, crit: 15,
    ability: 'Volley', abilityHint: 'Rain arrows on a tile 2–4 away: cross AoE, 70% dmg, never misses',
    color: '#4fae62', trim: '#e8dcc0', blurb: 'Longbow of the ashwood watch. Deadly from hills.',
  },
  mage: {
    name: 'Mage', team: 'player', hp: 18, atk: 13, def: 1, move: 4, spd: 6,
    minRange: 1, maxRange: 2, hit: 85, crit: 10,
    ability: 'Fireball', abilityHint: 'Tile 1–3 away: cross AoE, 80% dmg + Burn (3 dmg/round)',
    color: '#9b5de5', trim: '#ffb347', blurb: 'Keeper of the last true flame.',
  },
  cleric: {
    name: 'Cleric', team: 'player', hp: 21, atk: 12, def: 2, move: 5, spd: 7,
    minRange: 1, maxRange: 2, hit: 100, crit: 0, healer: true,
    ability: 'Bless', abilityHint: 'Ally within 2: +3 ATK for 2 rounds',
    color: '#e8e3d5', trim: '#f2c14e', blurb: 'Mends wounds and kindles courage.',
  },
  brute: {
    name: 'Ash Brute', team: 'enemy', hp: 28, atk: 12, def: 3, move: 4, spd: 4,
    minRange: 1, maxRange: 1, hit: 82, crit: 10,
    color: '#b0483a', trim: '#3a3230', blurb: 'A mountain of cinder and spite.',
  },
  skirmisher: {
    name: 'Skirmisher', team: 'enemy', hp: 19, atk: 10, def: 2, move: 6, spd: 9,
    minRange: 1, maxRange: 1, hit: 90, crit: 18,
    color: '#8a5a44', trim: '#d94f30', blurb: 'Fast knives in the smoke.',
  },
  hexer: {
    name: 'Hexer', team: 'enemy', hp: 17, atk: 12, def: 1, move: 4, spd: 6,
    minRange: 1, maxRange: 2, hit: 84, crit: 8,
    color: '#6e3a5e', trim: '#e05a8a', blurb: 'Whispers that curdle the blood.',
  },
  warden: {
    name: 'Ember Warden', team: 'enemy', hp: 46, atk: 15, def: 5, move: 4, spd: 5,
    minRange: 1, maxRange: 2, hit: 86, crit: 12, boss: true,
    color: '#40282a', trim: '#ff7a2f', blurb: 'The ash given a crown. End it.',
  },
};

// Two hand-built maps. Rows are strings of terrain glyphs; spawns list
// [classKey, col, row, displayName]. Level 2 is the Warden's redoubt.
export const LEVELS = [
  {
    title: 'Level 1 — Ashwood Crossing',
    objective: 'Rout the ash-pack before it reaches the hearth fort.',
    map: [
      '....F....F..',
      '..F...~~..H.',
      '.....F~~....',
      '.H...F..#...',
      '..+....F..H.',
      '.H...F..#...',
      '.....F~~....',
      '..F...~~..F.',
      '....F....F..',
    ],
    players: [
      ['knight', 1, 4, 'Bram'],
      ['archer', 0, 2, 'Sella'],
      ['mage', 0, 6, 'Ivo'],
      ['cleric', 1, 3, 'Maren'],
    ],
    enemies: [
      ['brute', 10, 4, 'Ghor'],
      ['skirmisher', 9, 2, 'Vex'],
      ['skirmisher', 9, 6, 'Rill'],
      ['hexer', 11, 3, 'Mother Cind'],
      ['brute', 11, 5, 'Ulag'],
      ['hexer', 10, 7, 'Sef'],
    ],
  },
  {
    title: 'Level 2 — The Warden’s Redoubt',
    objective: 'Break the Ember Warden and scatter its court.',
    map: [
      '..F..#....F.',
      '.H...~~..H..',
      '....F~~..#..',
      '..#....F....',
      '.+..HH....+.',
      '..#....F....',
      '....F~~..#..',
      '.H...~~..H..',
      '..F..#....F.',
    ],
    players: [
      ['knight', 1, 4, 'Bram'],
      ['archer', 0, 2, 'Sella'],
      ['mage', 0, 6, 'Ivo'],
      ['cleric', 1, 3, 'Maren'],
    ],
    enemies: [
      ['warden', 10, 4, 'Ember Warden'],
      ['brute', 9, 3, 'Ghor the Returned'],
      ['brute', 9, 5, 'Ulag the Returned'],
      ['skirmisher', 8, 1, 'Vex'],
      ['skirmisher', 8, 7, 'Rill'],
      ['hexer', 11, 2, 'Mother Cind'],
      ['hexer', 11, 6, 'Sef'],
    ],
  },
];

export const PALETTE = {
  ink: '#241a16',
  panel: '#2e211b',
  parchment: '#f3e5cf',
  ember: '#ff7a2f',
  gold: '#f2c14e',
  moveBlue: 'rgba(56,140,255,0.20)',
  moveEdge: 'rgba(120,190,255,0.95)',
  dangerRed: 'rgba(255,70,50,0.85)',
  aoeOrange: 'rgba(255,140,40,0.45)',
  healGreen: 'rgba(90,220,140,0.85)',
};
