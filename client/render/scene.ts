// Scène du casse : calque éclairé masqué par le champ de vision, lumières (lampes, caméras, lasers),
// cambrioleurs, effets et post-traitement.
import { BX0, BX1, BY0, BY1, CAMERA_FOV, CAMERA_RANGE, CHANNELS, EMP_RADIUS, GRID_H, GRID_W, TORCH_FOV, TORCH_NEAR, GUARD_FOV, GUARD_RANGE, KEY_COLORS, PLAYER_COLORS, VISION_NEAR } from '../../shared/constants';
import { DISGUISES, PATROL_PASS, PATROL_WARN } from '../../shared/crew';
import { distToSegment, hash2, losClear, visibilityPolygon } from '../../shared/geometry';
import type { ISnap, PingKind, Stroke } from '../../shared/protocol';
import { PINGS } from '../game/pings';
import { ALL_LAYERS, LAYER } from '../../shared/roles';
import type { Dyn, Level } from '../../shared/types';
import { World } from '../../shared/world';
import { DOG_SMELL, GUARD_ROLES, nextRadio } from '../../shared/rules';
import { drawBpDevice } from './bpicons';
import { drawEntranceLive, renderCity, renderExterior, renderStreetDim, type Entrance } from './exterior';
import { ceilingLights, drawBeacon, drawCeilingLights, drawDoorGlow, drawHole, drawTorchBeam, type CeilLight } from './interior';
import { FX } from './fx';
import {
  circle,
  drawBody,
  drawCamera,
  drawConsole,
  drawDiamond,
  drawDisguised,
  drawDog,
  drawDoor,
  drawGate,
  drawGuard,
  drawKeycard,
  drawVaultKey,
  drawLaserEmitter,
  drawLever,
  drawPlate,
  drawPoliceCar,
  drawRobber,
  drawSkylight,
  drawTerminal,
  drawTool,
  drawValuableItem,
  drawVan,
  drawVault,
  ellipse,
  emoji,
  rrect,
} from './sprites';
import { makeCanvas, type Stage } from './stage';
import { renderFog, renderLitStatic } from './textures';
import { hexA, sec } from './theme';
import { prefs } from '../prefs';
import { drawSeasonFx } from './season';
import type { SeasonId } from '../../shared/season';
import type { VehicleId } from '../../shared/cosmetics';

export interface Actor {
  id: string;
  x: number;
  y: number;
  a: number;
  moving: boolean;
  walk: number;
  /** indice dans PLAYER_COLORS */
  color: number;
  look: number;
  carry: number;
  arrested: boolean;
  name: string;
  local: boolean;
  susp: number;
  respawnIn: number;
  act: number;
  offline?: boolean;
  /** talent Fantôme actif : translucide */
  ghost?: boolean;
  /** Leurre : déguisement porté (index de DISGUISES), -1 ou absent sinon */
  disguise?: number;
  /** Uniforme volé : dessiné en garde */
  uniform?: boolean;
  /** rôle affiché à côté du nom (en équipe) */
  role?: { emoji: string; color: string };
  /** Leurre local : crédibilité (0..1), situation louche, crédibilité en train de baisser (vu en train de faire quelque chose de louche) */
  cred?: { v: number; shady: boolean; dropping: boolean };
}

/** Bulle de dialogue (baratin) au-dessus d'un point. */
export interface Bubble {
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface SceneState {
  t: number;
  dt: number;
  dyn: Dyn;
  levers: Record<string, boolean>;
  terms: Record<string, number>;
  vault: number;
  vaultOpen: boolean;
  drilling: boolean;
  items: ISnap[];
  cardsTaken: Set<string>;
  actors: Actor[];
  fullVision: boolean;
  /**
   * points de vue éclairés : un personnage (disque de vision ; `torch` : sa lampe torche, vers cet angle), ou une
   * caméra (`cone` : son champ, en direct)
   */
  viewers: { x: number; y: number; cone?: { a: number; fov: number; r: number }; torch?: number }[];
  watchers: Map<string, number>;
  alarm: number;
  highlight: { x: number; y: number; r: number } | null;
  pings: { x: number; y: number; t0: number; color: string; k?: PingKind }[];
  /** tableau : tracés de l'équipe, à la couleur de leur auteur */
  board?: { s: Stroke; color: string }[];
  /** cibles du pouvoir armé (opérateur, console), cerclées */
  armed?: { pts: { x: number; y: number }[]; color: string } | null;
  now: number;
  postFx?: boolean;
  labels?: boolean;
  bubbles?: Bubble[];
  /** invite d'action (en pixels d'écran) : les bulles montent au-dessus */
  /** zones de l'interface (invite d'action, panneaux) que les bulles évitent, en pixels d'écran */
  avoid?: { x0: number; y0: number; x1: number; y1: number }[];
  /** consoles du local technique occupées */
  plugged?: Set<string>;
  /** gardes assommés (les autres corps sont neutralisés) ; absent : tous assommés */
  stun?: Record<string, number>;
  /** écran du van : scanner, dispositifs de sa couche sur tout le plan, balises des coéquipiers */
  tactical?: boolean;
  /** toit du bâtiment : l'intérieur (et ceux qui s'y trouvent) reste caché */
  roof?: boolean;
  /** caméra rapprochée : coéquipiers et signaux hors du cadre indiqués au bord de l'écran, tracés à la craie */
  edge?: boolean;
  /** talent Détecteur : les lasers tout proches de ce point sont visibles (même sans voir les lasers) */
  detect?: { x: number; y: number; r: number };
  /** talent Prévision : sur l'écran du scanner, la ronde de chaque garde pour les prochaines secondes */
  foresight?: number;
  /** ronde de police devant la porte de service : secondes écoulées depuis son annonce */
  patrol?: number;
  /** soirée pluvieuse : la pluie tombe dehors */
  rain?: boolean;
  /** panne de courant : plus de plafonniers dans le bâtiment */
  dark?: boolean;
  /** leurres sonores posés (marché noir), qui sonneront à l'heure `at` */
  decoys?: { x: number; y: number; at: number }[];
  /** charge explosive posée contre le coffre (règles avancées), qui saute à l'heure `at` */
  bomb?: { x: number; y: number; at: number };
}

const TAU = Math.PI * 2;
/** Scanner du van : durée d'un tour (s) et traîne du faisceau (rad). */
export const SWEEP_PERIOD = 2.6;
const SWEEP_TRAIL = 1.1;
/** Arrivée du van : durée du trajet jusqu'à l'arrêt (s). */
export const ARRIVAL_DRIVE = 2.2;
/** Le toit s'ouvre depuis la porte quand on entre, et s'y referme quand on sort (s). */
const ROOF_FADE = 0.6;
const chColor = (ch: number) => CHANNELS[ch]?.color ?? '#ffffff';
const keyColor = (c: number) => KEY_COLORS[c]?.color ?? '#ffffff';
let grainCanvas: HTMLCanvasElement | null = null;

function grain(): HTMLCanvasElement {
  if (grainCanvas) return grainCanvas;
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  grainCanvas = c;
  return c;
}

export class Scene {
  world: World;
  fx = new FX();
  discovered = new Set<string>();
  doorK: number[];
  gateK = new Map<string, number>();
  /** Couches de sécurité affichées (rôle du joueur local). */
  layers: number = ALL_LAYERS;
  private litStatic!: HTMLCanvasElement;
  private fog!: HTMLCanvasElement;
  private roof!: HTMLCanvasElement;
  /** la rue du plan hors de vue, dans la pénombre */
  private streetDim!: HTMLCanvasElement;
  /** porte d'entrée, enseigne et feux du toit, animés en direct */
  private entrance!: Entrance;
  /** quartier autour du plan (rectangle en cases) */
  private city!: { cv: HTMLCanvasElement; rect: { x: number; y: number; w: number; h: number } };
  /** résolution des calques de l'extérieur (ils ne dépendent pas du van) */
  private extScale = 0;
  /** toit en train de s'ouvrir ou de se refermer (calque de travail à la taille de l'écran) */
  private roofCv!: HTMLCanvasElement;
  /** toit : 1 posé, 0 ouvert (-1 : pas encore affiché) */
  private roofK = -1;
  /** plafonniers, et ceux qui portent un gyrophare quand l'alarme sonne (avec le coffre) */
  private ceil: CeilLight[] = [];
  private beacons: [number, number][] = [];
  private lit!: HTMLCanvasElement;
  private mask!: HTMLCanvasElement;
  private segs: number[] = [];
  private doorHash = '';
  /** version des trous du monde déjà prise en compte (les polygones de vue sont à refaire quand elle change) */
  private holeRev = -1;
  private polyCache: { key: string; poly: number[]; walls: number[] }[] = [];
  private camPolys = new Map<string, { key: string; poly: number[] }>();
  /** Fuite du van après un casse réussi (horodatage de départ, -1 avant) */
  private getawayAt = -1;
  /** Arrivée du van au début du casse (horodatage, -1 : van déjà garé) */
  private arrivalAt = -1;
  /** scanner : gardes captés au dernier passage du faisceau, dispositifs balayés (id → instant), angle précédent */
  blips = new Map<string, { x: number; y: number; a: number; at: number; t: number }>();
  private swept = new Map<string, number>();
  private sweepPrev = -1;

  constructor(
    public stage: Stage,
    public level: Level,
    public vanColor: string,
    /** en plein jour (météo) : rue et quartier éclairés, enseigne et lampadaires éteints */
    public day = false,
    /** saison du décor (shared/season.ts) */
    public season: SeasonId = 'summer',
    /** véhicule de l'équipe (shared/cosmetics.ts) */
    public vehicle: VehicleId = 'van',
  ) {
    this.world = new World(level);
    this.doorK = this.world.doors.map(() => 0);
    this.ceil = ceilingLights(level);
    const v = this.world.vault;
    this.beacons = [[v.x + 1, v.y + 1], ...this.ceil.filter((_, i) => i % 3 === 1).map((l): [number, number] => [l.x, l.y])];
    this.rebuild();
  }

  /** Résolution imposée des calques (pixels par case) quand la caméra s'approche ; 0 : celle de l'écran. */
  res = 0;

  rebuild() {
    const s = this.res || this.stage.texScale;
    // L'extérieur (toit, quartier) ne se voit que de loin : il garde la résolution de la vue d'ensemble.
    const se = Math.min(s, 96);
    this.litStatic = renderLitStatic(this.level, this.world, s, this.vanColor, this.getawayAt < 0 && this.arrivalAt < 0, this.day, this.season, this.vehicle);
    this.fog = renderFog(this.level, s, this.stage.dpr);
    if (se !== this.extScale) {
      this.extScale = se;
      const ext = renderExterior(this.level, se, this.day, this.season);
      this.roof = ext.roof;
      this.entrance = ext.entrance;
      this.city = renderCity(this.level, se, this.day, this.season);
    }
    this.streetDim = renderStreetDim(this.level, this.litStatic, se, this.day);
    this.roofCv = makeCanvas(this.stage.canvas.width, this.stage.canvas.height);
    this.lit = makeCanvas(this.stage.canvas.width, this.stage.canvas.height);
    this.mask = makeCanvas(this.stage.canvas.width / 2, this.stage.canvas.height / 2);
  }

  /** Casse réussi : le van démarre en trombe… et la police le prend en chasse. */
  startGetaway(now: number) {
    if (this.getawayAt >= 0) return;
    this.getawayAt = now;
    this.rebuild();
  }

  /** Début du casse : le van n'est pas encore là ; il arrivera à cet instant (horodatage local). */
  startArrival(at: number) {
    this.arrivalAt = at;
    this.rebuild();
  }

  /** Le van n'est pas encore garé (arrivée en cours ou à venir). */
  get arriving(): boolean {
    return this.arrivalAt >= 0;
  }

  /** Temps écoulé depuis le départ du van vers la porte (s, négatif avant), ou null une fois garé. */
  arrivalTime(now: number): number | null {
    return this.arrivalAt >= 0 ? (now - this.arrivalAt) / 1000 : null;
  }

  /** Tableau : traits à main levée, flèches et textes de l'équipe (en pixels d'écran). */
  private drawBoard(ctx: CanvasRenderingContext2D, st: SceneState) {
    if (!st.board?.length) return;
    const stage = this.stage;
    const lw = Math.max(2, stage.scale * 0.09);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.max(12, stage.scale * 0.5)}px "Space Grotesk Variable", sans-serif`;
    for (const { s, color } of st.board) {
      const p: { x: number; y: number }[] = [];
      for (let i = 0; i + 1 < s.pts.length; i += 2) p.push(stage.toScreen(s.pts[i], s.pts[i + 1]));
      if (!p.length) continue;
      if (s.k === 'text') {
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(5, 8, 16, 0.85)';
        ctx.strokeText(s.text ?? '', p[0].x, p[0].y);
        ctx.fillStyle = color;
        ctx.fillText(s.text ?? '', p[0].x, p[0].y);
        continue;
      }
      // Pointe de flèche : deux branches au bout du trait.
      const heads: [number, number][] = [];
      if (s.k === 'arrow' && p.length > 1) {
        const [a, b] = [p[0], p[p.length - 1]];
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const len = Math.max(9, stage.scale * 0.4);
        for (const d of [-0.5, 0.5]) heads.push([b.x - Math.cos(ang + d) * len, b.y - Math.sin(ang + d) * len]);
      }
      // Liseré sombre dessous : le tracé reste lisible sur le plan comme dans le brouillard. De près, il est tracé
      // au sol à la craie (un grain plus clair par-dessus).
      for (const [w, c, dash] of [
        [lw + 3, 'rgba(5, 8, 16, 0.7)', null],
        [lw, color, null],
        ...(st.edge ? [[lw * 0.45, 'rgba(255, 255, 255, 0.4)', [lw * 0.7, lw * 1.2]] as const] : []),
      ] as const) {
        ctx.lineWidth = w;
        ctx.strokeStyle = c;
        ctx.setLineDash(dash ? [...dash] : []);
        ctx.beginPath();
        ctx.moveTo(p[0].x, p[0].y);
        for (const q of p.slice(1)) ctx.lineTo(q.x, q.y);
        const end = p[p.length - 1];
        for (const [hx, hy] of heads) {
          ctx.moveTo(end.x, end.y);
          ctx.lineTo(hx, hy);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** L'inverse de la fuite : le van entre par le début de la rue, freine et se gare devant l'entrée. */
  private drawArrival(ctx: CanvasRenderingContext2D, st: SceneState) {
    if (this.arrivalAt < 0) return;
    const tau = (st.now - this.arrivalAt) / 1000;
    if (tau < 0) return;
    if (tau >= ARRIVAL_DRIVE + 0.25) {
      // Garé : le van rejoint le décor fixe.
      this.arrivalAt = -1;
      this.rebuild();
      return;
    }
    const v = this.world.entry.van;
    const hx = Math.cos(v.angle),
      hy = Math.sin(v.angle);
    // Depuis le bord de l'écran, en décélérant jusqu'à l'arrêt ; petit tangage au freinage.
    const dist = v.x * hx + v.y * hy + 2;
    const u = Math.min(1, tau / ARRIVAL_DRIVE);
    const d = dist * (1 - u) * (1 - u);
    const shake = u >= 1 ? (Math.random() - 0.5) * 0.03 : 0;
    drawVan(ctx, v.x - hx * d + shake, v.y - hy * d, v.angle, this.vanColor, true, this.vehicle);
    if (u > 0.7 && u < 1 && Math.random() < 0.7) this.fx.dust(v.x - hx * (d + 1.15), v.y - hy * (d + 1.15));
  }

  private drawGetaway(ctx: CanvasRenderingContext2D, st: SceneState) {
    if (this.getawayAt < 0) return;
    const tau = (st.now - this.getawayAt) / 1000;
    const v = this.world.entry.van;
    const hx = Math.cos(v.angle),
      hy = Math.sin(v.angle);
    // Démarrage (0,3 s), puis forte accélération : le van quitte l'écran en deux secondes environ.
    const u = Math.max(0, tau - 0.3);
    const d = u < 1.8 ? 6 * u * u : 19.44 + 21.6 * (u - 1.8);
    const shake = tau < 0.3 ? (Math.random() - 0.5) * 0.04 : 0;
    const vx = v.x + hx * d + shake,
      vy = v.y + hy * d;
    if (d < 60) {
      drawVan(ctx, vx, vy, v.angle, this.vanColor, true, this.vehicle);
      if (u > 0 && u < 2 && Math.random() < 0.6) this.fx.dust(vx - hx * 1.15, vy - hy * 1.15);
    }
    // Le van déjà loin, la police entre par le début de la rue, sirène hurlante, et file à sa poursuite.
    const pt = tau - 2.6;
    const pd = -(v.x * hx + v.y * hy) - 1.5 + 16 * pt;
    if (pt > 0 && pd < 60) drawPoliceCar(ctx, v.x + hx * pd, v.y + hy * pd, v.angle, tau);
  }

  /**
   * Ronde de police (porte de service) : la voiture arrive par la rue d'en face pendant l'annonce, passe au pas
   * devant la porte, puis repart.
   */
  private drawPatrol(ctx: CanvasRenderingContext2D, st: SceneState) {
    const tau = st.patrol;
    if (tau === undefined || tau < 0) return;
    const e = this.world.entry;
    const horiz = e.side === 'N' || e.side === 'S';
    const n = { S: [0, 1], N: [0, -1], W: [-1, 0], E: [1, 0] }[e.side];
    // Voie de la rue d'en face, juste derrière le van ; s : abscisse le long de la rue, la porte en 0.
    const lane = (horiz ? e.y : e.x) + n[horiz ? 1 : 0] * 3 + 0.5;
    const door = (horiz ? e.x : e.y) + 0.5;
    const far = (horiz ? GRID_W : GRID_H) + 4;
    let s: number;
    if (tau < PATROL_WARN) s = -2 - (far - 2) * (1 - tau / PATROL_WARN) ** 2;
    else if (tau < PATROL_WARN + PATROL_PASS) s = -2 + (4 * (tau - PATROL_WARN)) / PATROL_PASS;
    else {
      const k = tau - PATROL_WARN - PATROL_PASS;
      s = 2 + 1.2 * k + 6 * k * k;
      if (s > far) return;
    }
    drawPoliceCar(ctx, horiz ? door + s : lane, horiz ? lane : door + s, horiz ? 0 : Math.PI / 2, st.now / 1000);
  }

  /** Met à jour l'animation des portes et renvoie les segments de vue courants. */
  private updateDoors(st: SceneState, guardPos: { x: number; y: number }[]) {
    const w = this.world;
    const open: boolean[] = [];
    for (let k = 0; k < w.doors.length; k++) {
      const d = w.doors[k];
      const cx = d.x + 0.5,
        cy = d.y + 0.5;
      let target = false;
      if ((!d.lock || st.dyn.unlocked[d.lock.id]) && !(d.entry && st.dyn.sealed)) {
        for (const a of st.actors) if (Math.abs(a.x - cx) < 1.15 && Math.abs(a.y - cy) < 1.15) target = true;
        for (const g of guardPos) if (Math.abs(g.x - cx) < 1.15 && Math.abs(g.y - cy) < 1.15) target = true;
      }
      const k0 = this.doorK[k];
      this.doorK[k] = target ? Math.min(1, k0 + st.dt * 7) : Math.max(0, k0 - st.dt * 3.5);
      open.push(this.doorK[k] > 0.35);
    }
    const hash = open.map((o) => (o ? 1 : 0)).join('') + '|' + w.holeRev;
    if (hash !== this.doorHash) {
      this.doorHash = hash;
      if (w.holeRev !== this.holeRev) {
        this.holeRev = w.holeRev;
        this.polyCache = [];
      }
      this.segs = w.segs.concat(w.doorSegments(open));
      w.updateBlock(open);
      this.camPolys.clear();
    }
    return open;
  }

  /** Portes ouvertes (pour la détection côté contrôleur). */
  get doorOpen(): boolean[] {
    return this.doorK.map((k) => k > 0.35);
  }

  private viewerPoly(i: number, x: number, y: number): number[] {
    const key = `${x.toFixed(2)},${y.toFixed(2)}|${this.doorHash}`;
    const c = this.polyCache[i];
    if (c && c.key === key) return c.poly;
    const poly = visibilityPolygon(x, y, this.segs, 18);
    this.polyCache[i] = { key, poly, walls: this.visibleWalls(x, y, poly) };
    return poly;
  }

  /** Murs dont une face donne sur une case visible : on les éclaire aussi. */
  private visibleWalls(vx: number, vy: number, poly: number[]): number[] {
    const out: number[] = [];
    const lvl = this.level;
    const R = VISION_NEAR;
    for (let y = Math.max(0, Math.floor(vy - R)); y <= Math.min(GRID_H - 1, Math.floor(vy + R)); y++)
      for (let x = Math.max(0, Math.floor(vx - R)); x <= Math.min(GRID_W - 1, Math.floor(vx + R)); x++) {
        if (lvl.tiles[y * GRID_W + x] !== 2) continue;
        for (const [dx, dy] of [
          [0, 1],
          [1, 0],
          [-1, 0],
          [0, -1],
        ]) {
          const nx = x + dx,
            ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H || lvl.tiles[ny * GRID_W + nx] === 2) continue;
          // point de la case voisine, juste devant la face du mur
          if (pointInPoly(poly, x + 0.5 + dx * 0.62, y + 0.5 + dy * 0.62)) {
            out.push(x, y);
            break;
          }
        }
      }
    return out;
  }

  render(st: SceneState) {
    const { stage, world } = this;
    const ctx = stage.ctx;
    const t = st.t;
    this.fx.update(st.dt);
    // Les gardes assommés ne sont plus que des corps (dessinés comme des objets).
    const guards = world.guards.filter((g) => !st.dyn.ko[g.o.id]).map((g) => ({ g, p: world.guardPose(g, t, st.dyn) }));
    this.updateDoors(st, guards.map((x) => x.p));
    for (const gt of world.gates) {
      const target = world.gateOpen(gt, st.dyn) ? 1 : 0;
      const k0 = this.gateK.get(gt.id) ?? target;
      this.gateK.set(gt.id, k0 + Math.sign(target - k0) * Math.min(Math.abs(target - k0), st.dt * 4));
    }

    // Secousse d'écran
    const sh = this.fx.shake;
    const shx = sh > 0 ? (Math.random() - 0.5) * sh * 10 : 0;
    const shy = sh > 0 ? (Math.random() - 0.5) * sh * 10 : 0;
    stage.ox += shx;
    stage.oy += shy;

    stage.clear(this.day ? '#141c28' : '#04070d');
    const polys = st.fullVision ? [] : st.viewers.map((v, i) => this.viewerPoly(i, v.x, v.y));

    // 0. Le quartier autour du plan (pas sur l'écran du scanner), et une voiture qui passe de temps en temps
    if (!st.tactical) {
      const c = this.city;
      stage.world(ctx);
      ctx.drawImage(c.cv, c.rect.x, c.rect.y, c.rect.w, c.rect.h);
      this.drawTraffic(ctx, st);
    }

    // 1. Plan sombre + mémoire des dispositifs aperçus
    if (!st.fullVision) {
      stage.drawLayer(this.fog);
      // La rue hors de vue reste dans la pénombre du quartier (pas sur l'écran du scanner)
      if (!st.tactical) stage.drawLayer(this.streetDim);
      this.updateDiscovered(st, guards.map((g) => g.p));
      stage.world(ctx);
      ctx.globalAlpha = 0.55;
      for (const id of this.discovered) drawBpDevice(ctx, world, id, 1 / stage.scale);
      ctx.globalAlpha = 1;
    }

    // 2. Calque éclairé
    const lit = this.lit;
    const l = lit.getContext('2d')!;
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, lit.width, lit.height);
    stage.drawLayer(this.litStatic, l);
    stage.world(l);
    this.drawDynamic(l, st, guards);
    this.drawInteriorLights(l, st);
    if (!st.fullVision) {
      const m = this.mask.getContext('2d')!;
      m.setTransform(1, 0, 0, 1, 0, 0);
      m.globalCompositeOperation = 'source-over';
      m.clearRect(0, 0, this.mask.width, this.mask.height);
      const k = (stage.dpr * stage.scale) / 2;
      m.setTransform(k, 0, 0, k, (stage.dpr * stage.ox) / 2, (stage.dpr * stage.oy) / 2);
      m.globalCompositeOperation = 'lighter';
      st.viewers.forEach((v, i) => {
        const poly = polys[i];
        if (poly.length < 6) return;
        // Une source de vue : jusqu'à R, et seulement dans son champ pour une caméra ou une lampe torche.
        const light = (R: number, cone?: { a: number; fov: number }) => {
          const wedge = () => {
            if (!cone) return;
            m.beginPath();
            m.moveTo(v.x, v.y);
            m.arc(v.x, v.y, R, cone.a - cone.fov / 2, cone.a + cone.fov / 2);
            m.closePath();
            m.clip();
          };
          m.save();
          wedge();
          m.beginPath();
          m.moveTo(poly[0], poly[1]);
          for (let j = 2; j < poly.length; j += 2) m.lineTo(poly[j], poly[j + 1]);
          m.closePath();
          m.clip();
          const g = m.createRadialGradient(v.x, v.y, 0, v.x, v.y, R);
          g.addColorStop(0, 'rgba(255,255,255,1)');
          g.addColorStop(0.6, 'rgba(255,255,255,0.96)');
          g.addColorStop(0.85, 'rgba(255,255,255,0.55)');
          g.addColorStop(1, 'rgba(255,255,255,0)');
          m.fillStyle = g;
          m.fillRect(v.x - R, v.y - R, R * 2, R * 2);
          m.restore();
          const walls = this.polyCache[i]?.walls ?? [];
          if (walls.length) {
            m.save();
            wedge();
            m.fillStyle = g;
            m.beginPath();
            for (let j = 0; j < walls.length; j += 2) m.rect(walls[j], walls[j + 1], 1, 1);
            m.fill();
            m.restore();
          }
        };
        // Lampe torche : un halo tout autour de soi, la vue au loin seulement devant.
        if (v.torch !== undefined) {
          light(TORCH_NEAR);
          light(VISION_NEAR, { a: v.torch, fov: TORCH_FOV });
        } else light(v.cone?.r ?? VISION_NEAR, v.cone);
      });
      l.setTransform(1, 0, 0, 1, 0, 0);
      l.globalCompositeOperation = 'destination-in';
      l.drawImage(this.mask, 0, 0, lit.width, lit.height);
      l.globalCompositeOperation = 'source-over';
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(lit, 0, 0);

    // 3. Lumières (additives), visibles en ligne de vue
    stage.world(ctx);
    ctx.save();
    if (!st.fullVision) {
      ctx.beginPath();
      for (const poly of polys) {
        if (poly.length < 6) continue;
        ctx.moveTo(poly[0], poly[1]);
        for (let j = 2; j < poly.length; j += 2) ctx.lineTo(poly[j], poly[j + 1]);
        ctx.closePath();
      }
      ctx.clip();
    }
    ctx.globalCompositeOperation = 'lighter';
    this.drawLights(ctx, st, guards);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';

    // Toit : il recouvre le bâtiment et tout ce qui s'y passe ; il s'ouvre depuis la porte quand on entre et s'y
    // referme quand on sort. Dehors, l'enseigne, les feux et les chevrons vers la porte.
    const roofT = st.roof ? 1 : 0;
    // (l'écran du scanner remplace la vue d'un coup : pas de fondu par-dessus)
    if (this.roofK < 0 || st.tactical) this.roofK = roofT;
    else this.roofK = roofT > this.roofK ? Math.min(1, this.roofK + st.dt / ROOF_FADE) : Math.max(0, this.roofK - st.dt / ROOF_FADE);
    if (this.roofK > 0) {
      this.drawRoof(ctx);
      stage.world(ctx);
      if (!st.tactical) drawEntranceLive(ctx, this.entrance, st.now / 1000, Math.min(1, this.roofK * 1.6), stage.scale * stage.dpr, this.day);
    }

    // 3 bis. Écran du van : scanner et dispositifs sur tout le plan
    if (st.tactical) this.drawTactical(ctx, st, guards);

    // 4. Au-dessus : IEM, repères, cambrioleurs, particules ; de près, ce qui sort du cadre
    this.drawOverlay(ctx, st, guards);
    if (!st.tactical) this.drawGear(ctx, st);
    if (st.edge && !st.tactical) this.drawEdgeMarkers(ctx, st);

    // 5. Post-traitement (écran) ; la pluie, vue de dehors
    stage.screen(ctx);
    if (st.rain && this.roofK > 0 && !st.tactical) this.drawRain(ctx, st);
    // La saison : feuilles, flocons ou pétales qui tombent, vus de dehors
    if (this.roofK > 0 && !st.tactical) drawSeasonFx(ctx, this.season, this.stage.w, this.stage.h, st.now / 1000, this.roofK, prefs.lowFx);
    if (st.postFx !== false) this.post(ctx, st);
    stage.ox -= shx;
    stage.oy -= shy;
  }

  /** Rayon du trou du toit autour de la porte (cases) : 0 toit posé, tout le bâtiment toit ouvert. */
  private holeR(): number {
    const k = 1 - this.roofK;
    const e = this.entrance.e;
    const far = Math.max(...[BX0, BX1 + 1].flatMap((x) => [BY0, BY1 + 1].map((y) => Math.hypot(x - e.x - 0.5, y - e.y - 0.5)))) + 1.5;
    return far * k * k * (3 - 2 * k);
  }

  private drawRoof(ctx: CanvasRenderingContext2D) {
    const { stage } = this;
    if (this.roofK >= 1) return stage.drawLayer(this.roof);
    const rc = this.roofCv.getContext('2d')!;
    rc.setTransform(1, 0, 0, 1, 0, 0);
    rc.globalCompositeOperation = 'source-over';
    rc.clearRect(0, 0, this.roofCv.width, this.roofCv.height);
    stage.drawLayer(this.roof, rc);
    stage.world(rc);
    const e = this.entrance.e;
    const R = this.holeR();
    const g = rc.createRadialGradient(e.x + 0.5, e.y + 0.5, Math.max(0, R - 1.4), e.x + 0.5, e.y + 0.5, R + 0.001);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    rc.globalCompositeOperation = 'destination-out';
    rc.fillStyle = g;
    rc.fillRect(0, 0, GRID_W, GRID_H);
    rc.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.roofCv, 0, 0);
  }

  /** Ce point de l'intérieur est-il encore sous le toit ? (il s'ouvre depuis la porte) */
  private underRoof(x: number, y: number): boolean {
    if (this.roofK <= 0) return false;
    if (this.roofK >= 1) return true;
    const e = this.entrance.e;
    return Math.hypot(x - e.x - 0.5, y - e.y - 0.5) > this.holeR() - 0.7;
  }

  /**
   * Éclairage de l'intérieur, dans le calque éclairé (on ne le voit que dans son champ de vision) : plafonniers,
   * lumière sous les portes fermées, gyrophares de l'alarme, faisceau des lampes torches.
   */
  private drawInteriorLights(l: CanvasRenderingContext2D, st: SceneState) {
    const now = st.now / 1000;
    l.save();
    l.globalCompositeOperation = 'lighter';
    // De jour, les plafonniers comptent moins : la lumière vient d'en haut.
    if (!st.dark) drawCeilingLights(l, this.ceil, now, this.day ? 0.45 : 1);
    this.world.doors.forEach((d, k) => {
      if (!d.entry && this.doorK[k] < 0.35) drawDoorGlow(l, d.x, d.y, d.horiz);
    });
    if (st.alarm > 0) this.beacons.forEach(([bx, by], i) => drawBeacon(l, bx, by, now, st.alarm, i * 1.3));
    st.viewers.forEach((v, i) => {
      if (v.torch !== undefined) drawTorchBeam(l, v.x, v.y, v.torch, VISION_NEAR, now, i, !prefs.lowFx);
    });
    l.restore();
  }

  /** Marché noir : les nuages des fumigènes, et les leurres sonores posés qui clignotent avant de sonner. */
  private drawGear(ctx: CanvasRenderingContext2D, st: SceneState) {
    const t = st.t;
    this.stage.world(ctx);
    st.dyn.smokes.forEach((s, i) => {
      if (t < s.t0 || t >= s.t1) return;
      const life = (t - s.t0) / (s.t1 - s.t0);
      const a = Math.min(1, (t - s.t0) * 3) * (life > 0.8 ? (1 - life) / 0.2 : 1);
      for (let k = 0; k < 9; k++) {
        const ang = k * 0.7 + i + t * 0.15 * (k % 2 ? 1 : -1);
        const d = (k / 9) * s.r * 0.75;
        const x = s.x + Math.cos(ang) * d,
          y = s.y + Math.sin(ang) * d;
        const r = s.r * (0.45 + 0.15 * Math.sin(t * 0.8 + k));
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(190, 196, 206, ${0.5 * a})`);
        g.addColorStop(1, 'rgba(190, 196, 206, 0)');
        ctx.fillStyle = g;
        circle(ctx, x, y, r);
        ctx.fill();
      }
    });
    for (const d of st.decoys ?? []) {
      const on = Math.floor(t * 4) % 2 === 0;
      ctx.fillStyle = '#2a2d36';
      ctx.fillRect(d.x - 0.16, d.y - 0.1, 0.32, 0.2);
      ctx.fillStyle = on ? '#ffb547' : '#5a4320';
      circle(ctx, d.x + 0.09, d.y - 0.02, 0.045);
      ctx.fill();
    }
  }

  /** De temps en temps, une voiture passe dans la rue d'en face, phares allumés (au même moment chez tout le monde). */
  private drawTraffic(ctx: CanvasRenderingContext2D, st: SceneState) {
    const PERIOD = 47,
      DRIVE = 5;
    for (const [lane, dir, off] of [
      [GRID_H + 0.5, 1, 9],
      [-0.5, -1, 31],
    ] as const) {
      const k = (st.t + off) % PERIOD;
      if (k > DRIVE) continue;
      const span = GRID_W + 30;
      const x = dir > 0 ? -15 + (k / DRIVE) * span : GRID_W + 15 - (k / DRIVE) * span;
      ctx.save();
      ctx.translate(x, lane);
      if (dir < 0) ctx.rotate(Math.PI);
      // Phares (la nuit)
      if (!this.day) {
        const g = ctx.createRadialGradient(1.1, 0, 0, 1.1, 0, 2.6);
        g.addColorStop(0, 'rgba(255, 240, 200, 0.3)');
        g.addColorStop(1, 'rgba(255, 240, 200, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0.9, -0.25);
        ctx.lineTo(3.4, -1);
        ctx.lineTo(3.4, 1);
        ctx.lineTo(0.9, 0.25);
        ctx.fill();
      }
      ctx.fillStyle = this.day ? '#5a6474' : '#2c3340';
      ctx.beginPath();
      ctx.roundRect(-0.85, -0.36, 1.7, 0.72, 0.22);
      ctx.fill();
      ctx.fillStyle = '#1e2a38';
      ctx.fillRect(0.2, -0.28, 0.24, 0.56);
      ctx.fillStyle = '#ff4050';
      ctx.fillRect(-0.87, -0.28, 0.05, 0.12);
      ctx.fillRect(-0.87, 0.16, 0.05, 0.12);
      ctx.restore();
    }
  }

  /** Soirée pluvieuse : de fines gouttes obliques sur tout l'écran (vues de dehors). */
  private drawRain(ctx: CanvasRenderingContext2D, st: SceneState) {
    const { w, h } = this.stage;
    const now = st.now / 1000;
    ctx.save();
    ctx.globalAlpha = Math.min(1, this.roofK);
    ctx.strokeStyle = 'rgba(175, 195, 235, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 160; i++) {
      const x = ((hash2(i, 1, 91) * w + now * 120) % (w + 40)) - 20;
      const y = ((hash2(i, 2, 91) * h + now * (520 + hash2(i, 3, 91) * 220)) % (h + 40)) - 20;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 4, y - 14);
    }
    ctx.stroke();
    ctx.restore();
  }

  /** Caméra rapprochée : une flèche au bord de l'écran vers chaque coéquipier et chaque signal hors du cadre. */
  private drawEdgeMarkers(ctx: CanvasRenderingContext2D, st: SceneState) {
    const { stage } = this;
    stage.screen(ctx);
    const W = stage.w,
      H = stage.h;
    const M = { l: 26, r: 26, t: 86, b: 64 };
    const cx = W / 2,
      cy = H / 2;
    const mark = (wx: number, wy: number, color: string, label: string, pulse: number) => {
      const p = stage.toScreen(wx, wy);
      if (p.x >= M.l && p.x <= W - M.r && p.y >= M.t && p.y <= H - M.b) return;
      const dx = p.x - cx,
        dy = p.y - cy;
      const kx = dx > 0 ? (W - M.r - cx) / dx : dx < 0 ? (M.l - cx) / dx : Infinity;
      const ky = dy > 0 ? (H - M.b - cy) / dy : dy < 0 ? (M.t - cy) / dy : Infinity;
      let k = Math.min(kx, ky);
      // Pas sous un panneau de l'interface : on rentre vers le centre jusqu'à en sortir.
      const hit = (k: number) => (st.avoid ?? []).some((r) => cx + dx * k > r.x0 - 34 && cx + dx * k < r.x1 + 34 && cy + dy * k > r.y0 - 34 && cy + dy * k < r.y1 + 34);
      for (let n = 0; n < 60 && hit(k); n++) k *= 0.96;
      const ex = cx + dx * k,
        ey = cy + dy * k;
      const a = Math.atan2(dy, dx);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9);
      ctx.lineTo(Math.cos(a + 2.4) * 9, Math.sin(a + 2.4) * 9);
      ctx.lineTo(Math.cos(a - 2.4) * 9, Math.sin(a - 2.4) * 9);
      ctx.closePath();
      ctx.fill();
      const bx = -Math.cos(a) * 17,
        by = -Math.sin(a) * 17;
      ctx.fillStyle = 'rgba(8, 12, 22, 0.88)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2 + pulse;
      ctx.beginPath();
      ctx.arc(bx, by, 12 + pulse * 2, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.font = '700 13px "Space Grotesk Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(label, bx, by + 1);
      ctx.restore();
    };
    for (const a of st.actors) {
      if (a.local) continue;
      if (this.world.isOutside(a.x, a.y) && (this.getawayAt >= 0 || this.arrivalAt >= 0)) continue;
      mark(a.x, a.y, PLAYER_COLORS[a.color].color, a.role?.emoji ?? '●', 0);
    }
    for (const p of st.pings) {
      const age = (st.now - p.t0) / 1000;
      if (age < 6) mark(p.x, p.y, p.color, p.k && p.k !== 'here' ? PINGS[p.k].icon : '!', Math.max(0, Math.sin(age * 8)) * (1 - age / 6));
    }
  }

  private updateDiscovered(st: SceneState, guardPos: { x: number; y: number }[]) {
    const w = this.world;
    const check = (id: string, x: number, y: number) => {
      if (this.discovered.has(id)) return;
      for (const v of st.viewers) {
        const d = Math.hypot(v.x - x, v.y - y);
        if (d > VISION_NEAR * 0.85) continue;
        if (v.torch !== undefined && d > TORCH_NEAR && Math.abs(Math.atan2(Math.sin(Math.atan2(y - v.y, x - v.x) - v.torch), Math.cos(Math.atan2(y - v.y, x - v.x) - v.torch))) > TORCH_FOV / 2) continue;
        if (losClear(w.block, v.x, v.y, x, y)) {
          this.discovered.add(id);
          return;
        }
      }
    };
    if (this.layers & LAYER.CAMERAS) for (const c of w.cams) check(c.o.id, c.ox, c.oy);
    if (this.layers & LAYER.LASERS)
      for (const la of w.lasers) {
        check(la.o.id, la.x1 + (la.x2 - la.x1) * 0.5, la.y1 + (la.y2 - la.y1) * 0.5);
        check(la.o.id, la.o.x + 0.5, la.o.y + 0.5);
      }
    for (const g of w.gates) check(g.id, g.x + 0.5, g.y + 0.5);
    for (const p of w.plates) check(p.id, p.x + 0.5, p.y + 0.5);
    for (const tm of w.terminals) check(tm.id, tm.x + 0.5, tm.y + 0.5);
    for (const c of w.consoles) check(c.id, c.x + 0.5, c.y + 0.5);
    for (const lv of w.levers) check(lv.o.id, lv.ix, lv.iy);
    check(w.vault.id, w.vault.x + 1, w.vault.y + 1);
    void guardPos;
  }

  private drawDynamic(l: CanvasRenderingContext2D, st: SceneState, guards: { g: World['guards'][number]; p: { x: number; y: number; a: number; moving: boolean } }[]) {
    const w = this.world;
    const t = st.t;
    // Plaques
    for (const p of w.plates) {
      const cx = p.x + 0.5,
        cy = p.y + 0.5;
      let pressed = st.actors.some((a) => Math.abs(a.x - cx) < 0.5 && Math.abs(a.y - cy) < 0.5);
      if (!pressed) pressed = guards.some(({ p: g }) => Math.abs(g.x - cx) < 0.5 && Math.abs(g.y - cy) < 0.5);
      drawPlate(l, p.x, p.y, chColor(p.channel), p.channel, pressed);
    }
    for (const tm of w.terminals) {
      const until = st.terms[tm.id] ?? -1;
      const active = until > t;
      drawTerminal(l, tm.x, tm.y, chColor(tm.channel), tm.channel, active, active ? (until - t) / 12 : 0, t);
    }
    for (const lv of w.levers) drawLever(l, lv.ix, lv.iy, lv.nx, lv.ny, !!st.levers[lv.o.id], chColor(lv.o.channel), lv.o.channel);
    for (const c of w.consoles) drawConsole(l, c.x, c.y, t, !!st.plugged?.has(c.id));
    const near = st.detect;
    for (const la of this.layers & LAYER.LASERS ? w.lasers : near ? w.lasers.filter((l) => distToSegment(near.x, near.y, l.x1, l.y1, l.x2, l.y2) < near.r) : []) {
      const s = w.laserState(la, t, st.dyn);
      const dx = la.x2 - la.x1,
        dy = la.y2 - la.y1;
      const len = Math.hypot(dx, dy) || 1;
      drawLaserEmitter(l, la.x1, la.y1, dx / len, dy / len, s.on);
      drawLaserEmitter(l, la.x2, la.y2, -dx / len, -dy / len, s.on);
    }
    w.doors.forEach((d, k) => {
      drawDoor(l, d.x, d.y, d.horiz, this.doorK[k], d.lock ? { metal: true, color: keyColor(d.lock.color) } : {});
    });
    // Trous percés et vitres découpées (gadgets) : la brèche par-dessus le mur ou la vitre
    for (const [hx, hy] of st.dyn.holes) drawHole(l, hx, hy, w.level.tiles[hx + hy * GRID_W] === 3, t);
    for (const g of w.gates) {
      const horiz = w.doors.length >= 0 && gateHoriz(w, g.x, g.y);
      drawGate(l, g.x, g.y, horiz, this.gateK.get(g.id) ?? 0, chColor(g.channel), t);
    }
    const diamond = st.items.find((i) => i.k === 'diamond');
    const vx = w.vault.x + 1,
      vy = w.vault.y + 1;
    const diamondInVault = !!diamond && !diamond.c && !diamond.sec && Math.abs(diamond.x - vx) < 0.01 && Math.abs(diamond.y - vy) < 0.01;
    drawVault(l, w.vault.x, w.vault.y, { progress: st.vault, open: st.vaultOpen, hasDiamond: diamondInVault, t, drilling: st.drilling });
    // Verrières, vues de dedans (l'échelle de secours, dehors, est dessinée avec le toit : voir exterior.ts)
    for (const sk of w.skylights) drawSkylight(l, sk.x, sk.y, t);
    for (const it of st.items) {
      if (it.k === 'vaultkey') {
        drawVaultKey(l, it.x, it.y, t);
        continue;
      }
      if (it.k === 'card') {
        if (!it.c) drawKeycard(l, it.x, it.y, keyColor(it.type), t);
        continue;
      }
      if (it.k === 'drill' || it.k === 'charge') {
        if (!it.c) {
          l.fillStyle = 'rgba(0,0,0,0.35)';
          ellipse(l, it.x + 0.03, it.y + 0.06, 0.24, 0.16);
          l.fill();
          drawTool(l, it.type, it.x, it.y, 0.42, t);
        }
        continue;
      }
      if (it.k === 'body') {
        // Corps au sol, ou porté sur l'épaule d'un cambrioleur.
        const a = it.c ? st.actors.find((x) => x.id === it.c) : null;
        const dead = !!st.stun && !st.stun[it.id.slice('body:'.length)];
        if (a) drawBody(l, a.x - Math.cos(a.a) * 0.35, a.y - Math.sin(a.a) * 0.35, a.a, t, dead);
        else if (!it.c) drawBody(l, it.x, it.y, 0, t, dead);
        continue;
      }
      if (it.c || it.sec) continue;
      if (it.k === 'diamond') {
        if (!diamondInVault) {
          l.fillStyle = 'rgba(0,0,0,0.35)';
          ellipse(l, it.x + 0.03, it.y + 0.06, 0.2, 0.14);
          l.fill();
          drawDiamond(l, it.x, it.y, 0.2, t, false);
        }
        continue;
      }
      const home = w.valuables.find((v) => v.id === it.id);
      const atHome = home && Math.abs(home.x + 0.5 - it.x) < 0.01 && Math.abs(home.y + 0.5 - it.y) < 0.01;
      if (!atHome) {
        l.fillStyle = 'rgba(0,0,0,0.35)';
        ellipse(l, it.x + 0.03, it.y + 0.06, 0.28, 0.2);
        l.fill();
      }
      drawValuableItem(l, it.type, it.x, it.y, atHome ? 0.56 : 0.48, Number(it.id.slice(1)) || 1);
    }
    for (const k of w.keycards) if (!st.cardsTaken.has(k.id)) drawKeycard(l, k.x + 0.5, k.y + 0.5, keyColor(k.color), t + k.x);
    // Charge explosive posée : elle clignote de plus en plus vite, le compte à rebours au-dessus.
    if (st.bomb) {
      const left = Math.max(0, st.bomb.at - t);
      drawTool(l, 1, st.bomb.x, st.bomb.y, 0.4, t * (1 + (5 - left)));
      l.font = '800 0.3px "Space Grotesk Variable", sans-serif';
      l.textAlign = 'center';
      l.fillStyle = '#ff5a5a';
      l.fillText(left.toFixed(1), st.bomb.x, st.bomb.y - 0.32);
    }
    for (const c of this.layers & LAYER.CAMERAS ? w.cams : []) {
      const s = w.camState(c, t, st.dyn);
      drawCamera(l, c.ox, c.oy, s.a, c.wall, s.on, t);
    }
    const alarm = st.alarm > 0;
    // Binômes : un trait entre les deux gardes, et la radio qui grésille avant chaque appel.
    if (this.layers & LAYER.GUARDS) {
      const pairs = new Map<number, { x: number; y: number }[]>();
      for (const { g, p } of guards) if (g.o.pair !== undefined) pairs.set(g.o.pair, [...(pairs.get(g.o.pair) ?? []), p]);
      const radio = nextRadio(t) - t;
      for (const ps of pairs.values()) {
        if (ps.length < 2) continue;
        l.strokeStyle = 'rgba(255, 214, 102, 0.28)';
        l.lineWidth = 0.04;
        l.setLineDash([0.12, 0.14]);
        l.beginPath();
        l.moveTo(ps[0].x, ps[0].y);
        for (const q of ps.slice(1)) l.lineTo(q.x, q.y);
        l.stroke();
        l.setLineDash([]);
        if (radio <= 5)
          for (const q of ps) {
            const blink = radio <= 1.5 && Math.floor(t * 6) % 2 === 0;
            l.fillStyle = 'rgba(8, 12, 22, 0.85)';
            rrect(l, q.x - 0.42, q.y - 1.02, 0.84, 0.36, 0.12);
            l.fill();
            emoji(l, '📻', q.x - 0.16, q.y - 0.84, 0.24);
            l.font = '800 0.26px "Space Grotesk Variable", sans-serif';
            l.textAlign = 'center';
            l.textBaseline = 'middle';
            l.fillStyle = blink ? '#ffffff' : '#ffd166';
            l.fillText(String(Math.ceil(radio)), q.x + 0.18, q.y - 0.83);
            l.textBaseline = 'alphabetic';
          }
      }
    }
    for (const { g, p } of this.layers & LAYER.GUARDS ? guards : []) {
      const speed = [1.5, 2.1, 2.8][g.o.speed] ?? 2;
      if (g.o.role === 'dog') drawDog(l, p.x, p.y, p.a, { walk: t * speed * 4.4, moving: p.moving, t, alarm });
      else drawGuard(l, p.x, p.y, p.a, { walk: t * speed * 4.4, moving: p.moving, t, alarm, role: g.o.role });
      // Rôle particulier : son icône dans une pastille au-dessus de lui (le chien se reconnaît tout seul)
      if (g.o.role && g.o.role !== 'dog') {
        l.fillStyle = 'rgba(8, 12, 22, 0.8)';
        circle(l, p.x + 0.36, p.y - 0.36, 0.2);
        l.fill();
        emoji(l, GUARD_ROLES[g.o.role].icon, p.x + 0.36, p.y - 0.36, 0.24);
      }
      // Garde zélé : deux chevrons rouges au-dessus de lui
      if (g.o.zeal) {
        l.strokeStyle = '#ff5a5f';
        l.lineWidth = 0.06;
        l.beginPath();
        for (const dy of [0, 0.14]) {
          l.moveTo(p.x - 0.14, p.y - 0.5 - dy);
          l.lineTo(p.x, p.y - 0.62 - dy);
          l.lineTo(p.x + 0.14, p.y - 0.5 - dy);
        }
        l.stroke();
      }
      // Pot-de-vin : il regarde ailleurs
      if ((st.dyn.bribed[g.o.id] ?? 0) > t) {
        emoji(l, '💵', p.x, p.y - 0.6, 0.32);
      }
      // Somnifère : il dort debout
      if ((st.dyn.sleep[g.o.id] ?? 0) > t) {
        l.font = '800 0.32px "Space Grotesk Variable", sans-serif';
        l.textAlign = 'center';
        for (let i = 0; i < 3; i++) {
          const k = (t * 0.6 + i / 3) % 1;
          l.fillStyle = `rgba(190, 210, 255, ${1 - k})`;
          l.fillText('z', p.x + 0.25 + k * 0.35, p.y - 0.45 - k * 0.6);
        }
      }
    }
  }

  private drawLights(ctx: CanvasRenderingContext2D, st: SceneState, guards: { g: World['guards'][number]; p: { x: number; y: number; a: number } }[]) {
    const w = this.world;
    const t = st.t;
    ctx.globalCompositeOperation = 'screen';
    // Lampes torches des gardes
    for (const { g, p } of this.layers & LAYER.GUARDS ? guards : []) {
      if ((st.dyn.sleep[g.o.id] ?? 0) > t) continue;
      const seen = st.watchers.get(g.o.id) ?? 0;
      // Le chien : pas de faisceau, un halo de flair tout autour de lui.
      if (g.o.role === 'dog') {
        const poly = visibilityPolygon(p.x, p.y, this.segs, DOG_SMELL + 0.3);
        ctx.save();
        clipPoly(ctx, poly);
        const grad = ctx.createRadialGradient(p.x, p.y, 0.2, p.x, p.y, DOG_SMELL);
        grad.addColorStop(0, `rgba(255, 170, 90, ${0.2 + seen * 0.3})`);
        grad.addColorStop(0.8, `rgba(255, 150, 70, ${0.1 + seen * 0.2})`);
        grad.addColorStop(1, 'rgba(255, 140, 60, 0)');
        ctx.fillStyle = grad;
        circle(ctx, p.x, p.y, DOG_SMELL);
        ctx.fill();
        ctx.restore();
        continue;
      }
      const poly = visibilityPolygon(p.x, p.y, this.segs, GUARD_RANGE + 0.5);
      ctx.save();
      clipPoly(ctx, poly);
      const grad = ctx.createRadialGradient(p.x, p.y, 0.2, p.x, p.y, GUARD_RANGE);
      // De jour, pas de lampe torche : le champ de vision du garde se devine, sans faisceau.
      const a0 = (this.day ? 0.14 : 0.26) + seen * 0.3;
      grad.addColorStop(0, `rgba(255, 232, 160, ${a0})`);
      grad.addColorStop(0.55, `rgba(255, 214, 130, ${a0 * 0.5})`);
      grad.addColorStop(1, 'rgba(255, 200, 110, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y, GUARD_RANGE, p.a - GUARD_FOV / 2, p.a + GUARD_FOV / 2);
      ctx.closePath();
      ctx.fill();
      if (seen > 0) {
        ctx.strokeStyle = `rgba(255, 90, 60, ${0.35 + seen * 0.5})`;
        ctx.lineWidth = 0.05;
        ctx.stroke();
      }
      ctx.restore();
    }
    // Caméras
    for (const c of this.layers & LAYER.CAMERAS ? w.cams : []) {
      const s = w.camState(c, t, st.dyn);
      if (!s.on) continue;
      let cp = this.camPolys.get(c.o.id);
      if (!cp) {
        cp = { key: '', poly: visibilityPolygon(c.ox, c.oy, this.segs, CAMERA_RANGE + 0.5) };
        this.camPolys.set(c.o.id, cp);
      }
      const seen = st.watchers.get(c.o.id) ?? 0;
      ctx.save();
      clipPoly(ctx, cp.poly);
      ctx.globalCompositeOperation = 'source-over';
      const grad = ctx.createRadialGradient(c.ox, c.oy, 0.1, c.ox, c.oy, CAMERA_RANGE);
      const a0 = 0.3 + seen * 0.3;
      grad.addColorStop(0, sec('camera', a0));
      grad.addColorStop(0.65, sec('camera', a0 * 0.5));
      grad.addColorStop(1, sec('camera', 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(c.ox, c.oy);
      ctx.arc(c.ox, c.oy, CAMERA_RANGE, s.a - CAMERA_FOV / 2, s.a + CAMERA_FOV / 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = sec('cameraEdge', 0.25 + seen * 0.5);
      ctx.lineWidth = 0.03;
      ctx.stroke();
      ctx.restore();
      // LED
      const gl = ctx.createRadialGradient(c.ox, c.oy, 0, c.ox, c.oy, 0.4);
      gl.addColorStop(0, sec('camera', 0.5));
      gl.addColorStop(1, sec('camera', 0));
      ctx.fillStyle = gl;
      circle(ctx, c.ox, c.oy, 0.4);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    // Lasers
    for (const la of this.layers & LAYER.LASERS ? w.lasers : []) {
      const s = w.laserState(la, t, st.dyn);
      if (!s.on && !s.arming) continue;
      const fl = 0.85 + 0.15 * Math.sin(t * 43 + la.x1 * 7);
      if (s.on) {
        ctx.lineCap = 'round';
        ctx.strokeStyle = sec('laser', 0.14 * fl);
        ctx.lineWidth = 0.42;
        line(ctx, la.x1, la.y1, la.x2, la.y2);
        ctx.strokeStyle = sec('laser', 0.45 * fl);
        ctx.lineWidth = 0.12;
        line(ctx, la.x1, la.y1, la.x2, la.y2);
        ctx.strokeStyle = sec('laserCore', 0.95 * fl);
        ctx.lineWidth = 0.035;
        line(ctx, la.x1, la.y1, la.x2, la.y2);
        for (const [ex, ey] of [
          [la.x1, la.y1],
          [la.x2, la.y2],
        ]) {
          const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, 0.5);
          g.addColorStop(0, sec('laserGlow', 0.6));
          g.addColorStop(1, sec('laserGlow', 0));
          ctx.fillStyle = g;
          circle(ctx, ex, ey, 0.5);
          ctx.fill();
        }
      } else if (Math.random() < 0.6) {
        ctx.setLineDash([0.12, 0.18]);
        ctx.strokeStyle = sec('laserGlow', 0.35);
        ctx.lineWidth = 0.04;
        line(ctx, la.x1, la.y1, la.x2, la.y2);
        ctx.setLineDash([]);
      }
    }
    // Terminaux actifs
    for (const tm of w.terminals) {
      if ((st.terms[tm.id] ?? -1) <= t) continue;
      const col = chColor(tm.channel);
      const g = ctx.createRadialGradient(tm.x + 0.5, tm.y + 0.4, 0, tm.x + 0.5, tm.y + 0.4, 1.3);
      g.addColorStop(0, hexA(col, 0.4));
      g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g;
      circle(ctx, tm.x + 0.5, tm.y + 0.4, 1.3);
      ctx.fill();
    }
    // Diamant
    const d = st.items.find((i) => i.k === 'diamond');
    if (d && !d.sec && (st.vaultOpen || d.c)) {
      let dx = d.x,
        dy = d.y;
      if (d.c) {
        const a = st.actors.find((x) => x.id === d.c);
        if (a) {
          dx = a.x;
          dy = a.y;
        }
      }
      const pulse = 0.75 + 0.25 * Math.sin(t * 3);
      const g = ctx.createRadialGradient(dx, dy, 0, dx, dy, 1.6);
      g.addColorStop(0, `rgba(140, 240, 255, ${0.45 * pulse})`);
      g.addColorStop(1, 'rgba(140, 240, 255, 0)');
      ctx.fillStyle = g;
      circle(ctx, dx, dy, 1.6);
      ctx.fill();
    }
  }

  private drawOverlay(ctx: CanvasRenderingContext2D, st: SceneState, guards: { g: World['guards'][number]; p: { x: number; y: number; a: number } }[]) {
    const { stage } = this;
    const t = st.t;
    stage.world(ctx);
    // IEM
    for (const e of st.dyn.emps) {
      if (t < e.t0 || t > e.t1 + 0.5) continue;
      const age = t - e.t0;
      if (age < 0.7) {
        const k = age / 0.7;
        ctx.strokeStyle = `rgba(120, 230, 255, ${1 - k})`;
        ctx.lineWidth = 0.14 * (1 - k) + 0.02;
        circle(ctx, e.x, e.y, EMP_RADIUS * easeOut(k));
        ctx.stroke();
      }
      const remain = Math.max(0, (e.t1 - t) / (e.t1 - e.t0));
      ctx.fillStyle = `rgba(90, 200, 255, ${0.05 + 0.03 * Math.sin(t * 9)})`;
      circle(ctx, e.x, e.y, EMP_RADIUS);
      ctx.fill();
      ctx.setLineDash([0.2, 0.2]);
      ctx.strokeStyle = `rgba(120, 230, 255, ${0.25 + 0.2 * remain})`;
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.arc(e.x, e.y, EMP_RADIUS, -Math.PI / 2, -Math.PI / 2 + remain * TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (Math.random() < 0.3) this.fx.spark(e.x + (Math.random() - 0.5) * EMP_RADIUS, e.y + (Math.random() - 0.5) * EMP_RADIUS, 2, '#9fe8ff');
    }
    // Repères (pings)
    for (const p of st.pings) {
      const age = (st.now - p.t0) / 1000;
      if (age > 3) continue;
      const k = (age % 1) / 1;
      ctx.strokeStyle = hexA(p.color, 1 - k);
      ctx.lineWidth = 0.06;
      circle(ctx, p.x, p.y, 0.2 + k * 0.9);
      ctx.stroke();
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - 0.18, p.y - 0.45);
      ctx.lineTo(p.x + 0.18, p.y - 0.45);
      ctx.closePath();
      ctx.fill();
      // Un ordre : son icône dans une pastille, au-dessus du point
      if (p.k && p.k !== 'here') {
        ctx.fillStyle = 'rgba(8, 12, 22, 0.88)';
        circle(ctx, p.x, p.y - 0.85, 0.32);
        ctx.fill();
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 0.05;
        ctx.stroke();
        // Certaines icônes (➜, ⚠) sont des caractères, pas des emoji : à la couleur de l'ordre.
        ctx.fillStyle = p.color;
        emoji(ctx, PINGS[p.k].icon, p.x, p.y - 0.85, 0.34);
      }
    }
    // Cibles du pouvoir armé : anneaux pulsants
    if (st.armed) {
      ctx.strokeStyle = hexA(st.armed.color, 0.55 + 0.35 * Math.sin(t * 5));
      ctx.lineWidth = 0.06;
      for (const p of st.armed.pts) {
        circle(ctx, p.x, p.y, 0.5 + 0.06 * Math.sin(t * 5));
        ctx.stroke();
      }
    }
    // Cible d'interaction
    if (st.highlight) {
      const h = st.highlight;
      ctx.strokeStyle = `rgba(255, 214, 90, ${0.6 + 0.3 * Math.sin(t * 6)})`;
      ctx.lineWidth = 0.05;
      ctx.setLineDash([0.16, 0.12]);
      ctx.lineDashOffset = -t * 0.6;
      circle(ctx, h.x, h.y, h.r);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Cambrioleurs (ceux du trottoir sont montés dans le van qui s'enfuit)
    // Sous le toit : on ne voit pas ceux qui sont à l'intérieur.
    const aboard = (a: Actor) => {
      const out = this.world.isOutside(a.x, a.y);
      return out ? this.getawayAt >= 0 || this.arrivalAt >= 0 : !a.local && this.underRoof(a.x, a.y);
    };
    for (const a of st.actors) {
      // Écran du van : les coéquipiers ne sont que des échos (drawTactical).
      if (aboard(a) || st.tactical) continue;
      const col = PLAYER_COLORS[a.color].color;
      if (a.local) {
        ctx.strokeStyle = hexA(col, 0.55);
        ctx.lineWidth = 0.04;
        circle(ctx, a.x, a.y, 0.46);
        ctx.stroke();
      }
      if (a.arrested) {
        const ph = Math.floor(t * 4) % 2;
        ctx.fillStyle = ph ? 'rgba(255, 40, 60, 0.28)' : 'rgba(60, 120, 255, 0.28)';
        circle(ctx, a.x, a.y, 0.62);
        ctx.fill();
      }
      const co = { walk: a.walk, moving: a.moving, carry: a.carry, arrested: a.arrested, t, alpha: a.ghost ? 0.3 : a.offline ? 0.45 : 1 };
      const dg = a.disguise !== undefined && a.disguise >= 0 ? DISGUISES[a.disguise] : null;
      // En uniforme : la blouse devient la vareuse bleu nuit du garde
      if (a.uniform) drawDisguised(ctx, a.x, a.y, a.a, 1, '#2d4a7c', '#1c1c1c', co);
      else if (dg) drawDisguised(ctx, a.x, a.y, a.a, a.disguise!, dg.dress, dg.hair, co);
      else drawRobber(ctx, a.x, a.y, a.a, col, a.look, co);
      if (a.act > 0 && !a.arrested) {
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 0.09;
        circle(ctx, a.x, a.y, 0.5);
        ctx.stroke();
        ctx.strokeStyle = '#ffcc4d';
        ctx.lineWidth = 0.07;
        ctx.beginPath();
        ctx.arc(a.x, a.y, 0.5, -Math.PI / 2, -Math.PI / 2 + Math.min(1, a.act) * TAU);
        ctx.stroke();
      }
    }
    this.drawArrival(ctx, st);
    this.drawGetaway(ctx, st);
    this.drawPatrol(ctx, st);
    this.fx.draw(ctx);
    // Indicateurs de détection au-dessus des gardes/caméras qui voient le joueur local
    stage.screen(ctx);
    this.drawBoard(ctx, st);
    for (const [id, lvl] of st.watchers) {
      if (lvl <= 0) continue;
      let px = 0,
        py = 0;
      const g = guards.find((x) => x.g.o.id === id);
      const c = this.world.cams.find((x) => x.o.id === id);
      if (g && this.layers & LAYER.GUARDS) {
        px = g.p.x;
        py = g.p.y;
      } else if (c && this.layers & LAYER.CAMERAS) {
        px = c.ox;
        py = c.oy;
      } else continue;
      const sp = stage.toScreen(px, py - 0.9);
      drawAlert(ctx, sp.x, sp.y, lvl, t);
    }
    // Étiquettes de noms
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Deux personnages côte à côte : l'étiquette qui en chevauche une autre monte d'un cran.
    const placed: { x: number; y: number; w: number }[] = [];
    for (const a of st.labels === false ? [] : st.actors) {
      if (aboard(a)) continue;
      const at = stage.toScreen(a.x, a.y - 0.86);
      const name = a.role ? `${a.role.emoji} ${a.name}` : a.name;
      const label = a.arrested && a.respawnIn > 0 ? `${name} · ${Math.ceil(a.respawnIn)}s` : name;
      ctx.font = '700 12px "Space Grotesk Variable", sans-serif';
      const w = ctx.measureText(label).width + 14;
      const sp = { x: at.x, y: at.y };
      while (placed.some((q) => Math.abs(q.x - sp.x) < (q.w + w) / 2 && Math.abs(q.y - sp.y) < 22)) sp.y -= 22;
      placed.push({ x: sp.x, y: sp.y, w });
      ctx.fillStyle = a.arrested ? 'rgba(120, 10, 25, 0.85)' : 'rgba(5, 8, 16, 0.72)';
      ctx.beginPath();
      ctx.roundRect(sp.x - w / 2, sp.y - 10, w, 20, 10);
      ctx.fill();
      if (a.role) {
        ctx.strokeStyle = a.role.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.fillStyle = a.arrested ? '#ffd0d6' : PLAYER_COLORS[a.color].color;
      ctx.fillText(label, sp.x, sp.y + 0.5);
      if (a.local && a.susp > 0.02 && !a.arrested) {
        const bw = 44;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(sp.x - bw / 2, sp.y + 13, bw, 5);
        ctx.fillStyle = a.susp > 0.66 ? '#ff4d5e' : a.susp > 0.33 ? '#ffb347' : '#ffe07a';
        ctx.fillRect(sp.x - bw / 2, sp.y + 13, bw * Math.min(1, a.susp), 5);
      }
      // Leurre : jauge de crédibilité au-dessus du nom, « louche » au-dessus quand on risque d'être vu.
      if (a.local && a.cred && !a.arrested) {
        const c = a.cred;
        const color = c.v > 0.6 ? '#5ee08a' : c.v > 0.3 ? '#ffb347' : '#ff4d5e';
        const bw = 96;
        const by = sp.y - 34;
        ctx.fillStyle = 'rgba(5, 8, 16, 0.88)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(sp.x - bw / 2, by, bw, 20, 10);
        ctx.fill();
        ctx.stroke();
        // Clignote quand elle baisse, ou quand elle est au plus bas.
        ctx.globalAlpha = c.dropping || c.v <= 0.3 ? 0.5 + 0.5 * Math.abs(Math.sin(st.t * 7)) : 0.85;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(sp.x - bw / 2 + 3, by + 3, (bw - 6) * Math.max(0, Math.min(1, c.v)), 14, 7);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.font = '800 11px "Space Grotesk Variable", sans-serif';
        ctx.fillStyle = '#fff';
        ctx.shadowColor = 'rgba(0,0,0,0.9)';
        ctx.shadowBlur = 3;
        ctx.fillText(`🎭 Crédibilité ${Math.round(c.v * 100)} %`, sp.x, by + 10.5);
        ctx.shadowBlur = 0;
        if (c.shady) {
          const msg = c.dropping ? '⚠ On vous voit : louche !' : '⚠ Ici, vous avez l’air louche';
          ctx.font = '800 12px "Space Grotesk Variable", sans-serif';
          const mw = ctx.measureText(msg).width + 18;
          ctx.fillStyle = 'rgba(5, 8, 16, 0.9)';
          ctx.strokeStyle = c.dropping ? '#ff4d5e' : '#ffb347';
          ctx.beginPath();
          ctx.roundRect(sp.x - mw / 2, by - 26, mw, 22, 11);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = c.dropping ? '#ff8a95' : '#ffcf8a';
          ctx.fillText(msg, sp.x, by - 14.5);
        }
        ctx.font = '700 12px "Space Grotesk Variable", sans-serif';
      }
    }
    // Bulles de dialogue
    ctx.font = '700 12px "Space Grotesk Variable", sans-serif';
    // Une bulle qui en chevaucherait une autre (Leurre et garde côte à côte), l'invite d'action ou un panneau
    // de l'interface se décale du plus court chemin (au-dessus, sur le côté ou en dessous), sans sortir de l'écran.
    // Une réplique longue (complice de l'entraînement) passe sur plusieurs lignes.
    type Box = { x0: number; y0: number; x1: number; y1: number };
    const boxes: Box[] = [];
    const avoid = st.avoid ?? [];
    const sorted = (st.bubbles ?? [])
      .map((b) => {
        const lines = wrapText(ctx, b.text, 240);
        return { b, lines, sp: stage.toScreen(b.x, b.y - 1.55), w: Math.min(258, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 18), hh: 9 + 15 * lines.length };
      })
      .sort((p, q) => q.sp.y - p.sp.y);
    for (const { b, lines, sp, w, hh } of sorted) {
      // (bx, y) : milieu du bas de la bulle ; la bulle occupe [bx ± w/2] × [y - 2 - hh, y + 5].
      let bx = sp.x,
        y = sp.y;
      const hit = () => [...boxes, ...avoid].find((q) => bx + w / 2 > q.x0 - 4 && bx - w / 2 < q.x1 + 4 && y - 2 - hh < q.y1 + 4 && y + 5 > q.y0 - 4);
      const fits = (x: number, yy: number) => x - w / 2 >= 4 && x + w / 2 <= stage.w - 4 && yy - 2 - hh >= 4 && yy + 5 <= stage.h - 4;
      for (let k = 0, q = hit(); q && k < 12; k++, q = hit()) {
        const moves: [number, number][] = [
          [bx, q.y0 - 9],
          [q.x0 - w / 2 - 8, y],
          [q.x1 + w / 2 + 8, y],
          [bx, q.y1 + hh + 10],
        ];
        const ok = moves.filter(([x, yy]) => fits(x, yy));
        if (!ok.length) break;
        [bx, y] = ok.reduce((m, c) => (Math.hypot(c[0] - bx, c[1] - y) < Math.hypot(m[0] - bx, m[1] - y) ? c : m));
      }
      const top = y - 2 - hh;
      boxes.push({ x0: bx - w / 2, y0: top, x1: bx + w / 2, y1: y + 5 });
      // La pointe vise celui qui parle, dans les limites de la bulle.
      const tx = Math.max(bx - w / 2 + 12, Math.min(bx + w / 2 - 12, sp.x));
      ctx.fillStyle = 'rgba(250, 248, 240, 0.95)';
      ctx.beginPath();
      ctx.roundRect(bx - w / 2, top, w, hh, 10);
      ctx.moveTo(tx - 6, y - 3);
      ctx.lineTo(tx, y + 5);
      ctx.lineTo(tx + 6, y - 3);
      ctx.fill();
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(bx - w / 2, top, w, hh, 10);
      ctx.stroke();
      ctx.fillStyle = '#15171c';
      lines.forEach((l, i) => ctx.fillText(l, bx, top + 12.5 + 15 * i, w - 12));
    }
    this.fx.drawTexts(ctx, (x, y) => stage.toScreen(x, y));
  }

  /**
   * Écran du van : le faisceau du scanner tourne autour du van ; il capte les gardes à son passage (ils
   * restent affichés là où il les a vus), fait réagir caméras et lasers de sa couche, tracés sur tout le
   * plan, et les coéquipiers portent une balise.
   */
  private drawTactical(ctx: CanvasRenderingContext2D, st: SceneState, guards: { g: World['guards'][number]; p: { x: number; y: number; a: number } }[]) {
    const { stage, world: w } = this;
    const t = st.t;
    const now = st.now / 1000;
    const v = w.entry.van;
    const sweep = ((now / SWEEP_PERIOD) * TAU) % TAU;
    const prev = this.sweepPrev < 0 ? sweep : this.sweepPrev;
    this.sweepPrev = sweep;
    const span = (sweep - prev + TAU) % TAU;
    const crossed = (x: number, y: number) => (Math.atan2(y - v.y, x - v.x) - prev + 2 * TAU) % TAU <= span;
    stage.world(ctx);

    // Cercles de portée et faisceau
    const R = Math.hypot(GRID_W, GRID_H);
    ctx.strokeStyle = 'rgba(90, 255, 200, 0.07)';
    ctx.lineWidth = 0.05;
    ctx.setLineDash([0.3, 0.3]);
    for (let r = 8; r < R; r += 8) {
      circle(ctx, v.x, v.y, r);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalCompositeOperation = 'lighter';
    const cg = ctx.createConicGradient(sweep - SWEEP_TRAIL, v.x, v.y);
    cg.addColorStop(0, 'rgba(80, 255, 190, 0)');
    cg.addColorStop(SWEEP_TRAIL / TAU, 'rgba(80, 255, 190, 0.24)');
    cg.addColorStop(SWEEP_TRAIL / TAU + 0.0001, 'rgba(80, 255, 190, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(v.x, v.y);
    ctx.arc(v.x, v.y, R, sweep - SWEEP_TRAIL, sweep);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 255, 210, 0.45)';
    ctx.lineWidth = 0.06;
    line(ctx, v.x, v.y, v.x + Math.cos(sweep) * R, v.y + Math.sin(sweep) * R);
    ctx.globalCompositeOperation = 'source-over';
    // Le van, centre du scanner
    ctx.fillStyle = '#6ff5c8';
    circle(ctx, v.x, v.y, 0.18);
    ctx.fill();
    ctx.strokeStyle = `rgba(111, 245, 200, ${0.8 - (now % 1) * 0.8})`;
    ctx.lineWidth = 0.05;
    circle(ctx, v.x, v.y, 0.3 + (now % 1) * 0.8);
    ctx.stroke();
    // Onde au passage du faisceau sur un dispositif
    const ping = (id: string, x: number, y: number, col: string) => {
      if (crossed(x, y)) this.swept.set(id, now);
      const age = now - (this.swept.get(id) ?? -9);
      if (age > 0.8) return;
      ctx.strokeStyle = hexA(col, 1 - age / 0.8);
      ctx.lineWidth = 0.05;
      circle(ctx, x, y, 0.25 + age * 1.3);
      ctx.stroke();
    };

    // Caméras : cône en fil de fer (coupé par les murs), gris quand elle est coupée
    if (this.layers & LAYER.CAMERAS)
      for (const c of w.cams) {
        const s = w.camState(c, t, st.dyn);
        let cp = this.camPolys.get(c.o.id);
        if (!cp) {
          cp = { key: '', poly: visibilityPolygon(c.ox, c.oy, this.segs, CAMERA_RANGE + 0.5) };
          this.camPolys.set(c.o.id, cp);
        }
        ctx.save();
        clipPoly(ctx, cp.poly);
        ctx.beginPath();
        ctx.moveTo(c.ox, c.oy);
        ctx.arc(c.ox, c.oy, CAMERA_RANGE, s.a - CAMERA_FOV / 2, s.a + CAMERA_FOV / 2);
        ctx.closePath();
        ctx.fillStyle = s.on ? sec('camera', 0.08) : 'rgba(150, 170, 190, 0.04)';
        ctx.fill();
        ctx.setLineDash(s.on ? [] : [0.15, 0.15]);
        ctx.strokeStyle = s.on ? sec('cameraEdge', 0.6) : 'rgba(150, 170, 190, 0.35)';
        ctx.lineWidth = 0.04;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        ctx.fillStyle = s.on ? sec('cameraEdge', 1) : '#8a96a8';
        circle(ctx, c.ox, c.oy, 0.16);
        ctx.fill();
        ping(c.o.id, c.ox, c.oy, '#ff7a90');
      }

    // Lasers et grilles
    if (this.layers & LAYER.LASERS) {
      for (const la of w.lasers) {
        const s = w.laserState(la, t, st.dyn);
        const blink = s.arming && Math.floor(t * 8) % 2 === 0;
        ctx.setLineDash(s.on ? [] : [0.15, 0.15]);
        ctx.strokeStyle = s.on ? sec('laserGlow', 0.8) : blink ? sec('laserGlow', 0.6) : 'rgba(150, 170, 190, 0.35)';
        ctx.lineWidth = s.on ? 0.07 : 0.04;
        line(ctx, la.x1, la.y1, la.x2, la.y2);
        ctx.setLineDash([]);
        for (const [ex, ey] of [
          [la.x1, la.y1],
          [la.x2, la.y2],
        ]) {
          ctx.fillStyle = s.on ? sec('laserGlow', 1) : '#8a96a8';
          circle(ctx, ex, ey, 0.1);
          ctx.fill();
        }
        ping(la.o.id, (la.x1 + la.x2) / 2, (la.y1 + la.y2) / 2, '#ff7a90');
      }
      for (const g of w.gates) {
        const open = w.gateOpen(g, st.dyn);
        ctx.strokeStyle = open ? 'rgba(92, 240, 200, 0.8)' : 'rgba(255, 200, 90, 0.8)';
        ctx.lineWidth = 0.05;
        ctx.strokeRect(g.x + 0.2, g.y + 0.2, 0.6, 0.6);
        ping(g.id, g.x + 0.5, g.y + 0.5, '#5cf0c8');
      }
    }

    // Gardes : échos rouges du scanner (pas de confusion avec les coéquipiers), là où le faisceau les a vus, qui pâlissent jusqu'au tour suivant
    if (this.layers & LAYER.GUARDS) {
      for (const { g, p } of guards) if (crossed(p.x, p.y)) this.blips.set(g.o.id, { x: p.x, y: p.y, a: p.a, at: now, t });
      for (const [id, b] of this.blips) {
        if (st.dyn.ko[id]) {
          this.blips.delete(id);
          continue;
        }
        const k = Math.max(0.2, 1 - (now - b.at) / SWEEP_PERIOD);
        const gl = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 0.6);
        gl.addColorStop(0, `rgba(255, 30, 50, ${0.5 * k})`);
        gl.addColorStop(1, 'rgba(255, 30, 50, 0)');
        ctx.fillStyle = gl;
        circle(ctx, b.x, b.y, 0.6);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 45, 65, ${k})`;
        circle(ctx, b.x, b.y, 0.15);
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 45, 65, ${k})`;
        ctx.lineWidth = 0.05;
        line(ctx, b.x, b.y, b.x + Math.cos(b.a) * 0.5, b.y + Math.sin(b.a) * 0.5);
        // Règles avancées : qui est cet écho (chef, chien, employé, opérateur vidéo, binôme)
        const o = this.world.guards.find((g) => g.o.id === id)?.o;
        const tag = o?.role ? GUARD_ROLES[o.role].icon : o?.pair !== undefined ? '📻' : '';
        if (tag) {
          ctx.globalAlpha = Math.max(0.45, k);
          emoji(ctx, tag, b.x + 0.38, b.y - 0.38, 0.3);
          ctx.globalAlpha = 1;
        }
      }
      // Prévision : depuis son écho, là où chaque garde va passer dans les secondes qui suivent (pointillés de plus en
      // plus pâles) ; comme l'écho, elle ne se met à jour qu'au passage du faisceau.
      if (st.foresight)
        for (const { g } of guards) {
          const b = this.blips.get(g.o.id);
          if (!b || (st.dyn.sleep[g.o.id] ?? 0) > b.t) continue;
          let px = b.x,
            py = b.y;
          ctx.lineWidth = 0.06;
          ctx.setLineDash([0.12, 0.12]);
          for (let dt = 0.25; dt <= st.foresight; dt += 0.25) {
            const q = this.world.guardPose(g, b.t + dt, st.dyn);
            ctx.strokeStyle = `rgba(255, 120, 130, ${0.7 * (1 - dt / st.foresight)})`;
            line(ctx, px, py, q.x, q.y);
            px = q.x;
            py = q.y;
          }
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(255, 120, 130, 0.5)';
          circle(ctx, px, py, 0.1);
          ctx.fill();
        }
    }

    // Coéquipiers : échos de leur balise, en direct (rouge et bleu quand ils sont arrêtés)
    st.actors.forEach((a, i) => {
      const k = (now * 0.9 + i * 0.37) % 1;
      const col = a.arrested ? (Math.floor(t * 4) % 2 ? '#ff2840' : '#3c78ff') : PLAYER_COLORS[a.color].color;
      const gl = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, 0.6);
      gl.addColorStop(0, hexA(col, 0.5));
      gl.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = gl;
      circle(ctx, a.x, a.y, 0.6);
      ctx.fill();
      ctx.fillStyle = col;
      circle(ctx, a.x, a.y, 0.15);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.05;
      line(ctx, a.x, a.y, a.x + Math.cos(a.a) * 0.5, a.y + Math.sin(a.a) * 0.5);
      ctx.strokeStyle = hexA(col, 0.7 * (1 - k));
      circle(ctx, a.x, a.y, 0.35 + k * 1.1);
      ctx.stroke();
    });
  }

  private post(ctx: CanvasRenderingContext2D, st: SceneState) {
    const { stage } = this;
    const w = stage.w,
      h = stage.h;
    // Vignette
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Suspicion du joueur local
    const me = st.actors.find((a) => a.local);
    const susp = me && !me.arrested ? me.susp : 0;
    if (susp > 0.02) {
      const gs = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
      gs.addColorStop(0, 'rgba(255, 60, 40, 0)');
      // Battement de cœur : il s'accélère avec la suspicion.
      const ph = ((st.now / 1000) * (1.1 + susp * 1.5)) % 1;
      const beat = Math.exp(-ph * 16) + 0.65 * (ph > 0.2 ? Math.exp(-(ph - 0.2) * 16) : 0);
      gs.addColorStop(1, `rgba(255, 60, 40, ${Math.min(0.6, susp * 0.6) * (0.55 + 0.45 * Math.min(1, beat))})`);
      ctx.fillStyle = gs;
      ctx.fillRect(0, 0, w, h);
    }
    // Leurre vu en train de faire quelque chose de louche : la crédibilité fond
    if (me?.cred?.dropping && !me.arrested) {
      const gc = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
      gc.addColorStop(0, 'rgba(255, 150, 40, 0)');
      gc.addColorStop(1, `rgba(255, 150, 40, ${(0.3 + 0.25 * (1 - me.cred.v)) * (0.8 + 0.2 * Math.sin(st.t * 12))})`);
      ctx.fillStyle = gc;
      ctx.fillRect(0, 0, w, h);
    }
    // Alarme
    if (st.alarm > 0) {
      const k = st.alarm * (0.5 + 0.5 * Math.sin(st.t * 7));
      const ga = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
      ga.addColorStop(0, 'rgba(255, 30, 60, 0)');
      ga.addColorStop(1, `rgba(255, 30, 60, ${0.38 * k})`);
      ctx.fillStyle = ga;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.fx.flash > 0) {
      ctx.fillStyle = `rgba(${this.fx.flashColor}, ${this.fx.flash * 0.35})`;
      ctx.fillRect(0, 0, w, h);
    }
    // Grain de pellicule (pas en effets allégés)
    if (prefs.lowFx) return;
    ctx.globalAlpha = 0.035;
    ctx.globalCompositeOperation = 'overlay';
    const gr = grain();
    const ox = Math.random() * 256,
      oy = Math.random() * 256;
    ctx.fillStyle = ctx.createPattern(gr, 'repeat')!;
    ctx.translate(-ox, -oy);
    ctx.fillRect(ox, oy, w, h);
    ctx.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}

function pointInPoly(poly: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i],
      yi = poly[i + 1],
      xj = poly[j],
      yj = poly[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function gateHoriz(w: World, x: number, y: number): boolean {
  const lvl = w.level;
  const solid = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < GRID_W && ty < GRID_H && (lvl.tiles[ty * GRID_W + tx] === 2 || lvl.tiles[ty * GRID_W + tx] === 3);
  const lr = solid(x - 1, y) || solid(x + 1, y);
  const ud = solid(x, y - 1) || solid(x, y + 1);
  if (lr && !ud) return true;
  if (ud && !lr) return false;
  return true;
}

function clipPoly(ctx: CanvasRenderingContext2D, poly: number[]) {
  if (poly.length < 6) return;
  ctx.beginPath();
  ctx.moveTo(poly[0], poly[1]);
  for (let j = 2; j < poly.length; j += 2) ctx.lineTo(poly[j], poly[j + 1]);
  ctx.closePath();
  ctx.clip();
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function easeOut(k: number) {
  return 1 - Math.pow(1 - k, 3);
}

/** « ? » qui se remplit puis « ! » */
function drawAlert(ctx: CanvasRenderingContext2D, x: number, y: number, lvl: number, t: number) {
  const r = 13;
  const bounce = lvl > 0.95 ? Math.sin(t * 20) * 2 : 0;
  ctx.save();
  ctx.translate(x, y + bounce);
  ctx.fillStyle = 'rgba(10, 10, 14, 0.85)';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  const col = lvl > 0.66 ? '#ff4d5e' : lvl > 0.33 ? '#ffb347' : '#ffe07a';
  ctx.strokeStyle = col;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, r - 1.5, -Math.PI / 2, -Math.PI / 2 + lvl * TAU);
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.font = '800 15px "Space Grotesk Variable", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(lvl > 0.8 ? '!' : '?', 0, 1);
  ctx.restore();
}

/** Coupe un texte en lignes d'au plus `max` pixels (police courante du contexte). */
function wrapText(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(' ')) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && ctx.measureText(next).width > max) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
