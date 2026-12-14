// Emberfall Tactics — make.fun entry program (Node 22+, standard library
// only, erasable TypeScript: runs as-is with `node main.ts`).
//
// The game itself is the static site in game/ (index.html + ES modules,
// no network, no build step). This program hands it in: it copies game/
// and screenshots/ into the output directory (MAKEFUN_OUTPUT_DIR, or
// /output in the grader) and writes dossier.json there with the vendored
// make.fun library, under the same caps the scorer applies.
//
// Local check:  MAKEFUN_OUTPUT_DIR=/tmp/emberfall-out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Create the output tree (never delete the output directory itself) and
// copy the entry payload beside this file into it.
mkdirSync(outDir, { recursive: true });
cpSync(join(repoRoot, 'game'), join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync(join(repoRoot, 'screenshots'))) {
  cpSync(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
}

// The scorer's caps: dossier text budget, at most 4 screenshots of
// 256 KiB each, and the game/ tree limits that keep /output within its
// 1000-entry ceiling.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(outDir, caps);
  writeFileSync(join(outDir, 'dossier.json'), dossier);
  console.log(`Emberfall Tactics: dossier.json written to ${join(outDir, 'dossier.json')} (${dossier.length} bytes)`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`Emberfall Tactics: buildDossier refused this entry: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
