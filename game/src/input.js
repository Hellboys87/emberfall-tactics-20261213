// Mouse + keyboard input. Translates raw events into board tiles and
// named commands; all game decisions stay in main.js.

import { COLS, ROWS, TILE } from './config.js';

function tileFromEvent(canvas, ev) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = Math.floor(((ev.clientX - rect.left) * scaleX) / TILE);
  const y = Math.floor(((ev.clientY - rect.top) * scaleY) / TILE);
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
  return { x, y };
}

/**
 * handlers: onTile(x, y), onHover(x, y | null), onCommand(name) where name
 * is 'next-unit' | 'confirm' | 'cancel' | 'end-turn' | 'attack' |
 * 'ability' | 'wait'.
 */
export function bindInput(canvas, handlers) {
  canvas.addEventListener('click', (ev) => {
    const t = tileFromEvent(canvas, ev);
    if (t) handlers.onTile(t.x, t.y);
  });
  canvas.addEventListener('mousemove', (ev) => {
    handlers.onHover(tileFromEvent(canvas, ev));
  });
  canvas.addEventListener('mouseleave', () => handlers.onHover(null));
  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    handlers.onCommand('cancel');
  });

  window.addEventListener('keydown', (ev) => {
    const k = ev.key.toLowerCase();
    if (k === 'tab') { ev.preventDefault(); handlers.onCommand('next-unit'); }
    else if (k === 'enter') handlers.onCommand('confirm');
    else if (k === 'escape') handlers.onCommand('cancel');
    else if (k === 'e') handlers.onCommand('end-turn');
    else if (k === 'a') handlers.onCommand('attack');
    else if (k === 'q') handlers.onCommand('ability');
    else if (k === 'w' || k === ' ') { ev.preventDefault(); handlers.onCommand('wait'); }
  });
}
