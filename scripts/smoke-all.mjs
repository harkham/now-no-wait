// Tous les scénarios de bout en bout d'un coup : le serveur est lancé ici (mode debug, port libre), puis l'Atelier et une
// partie en équipe sur chaque bâtiment de la campagne, et le serveur est arrêté. Échoue dès qu'un scénario échoue.
// Usage : npm run smoke          (N=4 pour quatre navigateurs, LEVELS=boutique,poste pour quelques bâtiments seulement)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.OUT || 'shots';
const N = process.env.N || '2';

/** Bâtiments de la campagne, lus dans shared/presets.ts (la liste CAMPAIGN). */
function campaign() {
  const src = fs.readFileSync(path.join(root, 'shared/presets.ts'), 'utf8');
  const m = src.match(/export const CAMPAIGN = \[([^\]]*)\]/);
  if (!m) throw new Error('CAMPAIGN introuvable dans shared/presets.ts');
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
}

function freePort() {
  return new Promise((res, rej) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
    srv.on('error', rej);
  });
}

function run(cmd, args, env) {
  return new Promise((res) => {
    const child = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'inherit' });
    child.on('exit', (code) => res(code ?? 1));
  });
}

const port = await freePort();
const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { cwd: root, env: { ...process.env, CT_DEBUG: '1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => {
  const to = setTimeout(() => rej(new Error('le serveur ne démarre pas')), 20000);
  server.stdout.on('data', (d) => {
    if (String(d).includes('serveur prêt')) {
      clearTimeout(to);
      res();
    }
  });
  server.on('exit', () => rej(new Error('le serveur s’est arrêté')));
}).catch((e) => {
  console.error('✖', e.message);
  server.kill();
  process.exit(1);
});
const env = { BASE: `http://localhost:${port}` };
const levels = process.env.LEVELS ? process.env.LEVELS.split(',') : campaign();
const results = [];
try {
  console.log('\n═══ Atelier ═══');
  results.push(['atelier', await run(process.execPath, ['scripts/atelier.mjs'], { ...env, OUT: `${OUT}/atelier` })]);
  for (const level of levels) {
    console.log(`\n═══ Partie en équipe : ${level} ═══`);
    results.push([level, await run(process.execPath, ['scripts/team.mjs'], { ...env, N, LEVEL: level, OUT: `${OUT}/${level}` })]);
  }
} finally {
  server.kill();
}
const failed = results.filter(([, code]) => code !== 0);
console.log('\n═══ Bilan ═══');
for (const [name, code] of results) console.log(`  ${code === 0 ? '✔' : '✖'} ${name}`);
process.exit(failed.length ? 1 : 0);
