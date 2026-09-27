// Patrouilles de gardes : chemin A* entre les étapes, lissage, puis chronologie déterministe.
import { BX0, BX1, BY0, BY1, GRID_H, GRID_W, GUARD_SPEEDS, GUARD_TURN_SPEED, GUARD_WAITS, TILE } from './constants';
import { angleDiff, lerpAngle } from './geometry';
import { idx, objectMap, SOLID_KINDS } from './level';
import type { GuardObj, Level } from './types';

interface Leg {
  kind: 'move' | 'turn' | 'wait';
  t0: number;
  dur: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  a0: number;
  a1: number;
}

export interface Patrol {
  legs: Leg[];
  total: number;
  ok: boolean;
  /** points du chemin (centres) pour l'affichage */
  path: [number, number][];
  stationary: boolean;
  baseAngle: number;
}

export interface Pose {
  x: number;
  y: number;
  a: number;
  moving: boolean;
}

/** Grille de marche des gardes : 1 = praticable. */
export function guardWalkGrid(level: Level): Uint8Array {
  const g = new Uint8Array(GRID_W * GRID_H);
  const occ = objectMap(level);
  for (let y = BY0 + 1; y < BY1; y++)
    for (let x = BX0 + 1; x < BX1; x++) {
      const i = idx(x, y);
      const t = level.tiles[i];
      if (t !== TILE.FLOOR && t !== TILE.DOOR) continue;
      const o = occ.get(i);
      if (o && SOLID_KINDS.has(o.kind)) continue;
      g[i] = 1;
    }
  return g;
}

const SQ2 = Math.SQRT2;
const N8: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQ2],
  [1, -1, SQ2],
  [-1, 1, SQ2],
  [-1, -1, SQ2],
];

export function astar(walk: Uint8Array, sx: number, sy: number, tx: number, ty: number): [number, number][] | null {
  if (!walk[idx(sx, sy)] || !walk[idx(tx, ty)]) return null;
  if (sx === tx && sy === ty) return [[sx, sy]];
  const N = GRID_W * GRID_H;
  const g = new Float64Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const open: number[] = [];
  const f = new Float64Array(N).fill(Infinity);
  const h = (x: number, y: number) => {
    const dx = Math.abs(x - tx),
      dy = Math.abs(y - ty);
    return Math.max(dx, dy) + (SQ2 - 1) * Math.min(dx, dy);
  };
  const s = idx(sx, sy),
    t = idx(tx, ty);
  g[s] = 0;
  f[s] = h(sx, sy);
  open.push(s);
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
    const cur = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (cur === t) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % GRID_W,
      cy = (cur / GRID_W) | 0;
    for (const [dx, dy, c] of N8) {
      const nx = cx + dx,
        ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H) continue;
      const ni = idx(nx, ny);
      if (!walk[ni] || closed[ni]) continue;
      if (dx && dy && (!walk[idx(cx + dx, cy)] || !walk[idx(cx, cy + dy)])) continue;
      const ng = g[cur] + c;
      if (ng < g[ni]) {
        g[ni] = ng;
        f[ni] = ng + h(nx, ny);
        from[ni] = cur;
        open.push(ni);
      }
    }
  }
  if (from[t] === -1) return null;
  const path: [number, number][] = [];
  let c = t;
  while (c !== -1) {
    path.push([c % GRID_W, (c / GRID_W) | 0]);
    if (c === s) break;
    c = from[c];
  }
  path.reverse();
  return path;
}

/** Vérifie qu'un segment entre deux centres de case reste sur des cases praticables (avec une marge). */
function clearLine(walk: Uint8Array, ax: number, ay: number, bx: number, by: number): boolean {
  const len = Math.hypot(bx - ax, by - ay);
  const steps = Math.ceil(len / 0.1);
  const nx = -(by - ay) / (len || 1),
    ny = (bx - ax) / (len || 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / (steps || 1);
    const x = ax + (bx - ax) * t,
      y = ay + (by - ay) * t;
    for (const o of [-0.34, 0, 0.34]) {
      const px = Math.floor(x + nx * o),
        py = Math.floor(y + ny * o);
      if (px < 0 || py < 0 || px >= GRID_W || py >= GRID_H || !walk[idx(px, py)]) return false;
    }
  }
  return true;
}

function smooth(walk: Uint8Array, cells: [number, number][]): [number, number][] {
  const pts = cells.map(([x, y]) => [x + 0.5, y + 0.5] as [number, number]);
  if (pts.length <= 2) return pts;
  const out: [number, number][] = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !clearLine(walk, pts[i][0], pts[i][1], pts[j][0], pts[j][1])) j--;
    out.push(pts[j]);
    i = j;
  }
  return out;
}

export const DIR_ANGLE = (d: number) => (d * Math.PI) / 4;

/** Vitesse de marche d'un garde (cases/s). */
export function guardSpeed(g: GuardObj): number {
  return GUARD_SPEEDS[g.speed] ?? GUARD_SPEEDS[1];
}

export function buildPatrol(level: Level, g: GuardObj, walk = guardWalkGrid(level)): Patrol {
  const speed = guardSpeed(g);
  const wait = GUARD_WAITS[g.wait] ?? 1;
  const baseAngle = DIR_ANGLE(g.dir);
  const stationary: Patrol = {
    legs: [],
    total: 6,
    ok: true,
    path: [[g.x + 0.5, g.y + 0.5]],
    stationary: true,
    baseAngle,
  };
  if (!g.route.length) return stationary;
  const stops: [number, number][] = [[g.x, g.y], ...g.route];
  const order: [number, number][] = g.loop ? [...stops, [g.x, g.y]] : [...stops, ...stops.slice(0, -1).reverse()];
  // Chemins entre étapes consécutives.
  const segments: [number, number][][] = [];
  for (let i = 0; i < order.length - 1; i++) {
    const p = astar(walk, order[i][0], order[i][1], order[i + 1][0], order[i + 1][1]);
    if (!p) return { ...stationary, ok: false };
    segments.push(smooth(walk, p));
  }
  const legs: Leg[] = [];
  let t = 0;
  let angle = baseAngle;
  let firstMove = true;
  const path: [number, number][] = [];
  const push = (l: Omit<Leg, 't0'>) => {
    if (l.dur <= 0) return;
    legs.push({ ...l, t0: t });
    t += l.dur;
  };
  for (const seg of segments) {
    for (let k = 0; k < seg.length - 1; k++) {
      const [x0, y0] = seg[k];
      const [x1, y1] = seg[k + 1];
      if (!path.length || path[path.length - 1][0] !== x0 || path[path.length - 1][1] !== y0) path.push([x0, y0]);
      path.push([x1, y1]);
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1e-6) continue;
      const a = Math.atan2(y1 - y0, x1 - x0);
      // Le garde part directement dans la direction de sa première étape.
      if (firstMove) {
        angle = a;
        firstMove = false;
      }
      const d = Math.abs(angleDiff(a, angle));
      if (d > 0.25) push({ kind: 'turn', dur: Math.max(0.15, d / GUARD_TURN_SPEED), x0, y0, x1: x0, y1: y0, a0: angle, a1: a });
      push({ kind: 'move', dur: len / speed, x0, y0, x1, y1, a0: a, a1: a });
      angle = a;
    }
    // Pause à l'étape.
    const last = seg[seg.length - 1];
    if (wait > 0) push({ kind: 'wait', dur: wait, x0: last[0], y0: last[1], x1: last[0], y1: last[1], a0: angle, a1: angle });
  }
  if (!legs.length) return stationary;
  // Demi-tour final pour boucler sans saut d'orientation.
  const first = legs.find((l) => l.kind === 'move');
  if (first && Math.abs(angleDiff(first.a0, angle)) > 0.25) {
    const end = legs[legs.length - 1];
    const d = Math.abs(angleDiff(first.a0, angle));
    push({ kind: 'turn', dur: Math.max(0.15, d / GUARD_TURN_SPEED), x0: end.x1, y0: end.y1, x1: end.x1, y1: end.y1, a0: angle, a1: first.a0 });
  }
  return { legs, total: t, ok: true, path, stationary: false, baseAngle };
}

export function patrolPose(p: Patrol, tau: number, home: { x: number; y: number }): Pose {
  if (p.stationary || !p.legs.length) {
    // Garde immobile : il balaie du regard, lentement.
    const a = p.baseAngle + Math.sin((tau / p.total) * Math.PI * 2) * 0.75;
    return { x: home.x + 0.5, y: home.y + 0.5, a, moving: false };
  }
  let t = tau % p.total;
  if (t < 0) t += p.total;
  // Recherche dichotomique de l'étape courante.
  let lo = 0,
    hi = p.legs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p.legs[mid].t0 <= t) lo = mid;
    else hi = mid - 1;
  }
  const l = p.legs[lo];
  const u = Math.min(1, Math.max(0, (t - l.t0) / l.dur));
  if (l.kind === 'move') return { x: l.x0 + (l.x1 - l.x0) * u, y: l.y0 + (l.y1 - l.y0) * u, a: l.a0, moving: true };
  if (l.kind === 'turn') return { x: l.x0, y: l.y0, a: lerpAngle(l.a0, l.a1, smoothstep(u)), moving: false };
  // Pause : coup d'œil à gauche puis à droite.
  const look = Math.sin(u * Math.PI * 2) * 0.7 * Math.min(1, l.dur / 1.5);
  return { x: l.x0, y: l.y0, a: l.a0 + look, moving: false };
}

/** Chemin de marche d'un garde d'un point à un autre (A* lissé), en points aplatis [x0, y0, x1, y1…], ou null. */
export function walkPath(walk: Uint8Array, ax: number, ay: number, bx: number, by: number): number[] | null {
  const cells = astar(walk, Math.floor(ax), Math.floor(ay), Math.floor(bx), Math.floor(by));
  if (!cells) return null;
  return [ax, ay, ...smooth(walk, cells).slice(1, -1).flat(), bx, by];
}

/** Longueur d'un chemin en points aplatis, à partir de l'indice `from`. */
export function pathLength(pts: number[], from = 0): number {
  let len = 0;
  for (let i = from; i + 3 < pts.length; i += 2) len += Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
  return len;
}

/** Garde en détour ([début, fin, x0, y0, x1, y1…]) : il suit le chemin puis, arrivé, regarde autour de lui. */
export function lurePose(l: number[], t: number, speed: number): Pose {
  let d = (t - l[0]) * speed;
  let a = 0;
  for (let i = 2; i + 3 < l.length; i += 2) {
    const dx = l[i + 2] - l[i],
      dy = l[i + 3] - l[i + 1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    a = Math.atan2(dy, dx);
    if (d < len) return { x: l[i] + (dx * d) / len, y: l[i + 1] + (dy * d) / len, a, moving: true };
    d -= len;
  }
  return { x: l[l.length - 2], y: l[l.length - 1], a: a + Math.sin((d / speed) * 2) * 0.9, moving: false };
}

function smoothstep(u: number) {
  return u * u * (3 - 2 * u);
}

/** Horloge de patrouille : les alarmes accélèrent les gardes. */
export function patrolClock(t: number, alarms: [number, number][], boost: number): number {
  let extra = 0;
  for (const [a, b] of alarms) {
    if (t <= a) continue;
    extra += Math.min(t, b) - a;
  }
  return t + extra * boost;
}
