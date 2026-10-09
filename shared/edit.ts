// Opérations d'édition collaboratives. Le serveur applique les opérations (validation incluse)
// et diffuse des « patchs » que les clients appliquent tels quels.
import { isSeason, levelSeason, type SeasonId } from './season';
import { isWeather, levelWeather, type WeatherId } from './weather';
import { isEveningPick, levelEvening, type EveningId, type EveningPick } from './evenings';
import { BX0, BX1, BY0, BY1, COSTS, TILE } from './constants';
import {
  cloneLevel,
  criticalIssue,
  defaultCameraDir,
  findObj,
  footprint,
  idx,
  inBuilding,
  isCorner,
  isInterior,
  isPerimeter,
  levelCost,
  newId,
  objectMap,
  SOLID_KINDS,
  tileAt,
  wallMount,
} from './level';
import { PROP_SPECS, type LObj, type Level, type ObjKind } from './types';

export type EditOp =
  | { t: 'tiles'; cells: [number, number][]; tile: number }
  | { t: 'paint'; cells: [number, number][]; paint: number }
  | { t: 'place'; kind: ObjKind; x: number; y: number; props?: Record<string, unknown> }
  | { t: 'move'; id: string; x: number; y: number }
  | { t: 'set'; id: string; props: Record<string, unknown> }
  | { t: 'route'; id: string; route: [number, number][] }
  | { t: 'remove'; id: string }
  | { t: 'erase'; cells: [number, number][] }
  | { t: 'load'; level: Level }
  | { t: 'weather'; weather: WeatherId }
  | { t: 'season'; season: SeasonId }
  /** soirée du plan (`'normal'` : aucune) */
  | { t: 'evening'; evening: EveningPick };

export interface Patch {
  tiles?: [number, number, number][];
  paint?: [number, number, number][];
  up?: LObj[];
  del?: string[];
  nextId?: number;
  full?: Level;
  /** météo du plan (shared/weather.ts) */
  weather?: WeatherId;
  /** saison du plan (shared/season.ts) */
  season?: SeasonId;
  /** soirée du plan (shared/evenings.ts) ; `null` : plus de soirée */
  evening?: EveningId | null;
}

export interface EditResult {
  patch: Patch | null;
  error?: string;
}

export const PLACEABLE = new Set<ObjKind>([
  'guard',
  'camera',
  'laser',
  'gate',
  'plate',
  'lever',
  'terminal',
  'lockdoor',
  'keycard',
  'decor',
  'console',
]);
export const MANDATORY = new Set<ObjKind>(['entry', 'vault', 'valuable']);

const LIMITS: Partial<Record<ObjKind, number>> = { keycard: 6, decor: 60, guard: 12, camera: 16, laser: 20, console: 2 };
const MAX_OBJECTS = 160;
const MAX_ROUTE = 12;

export function defaultProps(kind: ObjKind): Record<string, unknown> {
  switch (kind) {
    case 'guard':
      return { route: [], loop: true, speed: 1, wait: 1, dir: 2 };
    case 'camera':
      return { dir: 2, sweep: 2, speed: 0, channel: -1, invert: false };
    case 'laser':
      return { vertical: false, mode: 0, phase: 0, channel: -1, invert: false };
    case 'gate':
      return { channel: 0, invert: false };
    case 'plate':
    case 'lever':
    case 'terminal':
      return { channel: 0 };
    case 'lockdoor':
    case 'keycard':
      return { color: 0 };
    case 'decor':
      return { type: 0, rot: 0 };
    case 'valuable':
      return { type: 0 };
    default:
      return {};
  }
}

function sanitizeProps(kind: ObjKind, props: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const spec = PROP_SPECS[kind];
  if (!spec || !props) return out;
  for (const k of Object.keys(spec)) {
    if (k in props && spec[k].includes(props[k] as never)) out[k] = props[k];
  }
  return out;
}

/** Une case peut-elle accueillir un objet de ce type ? (hors occupation) */
export function cellAccepts(level: Level, kind: ObjKind, x: number, y: number): boolean {
  if (!inBuilding(x, y)) return false;
  const t = tileAt(level, x, y);
  if (kind === 'entry') {
    if (!isPerimeter(x, y) || isCorner(x, y)) return false;
    return t === TILE.WALL || t === TILE.GLASS || t === TILE.DOOR;
  }
  if (kind === 'camera') {
    if (t === TILE.WALL) return !isCorner(x, y) && wallMount(level, x, y) !== null;
    return isInterior(x, y) && t === TILE.FLOOR;
  }
  if (kind === 'lever') return t === TILE.WALL && !isCorner(x, y) && wallMount(level, x, y) !== null;
  return isInterior(x, y) && t === TILE.FLOOR;
}

function freeCells(occ: Map<number, LObj>, cells: [number, number][], self?: string): boolean {
  for (const [x, y] of cells) {
    const o = occ.get(idx(x, y));
    if (o && o.id !== self) return false;
  }
  return true;
}

function dedupe(cells: [number, number][], max = 400): [number, number][] {
  const seen = new Set<number>();
  const out: [number, number][] = [];
  for (const c of cells) {
    if (!Array.isArray(c) || c.length !== 2) continue;
    const x = c[0] | 0,
      y = c[1] | 0;
    if (!inBuilding(x, y)) continue;
    const k = idx(x, y);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([x, y]);
    if (out.length >= max) break;
  }
  return out;
}

export function applyPatch(level: Level, p: Patch): void {
  if (p.full) {
    const c = cloneLevel(p.full);
    level.tiles = c.tiles;
    level.paint = c.paint;
    level.objects = c.objects;
    level.nextId = c.nextId;
    level.weather = c.weather;
    level.season = c.season;
    level.evening = c.evening;
    level.loot = c.loot;
    return;
  }
  if (p.weather) level.weather = p.weather;
  if (p.season) level.season = p.season;
  if (p.evening !== undefined) setEvening(level, p.evening);
  if (p.tiles) for (const [x, y, t] of p.tiles) level.tiles[idx(x, y)] = t;
  if (p.paint) for (const [x, y, v] of p.paint) level.paint[idx(x, y)] = v;
  if (p.del) {
    const d = new Set(p.del);
    level.objects = level.objects.filter((o) => !d.has(o.id));
  }
  if (p.up)
    for (const o of p.up) {
      const i = level.objects.findIndex((q) => q.id === o.id);
      const copy = JSON.parse(JSON.stringify(o));
      if (i >= 0) level.objects[i] = copy;
      else level.objects.push(copy);
    }
  if (p.nextId) level.nextId = p.nextId;
}

/** Applique une opération sur `level` (mutation). Renvoie le patch correspondant ou une erreur. */
export function applyEdit(level: Level, op: EditOp, budget: number): EditResult {
  switch (op.t) {
    case 'tiles':
      return editTiles(level, dedupe(op.cells), op.tile);
    case 'paint': {
      const v = op.paint | 0;
      if (v < 0 || v > 4) return { patch: null, error: 'Revêtement inconnu' };
      const paint: [number, number, number][] = [];
      for (const [x, y] of dedupe(op.cells)) {
        if (!isInterior(x, y)) continue;
        const i = idx(x, y);
        if (level.paint[i] === v) continue;
        level.paint[i] = v;
        paint.push([x, y, v]);
      }
      return { patch: paint.length ? { paint } : null };
    }
    case 'place':
      return placeObj(level, op.kind, op.x | 0, op.y | 0, op.props, budget);
    case 'move':
      return moveObj(level, op.id, op.x | 0, op.y | 0);
    case 'set': {
      const o = findObj(level, op.id);
      if (!o) return { patch: null, error: 'Objet introuvable' };
      const props = sanitizeProps(o.kind, op.props);
      if (!Object.keys(props).length) return { patch: null };
      Object.assign(o, props);
      return { patch: { up: [o] } };
    }
    case 'route': {
      const o = findObj(level, op.id);
      if (!o || o.kind !== 'guard') return { patch: null, error: 'Garde introuvable' };
      if (!Array.isArray(op.route)) return { patch: null };
      o.route = sanitizeRoute(level, o.x, o.y, op.route);
      return { patch: { up: [o] } };
    }
    case 'remove': {
      const o = findObj(level, op.id);
      if (!o) return { patch: null };
      if (MANDATORY.has(o.kind)) return { patch: null, error: 'Cet objectif est obligatoire — déplacez-le plutôt' };
      level.objects = level.objects.filter((q) => q.id !== o.id);
      return { patch: { del: [o.id] } };
    }
    case 'erase':
      return eraseCells(level, dedupe(op.cells));
    case 'load': {
      const err = criticalIssue(op.level);
      if (err) return { patch: null, error: err };
      const c = cloneLevel(op.level);
      level.tiles = c.tiles;
      level.paint = c.paint;
      level.objects = c.objects;
      level.nextId = c.nextId;
      level.weather = c.weather;
      level.season = c.season;
      level.evening = c.evening;
      level.loot = c.loot;
      return { patch: { full: cloneLevel(c) } };
    }
    case 'weather': {
      if (!isWeather(op.weather)) return { patch: null, error: 'Météo inconnue' };
      if (levelWeather(level) === op.weather) return { patch: null };
      level.weather = op.weather;
      return { patch: { weather: op.weather } };
    }
    case 'season': {
      if (!isSeason(op.season)) return { patch: null, error: 'Saison inconnue' };
      if (levelSeason(level) === op.season) return { patch: null };
      level.season = op.season;
      return { patch: { season: op.season } };
    }
    case 'evening': {
      if (!isEveningPick(op.evening)) return { patch: null, error: 'Soirée inconnue' };
      if (levelEvening(level) === op.evening) return { patch: null };
      const evening = op.evening === 'normal' ? null : op.evening;
      setEvening(level, evening);
      return { patch: { evening } };
    }
  }
  return { patch: null };
}

/** Soirée du plan ; sans soirée, la propriété disparaît (un plan sans soirée reste identique à lui-même). */
function setEvening(level: Level, evening: EveningId | null): void {
  if (evening) level.evening = evening;
  else delete level.evening;
}

/** Étapes de ronde valides : sol intérieur, sans doublons consécutifs ni retour sur la case de départ. */
function sanitizeRoute(level: Level, sx: number, sy: number, raw: unknown[]): [number, number][] {
  const route: [number, number][] = [];
  for (const c of raw.slice(0, MAX_ROUTE * 2)) {
    if (!Array.isArray(c)) continue;
    const x = c[0] | 0,
      y = c[1] | 0;
    if (!isInterior(x, y)) continue;
    const t = tileAt(level, x, y);
    if (t !== TILE.FLOOR && t !== TILE.DOOR) continue;
    const last = route[route.length - 1] ?? [sx, sy];
    if (last[0] === x && last[1] === y) continue;
    route.push([x, y]);
    if (route.length >= MAX_ROUTE) break;
  }
  return route;
}

function editTiles(level: Level, cells: [number, number][], tile: number): EditResult {
  if (![TILE.FLOOR, TILE.WALL, TILE.GLASS, TILE.DOOR].includes(tile as never)) return { patch: null, error: 'Tuile inconnue' };
  const occ = objectMap(level);
  const tiles: [number, number, number][] = [];
  let error: string | undefined;
  for (const [x, y] of cells) {
    const i = idx(x, y);
    const cur = level.tiles[i];
    if (cur === tile) continue;
    if (isPerimeter(x, y)) {
      if (isCorner(x, y)) continue;
      if (tile !== TILE.WALL && tile !== TILE.GLASS) continue;
      if (cur === TILE.DOOR) continue; // l'entrée
      const o = occ.get(i);
      if (o && tile !== TILE.WALL) continue;
    } else if (!isInterior(x, y)) continue;
    const o = occ.get(i);
    if (o) {
      if (o.kind === 'lever' && tile !== TILE.WALL) continue;
      if (o.kind === 'camera') {
        if (tile !== TILE.WALL && tile !== TILE.FLOOR) continue;
      } else if (o.kind !== 'lever') continue;
    }
    level.tiles[i] = tile;
    const blocks = tile === TILE.WALL || tile === TILE.GLASS;
    if (blocks) {
      const err = criticalIssue(level);
      if (err) {
        level.tiles[i] = cur;
        error = err;
        continue;
      }
    }
    tiles.push([x, y, tile]);
  }
  return { patch: tiles.length ? { tiles } : null, error };
}

function eraseCells(level: Level, cells: [number, number][]): EditResult {
  const tiles: [number, number, number][] = [];
  const del: string[] = [];
  let error: string | undefined;
  for (const [x, y] of cells) {
    const occ = objectMap(level);
    const o = occ.get(idx(x, y));
    if (o) {
      if (MANDATORY.has(o.kind)) {
        error = 'Les objectifs ne peuvent pas être effacés — déplacez-les';
        continue;
      }
      level.objects = level.objects.filter((q) => q.id !== o.id);
      del.push(o.id);
      continue;
    }
    const i = idx(x, y);
    const cur = level.tiles[i];
    if (isInterior(x, y)) {
      if (cur !== TILE.FLOOR) {
        level.tiles[i] = TILE.FLOOR;
        tiles.push([x, y, TILE.FLOOR]);
      }
    } else if (isPerimeter(x, y) && cur === TILE.GLASS) {
      level.tiles[i] = TILE.WALL;
      tiles.push([x, y, TILE.WALL]);
    }
  }
  if (!tiles.length && !del.length) return { patch: null, error };
  return { patch: { tiles, del }, error };
}

function placeObj(
  level: Level,
  kind: ObjKind,
  x: number,
  y: number,
  props: Record<string, unknown> | undefined,
  budget: number,
): EditResult {
  if (!PLACEABLE.has(kind)) return { patch: null, error: 'Cet élément se déplace, il ne se pose pas' };
  if (!cellAccepts(level, kind, x, y)) return { patch: null, error: placeHint(kind) };
  const occ = objectMap(level);
  if (!freeCells(occ, [[x, y]])) return { patch: null, error: 'Case déjà occupée' };
  if (level.objects.length >= MAX_OBJECTS) return { patch: null, error: 'Trop d’éléments' };
  const lim = LIMITS[kind];
  if (lim !== undefined && level.objects.filter((o) => o.kind === kind).length >= lim)
    return { patch: null, error: `Maximum ${lim} éléments de ce type` };
  const cost = COSTS[kind] ?? 0;
  if (levelCost(level) + cost > budget) return { patch: null, error: 'Budget insuffisant' };
  const base = defaultProps(kind);
  if (kind === 'camera') base.dir = defaultCameraDir(level, x, y);
  const o = { id: '', kind, x, y, ...base, ...sanitizeProps(kind, props) } as LObj;
  // Une annulation peut recréer un garde avec sa ronde.
  if (o.kind === 'guard' && props && Array.isArray(props.route)) o.route = sanitizeRoute(level, x, y, props.route);
  o.id = newId(level);
  level.objects.push(o);
  if (SOLID_KINDS.has(kind)) {
    const err = criticalIssue(level);
    if (err) {
      level.objects.pop();
      level.nextId--;
      return { patch: null, error: err };
    }
  }
  return { patch: { up: [o], nextId: level.nextId } };
}

function placeHint(kind: ObjKind): string {
  if (kind === 'lever') return 'Le levier se fixe sur un mur, face à une pièce';
  if (kind === 'camera') return 'La caméra se pose sur un mur ou au sol';
  return 'Posez cet élément sur un sol libre, à l’intérieur';
}

function moveObj(level: Level, id: string, x: number, y: number): EditResult {
  const o = findObj(level, id);
  if (!o) return { patch: null, error: 'Objet introuvable' };
  if (o.x === x && o.y === y) return { patch: null };
  const occ = objectMap(level);
  const ox = o.x,
    oy = o.y;
  if (o.kind === 'entry') {
    if (!cellAccepts(level, 'entry', x, y)) return { patch: null, error: 'L’entrée se place sur le mur d’enceinte' };
    if (!freeCells(occ, [[x, y]], o.id)) return { patch: null, error: 'Case déjà occupée' };
    const prevNew = level.tiles[idx(x, y)];
    level.tiles[idx(ox, oy)] = TILE.WALL;
    level.tiles[idx(x, y)] = TILE.DOOR;
    o.x = x;
    o.y = y;
    const err = criticalIssue(level);
    if (err) {
      level.tiles[idx(x, y)] = prevNew;
      level.tiles[idx(ox, oy)] = TILE.DOOR;
      o.x = ox;
      o.y = oy;
      return { patch: null, error: err };
    }
    return {
      patch: {
        tiles: [
          [ox, oy, TILE.WALL],
          [x, y, TILE.DOOR],
        ],
        up: [o],
      },
    };
  }
  const cells = footprint({ kind: o.kind, x, y });
  for (const [cx, cy] of cells) if (!cellAccepts(level, o.kind === 'vault' ? 'plate' : o.kind, cx, cy)) return { patch: null, error: placeHint(o.kind) };
  if (!freeCells(occ, cells, o.id)) return { patch: null, error: 'Case déjà occupée' };
  o.x = x;
  o.y = y;
  const err = criticalIssue(level);
  if (err) {
    o.x = ox;
    o.y = oy;
    return { patch: null, error: err };
  }
  // Un garde posé sur l'une de ses étapes : l'étape devient redondante.
  if (o.kind === 'guard') o.route = sanitizeRoute(level, x, y, o.route);
  return { patch: { up: [o] } };
}

export const BUILD_BOUNDS = { BX0, BX1, BY0, BY1 };
