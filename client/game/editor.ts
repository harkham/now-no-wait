// Éditeur de plan collaboratif : outils, traits, poses, déplacements, rondes, annulation, rendu du plan.
import { levelSeason } from '../../shared/season';
import { levelWeather } from '../../shared/weather';
import { CAMERA_RANGE, COSTS, GRID_H, GRID_W, GUARD_RANGE, PLAYER_COLORS, TILE } from '../../shared/constants';
import { cellAccepts, MANDATORY, type EditOp, type Patch } from '../../shared/edit';
import { visibilityPolygon } from '../../shared/geometry';
import { defaultCameraDir, doorHorizontal, findObj, footprint, idx, inBuilding, isInterior, levelCost, objectMap, tileAt } from '../../shared/level';
import { DIR_ANGLE } from '../../shared/patrol';
import type { LObj, Level, ObjKind } from '../../shared/types';
import { emptyDyn } from '../../shared/types';
import { laserBeam, World } from '../../shared/world';
import { sound } from '../audio/sound';
import { net } from '../net';
import { BP, drawBpObject, drawGuardIcon, drawRoute, label } from '../render/bpicons';
import { Scene } from '../render/scene';
import { circle, drawRobber } from '../render/sprites';
import type { Stage } from '../render/stage';
import { renderBlueprint } from '../render/textures';
import { hexA, VAN_COLOR } from '../render/theme';
import { store } from '../store';
import { toast } from '../ui/dom';
import type { IconName } from '../ui/icons';

export type ToolId =
  | 'select'
  | 'wall'
  | 'glass'
  | 'door'
  | 'paint'
  | 'erase'
  | 'guard'
  | 'camera'
  | 'laser'
  | 'gate'
  | 'plate'
  | 'lever'
  | 'terminal'
  | 'lockdoor'
  | 'keycard'
  | 'console'
  | 'decor';

export interface ToolDef {
  id: ToolId;
  label: string;
  icon: IconName;
  key: string;
  code: string;
  group: string;
  cost?: number;
  color?: string;
  desc: string;
}

export const TOOLS: ToolDef[] = [
  { id: 'select', label: 'Sélection', icon: 'select', key: 'V', code: 'KeyV', group: 'Outils', desc: 'Cliquez un élément pour le régler, glissez-le pour le déplacer. C’est ainsi qu’on déplace l’entrée, le coffre et les objets de valeur.' },
  { id: 'wall', label: 'Mur', icon: 'wall', key: '1', code: 'Digit1', group: 'Construction', desc: 'Bloque le passage et la vue. Glissez pour tracer, Maj pour une ligne droite.' },
  { id: 'glass', label: 'Vitre', icon: 'glass', key: '2', code: 'Digit2', group: 'Construction', desc: 'Bloque le passage, pas la vue : les caméras voient à travers… les cambrioleurs aussi.' },
  { id: 'door', label: 'Porte', icon: 'door', key: '3', code: 'Digit3', group: 'Construction', desc: 'S’ouvre toute seule au passage. Fermée, elle bloque la vue.' },
  { id: 'paint', label: 'Revêtement', icon: 'paint', key: '4', code: 'Digit4', group: 'Construction', desc: 'Purement décoratif : parquet, marbre, moquette, carrelage, béton.' },
  { id: 'erase', label: 'Gomme', icon: 'erase', key: 'X', code: 'KeyX', group: 'Construction', desc: 'Efface éléments et murs. Astuce : le clic droit efface avec n’importe quel outil.' },
  { id: 'guard', label: 'Garde', icon: 'guard', key: 'G', code: 'KeyG', group: 'Sécurité', cost: COSTS.guard, color: BP.guard, desc: 'Posez-le puis cliquez pour tracer sa ronde. Il voit à 5,5 cases devant lui et vous sent si vous le frôlez.' },
  { id: 'camera', label: 'Caméra', icon: 'camera', key: 'C', code: 'KeyC', group: 'Sécurité', cost: COSTS.camera, color: BP.camera, desc: 'Sur un mur ou au plafond. Balaye sa zone. Un circuit peut la couper.' },
  { id: 'laser', label: 'Laser', icon: 'laser', key: 'L', code: 'KeyL', group: 'Sécurité', cost: COSTS.laser, color: BP.laser, desc: 'Faisceau de mur à mur, fixe ou clignotant. Le toucher, c’est l’arrestation immédiate.' },
  { id: 'gate', label: 'Grille', icon: 'gate', key: 'B', code: 'KeyB', group: 'Mécanismes', cost: COSTS.gate, desc: 'Barre le passage (pas la vue). S’ouvre quand son circuit est actif (ou l’inverse).' },
  { id: 'plate', label: 'Plaque', icon: 'plate', key: 'P', code: 'KeyP', group: 'Mécanismes', cost: COSTS.plate, desc: 'Active son circuit tant que quelqu’un se tient dessus. Les gardes aussi l’activent en passant !' },
  { id: 'lever', label: 'Levier', icon: 'lever', key: 'K', code: 'KeyK', group: 'Mécanismes', cost: COSTS.lever, desc: 'Se fixe sur un mur. Interrupteur : allume ou éteint son circuit.' },
  { id: 'terminal', label: 'Terminal', icon: 'terminal', key: 'T', code: 'KeyT', group: 'Mécanismes', cost: COSTS.terminal, desc: 'À pirater (2,5 s) : active son circuit pendant 12 secondes.' },
  { id: 'lockdoor', label: 'Porte à badge', icon: 'lockdoor', key: 'O', code: 'KeyO', group: 'Mécanismes', cost: COSTS.lockdoor, desc: 'Verrouillée tant qu’on n’a pas le badge de sa couleur. Placez le badge ailleurs !' },
  { id: 'keycard', label: 'Badge', icon: 'keycard', key: 'I', code: 'KeyI', group: 'Mécanismes', cost: COSTS.keycard, desc: 'Ouvre toutes les portes de sa couleur.' },
  { id: 'console', label: 'Console', icon: 'console', key: 'N', code: 'KeyN', group: 'Mécanismes', cost: COSTS.console, desc: 'Local technique : les caméras ne se coupent plus depuis le van, un opérateur doit venir s’y brancher.' },
  { id: 'decor', label: 'Mobilier', icon: 'decor', key: 'M', code: 'KeyM', group: 'Décor', cost: 0, desc: 'Bloque le passage mais pas la vue : couvert, obstacle… ou pur décor.' },
];

export const KIND_LABEL: Record<ObjKind, string> = {
  entry: 'Entrée',
  vault: 'Coffre-fort',
  valuable: 'Objet de valeur',
  guard: 'Garde',
  camera: 'Caméra',
  laser: 'Laser',
  gate: 'Grille',
  plate: 'Plaque de pression',
  lever: 'Levier',
  terminal: 'Terminal',
  lockdoor: 'Porte à badge',
  keycard: 'Badge',
  decor: 'Mobilier',
  console: 'Console du local technique',
  skylight: 'Verrière',
  tool: 'Outil',
};

const PAINT_TOOLS: ToolId[] = ['wall', 'glass', 'door', 'paint', 'erase'];
const TILE_OF: Partial<Record<ToolId, number>> = { wall: TILE.WALL, glass: TILE.GLASS, door: TILE.DOOR };

/** Opération d'annulation ; `_old` = identifiant d'origine d'un objet à recréer. */
type UndoOp = EditOp & { _old?: string };

interface Pending {
  tiles?: [number, number, number][];
  erase?: [number, number][];
  inverse: UndoOp[];
  kind?: ObjKind;
  /** identifiant à remplacer par celui de l'objet recréé */
  remap?: string;
}

export interface ToolOpts {
  camDir: number;
  camSweep: number;
  camSpeed: number;
  laserVertical: boolean;
  laserMode: number;
  laserPhase: number;
  channel: number;
  keyColor: number;
  decorType: number;
  decorRot: number;
  paint: number;
  guardSpeed: number;
  guardWait: number;
}

export class Editor {
  tool: ToolId = 'wall';
  opts: ToolOpts = {
    camDir: 2,
    camSweep: 2,
    camSpeed: 0,
    laserVertical: false,
    laserMode: 0,
    laserPhase: 0,
    channel: 0,
    keyColor: 0,
    decorType: 0,
    decorRot: 0,
    paint: 1,
    guardSpeed: 1,
    guardWait: 1,
  };
  selected: string | null = null;
  routeEdit: string | null = null;
  preview = false;
  sim = true;
  world!: World;
  hover: { x: number; y: number; fx: number; fy: number } | null = null;
  testers = new Map<string, { x: number; y: number; a: number; m: number; look: number; color: number; name: string; walk: number }>();
  onChange: () => void = () => {};
  private bp: HTMLCanvasElement | null = null;
  private bpKey = '';
  private scene: Scene | null = null;
  private sceneKey = '';
  private stroke: {
    erase: boolean;
    tool: ToolId;
    sent: Set<number>;
    queue: [number, number][];
    last: [number, number];
    start: [number, number];
    /** Maj enfoncée : ligne droite en aperçu, envoyée au relâchement */
    shift: boolean;
    line: [number, number][];
  } | null = null;
  private drag: { id: string; kind: ObjKind; offX: number; offY: number; to: [number, number]; moved: boolean } | null = null;
  private pending = new Map<number, Pending>();
  private opId = 1;
  private undoStack: UndoOp[][] = [];
  private cursors = new Map<string, { x: number; y: number; tool: string; t: number }>();
  private lastCursor = 0;
  private flushTimer = 0;
  private offs: (() => void)[] = [];
  private camPolys = new Map<string, number[]>();
  private levelKey = -1;
  private el: HTMLElement;

  constructor(
    public stage: Stage,
    public level: Level,
  ) {
    this.el = stage.canvas;
    this.rebuildWorld();
    const c = this.el;
    c.addEventListener('pointerdown', (e) => this.onDown(e));
    c.addEventListener('pointermove', (e) => this.onMove(e));
    c.addEventListener('pointerleave', () => {
      this.hover = null;
    });
    window.addEventListener('pointerup', this.onUp);
    this.offs.push(
      () => window.removeEventListener('pointerup', this.onUp),
      net.on('patch', (m) => this.onPatch(m.patch, m.opId, m.by)),
      net.on('reject', (m) => this.onReject(m.opId, m.msg)),
      net.on('cursor', (m) => this.cursors.set(m.id, { x: m.x, y: m.y, tool: m.tool, t: performance.now() })),
      // Après une reconnexion, les opérations en vol sont perdues : on efface leurs fantômes.
      net.on('welcome', () => this.pending.clear()),
    );
    this.flushTimer = window.setInterval(() => this.flush(), 60);
  }

  destroy() {
    this.offs.forEach((o) => o());
    clearInterval(this.flushTimer);
  }

  setLevel(level: Level) {
    this.level = level;
    this.rebuildWorld();
  }

  rebuildWorld() {
    this.world = new World(this.level);
    this.camPolys.clear();
    this.levelKey++;
    if (this.selected && !findObj(this.level, this.selected)) this.selected = null;
    if (this.routeEdit && !findObj(this.level, this.routeEdit)) this.routeEdit = null;
  }

  get selectedObj(): LObj | undefined {
    return this.selected ? findObj(this.level, this.selected) : undefined;
  }

  setTool(t: ToolId) {
    if (this.tool === t) return;
    this.tool = t;
    this.routeEdit = null;
    if (t !== 'select') this.selected = null;
    this.onChange();
  }

  // ── Envoi d'opérations ─────────────────────────────────
  send(op: EditOp, inverse: UndoOp[] = [], extra: Partial<Pending> = {}): number {
    const id = this.opId++;
    if (!net.send({ t: 'edit', op, opId: id })) {
      toast('Hors ligne : modification non envoyée', 'warn');
      return -1;
    }
    this.pending.set(id, { inverse, ...extra });
    return id;
  }

  /** Un objet recréé par une annulation reçoit un nouvel identifiant : on met à jour l'historique. */
  private remapIds(from: string, to: string) {
    for (const ops of this.undoStack) for (const op of ops) if ('id' in op && op.id === from) op.id = to;
    if (this.selected === from) this.selected = to;
    if (this.routeEdit === from) this.routeEdit = to;
  }

  private onPatch(patch: Patch, opId: number | undefined, by: string) {
    if (by === store.me && opId !== undefined && this.pending.has(opId)) {
      const p = this.pending.get(opId)!;
      this.pending.delete(opId);
      if (p.remap && patch.up?.length) this.remapIds(p.remap, patch.up[0].id);
      const inv = [...p.inverse];
      if (p.kind && patch.up?.length) {
        const created = patch.up[0];
        inv.push({ t: 'remove', id: created.id });
        this.selected = created.id;
        if (created.kind === 'guard') this.routeEdit = created.id;
        this.onChange();
      }
      if (inv.length) {
        this.undoStack.push(inv);
        if (this.undoStack.length > 60) this.undoStack.shift();
      }
    }
    // Le niveau a été modifié dans le store par main.ts
    this.rebuildWorld();
    this.onChange();
  }

  private onReject(opId: number, msg: string) {
    const p = this.pending.get(opId);
    this.pending.delete(opId);
    if (msg) {
      toast(msg, 'warn');
      sound.error();
    }
    void p;
  }

  undo() {
    const ops = this.undoStack.pop();
    if (!ops) {
      toast('Rien à annuler', 'info', 1500);
      return;
    }
    for (const op of [...ops].reverse()) this.send(op, [], op.t === 'place' && op._old ? { remap: op._old } : {});
    sound.erase();
  }

  private flush(final = false) {
    const s = this.stroke;
    if (!s || !s.queue.length || (s.shift && !final)) return;
    const cells = s.queue.splice(0);
    if (s.erase) {
      const inv = this.inverseErase(cells);
      this.send({ t: 'erase', cells }, inv, { erase: cells });
      sound.erase();
    } else if (s.tool === 'paint') {
      const byPaint = new Map<number, [number, number][]>();
      for (const [x, y] of cells) {
        const p = this.level.paint[idx(x, y)];
        if (!byPaint.has(p)) byPaint.set(p, []);
        byPaint.get(p)!.push([x, y]);
      }
      this.send({ t: 'paint', cells, paint: this.opts.paint }, [...byPaint].map(([paint, c]) => ({ t: 'paint', cells: c, paint }) as EditOp));
      sound.paint();
    } else {
      const tile = TILE_OF[s.tool]!;
      const byTile = new Map<number, [number, number][]>();
      for (const [x, y] of cells) {
        const cur = this.level.tiles[idx(x, y)];
        if (cur === tile) continue;
        if (!byTile.has(cur)) byTile.set(cur, []);
        byTile.get(cur)!.push([x, y]);
      }
      this.send(
        { t: 'tiles', cells, tile },
        [...byTile].map(([t, c]) => ({ t: 'tiles', cells: c, tile: t }) as EditOp),
        { tiles: cells.map(([x, y]) => [x, y, tile]) },
      );
      sound.place();
    }
  }

  private inverseErase(cells: [number, number][]): UndoOp[] {
    const inv: UndoOp[] = [];
    const occ = objectMap(this.level);
    const byTile = new Map<number, [number, number][]>();
    for (const [x, y] of cells) {
      const o = occ.get(idx(x, y));
      if (o && !MANDATORY.has(o.kind)) {
        const { id: oldId, kind, x: ox, y: oy, ...props } = o as LObj & Record<string, unknown>;
        inv.push({ t: 'place', kind, x: ox, y: oy, props, _old: oldId });
        continue;
      }
      const cur = this.level.tiles[idx(x, y)];
      if (cur !== TILE.FLOOR && isInterior(x, y)) {
        if (!byTile.has(cur)) byTile.set(cur, []);
        byTile.get(cur)!.push([x, y]);
      }
    }
    for (const [t, c] of byTile) inv.push({ t: 'tiles', cells: c, tile: t });
    return inv;
  }

  // ── Actions sur la sélection ───────────────────────────
  setProps(props: Record<string, unknown>) {
    const o = this.selectedObj;
    if (!o) return;
    const old: Record<string, unknown> = {};
    for (const k of Object.keys(props)) old[k] = (o as unknown as Record<string, unknown>)[k];
    this.send({ t: 'set', id: o.id, props }, [{ t: 'set', id: o.id, props: old }]);
    sound.click();
  }

  removeSelected() {
    const o = this.selectedObj;
    if (!o) return;
    if (MANDATORY.has(o.kind)) {
      toast('Cet objectif est obligatoire — déplacez-le plutôt', 'warn');
      sound.error();
      return;
    }
    const { id, kind, x, y, ...props } = o as LObj & Record<string, unknown>;
    this.send({ t: 'remove', id }, [{ t: 'place', kind, x, y, props, _old: id }]);
    this.selected = null;
    this.routeEdit = null;
    sound.erase();
    this.onChange();
  }

  clearRoute() {
    const o = this.selectedObj;
    if (!o || o.kind !== 'guard') return;
    this.send({ t: 'route', id: o.id, route: [] }, [{ t: 'route', id: o.id, route: o.route }]);
  }

  rotate() {
    const o = this.selectedObj;
    if (o) {
      if (o.kind === 'camera') this.setProps({ dir: (o.dir + 1) % 8 });
      else if (o.kind === 'laser') this.setProps({ vertical: !o.vertical });
      else if (o.kind === 'decor') this.setProps({ rot: (o.rot + 1) % 4 });
      else if (o.kind === 'guard' && !o.route.length) this.setProps({ dir: (o.dir + 1) % 8 });
      return;
    }
    if (this.tool === 'camera') this.opts.camDir = (this.opts.camDir + 1) % 8;
    else if (this.tool === 'laser') this.opts.laserVertical = !this.opts.laserVertical;
    else if (this.tool === 'decor') this.opts.decorRot = (this.opts.decorRot + 1) % 4;
    sound.tick();
    this.onChange();
  }

  // ── Souris ─────────────────────────────────────────────
  private cellAt(e: PointerEvent): { x: number; y: number; fx: number; fy: number } {
    const w = this.stage.toWorld(e.clientX, e.clientY);
    return { x: Math.floor(w.x), y: Math.floor(w.y), fx: w.x, fy: w.y };
  }

  private onDown(e: PointerEvent) {
    if (this.preview) return;
    const c = this.cellAt(e);
    this.hover = c;
    const occ = objectMap(this.level);
    const at = occ.get(idx(c.x, c.y));
    if (e.button === 2) {
      if (this.routeEdit) {
        const g = findObj(this.level, this.routeEdit);
        if (g && g.kind === 'guard' && g.route.length) this.send({ t: 'route', id: g.id, route: g.route.slice(0, -1) }, [{ t: 'route', id: g.id, route: g.route }]);
        sound.erase();
        return;
      }
      this.startStroke(c, true, e.shiftKey);
      return;
    }
    if (e.button !== 0) return;
    // Tracé de ronde
    if (this.routeEdit) {
      const g = findObj(this.level, this.routeEdit);
      if (g && g.kind === 'guard') {
        if (at && at.id === g.id && this.tool === 'select') {
          this.routeEdit = null;
          this.onChange();
          return;
        }
        const t = tileAt(this.level, c.x, c.y);
        if (!isInterior(c.x, c.y) || (t !== TILE.FLOOR && t !== TILE.DOOR)) {
          toast('Étape impossible : choisissez une case de sol à l’intérieur', 'warn');
          sound.error();
          return;
        }
        if (g.route.length >= 12) {
          toast('12 étapes maximum', 'warn');
          return;
        }
        this.send({ t: 'route', id: g.id, route: [...g.route, [c.x, c.y]] }, [{ t: 'route', id: g.id, route: g.route }]);
        sound.tick();
        return;
      }
      this.routeEdit = null;
    }
    if (this.tool === 'select') {
      this.selected = at ? at.id : null;
      if (at) {
        this.drag = { id: at.id, kind: at.kind, offX: c.x - at.x, offY: c.y - at.y, to: [at.x, at.y], moved: false };
        this.el.parentElement?.classList.add('moving');
        sound.tick();
      }
      this.onChange();
      return;
    }
    if (PAINT_TOOLS.includes(this.tool)) {
      this.startStroke(c, this.tool === 'erase', e.shiftKey);
      return;
    }
    // Outils d'objets : cliquer sur un objet existant le sélectionne.
    if (at) {
      this.selected = at.id;
      this.drag = { id: at.id, kind: at.kind, offX: c.x - at.x, offY: c.y - at.y, to: [at.x, at.y], moved: false };
      this.onChange();
      sound.tick();
      return;
    }
    this.place(c.x, c.y);
  }

  private onMove(e: PointerEvent) {
    const c = this.cellAt(e);
    this.hover = c;
    const now = performance.now();
    if (now - this.lastCursor > 70) {
      this.lastCursor = now;
      net.send({ t: 'cursor', x: Math.round(c.fx * 100) / 100, y: Math.round(c.fy * 100) / 100, tool: this.tool });
    }
    if (this.stroke) this.extendStroke(c, e.shiftKey);
    if (this.drag) {
      const to: [number, number] = [c.x - this.drag.offX, c.y - this.drag.offY];
      if (to[0] !== this.drag.to[0] || to[1] !== this.drag.to[1]) {
        this.drag.to = to;
        this.drag.moved = true;
      }
    }
  }

  private onUp = () => {
    const s = this.stroke;
    if (s) {
      if (s.shift) for (const [x, y] of s.line) this.addCell(x, y);
      this.flush(true);
      this.stroke = null;
    }
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      this.el.parentElement?.classList.remove('moving');
      const o = findObj(this.level, d.id);
      if (o && d.moved && (o.x !== d.to[0] || o.y !== d.to[1])) {
        this.send({ t: 'move', id: o.id, x: d.to[0], y: d.to[1] }, [{ t: 'move', id: o.id, x: o.x, y: o.y }]);
        sound.place();
      }
    }
  };

  private startStroke(c: { x: number; y: number }, erase: boolean, shift: boolean) {
    this.stroke = { erase, tool: this.tool, sent: new Set(), queue: [], last: [c.x, c.y], start: [c.x, c.y], shift, line: shift ? [[c.x, c.y]] : [] };
    if (!shift) this.addCell(c.x, c.y);
  }

  private addCell(x: number, y: number) {
    const s = this.stroke!;
    if (!inBuilding(x, y)) return;
    const k = idx(x, y);
    if (s.sent.has(k)) return;
    s.sent.add(k);
    s.queue.push([x, y]);
  }

  private extendStroke(c: { x: number; y: number }, shift: boolean) {
    const s = this.stroke!;
    if (shift) {
      // Ligne droite depuis le point où Maj a été enfoncée : simple aperçu jusqu'au relâchement.
      if (!s.shift) {
        s.shift = true;
        s.start = s.last;
      }
      const [sx, sy] = s.start;
      let tx = c.x,
        ty = c.y;
      if (Math.abs(tx - sx) >= Math.abs(ty - sy)) ty = sy;
      else tx = sx;
      s.line = lineCells(sx, sy, tx, ty);
      s.last = [tx, ty];
      return;
    }
    if (s.shift) {
      // Maj relâchée en cours de tracé : on valide la ligne puis on continue à main levée.
      for (const [x, y] of s.line) this.addCell(x, y);
      s.shift = false;
      s.line = [];
    }
    const [lx, ly] = s.last;
    for (const [x, y] of lineCells(lx, ly, c.x, c.y)) this.addCell(x, y);
    s.last = [c.x, c.y];
  }

  private propsForTool(x: number, y: number): Record<string, unknown> {
    const o = this.opts;
    switch (this.tool) {
      case 'camera':
        return { dir: tileAt(this.level, x, y) === TILE.WALL ? defaultCameraDir(this.level, x, y) : o.camDir, sweep: o.camSweep, speed: o.camSpeed, channel: -1, invert: false };
      case 'laser':
        return { vertical: o.laserVertical, mode: o.laserMode, phase: o.laserPhase, channel: -1, invert: false };
      case 'gate':
        return { channel: o.channel, invert: false };
      case 'plate':
      case 'lever':
      case 'terminal':
        return { channel: o.channel };
      case 'lockdoor':
      case 'keycard':
        return { color: o.keyColor };
      case 'decor':
        return { type: o.decorType, rot: o.decorRot };
      case 'guard':
        return { speed: o.guardSpeed, wait: o.guardWait, dir: 2 };
      default:
        return {};
    }
  }

  canPlace(kind: ObjKind, x: number, y: number): string | null {
    if (!cellAccepts(this.level, kind, x, y)) return 'invalid';
    const occ = objectMap(this.level);
    if (occ.has(idx(x, y))) return 'occupied';
    const cost = COSTS[kind] ?? 0;
    if (levelCost(this.level) + cost > (store.room?.settings.budget ?? 100)) return 'budget';
    return null;
  }

  private place(x: number, y: number) {
    const kind = this.tool as ObjKind;
    const why = this.canPlace(kind, x, y);
    if (why) {
      toast(
        why === 'budget'
          ? 'Budget insuffisant'
          : why === 'occupied'
            ? 'Case déjà occupée'
            : kind === 'lever'
              ? 'Le levier se fixe sur un mur, face à une pièce'
              : kind === 'camera'
                ? 'La caméra se pose sur un mur intérieur ou au sol'
                : 'Posez cet élément sur un sol libre, à l’intérieur',
        'warn',
      );
      sound.error();
      return;
    }
    this.send({ t: 'place', kind, x, y, props: this.propsForTool(x, y) }, [], { kind });
    sound.place();
  }

  // ── Rendu ──────────────────────────────────────────────
  render(t: number, dt: number) {
    const st = this.stage;
    const ctx = st.ctx;
    const u = 1 / st.scale;
    if (this.preview) {
      this.renderPreview(t, dt);
      return;
    }
    const key = `${this.levelKey}|${st.texScale}`;
    if (!this.bp || key !== this.bpKey) {
      this.bp = renderBlueprint(this.level, st.texScale, st.dpr);
      this.bpKey = key;
    }
    st.clear('#061226');
    st.drawLayer(this.bp);
    st.world(ctx);
    const simT = this.sim ? t : 0;
    const dyn = emptyDyn();
    const w = this.world;
    // Tuiles en attente de confirmation
    for (const p of this.pending.values()) {
      if (p.tiles)
        for (const [x, y, tl] of p.tiles) {
          ctx.fillStyle = tl === TILE.WALL ? 'rgba(214,233,255,0.45)' : tl === TILE.GLASS ? 'rgba(143,227,255,0.35)' : 'rgba(255,255,255,0.2)';
          ctx.fillRect(x, y, 1, 1);
        }
      if (p.erase)
        for (const [x, y] of p.erase) {
          ctx.fillStyle = 'rgba(255, 90, 100, 0.2)';
          ctx.fillRect(x, y, 1, 1);
        }
    }
    // Trait en cours
    if (this.stroke) {
      ctx.fillStyle = this.stroke.erase ? 'rgba(255, 90, 100, 0.25)' : 'rgba(255, 204, 77, 0.3)';
      for (const [x, y] of this.stroke.queue) ctx.fillRect(x, y, 1, 1);
      for (const [x, y] of this.stroke.line) ctx.fillRect(x, y, 1, 1);
    }
    // Objets (sauf gardes, dessinés au-dessus)
    const sel = this.selected;
    for (const o of this.level.objects) {
      if (o.kind === 'guard') continue;
      if (this.drag && this.drag.id === o.id && this.drag.moved) ctx.globalAlpha = 0.3;
      if (o.kind === 'camera') {
        const c = w.cams.find((x) => x.o.id === o.id);
        if (!c) continue;
        let poly = this.camPolys.get(o.id);
        if (!poly) {
          poly = visibilityPolygon(c.ox, c.oy, w.segs, CAMERA_RANGE + 0.5);
          this.camPolys.set(o.id, poly);
        }
        drawBpObject(ctx, o, { u, t, camOrigin: { x: c.ox, y: c.oy }, camAngle: w.camState(c, simT, dyn).a, conePoly: poly });
      } else if (o.kind === 'laser') {
        const l = w.lasers.find((x) => x.o.id === o.id);
        drawBpObject(ctx, o, { u, t, beam: l, laserOn: l ? w.laserState(l, simT, dyn).on || !this.sim : true });
      } else if (o.kind === 'lever') {
        const lv = w.levers.find((x) => x.o.id === o.id);
        drawBpObject(ctx, o, { u, t, lever: lv });
      } else if (o.kind === 'gate' || o.kind === 'lockdoor') {
        drawBpObject(ctx, o, { u, t, horiz: doorHorizontal(this.level, o.x, o.y) });
      } else drawBpObject(ctx, o, { u, t }, this.level);
      ctx.globalAlpha = 1;
    }
    // Rondes + gardes
    for (const g of w.guards) {
      const hl = sel === g.o.id || this.routeEdit === g.o.id;
      drawRoute(ctx, g.o, g.patrol, u, t, hl);
      const pose = this.sim ? w.guardPose(g, t, dyn) : { x: g.o.x + 0.5, y: g.o.y + 0.5, a: g.patrol.stationary ? DIR_ANGLE(g.o.dir) : g.patrol.legs[0]?.a0 ?? 0, moving: false };
      if (this.sim && !g.patrol.stationary) drawGuardIcon(ctx, g.o.x + 0.5, g.o.y + 0.5, DIR_ANGLE(g.o.dir), u, 0.35);
      const poly = visibilityPolygon(pose.x, pose.y, w.segs, GUARD_RANGE + 0.5);
      if (this.drag && this.drag.id === g.o.id && this.drag.moved) ctx.globalAlpha = 0.3;
      drawBpObject(ctx, g.o, { u, t, guardPose: pose, conePoly: poly });
      ctx.globalAlpha = 1;
    }
    // Sélection
    const so = this.selectedObj;
    if (so) {
      const cells = footprint(so);
      const minx = Math.min(...cells.map((c) => c[0])),
        miny = Math.min(...cells.map((c) => c[1]));
      const maxx = Math.max(...cells.map((c) => c[0])) + 1,
        maxy = Math.max(...cells.map((c) => c[1])) + 1;
      ctx.strokeStyle = '#ffcc4d';
      ctx.lineWidth = 2 * u;
      ctx.setLineDash([5 * u, 4 * u]);
      ctx.lineDashOffset = -t * 30 * u;
      ctx.strokeRect(minx + 0.04, miny + 0.04, maxx - minx - 0.08, maxy - miny - 0.08);
      ctx.setLineDash([]);
    }
    // Aperçu du déplacement
    if (this.drag && this.drag.moved) {
      const o = findObj(this.level, this.drag.id);
      if (o) {
        const [tx, ty] = this.drag.to;
        const ghost = { ...o, x: tx, y: ty } as LObj;
        const ok = this.moveValid(o, tx, ty);
        ctx.globalAlpha = 0.85;
        for (const [cx, cy] of footprint(ghost)) {
          ctx.fillStyle = ok ? 'rgba(125, 255, 178, 0.18)' : 'rgba(255, 77, 94, 0.3)';
          ctx.fillRect(cx, cy, 1, 1);
        }
        if (o.kind === 'guard') drawGuardIcon(ctx, tx + 0.5, ty + 0.5, DIR_ANGLE(o.dir), u, 1);
        else if (o.kind !== 'entry') drawBpObject(ctx, ghost, { u, t, beam: o.kind === 'laser' ? laserBeam(this.level, objectMap(this.level), ghost as never) : undefined }, this.level);
        ctx.globalAlpha = 1;
      }
    }
    // Survol : fantôme de l'outil
    this.drawHover(ctx, u, t);
    // Testeurs (coéquipiers en train de tester)
    for (const tr of this.testers.values()) {
      if (tr.m) tr.walk += dt * 10;
      drawRobber(ctx, tr.x, tr.y, tr.a, PLAYER_COLORS[tr.color].color, tr.look, { walk: tr.walk, moving: !!tr.m, carry: 0, arrested: false, t });
    }
    // Curseurs des coéquipiers
    this.drawCursors(ctx, u);
  }

  private moveValid(o: LObj, x: number, y: number): boolean {
    const occ = objectMap(this.level);
    const kind = o.kind === 'vault' ? 'plate' : o.kind;
    for (const [cx, cy] of footprint({ kind: o.kind, x, y })) {
      if (!cellAccepts(this.level, kind, cx, cy)) return false;
      const other = occ.get(idx(cx, cy));
      if (other && other.id !== o.id) return false;
    }
    return true;
  }

  private drawHover(ctx: CanvasRenderingContext2D, u: number, t: number) {
    const hv = this.hover;
    if (!hv || this.drag || !inBuilding(hv.x, hv.y) || this.stroke) return;
    const { x, y } = hv;
    if (this.routeEdit) {
      ctx.strokeStyle = BP.guard;
      ctx.lineWidth = 1.6 * u;
      circle(ctx, x + 0.5, y + 0.5, 0.22);
      ctx.stroke();
      const g = findObj(this.level, this.routeEdit);
      if (g && g.kind === 'guard') label(ctx, String(g.route.length + 1), x + 0.5, y + 0.51, BP.guard, 0.24);
      return;
    }
    if (this.tool === 'select') {
      const o = objectMap(this.level).get(idx(x, y));
      if (o) {
        ctx.fillStyle = 'rgba(255, 204, 77, 0.1)';
        for (const [cx, cy] of footprint(o)) ctx.fillRect(cx, cy, 1, 1);
      }
      return;
    }
    if (PAINT_TOOLS.includes(this.tool)) {
      ctx.strokeStyle = this.tool === 'erase' ? 'rgba(255, 110, 120, 0.9)' : 'rgba(255, 204, 77, 0.9)';
      ctx.lineWidth = 1.6 * u;
      ctx.strokeRect(x + 0.04, y + 0.04, 0.92, 0.92);
      return;
    }
    const kind = this.tool as ObjKind;
    const occ = objectMap(this.level).get(idx(x, y));
    if (occ) {
      ctx.fillStyle = 'rgba(255, 204, 77, 0.1)';
      for (const [cx, cy] of footprint(occ)) ctx.fillRect(cx, cy, 1, 1);
      return;
    }
    const why = this.canPlace(kind, x, y);
    ctx.fillStyle = why ? 'rgba(255, 77, 94, 0.22)' : 'rgba(125, 255, 178, 0.14)';
    ctx.fillRect(x, y, 1, 1);
    if (why) return;
    const ghost = { id: 'ghost', kind, x, y, ...this.propsForTool(x, y), route: [], loop: true } as unknown as LObj;
    ctx.globalAlpha = 0.7;
    if (kind === 'laser') drawBpObject(ctx, ghost, { u, t, beam: laserBeam(this.level, objectMap(this.level), ghost as never) });
    else if (kind === 'camera') {
      const tmp = new World({ ...this.level, objects: [...this.level.objects, ghost] });
      const c = tmp.cams.find((cc) => cc.o.id === 'ghost');
      if (c) drawBpObject(ctx, ghost, { u, t, camOrigin: { x: c.ox, y: c.oy }, conePoly: visibilityPolygon(c.ox, c.oy, this.world.segs, CAMERA_RANGE + 0.5) });
    } else if (kind === 'lever') {
      const tmp = new World({ ...this.level, objects: [...this.level.objects, ghost] });
      drawBpObject(ctx, ghost, { u, t, lever: tmp.levers.find((l) => l.o.id === 'ghost') });
    } else if (kind === 'guard') drawGuardIcon(ctx, x + 0.5, y + 0.5, Math.PI / 2, u, 1);
    else if (kind === 'gate' || kind === 'lockdoor') drawBpObject(ctx, ghost, { u, t, horiz: doorHorizontal(this.level, x, y) });
    else drawBpObject(ctx, ghost, { u, t }, this.level);
    ctx.globalAlpha = 1;
  }

  private drawCursors(ctx: CanvasRenderingContext2D, u: number) {
    const now = performance.now();
    const room = store.room;
    for (const [id, c] of this.cursors) {
      if (now - c.t > 6000) continue;
      const p = room?.players.find((q) => q.id === id);
      if (!p) continue;
      const col = PLAYER_COLORS[p.color].color;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(u * 1.1, u * 1.1);
      ctx.fillStyle = col;
      ctx.strokeStyle = '#061226';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 17);
      ctx.lineTo(4.5, 13);
      ctx.lineTo(8, 20);
      ctx.lineTo(11, 18.5);
      ctx.lineTo(7.5, 11.5);
      ctx.lineTo(13, 11.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.font = '700 12px "Space Grotesk Variable", sans-serif';
      const tw = ctx.measureText(p.name).width + 12;
      ctx.fillStyle = hexA(col, 0.95);
      ctx.beginPath();
      ctx.roundRect(12, 18, tw, 19, 8);
      ctx.fill();
      ctx.fillStyle = '#0b1020';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(p.name, 18, 28);
      ctx.restore();
    }
  }

  private renderPreview(t: number, dt: number) {
    const key = `${this.levelKey}|${this.stage.texScale}|${levelWeather(this.level)}|${levelSeason(this.level)}`;
    if (!this.scene || key !== this.sceneKey) {
      this.scene = new Scene(this.stage, this.level, VAN_COLOR, levelWeather(this.level) === 'day', levelSeason(this.level));
      this.sceneKey = key;
    }
    const w = this.scene.world;
    this.scene.render({
      t,
      dt,
      dyn: emptyDyn(),
      levers: {},
      terms: {},
      vault: 0,
      vaultOpen: false,
      drilling: false,
      items: [
        { id: 'diamond', k: 'diamond', type: 0, x: w.vault.x + 1, y: w.vault.y + 1, c: null, sec: false },
        ...w.valuables.map((o) => ({ id: o.id, k: 'valuable' as const, type: o.type, x: o.x + 0.5, y: o.y + 0.5, c: null, sec: false })),
      ],
      cardsTaken: new Set(),
      actors: [],
      fullVision: true,
      viewers: [],
      watchers: new Map(),
      alarm: 0,
      highlight: null,
      pings: [],
      now: Date.now(),
    });
  }

  onResize() {
    this.bp = null;
    this.scene = null;
  }
}

/** Cases traversées par un segment (Bresenham). */
export function lineCells(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  const dx = Math.abs(x1 - x0),
    dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1,
    sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0,
    y = y0;
  for (let i = 0; i < 200; i++) {
    out.push([x, y]);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return out;
}

export const GRID = { W: GRID_W, H: GRID_H };
