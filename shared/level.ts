// Outils autour du format de niveau : grille, empreintes, accessibilité, validation.
import { BX0, BX1, BY0, BY1, COSTS, GRID_H, GRID_W, KEY_COLORS, TILE, VALUABLE_COUNT, VALUABLE_TYPES } from './constants';
import type { LObj, Level, ObjKind } from './types';

export const idx = (x: number, y: number) => y * GRID_W + x;
export const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H;
export const inBuilding = (x: number, y: number) => x >= BX0 && x <= BX1 && y >= BY0 && y <= BY1;
export const isInterior = (x: number, y: number) => x > BX0 && x < BX1 && y > BY0 && y < BY1;
export const isPerimeter = (x: number, y: number) => inBuilding(x, y) && !isInterior(x, y);
export const isCorner = (x: number, y: number) => (x === BX0 || x === BX1) && (y === BY0 || y === BY1);

export const DIRS4: [number, number][] = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
];

export function tileAt(level: Level, x: number, y: number): number {
  if (!inGrid(x, y)) return TILE.WALL;
  return level.tiles[idx(x, y)];
}

export function footprint(o: { kind: ObjKind; x: number; y: number }): [number, number][] {
  if (o.kind === 'vault')
    return [
      [o.x, o.y],
      [o.x + 1, o.y],
      [o.x, o.y + 1],
      [o.x + 1, o.y + 1],
    ];
  return [[o.x, o.y]];
}

export function objectMap(level: Level): Map<number, LObj> {
  const m = new Map<number, LObj>();
  for (const o of level.objects) for (const [x, y] of footprint(o)) m.set(idx(x, y), o);
  return m;
}

export function findObj(level: Level, id: string): LObj | undefined {
  return level.objects.find((o) => o.id === id);
}

export function cloneLevel(level: Level): Level {
  return JSON.parse(JSON.stringify(level));
}

/** Nom d'un objet de valeur dans ce bâtiment : celui que le plan lui donne, sinon le nom de toujours. */
export function valuableName(level: Pick<Level, 'loot'>, type: number): string {
  return level.loot?.[type] || VALUABLE_TYPES[type] || VALUABLE_TYPES[0];
}

/** Objets qui bloquent physiquement le passage (en permanence). */
export const SOLID_KINDS = new Set<ObjKind>(['vault', 'decor', 'terminal', 'console']);
/** Objets fixés dans un mur. */
export const WALL_KINDS = new Set<ObjKind>(['lever']);

export function levelCost(level: Level): number {
  let c = 0;
  for (const o of level.objects) c += COSTS[o.kind] ?? 0;
  return c;
}

export function newId(level: Level): string {
  return 'o' + level.nextId++;
}

// ── Niveau de base ────────────────────────────────────────────
export function createBaseLevel(): Level {
  const tiles = new Array(GRID_W * GRID_H).fill(TILE.OUT);
  const paint = new Array(GRID_W * GRID_H).fill(0);
  for (let y = BY0; y <= BY1; y++)
    for (let x = BX0; x <= BX1; x++) tiles[idx(x, y)] = isPerimeter(x, y) ? TILE.WALL : TILE.FLOOR;
  const level: Level = { tiles, paint, objects: [], nextId: 1 };
  const ex = Math.floor((BX0 + BX1) / 2);
  level.tiles[idx(ex, BY1)] = TILE.DOOR;
  level.objects.push({ id: newId(level), kind: 'entry', x: ex, y: BY1 });
  level.objects.push({ id: newId(level), kind: 'vault', x: ex, y: BY0 + 2 });
  level.objects.push({ id: newId(level), kind: 'valuable', x: BX0 + 3, y: BY0 + 3, type: 0 });
  level.objects.push({ id: newId(level), kind: 'valuable', x: BX1 - 3, y: BY0 + 3, type: 1 });
  level.objects.push({ id: newId(level), kind: 'valuable', x: BX1 - 3, y: BY1 - 3, type: 2 });
  return level;
}

// ── Entrée / van ─────────────────────────────────────────────
export interface EntryInfo {
  x: number;
  y: number;
  /** case intérieure devant la porte */
  ix: number;
  iy: number;
  /** case extérieure devant la porte */
  ox: number;
  oy: number;
  side: 'N' | 'S' | 'E' | 'W';
  van: { x: number; y: number; angle: number };
  spawns: [number, number][];
}

export function entryInfo(level: Level): EntryInfo {
  const e = level.objects.find((o) => o.kind === 'entry')!;
  const { x, y } = e;
  let side: EntryInfo['side'] = 'S';
  if (y === BY0) side = 'N';
  else if (x === BX0) side = 'W';
  else if (x === BX1) side = 'E';
  const n: Record<string, [number, number]> = { S: [0, 1], N: [0, -1], W: [-1, 0], E: [1, 0] };
  const [nx, ny] = n[side];
  const ox = x + nx,
    oy = y + ny;
  // Le van est garé sur la voie extérieure (deuxième anneau de la marge).
  const vx = x + nx * 2 + 0.5,
    vy = y + ny * 2 + 0.5;
  const horizontal = side === 'N' || side === 'S';
  const van = {
    x: horizontal ? vx + (x > GRID_W / 2 ? -1.3 : 1.3) : vx + nx * -0.12,
    y: horizontal ? vy + ny * -0.12 : vy + (y > GRID_H / 2 ? -1.3 : 1.3),
    angle: horizontal ? 0 : Math.PI / 2,
  };
  const spawns: [number, number][] = [];
  const offs = [0, -1, 1, -2, 2, -3];
  for (const o of offs) {
    const sx = horizontal ? ox + o : ox;
    const sy = horizontal ? oy : oy + o;
    spawns.push([sx + 0.5, sy + 0.5]);
  }
  return { x, y, ix: x - nx, iy: y - ny, ox, oy, side, van, spawns };
}

/** Normale (vers l'intérieur ouvert) d'un objet posé dans un mur. */
export function wallMount(level: Level, x: number, y: number, prefer = -1, occ = objectMap(level)): [number, number] | null {
  const opts: [number, number][] = [];
  for (const [dx, dy] of DIRS4) {
    const nx = x + dx,
      ny = y + dy;
    if (!isInterior(nx, ny)) continue;
    const t = tileAt(level, nx, ny);
    if (t !== TILE.FLOOR && t !== TILE.DOOR) continue;
    const o = occ.get(idx(nx, ny));
    if (o && SOLID_KINDS.has(o.kind)) continue;
    opts.push([dx, dy]);
  }
  if (!opts.length) return null;
  if (prefer >= 0) {
    const a = (prefer * Math.PI) / 4;
    const px = Math.cos(a),
      py = Math.sin(a);
    opts.sort((p, q) => q[0] * px + q[1] * py - (p[0] * px + p[1] * py));
  }
  return opts[0];
}

/** Direction (0-7) naturelle pour une caméra posée en (x, y). */
export function defaultCameraDir(level: Level, x: number, y: number): number {
  if (tileAt(level, x, y) !== TILE.WALL) return 2;
  const m = wallMount(level, x, y);
  if (!m) return 2;
  const [dx, dy] = m;
  if (dx === 1) return 0;
  if (dy === 1) return 2;
  if (dx === -1) return 4;
  return 6;
}

// ── Accessibilité statique ────────────────────────────────────
export function staticPassable(level: Level, occ: Map<number, LObj>, x: number, y: number): boolean {
  if (!inBuilding(x, y)) return false;
  const t = level.tiles[idx(x, y)];
  if (t !== TILE.FLOOR && t !== TILE.DOOR) return false;
  const o = occ.get(idx(x, y));
  if (o && SOLID_KINDS.has(o.kind)) return false;
  return true;
}

export function reachability(level: Level, occ = objectMap(level)): Uint8Array {
  const seen = new Uint8Array(GRID_W * GRID_H);
  const e = level.objects.find((o) => o.kind === 'entry');
  if (!e) return seen;
  const q: number[] = [e.x, e.y];
  seen[idx(e.x, e.y)] = 1;
  while (q.length) {
    const y = q.pop()!,
      x = q.pop()!;
    for (const [dx, dy] of DIRS4) {
      const nx = x + dx,
        ny = y + dy;
      if (!inBuilding(nx, ny)) continue;
      const i = idx(nx, ny);
      if (seen[i]) continue;
      if (!staticPassable(level, occ, nx, ny)) continue;
      if (isPerimeter(nx, ny)) continue;
      seen[i] = 1;
      q.push(nx, ny);
    }
  }
  return seen;
}

function touchesReach(reach: Uint8Array, cells: [number, number][]): boolean {
  for (const [x, y] of cells) {
    if (reach[idx(x, y)]) return true;
    for (const [dx, dy] of DIRS4) if (inGrid(x + dx, y + dy) && reach[idx(x + dx, y + dy)]) return true;
  }
  return false;
}

export interface LevelIssue {
  severity: 'error' | 'warn';
  msg: string;
  id?: string;
}

/** Erreurs bloquantes (rejet d'une modification) : le coffre et les objets de valeur doivent rester accessibles. */
export function criticalIssue(level: Level): string | null {
  const occ = objectMap(level);
  const reach = reachability(level, occ);
  const e = level.objects.find((o) => o.kind === 'entry');
  if (!e) return "Il faut une entrée";
  const vault = level.objects.find((o) => o.kind === 'vault');
  if (!vault) return 'Il faut un coffre';
  if (!touchesReach(reach, footprint(vault))) return 'Le coffre doit rester accessible depuis l’entrée';
  for (const o of level.objects)
    if (o.kind === 'valuable' && !reach[idx(o.x, o.y)]) return 'Les objets de valeur doivent rester accessibles';
  return null;
}

export function levelIssues(level: Level, routeOk?: (id: string) => boolean): LevelIssue[] {
  const issues: LevelIssue[] = [];
  const crit = criticalIssue(level);
  if (crit) issues.push({ severity: 'error', msg: crit });
  const occ = objectMap(level);
  const reach = reachability(level, occ);
  const keys = new Set<number>();
  for (const o of level.objects) {
    if (o.kind === 'keycard') keys.add(o.color);
    if (o.kind === 'guard' && o.card !== undefined) keys.add(o.card);
  }
  const doorColors = new Set<number>();
  for (const o of level.objects) {
    if (o.kind === 'lockdoor') doorColors.add(o.color);
    if (o.kind === 'keycard' && !reach[idx(o.x, o.y)])
      issues.push({ severity: 'warn', msg: `Badge ${KEY_COLORS[o.color].name} hors d’atteinte`, id: o.id });
    if ((o.kind === 'terminal' || o.kind === 'lever' || o.kind === 'console') && !touchesReach(reach, [[o.x, o.y]]))
      issues.push({ severity: 'warn', msg: `${o.kind === 'lever' ? 'Levier' : o.kind === 'console' ? 'Console' : 'Terminal'} inaccessible`, id: o.id });
    if (o.kind === 'guard' && routeOk && !routeOk(o.id))
      issues.push({ severity: 'warn', msg: 'Parcours de garde impossible', id: o.id });
  }
  for (const c of doorColors)
    if (!keys.has(c)) issues.push({ severity: 'warn', msg: `Aucun badge ${KEY_COLORS[c].name} pour ouvrir la porte` });
  const vals = level.objects.filter((o) => o.kind === 'valuable').length;
  if (vals !== VALUABLE_COUNT) issues.push({ severity: 'warn', msg: `${VALUABLE_COUNT} objets de valeur attendus` });
  return issues;
}

/** Orientation d'une porte : true si elle traverse un mur horizontal (murs à gauche et à droite). */
export function doorHorizontal(level: Level, x: number, y: number): boolean {
  const solid = (tx: number, ty: number) => {
    const t = tileAt(level, tx, ty);
    return t === TILE.WALL || t === TILE.GLASS;
  };
  const lr = solid(x - 1, y) || solid(x + 1, y);
  const ud = solid(x, y - 1) || solid(x, y + 1);
  if (lr && !ud) return true;
  if (ud && !lr) return false;
  return solid(x - 1, y) && solid(x + 1, y) ? true : !(solid(x, y - 1) && solid(x, y + 1));
}
