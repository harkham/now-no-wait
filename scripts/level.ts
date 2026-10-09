// Level design : analyse d'un plan tout prêt (shared/presets.ts). Carte, rondes et leurs périodes, exposition de chaque
// case aux gardes et aux caméras au fil du temps (les portes ne s'ouvrent que près d'un garde), plus longue fenêtre
// sûre par case, cases balayées par les lasers, distances à pied. Sert à vérifier qu'un plan a plusieurs passages et
// des fenêtres jouables avant de l'essayer en partie.
// Usage : npm run level -- <clé> [durée simulée en s, 120 par défaut]
import { BX0, BX1, BY0, BY1, GRID_H, GRID_W, PLAYER_R, TILE } from '../shared/constants';
import { criticalIssue, DIRS4, idx, isInterior, levelIssues, objectMap, staticPassable } from '../shared/level';
import { PRESET_SPECS, presetLevel } from '../shared/presets';
import { emptyDyn } from '../shared/types';
import { cameraSeeRate, guardSeeRate, laserTouches, World } from '../shared/world';
import { patrolPose } from '../shared/patrol';

const key = process.argv[2] ?? 'boutique';
const T = Number(process.argv[3] ?? 120);
const DT = 0.1;
const spec = PRESET_SPECS[key];
if (!spec) throw new Error('clé inconnue ' + key);
const level = presetLevel(key);
const w = new World(level);
const dyn = emptyDyn();

console.log(`\n═══ ${spec.name} (${key}) ═══`);
if (spec.rows.length !== 16) console.log(`⚠ ${spec.rows.length} lignes au lieu de 16`);
spec.rows.forEach((r, i) => { if (r.length !== 28) console.log(`⚠ ligne ${i} : ${r.length} caractères au lieu de 28`); });
const crit = criticalIssue(level);
console.log('critique :', crit ?? 'ok');
for (const i of levelIssues(level, (id) => w.guards.find((g) => g.o.id === id)?.patrol.ok ?? true)) console.log(`  ${i.severity} : ${i.msg}`);
// Bâtiment fermé
for (let y = 0; y < GRID_H; y++)
  for (let x = 0; x < GRID_W; x++) {
    const t = level.tiles[idx(x, y)];
    if ((t !== TILE.FLOOR && t !== TILE.DOOR) || (x === w.entry.x && y === w.entry.y) || w.lockdoors.some((d) => d.x === x && d.y === y)) continue;
    for (const [dx, dy] of DIRS4) if (level.tiles[idx(x + dx, y + dy)] === TILE.OUT) console.log(`  OUVERTURE en ${x - BX0},${y - BY0}`);
  }

// Carte
const occ = objectMap(level);
const glyph = (x: number, y: number): string => {
  const o = occ.get(idx(x, y));
  const t = level.tiles[idx(x, y)];
  if (o) {
    switch (o.kind) {
      case 'entry': return 'E';
      case 'vault': return 'V';
      case 'valuable': return String(o.type + 1);
      case 'guard': return 'G';
      case 'camera': return t === TILE.WALL ? 'C' : 'c';
      case 'laser': return 'L';
      case 'gate': return 'X';
      case 'plate': return 'P';
      case 'lever': return 'K';
      case 'terminal': return 'T';
      case 'lockdoor': return 'R';
      case 'keycard': return 'k';
      case 'console': return 'S';
      case 'decor': return 'pbsuve'[o.type];
      case 'skylight': return 'O';
      case 'tool': return o.type ? 'B' : 'F';
    }
  }
  if (t === TILE.OUT) return ' ';
  if (t === TILE.WALL) return '#';
  if (t === TILE.GLASS) return 'g';
  if (t === TILE.DOOR) return 'D';
  return '.';
};
console.log('\n     ' + Array.from({ length: 28 }, (_, i) => i % 10).join(''));
for (let y = BY0; y <= BY1; y++) console.log(String(y - BY0).padStart(3) + '  ' + Array.from({ length: 28 }, (_, i) => glyph(BX0 + i, y)).join(''));

// Rondes
console.log('\nGardes :');
for (const g of w.guards) {
  const o = g.o;
  const route = o.route.map(([x, y]) => `(${x - BX0},${y - BY0})`).join(' ');
  console.log(`  ${o.id} en (${o.x - BX0},${o.y - BY0}) ${o.key ? '🔑 ' : ''}${o.card !== undefined ? `🪪${o.card} ` : ''}${o.role ?? ''} vitesse ${o.speed} attente ${o.wait} ${o.loop ? 'boucle' : 'aller-retour'} période ${g.patrol.total.toFixed(1)} s${g.patrol.ok ? '' : ' ✖ RONDE IMPOSSIBLE'} : ${route || 'immobile'}`);
}
console.log('Caméras :');
for (const c of w.cams) console.log(`  ${c.o.id} en (${c.o.x - BX0},${c.o.y - BY0}) dir ${c.o.dir} balayage ±${(c.amp * 180 / Math.PI).toFixed(0)}° période ${c.period} s canal ${c.o.channel}${c.o.invert ? ' inversé' : ''}`);
console.log('Lasers :');
for (const l of w.lasers) console.log(`  ${l.o.id} en (${l.o.x - BX0},${l.o.y - BY0}) ${l.o.vertical ? 'vertical' : 'horizontal'} mode ${l.o.mode} phase ${l.o.phase} canal ${l.o.channel}${l.o.invert ? ' inversé' : ''} faisceau (${(l.x1 - BX0).toFixed(1)},${(l.y1 - BY0).toFixed(1)})→(${(l.x2 - BX0).toFixed(1)},${(l.y2 - BY0).toFixed(1)})`);

// Couverture dans le temps
const N = GRID_W * GRID_H;
const cells: number[] = [];
for (let y = BY0 + 1; y < BY1; y++) for (let x = BX0 + 1; x < BX1; x++) if (staticPassable(level, occ, x, y) && isInterior(x, y)) cells.push(idx(x, y));
const expG = new Float64Array(N), expC = new Float64Array(N), expL = new Float64Array(N);
const gapBest = new Float64Array(N), gapCur = new Float64Array(N);
const steps = Math.round(T / DT);
for (let s = 0; s < steps; s++) {
  const t = s * DT;
  const poses = w.guards.map((g) => w.guardPose(g, t, dyn));
  // Portes : ouvertes seulement près d'un garde (le Coureur qui en ouvre une se montre de toute façon).
  const block = w.updateBlock(w.doors.map((d) => poses.some((q) => Math.abs(q.x - d.x - 0.5) < 1.15 && Math.abs(q.y - d.y - 0.5) < 1.15)));
  const cams = w.cams.map((c) => w.camState(c, t, dyn));
  const lasers = w.lasers.map((l) => w.laserState(l, t, dyn));
  for (const i of cells) {
    const x = (i % GRID_W) + 0.5, y = Math.floor(i / GRID_W) + 0.5;
    let g = false, c = false, l = false;
    for (const p of poses) if (guardSeeRate(p, x, y, block) > 0) { g = true; break; }
    for (let k = 0; k < w.cams.length; k++) if (cams[k].on && cameraSeeRate(w.cams[k], cams[k].a, x, y, block) > 0) { c = true; break; }
    for (let k = 0; k < w.lasers.length; k++) if (lasers[k].on && laserTouches(w.lasers[k], x, y, x, y, PLAYER_R)) { l = true; break; }
    if (g) expG[i] += DT;
    if (c) expC[i] += DT;
    if (l) expL[i] += DT;
    if (g || c) { gapCur[i] = 0; } else { gapCur[i] += DT; if (gapCur[i] > gapBest[i]) gapBest[i] = gapCur[i]; }
  }
}
function map(title: string, f: (i: number) => string) {
  console.log(`\n${title}`);
  console.log('     ' + Array.from({ length: 28 }, (_, i) => i % 10).join(''));
  for (let y = BY0; y <= BY1; y++) {
    let row = '';
    for (let x = BX0; x <= BX1; x++) {
      const i = idx(x, y);
      row += cells.includes(i) ? f(i) : glyph(x, y) === '.' ? '·' : glyph(x, y);
    }
    console.log(String(y - BY0).padStart(3) + '  ' + row);
  }
}
const pct = (v: number) => { const p = v / T; return p <= 0 ? '·' : p >= 0.95 ? '█' : String(Math.min(9, Math.floor(p * 10))); };
map('Exposition aux GARDES (dixièmes du temps ; · jamais, █ toujours) :', (i) => pct(expG[i]));
map('Exposition aux CAMÉRAS :', (i) => pct(expC[i]));
map('Exposition GARDES + CAMÉRAS : plus longue fenêtre sûre (s ; · jamais exposé, 0 = < 1 s, ★ ≥ 10 s) :', (i) => {
  if (expG[i] + expC[i] <= 0) return '·';
  const g = gapBest[i];
  return g >= 10 ? '★' : String(Math.floor(g));
});
map('LASERS (dixièmes du temps où le faisceau est allumé sur la case) :', (i) => pct(expL[i]));

// Distances à pied (ignorant la sécurité) depuis l'entrée
const dist = new Int32Array(N).fill(-1);
const q: number[] = [idx(w.entry.ix, w.entry.iy)];
dist[q[0]] = 0;
const passable = (x: number, y: number) => isInterior(x, y) && staticPassable(level, occ, x, y);
while (q.length) {
  const i = q.shift()!;
  const x = i % GRID_W, y = Math.floor(i / GRID_W);
  for (const [dx, dy] of DIRS4) {
    const nx = x + dx, ny = y + dy;
    if (!passable(nx, ny)) continue;
    const j = idx(nx, ny);
    if (dist[j] >= 0) continue;
    dist[j] = dist[i] + 1;
    q.push(j);
  }
}
const near = (x: number, y: number) => { let b = -1; for (const [dx, dy] of [[0, 0], ...DIRS4]) { const j = idx(x + dx, y + dy); if (j >= 0 && j < N && dist[j] >= 0 && (b < 0 || dist[j] < b)) b = dist[j]; } return b; };
console.log('\nDistances à pied depuis l’entrée (cases) :');
console.log(`  coffre : ${Math.min(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => near(w.vault.x + a, w.vault.y + b)).filter((d) => d >= 0))}`);
for (const v of w.valuables) console.log(`  objet ${v.type + 1} (${v.x - BX0},${v.y - BY0}) : ${dist[idx(v.x, v.y)]}`);
for (const c of w.consoles) console.log(`  console (${c.x - BX0},${c.y - BY0}) : ${near(c.x, c.y)}`);
for (const k of w.keycards) console.log(`  badge ${k.color} (${k.x - BX0},${k.y - BY0}) : ${dist[idx(k.x, k.y)]}`);
const unreachable = cells.filter((i) => dist[i] < 0 && !w.gates.some((g) => idx(g.x, g.y) === i) && !w.lockdoors.some((g) => idx(g.x, g.y) === i));
if (unreachable.length) console.log(`  ⚠ ${unreachable.length} cases inaccessibles sans mécanisme (grilles / portes à badge non comptées)`);
// Consignes
for (const [x0, y0, x1, y1, msg, post] of spec.hints ?? []) console.log(`  consigne [${x0},${y0}→${x1},${y1}] ${post ?? 'tous'} : ${msg.slice(0, 60)}…`);
