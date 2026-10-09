// Monde de jeu dérivé d'un niveau : grilles de collision / vision, dispositifs et leur état à l'instant t.
import {
  ALARM_GUARD_BOOST,
  CAMERA_FOV,
  CAMERA_PERIODS,
  CAMERA_RANGE,
  CAMERA_SWEEPS,
  EMP_RADIUS,
  GRID_H,
  GRID_W,
  GUARD_FEEL,
  GUARD_FOV,
  GUARD_RANGE,
  LASER_MODES,
  TILE,
} from './constants';
import { angleDiff, buildSegments, distToSegment, losClear, segSegDist } from './geometry';
import { doorHorizontal, entryInfo, idx, inGrid, isInterior, objectMap, SOLID_KINDS, wallMount, type EntryInfo } from './level';
import { buildPatrol, DIR_ANGLE, guardSpeed, guardWalkGrid, lurePose, patrolClock, patrolPose, type Patrol, type Pose } from './patrol';
import type {
  CameraObj,
  ConsoleObj,
  Dyn,
  GateObj,
  GuardObj,
  KeycardObj,
  LaserObj,
  Level,
  LeverObj,
  LObj,
  LockdoorObj,
  PlateObj,
  SkylightObj,
  TerminalObj,
  ToolObj,
  ValuableObj,
  VaultObj,
} from './types';

export interface CamInfo {
  o: CameraObj;
  ox: number;
  oy: number;
  base: number;
  amp: number;
  period: number;
  wall: boolean;
}

export interface LaserInfo {
  o: LaserObj;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface GuardInfo {
  o: GuardObj;
  patrol: Patrol;
}

export interface DoorInfo {
  x: number;
  y: number;
  horiz: boolean;
  lock: LockdoorObj | null;
  entry: boolean;
}

export interface LeverInfo {
  o: LeverObj;
  /** point d'interaction (devant le mur) */
  ix: number;
  iy: number;
  nx: number;
  ny: number;
}

export class World {
  level: Level;
  occ: Map<number, LObj>;
  /** Solides permanents pour les déplacements. */
  solid: Uint8Array;
  /** Bloqueurs de vue permanents (murs, coffre). */
  visBlock: Uint8Array;
  segs: number[];
  doors: DoorInfo[] = [];
  gates: GateObj[] = [];
  lockdoors: LockdoorObj[] = [];
  cams: CamInfo[] = [];
  lasers: LaserInfo[] = [];
  guards: GuardInfo[] = [];
  plates: PlateObj[] = [];
  levers: LeverInfo[] = [];
  terminals: TerminalObj[] = [];
  consoles: ConsoleObj[] = [];
  keycards: KeycardObj[] = [];
  valuables: ValuableObj[] = [];
  /** verrières (et leur échelle de secours dehors), outils posés (perceuse, charge explosive) */
  skylights: SkylightObj[] = [];
  tools: ToolObj[] = [];
  vault: VaultObj;
  entry: EntryInfo;
  /** Grille de vue courante (statique + portes fermées). */
  block: Uint8Array;
  /** Grille de marche des gardes. */
  walk: Uint8Array;
  private gateAt = new Map<number, GateObj>();
  private lockAt = new Map<number, LockdoorObj>();
  /** trous percés (gadgets) : cases devenues passage, et par lesquelles on voit (les rondes, elles, ne changent pas) */
  private holeSet = new Set<number>();
  /** change à chaque nouveau trou : la scène recalcule ses polygones de vue */
  holeRev = 0;

  constructor(level: Level) {
    this.level = level;
    this.occ = objectMap(level);
    const N = GRID_W * GRID_H;
    this.solid = new Uint8Array(N);
    this.visBlock = new Uint8Array(N);
    for (let y = 0; y < GRID_H; y++)
      for (let x = 0; x < GRID_W; x++) {
        const i = idx(x, y);
        const t = level.tiles[i];
        if (t === TILE.WALL || t === TILE.GLASS) this.solid[i] = 1;
        if (t === TILE.WALL) this.visBlock[i] = 1;
        const o = this.occ.get(i);
        if (o && SOLID_KINDS.has(o.kind)) this.solid[i] = 1;
        if (t === TILE.DOOR) this.doors.push({ x, y, horiz: doorHorizontal(level, x, y), lock: null, entry: false });
      }
    this.segs = buildSegments(this.visBlock);
    this.block = new Uint8Array(this.visBlock);
    this.entry = entryInfo(level);
    for (const d of this.doors) if (d.x === this.entry.x && d.y === this.entry.y) d.entry = true;
    this.vault = level.objects.find((o) => o.kind === 'vault') as VaultObj;
    const walk = (this.walk = guardWalkGrid(level));
    for (const o of level.objects) {
      switch (o.kind) {
        case 'gate':
          this.gates.push(o);
          this.gateAt.set(idx(o.x, o.y), o);
          break;
        case 'lockdoor':
          this.lockdoors.push(o);
          this.lockAt.set(idx(o.x, o.y), o);
          this.doors.push({ x: o.x, y: o.y, horiz: doorHorizontal(level, o.x, o.y), lock: o, entry: false });
          break;
        case 'camera': {
          const wall = level.tiles[idx(o.x, o.y)] === TILE.WALL;
          let ox = o.x + 0.5,
            oy = o.y + 0.5;
          if (wall) {
            const m = wallMount(level, o.x, o.y, o.dir) ?? [0, 1];
            ox += m[0] * 0.53;
            oy += m[1] * 0.53;
          }
          this.cams.push({
            o,
            ox,
            oy,
            wall,
            base: DIR_ANGLE(o.dir),
            amp: ((CAMERA_SWEEPS[o.sweep] ?? 0) * Math.PI) / 180,
            period: CAMERA_PERIODS[o.speed] ?? CAMERA_PERIODS[0],
          });
          break;
        }
        case 'laser':
          this.lasers.push({ o, ...laserBeam(level, this.occ, o) });
          break;
        case 'guard':
          this.guards.push({ o, patrol: buildPatrol(level, o, walk) });
          break;
        case 'plate':
          this.plates.push(o);
          break;
        case 'lever': {
          const m = wallMount(level, o.x, o.y) ?? [0, 1];
          this.levers.push({ o, ix: o.x + 0.5 + m[0] * 0.62, iy: o.y + 0.5 + m[1] * 0.62, nx: m[0], ny: m[1] });
          break;
        }
        case 'terminal':
          this.terminals.push(o);
          break;
        case 'console':
          this.consoles.push(o);
          break;
        case 'keycard':
          this.keycards.push(o);
          break;
        case 'valuable':
          this.valuables.push(o);
          break;
        case 'skylight':
          this.skylights.push(o);
          break;
        case 'tool':
          this.tools.push(o);
          break;
      }
    }
  }

  // ── Dispositifs ───────────────────────────────────────────
  empAt(x: number, y: number, t: number, dyn: Dyn): boolean {
    for (const e of dyn.emps) if (t >= e.t0 && t < e.t1 && Math.hypot(e.x - x, e.y - y) <= EMP_RADIUS) return true;
    return false;
  }

  linkedOff(channel: number, invert: boolean, dyn: Dyn): boolean {
    if (channel < 0) return false;
    return !!dyn.ch[channel] !== invert;
  }

  camState(c: CamInfo, t: number, dyn: Dyn): { a: number; on: boolean } {
    const a = c.base + c.amp * Math.sin(((t % c.period) / c.period) * Math.PI * 2);
    const on = !this.linkedOff(c.o.channel, c.o.invert, dyn) && !this.empAt(c.ox, c.oy, t, dyn) && !dyn.ovr[c.o.id];
    return { a, on };
  }

  /** État d'un laser : allumé, et « armement » (clignote juste avant de s'allumer). */
  laserState(l: LaserInfo, t: number, dyn: Dyn): { on: boolean; arming: boolean } {
    if (this.linkedOff(l.o.channel, l.o.invert, dyn) || dyn.ovr[l.o.id]) return { on: false, arming: false };
    for (const e of dyn.emps)
      if (t >= e.t0 && t < e.t1 && distToSegment(e.x, e.y, l.x1, l.y1, l.x2, l.y2) <= EMP_RADIUS) return { on: false, arming: false };
    const [on, off] = LASER_MODES[l.o.mode] ?? LASER_MODES[0];
    if (off <= 0) return { on: true, arming: false };
    const cyc = on + off;
    let u = (t + (l.o.phase * cyc) / 4) % cyc;
    if (u < 0) u += cyc;
    if (u < on) return { on: true, arming: false };
    return { on: false, arming: cyc - u < 0.4 };
  }

  gateOpen(g: GateObj, dyn: Dyn): boolean {
    return !!dyn.ch[g.channel] !== g.invert || !!dyn.ovr[g.id];
  }

  guardPose(g: GuardInfo, t: number, dyn: Dyn): Pose {
    // Garde arrêté (baratin, assommé) : sa ronde est suspendue et il regarde son interlocuteur.
    let te = t,
      face: [number, number] | null = null,
      lure: Pose | null = null;
    for (const [a, b, fx, fy] of dyn.stops[g.o.id] ?? []) {
      if (t <= a) continue;
      te -= Math.min(t, b) - a;
      if (t < b) face = [fx, fy];
    }
    // Attiré par un sifflet : sa ronde est suspendue aussi, le temps du détour.
    for (const l of dyn.lures[g.o.id] ?? []) {
      if (t <= l[0]) continue;
      te -= Math.min(t, l[1]) - l[0];
      if (t < l[1]) lure = lurePose(l, t, guardSpeed(g.o));
    }
    const p = lure ?? patrolPose(g.patrol, patrolClock(te, dyn.rush.length ? [...dyn.alarms, ...dyn.rush] : dyn.alarms, ALARM_GUARD_BOOST), g.o);
    if (face) return { x: p.x, y: p.y, a: Math.atan2(face[1] - p.y, face[0] - p.x), moving: false };
    // Diversion d'un opérateur : le garde regarde derrière lui.
    return dyn.ovr[g.o.id] ? { ...p, a: p.a + Math.PI } : p;
  }

  /**
   * Trous percés et vitres découpées (dyn.holes) : la case se traverse et laisse passer la vue. À appeler quand la
   * liste change ; vrai si quelque chose a changé.
   */
  applyHoles(holes: [number, number][]): boolean {
    let changed = false;
    for (const [x, y] of holes) {
      const i = idx(x, y);
      if (this.holeSet.has(i)) continue;
      this.holeSet.add(i);
      this.visBlock[i] = 0;
      changed = true;
    }
    if (changed) {
      this.segs = buildSegments(this.visBlock);
      this.block.set(this.visBlock);
      this.holeRev++;
    }
    return changed;
  }

  /** Case solide pour un cambrioleur à l'instant présent. */
  solidAt(x: number, y: number, dyn: Dyn): boolean {
    if (!inGrid(x, y)) return true;
    const i = idx(x, y);
    if (this.holeSet.has(i)) return false;
    if (this.solid[i]) return true;
    const g = this.gateAt.get(i);
    if (g && !this.gateOpen(g, dyn)) return true;
    const l = this.lockAt.get(i);
    if (l && !dyn.unlocked[l.id]) return true;
    if (dyn.sealed && x === this.entry.x && y === this.entry.y) return true;
    return false;
  }

  /** Met à jour la grille de vue avec les portes fermées. */
  updateBlock(doorOpen: boolean[]): Uint8Array {
    this.block.set(this.visBlock);
    for (let k = 0; k < this.doors.length; k++) if (!doorOpen[k]) this.block[idx(this.doors[k].x, this.doors[k].y)] = 1;
    return this.block;
  }

  /** Segments de vue dynamiques (portes fermées). */
  doorSegments(doorOpen: boolean[]): number[] {
    const s: number[] = [];
    for (let k = 0; k < this.doors.length; k++) {
      if (doorOpen[k]) continue;
      const d = this.doors[k];
      if (d.horiz) s.push(d.x, d.y + 0.5, d.x + 1, d.y + 0.5);
      else s.push(d.x + 0.5, d.y, d.x + 0.5, d.y + 1);
    }
    return s;
  }

  isOutside(x: number, y: number): boolean {
    const cx = Math.floor(x),
      cy = Math.floor(y);
    if (!inGrid(cx, cy)) return true;
    return this.level.tiles[idx(cx, cy)] === TILE.OUT;
  }

  isInside(x: number, y: number): boolean {
    return isInterior(Math.floor(x), Math.floor(y));
  }
}

function beamStop(level: Level, occ: Map<number, LObj>, x: number, y: number): boolean {
  if (!isInterior(x, y)) return true;
  const t = level.tiles[idx(x, y)];
  if (t === TILE.WALL || t === TILE.GLASS) return true;
  const o = occ.get(idx(x, y));
  return !!o && SOLID_KINDS.has(o.kind);
}

export function laserBeam(level: Level, occ: Map<number, LObj>, o: LaserObj) {
  if (!o.vertical) {
    let a = o.x,
      b = o.x;
    while (!beamStop(level, occ, a - 1, o.y)) a--;
    while (!beamStop(level, occ, b + 1, o.y)) b++;
    return { x1: a, y1: o.y + 0.5, x2: b + 1, y2: o.y + 0.5 };
  }
  let a = o.y,
    b = o.y;
  while (!beamStop(level, occ, o.x, a - 1)) a--;
  while (!beamStop(level, occ, o.x, b + 1)) b++;
  return { x1: o.x + 0.5, y1: a, x2: o.x + 0.5, y2: b + 1 };
}

// ── Détection ───────────────────────────────────────────────

/** Vitesse de remplissage de la suspicion (par seconde) pour un garde, 0 si non vu. */
/** Vitesse de repérage par un garde ; `feel` : distance où il vous sent même de dos (talent Pas feutré). */
export function guardSeeRate(p: Pose, px: number, py: number, block: Uint8Array, feel = GUARD_FEEL): number {
  if (!Number.isFinite(p.a) || !Number.isFinite(p.x)) return 0;
  const dx = px - p.x,
    dy = py - p.y;
  const d = Math.hypot(dx, dy);
  if (d > GUARD_RANGE) return 0;
  if (d > feel) {
    const da = Math.abs(angleDiff(Math.atan2(dy, dx), p.a));
    if (da > GUARD_FOV / 2) return 0;
  }
  if (!losClear(block, p.x, p.y, px, py)) return 0;
  if (d <= feel) return 1.6;
  const k = 1 - d / GUARD_RANGE;
  return 0.8 + 2.6 * k;
}

export function cameraSeeRate(c: CamInfo, a: number, px: number, py: number, block: Uint8Array): number {
  const dx = px - c.ox,
    dy = py - c.oy;
  const d = Math.hypot(dx, dy);
  if (d > CAMERA_RANGE || d < 0.2) return 0;
  const da = Math.abs(angleDiff(Math.atan2(dy, dx), a));
  if (da > CAMERA_FOV / 2) return 0;
  if (!losClear(block, c.ox, c.oy, px, py)) return 0;
  const k = 1 - d / CAMERA_RANGE;
  return 0.9 + 1.5 * k;
}

export function laserTouches(l: LaserInfo, x0: number, y0: number, x1: number, y1: number, r: number): boolean {
  return segSegDist(x0, y0, x1, y1, l.x1, l.y1, l.x2, l.y2) < r * 0.8;
}
