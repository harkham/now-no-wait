// Extérieur du bâtiment, vu de la rue : le toit, les façades sur rue en fausse perspective (fenêtres, vitrines,
// porte d'entrée sous son auvent), l'enseigne au néon propre à chaque bâtiment, et le quartier autour du plan
// (rues qui continuent, trottoirs d'en face, immeubles voisins, voitures garées, arbres, lampadaires).
import { BX0, BX1, BY0, BY1, GRID_H, GRID_W, KEY_COLORS, TILE } from '../../shared/constants';
import { hash2, rng } from '../../shared/geometry';
import { entryInfo, tileAt, type EntryInfo } from '../../shared/level';
import type { Level } from '../../shared/types';
import { BP } from './bpicons';
import { circle, ellipse, rrect } from './sprites';
import { makeCanvas } from './stage';
import { ambient, ambientSeason, setAmbient } from './light';
import { drawGroundSeason, drawSeasonTree, drawSnowRoof, seasonTint } from './season';
import type { SeasonId } from '../../shared/season';
import { C, hexA, shade } from './theme';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** Hauteur apparente des façades tournées vers la rue (sud), en cases : le toit s'arrête d'autant. */
export const FACADE_H = 0.8;
/** Quartier dessiné autour du plan, en cases de chaque côté. */
export const CITY_EXT = 12;
/** Pénombre de la rue hors de vue (et du quartier) : voile sombre posé dessus. */
const NIGHT = 'rgba(4, 7, 13, 0.4)';
/** Plein jour (météo) : léger voile sur la rue hors de vue, et brume claire vers les bords du quartier. */
const DAY_HAZE = 'rgba(150, 168, 190, 0.12)';
const DAY_FAR = 'rgba(150, 168, 190, 0.75)';

// ── Bâtiments ───────────────────────────────────────────────

export type SignKind = 'gift' | 'cross' | 'mail' | 'diamond' | 'clock' | 'frame' | 'columns' | 'flask' | 'coin' | 'spade' | 'flag' | 'bars' | 'swiss' | 'key';
type RoofExtra = 'helipad' | 'antenna' | 'dish' | 'flagpole' | 'pyramid' | 'stacks' | 'tank' | 'billboard';

export interface Theme {
  /** façade : enduit et corniche */
  wall: string;
  trim: string;
  /** auvent de l'entrée */
  awning: string;
  /** enseigne : pictogramme et couleur du néon */
  sign: SignKind;
  neon: string;
  /** porte vitrée (commerce) plutôt que porte pleine */
  glass?: boolean;
  /** équipements de toit propres au bâtiment */
  roof?: RoofExtra[];
}

/** Par bâtiment de la campagne (clé du plan tout prêt). */
const THEMES: Record<string, Theme> = {
  boutique: { wall: '#6b5a4a', trim: '#a8916f', awning: '#b8433a', sign: 'gift', neon: '#ff8fc8', glass: true },
  pharmacie: { wall: '#56626a', trim: '#9aa8ae', awning: '#2f8a57', sign: 'cross', neon: '#3dff8a', glass: true },
  poste: { wall: '#5d5a4c', trim: '#c9b25a', awning: '#c9a032', sign: 'mail', neon: '#ffd84a', roof: ['tank', 'antenna'] },
  bijouterie: { wall: '#3e3a4a', trim: '#b89a5a', awning: '#2c2a3a', sign: 'diamond', neon: '#8ff0ff', glass: true, roof: ['dish'] },
  horlogerie: { wall: '#5a4636', trim: '#c8a060', awning: '#6e2a2a', sign: 'clock', neon: '#ffcc6a', glass: true },
  galerie: { wall: '#76746f', trim: '#bdb8ae', awning: '#1e1e22', sign: 'frame', neon: '#ff6ad5', glass: true, roof: ['pyramid'] },
  musee: { wall: '#77736a', trim: '#c8c0ae', awning: '#3a3f52', sign: 'columns', neon: '#e8f0ff', roof: ['pyramid', 'antenna'] },
  labo: { wall: '#4a5a5e', trim: '#8fb0b4', awning: '#22343a', sign: 'flask', neon: '#5cf0c8', roof: ['stacks', 'dish'] },
  banque: { wall: '#5a5e66', trim: '#b0a27a', awning: '#20283a', sign: 'coin', neon: '#ffcc4d', roof: ['antenna', 'dish'] },
  casino: { wall: '#4a2a3a', trim: '#d4a84a', awning: '#8a1f3a', sign: 'spade', neon: '#ff4d6d', glass: true, roof: ['billboard'] },
  ambassade: { wall: '#6a6e72', trim: '#c8ccd2', awning: '#1f3a6a', sign: 'flag', neon: '#7fb2ff', roof: ['flagpole', 'dish', 'antenna'] },
  reserve: { wall: '#4c5056', trim: '#8a8e96', awning: '#2a2e36', sign: 'bars', neon: '#ffd27a', roof: ['helipad', 'antenna'] },
  forteresse: { wall: '#5a5c60', trim: '#8e9096', awning: '#6a1a1a', sign: 'swiss', neon: '#ff4545', roof: ['helipad', 'antenna', 'dish'] },
  valmont: { wall: '#5e4a3e', trim: '#d0b070', awning: '#3a1f2a', sign: 'frame', neon: '#ffd27a', glass: true, roof: ['tank', 'antenna'] },
};
/** Entraînement, Casse d'initiation, plans de l'Atelier. */
const DEFAULT_THEME: Theme = { wall: '#55575e', trim: '#8a8d96', awning: '#3a3f4c', sign: 'key', neon: '#ffcc4d' };

export function themeOf(level: Level): Theme {
  return (level.theme && THEMES[level.theme]) || DEFAULT_THEME;
}

/** Ce que la scène anime en direct dehors : l'enseigne au néon, les feux des antennes, les chevrons vers la porte. */
export interface Entrance {
  e: EntryInfo;
  /** porte sur une façade sud : vue de face, sous le rebord du toit */
  facade: boolean;
  theme: Theme;
  /** centre de l'enseigne */
  sign: { x: number; y: number };
  /** feux d'obstacle des antennes */
  blinks: [number, number][];
  /**
   * autres entrées (règles avancées) : entrée du personnel, échelle de secours. (x, y) : la case de la porte ou de
   * l'échelle, (nx, ny) : vers la rue ; des chevrons à leur couleur y mènent, comme à la porte d'entrée
   */
  others: { x: number; y: number; nx: number; ny: number; color: string }[];
}

/** Couleur des repères de l'échelle de secours (la corde de la verrière). */
const LADDER_COLOR = '#8fd8ff';

// ── Toit et façades ─────────────────────────────────────────

/** Toit vu de la rue : il couvre le bâtiment ; les façades sud se voient de face, avec la porte d'entrée. */
export function renderExterior(level: Level, s: number, day = false, season: SeasonId = 'summer'): { roof: HTMLCanvasElement; entrance: Entrance } {
  setAmbient(day, season);
  const A = ambient();
  const cv = makeCanvas(GRID_W * s, GRID_H * s);
  const ctx = cv.getContext('2d')!;
  ctx.scale(s, s);
  const theme = themeOf(level);
  const e = entryInfo(level);
  const facade = e.side === 'S';
  const on = (x: number, y: number) => x >= BX0 && x <= BX1 && y >= BY0 && y <= BY1 && tileAt(level, x, y) !== TILE.OUT;
  const south = (x: number, y: number) => on(x, y) && !on(x, y + 1);
  /** profondeur du toit dans la case : une façade sud en prend le bas */
  const depth = (x: number, y: number) => (south(x, y) ? 1 - FACADE_H : 1);
  const slab = () => {
    ctx.beginPath();
    for (let y = BY0; y <= BY1; y++) for (let x = BX0; x <= BX1; x++) if (on(x, y)) ctx.rect(x, y, 1.002, south(x, y) ? depth(x, y) : 1.002);
  };
  // Dalle de bitume, ombre portée sur la rue
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${A.shadowAlpha})`;
  ctx.shadowBlur = A.shadowBlur * s;
  ctx.shadowOffsetX = A.shadowOffset[0] * s;
  ctx.shadowOffsetY = A.shadowOffset[1] * s;
  ctx.fillStyle = A.roof;
  slab();
  ctx.fill();
  ctx.restore();
  // Membrane d'étanchéité en lés, rustines, gravillons
  const r = rng(17);
  ctx.save();
  slab();
  ctx.clip();
  for (let y = BY0, i = 0; y <= BY1 + 1; y += 1.3, i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.01)' : 'rgba(0,0,0,0.025)';
    ctx.fillRect(BX0, y, BX1 - BX0 + 1, 1.3);
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(BX0, y, BX1 - BX0 + 1, 0.025);
  }
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    ellipse(ctx, BX0 + r() * (BX1 - BX0 + 1), BY0 + r() * (BY1 - BY0 + 1), 0.4 + r() * 0.9, 0.25 + r() * 0.5, r() * 3);
    ctx.fill();
  }
  // L'hiver, une couche de neige sur le toit
  if (season === 'winter') drawSnowRoof(ctx, BX0, BY0, BX1 - BX0 + 1, BY1 - BY0 + 1, 3, day);
  ctx.restore();
  for (let y = BY0; y <= BY1; y++)
    for (let x = BX0; x <= BX1; x++) {
      if (!on(x, y)) continue;
      const d = depth(x, y);
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.18)';
        ctx.fillRect(x + r(), y + r() * d, 0.05, 0.05);
      }
    }
  // Acrotère : rebord le long du contour, arête éclairée côté extérieur
  const P = 0.2;
  for (let y = BY0; y <= BY1; y++)
    for (let x = BX0; x <= BX1; x++) {
      if (!on(x, y)) continue;
      const d = depth(x, y);
      const strips: [boolean, number, number, number, number, number, number][] = [
        [!on(x, y - 1), 0, -1, x, y, 1, P],
        [south(x, y), 0, 1, x, y + d - P, 1, P],
        [!on(x - 1, y), -1, 0, x, y, P, d],
        [!on(x + 1, y), 1, 0, x + 1 - P, y, P, d],
        // Une aile qui avance vers la rue : son flanc borde la façade voisine
        [on(x - 1, y) && south(x - 1, y) && !south(x, y), -1, 0, x, y + 1 - FACADE_H, P, FACADE_H],
        [on(x + 1, y) && south(x + 1, y) && !south(x, y), 1, 0, x + 1 - P, y + 1 - FACADE_H, P, FACADE_H],
      ];
      for (const [edge, dx, dy, rx, ry, rw, rh] of strips) {
        if (!edge) continue;
        ctx.fillStyle = A.parapet;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.fillStyle = dy < 0 || dx < 0 ? C.wallEdge : C.wallDark;
        ctx.fillRect(dx > 0 ? rx + rw - 0.04 : rx, dy > 0 ? ry + rh - 0.04 : ry, dx ? 0.04 : rw, dy ? 0.04 : rh);
      }
    }
  // Équipements (sur des emplacements entièrement couverts) : ceux du bâtiment d'abord, puis clims, verrières, aérations
  const free = (x: number, y: number, w: number, h: number) => {
    for (let j = -1; j <= h; j++) for (let i = -1; i <= w; i++) if (!on(x + i, y + j)) return false;
    return true;
  };
  const used: [number, number, number, number][] = [];
  const place = (w: number, h: number, draw: (x: number, y: number) => void) => {
    for (let k = 0; k < 60; k++) {
      const x = BX0 + 1 + Math.floor(r() * (BX1 - BX0 - w)),
        y = BY0 + 1 + Math.floor(r() * (BY1 - BY0 - h));
      if (!free(x, y, w, h) || used.some(([ux, uy, uw, uh]) => x < ux + uw + 1 && ux < x + w + 1 && y < uy + uh + 1 && uy < y + h + 1)) continue;
      used.push([x, y, w, h]);
      draw(x, y);
      return;
    }
  };
  const shadow = () => {
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 0.2 * s;
    ctx.shadowOffsetX = 0.08 * s;
    ctx.shadowOffsetY = 0.14 * s;
  };
  const blinks: [number, number][] = [];
  // Verrières du plan (règles avancées) : on y descend par une corde depuis l'échelle de secours.
  for (const o of level.objects) {
    if (o.kind !== 'skylight') continue;
    used.push([o.x, o.y, 1, 1]);
    ctx.save();
    shadow();
    ctx.fillStyle = '#566078';
    ctx.fillRect(o.x + 0.04, o.y + 0.04, 0.92, 0.92);
    ctx.restore();
    ctx.fillStyle = 'rgba(150, 205, 255, 0.55)';
    ctx.fillRect(o.x + 0.12, o.y + 0.12, 0.76, 0.76);
    ctx.strokeStyle = '#2b3242';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(o.x + 0.5, o.y + 0.12);
    ctx.lineTo(o.x + 0.5, o.y + 0.88);
    ctx.moveTo(o.x + 0.12, o.y + 0.5);
    ctx.lineTo(o.x + 0.88, o.y + 0.5);
    ctx.stroke();
  }
  for (const extra of theme.roof ?? []) {
    const [w, h] = ROOF_SIZE[extra];
    place(w, h, (x, y) => {
      ctx.save();
      drawRoofExtra(ctx, extra, x, y, theme, s, shadow);
      ctx.restore();
      if (extra === 'antenna') blinks.push([x + 0.5, y + 0.5]);
    });
  }
  for (let n = 0; n < 2; n++)
    place(2, 1, (x, y) => {
      ctx.save();
      shadow();
      ctx.fillStyle = '#6b7383';
      rrect(ctx, x + 0.1, y + 0.1, 1.8, 0.8, 0.06);
      ctx.fill();
      ctx.restore();
      for (const cx of [x + 0.55, x + 1.45]) {
        ctx.fillStyle = '#22262e';
        circle(ctx, cx, y + 0.5, 0.3);
        ctx.fill();
        ctx.strokeStyle = '#8a93a5';
        ctx.lineWidth = 0.04;
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i * TAU) / 3;
          ctx.moveTo(cx, y + 0.5);
          ctx.lineTo(cx + Math.cos(a) * 0.26, y + 0.5 + Math.sin(a) * 0.26);
        }
        ctx.stroke();
      }
    });
  // Verrières : la plupart éclairées de l'intérieur (la nuit) ; de jour, elles reflètent le ciel
  for (let n = 0; n < 2; n++)
    place(2, 2, (x, y) => {
      const lit = r() < A.litRoofGlass;
      ctx.save();
      shadow();
      ctx.fillStyle = '#3a404d';
      ctx.fillRect(x + 0.15, y + 0.15, 1.7, 1.7);
      ctx.restore();
      ctx.save();
      if (lit) {
        ctx.shadowColor = 'rgba(255, 196, 120, 0.8)';
        ctx.shadowBlur = 0.5 * s;
      }
      const g = ctx.createLinearGradient(x + 0.3, y + 0.3, x + 1.7, y + 1.7);
      g.addColorStop(0, lit ? 'rgba(255, 214, 150, 0.7)' : A.glassA);
      g.addColorStop(1, lit ? 'rgba(255, 170, 90, 0.45)' : A.glassB);
      ctx.fillStyle = g;
      ctx.fillRect(x + 0.3, y + 0.3, 1.4, 1.4);
      ctx.restore();
      ctx.strokeStyle = '#3a404d';
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(x + 1, y + 0.3);
      ctx.lineTo(x + 1, y + 1.7);
      ctx.moveTo(x + 0.3, y + 1);
      ctx.lineTo(x + 1.7, y + 1);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 245, 230, 0.3)';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(x + 0.4, y + 0.85);
      ctx.lineTo(x + 0.85, y + 0.4);
      ctx.stroke();
    });
  for (let n = 0; n < 4; n++)
    place(1, 1, (x, y) => {
      ctx.save();
      shadow();
      ctx.fillStyle = '#5d6576';
      circle(ctx, x + 0.5, y + 0.5, 0.22);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#1b1e25';
      circle(ctx, x + 0.5, y + 0.5, 0.12);
      ctx.fill();
    });
  // Façades sur rue, puis l'entrée
  for (let y = BY0; y <= BY1; y++)
    for (let x = BX0; x <= BX1; x++) if (south(x, y)) drawFacadeCell(ctx, level, theme, x, y, on, south, facade && x === e.x && y === e.y);
  if (facade) drawFrontDoor(ctx, theme, e, s);
  else drawRoofEntry(ctx, e, theme, s);
  // Autres entrées (règles avancées) : une porte à badge dans le mur d'enceinte, une échelle de secours vers la verrière.
  const others: Entrance['others'] = [];
  const outward = (x: number, y: number): [number, number] | null => {
    for (const [dx, dy] of [
      [0, 1],
      [1, 0],
      [-1, 0],
      [0, -1],
    ] as const)
      if (tileAt(level, x + dx, y + dy) === TILE.OUT) return [dx, dy];
    return null;
  };
  for (const o of level.objects) {
    if (o.kind === 'lockdoor') {
      const n = outward(o.x, o.y);
      if (!n) continue;
      const color = KEY_COLORS[o.color]?.color ?? BP.entry;
      drawTopDoor(ctx, o.x, o.y, n[0], n[1], theme, s, color, true);
      others.push({ x: o.x, y: o.y, nx: n[0], ny: n[1], color });
    } else if (o.kind === 'skylight') {
      // Le mur contre lequel l'échelle est posée
      const w = (
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const
      ).find(([dx, dy]) => on(o.lx + dx, o.ly + dy));
      if (!w) continue;
      drawFireLadder(ctx, o.lx, o.ly, w[0], w[1], o.x, o.y, s);
      others.push({ x: o.lx, y: o.ly, nx: -w[0], ny: -w[1], color: LADDER_COLOR });
    }
  }
  const nx = e.ox - e.x,
    ny = e.oy - e.y;
  const sign = facade ? { x: e.x + 0.5, y: e.y + 1 - FACADE_H - 0.28 } : { x: e.x + 0.5 - nx * 1.05, y: e.y + 0.5 - ny * 1.05 };
  return { roof: cv, entrance: { e, facade, theme, sign, blinks, others } };
}

/**
 * Échelle de secours contre le mur (wx, wy : vers le mur) : montants qui dépassent du rebord du toit, applique
 * bleutée et flaque de lumière au pied ; sur le toit, le chemin jusqu'à la verrière (sx, sy).
 */
function drawFireLadder(ctx: Ctx, x: number, y: number, wx: number, wy: number, sx: number, sy: number, s: number) {
  ctx.save();
  // Sur le toit : des pas jusqu'à la verrière
  const x0 = x + 0.5 + wx * 0.9,
    y0 = y + 0.5 + wy * 0.9;
  const x1 = sx + 0.5,
    y1 = sy + 0.5;
  ctx.strokeStyle = hexA(LADDER_COLOR, 0.5);
  ctx.lineWidth = 0.06;
  ctx.lineCap = 'round';
  ctx.setLineDash([0.06, 0.22]);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.translate(x + 0.5, y + 0.5);
  // Repère local : le mur du côté des y négatifs, la rue du côté des y positifs.
  ctx.rotate(Math.atan2(-wy, -wx) - Math.PI / 2);
  if (ambient().lamps) {
    const pool = ctx.createRadialGradient(0, 0.2, 0, 0, 0.2, 1.4);
    pool.addColorStop(0, hexA(LADDER_COLOR, 0.3));
    pool.addColorStop(1, hexA(LADDER_COLOR, 0));
    ctx.fillStyle = pool;
    ctx.fillRect(-1.5, -0.5, 3, 1.9);
  }
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 0.15 * s;
  ctx.shadowOffsetY = 0.08 * s;
  ctx.strokeStyle = '#b8c2d0';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  for (const rx of [-0.22, 0.22]) {
    ctx.moveTo(rx, -0.75);
    ctx.lineTo(rx, 0.42);
  }
  ctx.stroke();
  ctx.lineWidth = 0.045;
  ctx.beginPath();
  for (let k = 0; k < 7; k++) {
    const ry = -0.62 + k * 0.165;
    ctx.moveTo(-0.22, ry);
    ctx.lineTo(0.22, ry);
  }
  ctx.stroke();
  ctx.restore();
  // Crosses qui dépassent du rebord du toit
  ctx.strokeStyle = '#d8e0ea';
  ctx.lineWidth = 0.06;
  ctx.beginPath();
  for (const rx of [-0.22, 0.22]) {
    ctx.moveTo(rx, -0.75);
    ctx.quadraticCurveTo(rx, -0.95, rx * 0.4, -0.95);
  }
  ctx.stroke();
  // Applique bleutée sur le mur, au-dessus de l'échelle (éteinte de jour)
  ctx.shadowColor = LADDER_COLOR;
  ctx.shadowBlur = ambient().lamps ? 0.4 * s : 0;
  ctx.fillStyle = ambient().lamps ? '#e6f6ff' : '#9aa3b0';
  circle(ctx, 0.42, -0.42, 0.06);
  ctx.fill();
  ctx.restore();
}

/** Une case de façade sud : enduit, corniche, soubassement, et fenêtre, vitrine ou porte. */
function drawFacadeCell(
  ctx: Ctx,
  level: Level,
  th: Theme,
  x: number,
  y: number,
  on: (x: number, y: number) => boolean,
  south: (x: number, y: number) => boolean,
  entry: boolean,
) {
  const y0 = y + 1 - FACADE_H,
    y1 = y + 1;
  ctx.fillStyle = th.wall;
  ctx.fillRect(x, y0, 1.002, FACADE_H);
  // Assises de pierre, joints décalés d'une rangée à l'autre
  ctx.fillStyle = 'rgba(0,0,0,0.13)';
  for (let k = 1; k < 5; k++) {
    const yy = y0 + k * 0.16;
    ctx.fillRect(x, yy, 1.002, 0.012);
    const off = (k % 2) * 0.25 + hash2(x, k, 7) * 0.1;
    for (let jx = off; jx < 1; jx += 0.5) ctx.fillRect(x + jx, yy - 0.16, 0.012, 0.16);
  }
  // La nuit, l'éclairage vient de la rue : le haut de la façade reste dans l'ombre ; de jour, c'est le ciel qui l'éclaire
  const A = ambient();
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, A.facadeTop);
  g.addColorStop(1, A.facadeBottom);
  ctx.fillStyle = g;
  ctx.fillRect(x, y0, 1.002, FACADE_H);
  ctx.fillStyle = th.trim;
  ctx.fillRect(x, y0, 1.002, 0.07);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(x, y0 + 0.07, 1.002, 0.025);
  ctx.fillStyle = shade(th.wall, -0.45);
  ctx.fillRect(x, y1 - 0.09, 1.002, 0.09);
  const t = tileAt(level, x, y);
  if (entry) {
    // la porte d'entrée est dessinée à part (drawFrontDoor)
  } else if (t === TILE.GLASS) drawShopWindow(ctx, x, y0, y1, hash2(x, y, 3) < 0.6);
  else if (t === TILE.DOOR) {
    ctx.fillStyle = shade(th.wall, -0.55);
    ctx.fillRect(x + 0.28, y0 + 0.24, 0.44, FACADE_H - 0.24);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 0.32, y0 + 0.5, 0.36, 0.025);
  } else if (hash2(x, y, 41) < 0.85) drawWindow(ctx, th, x, y0, hash2(x, y, 43));
  // Bouts de façade : arête éclairée à gauche, sombre à droite ; une aile en avant y jette son ombre
  if (!on(x - 1, y)) {
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(x, y0, 0.04, FACADE_H);
  }
  if (!on(x + 1, y)) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x + 0.96, y0, 0.04, FACADE_H);
  }
  for (const [side, x0, x1] of [
    [-1, x, x + 0.3],
    [1, x + 1, x + 0.7],
  ] as const) {
    if (!on(x + side, y) || south(x + side, y)) continue;
    const sg = ctx.createLinearGradient(x0, 0, x1, 0);
    sg.addColorStop(0, 'rgba(0,0,0,0.5)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(Math.min(x0, x1), y0, 0.3, FACADE_H);
  }
}

function drawWindow(ctx: Ctx, th: Theme, x: number, y0: number, h: number) {
  const wx = x + 0.27,
    wy = y0 + 0.2,
    ww = 0.46,
    wh = 0.3;
  const A = ambient();
  ctx.fillStyle = shade(th.trim, -0.35);
  ctx.fillRect(wx - 0.035, wy - 0.035, ww + 0.07, wh + 0.07);
  if (h < A.litWindows) {
    // Allumée
    const g = ctx.createLinearGradient(0, wy, 0, wy + wh);
    g.addColorStop(0, 'rgba(255, 214, 150, 0.9)');
    g.addColorStop(1, 'rgba(230, 150, 80, 0.75)');
    ctx.fillStyle = g;
    ctx.fillRect(wx, wy, ww, wh);
  } else if (h < 0.72) {
    ctx.fillStyle = A.pane;
    ctx.fillRect(wx, wy, ww, wh);
    ctx.strokeStyle = A.paneReflect;
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.moveTo(wx + 0.06, wy + wh - 0.04);
    ctx.lineTo(wx + 0.2, wy + 0.04);
    ctx.stroke();
  } else {
    // Volet roulant baissé
    ctx.fillStyle = '#3a3e46';
    ctx.fillRect(wx, wy, ww, wh);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let k = 0.05; k < wh; k += 0.06) ctx.fillRect(wx, wy + k, ww, 0.015);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(wx + ww / 2 - 0.01, wy, 0.02, wh);
  ctx.fillStyle = th.trim;
  ctx.fillRect(wx - 0.05, wy + wh + 0.035, ww + 0.1, 0.035);
}

function drawShopWindow(ctx: Ctx, x: number, y0: number, y1: number, warm: boolean) {
  const A = ambient();
  // De jour, aucune vitrine n'est allumée : elles reflètent le ciel.
  warm &&= A.litShops > 0;
  ctx.fillStyle = '#16191f';
  ctx.fillRect(x + 0.04, y0 + 0.14, 0.92, y1 - y0 - 0.24);
  const g = ctx.createLinearGradient(0, y0 + 0.16, 0, y1 - 0.12);
  g.addColorStop(0, warm ? 'rgba(255, 220, 160, 0.85)' : A.shopA);
  g.addColorStop(1, warm ? 'rgba(200, 130, 70, 0.6)' : A.shopB);
  ctx.fillStyle = g;
  ctx.fillRect(x + 0.08, y0 + 0.17, 0.84, y1 - y0 - 0.3);
  // Objets en vitrine, en ombres chinoises
  ctx.fillStyle = 'rgba(20, 16, 14, 0.45)';
  ctx.fillRect(x + 0.18, y1 - 0.26, 0.16, 0.13);
  ctx.fillRect(x + 0.55, y1 - 0.3, 0.12, 0.17);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  ctx.moveTo(x + 0.14, y1 - 0.18);
  ctx.lineTo(x + 0.4, y0 + 0.2);
  ctx.stroke();
}

/** Porte d'entrée sur une façade sud : encadrement éclairé, battants, applique, auvent, flaque de lumière sur le trottoir. */
function drawFrontDoor(ctx: Ctx, th: Theme, e: EntryInfo, s: number) {
  const x = e.x,
    y0 = e.y + 1 - FACADE_H,
    y1 = e.y + 1;
  const A = ambient();
  ctx.save();
  // Lumière de l'applique (la nuit) : sur le trottoir, et sur la façade autour de la porte
  if (A.lamps) {
    const pool = ctx.createRadialGradient(x + 0.5, y1 + 0.3, 0, x + 0.5, y1 + 0.3, 1.5);
    pool.addColorStop(0, 'rgba(255, 214, 150, 0.34)');
    pool.addColorStop(1, 'rgba(255, 214, 150, 0)');
    ctx.fillStyle = pool;
    ctx.fillRect(x - 1.1, y1, 3.2, 1.8);
    const wash = ctx.createRadialGradient(x + 0.5, y0 + 0.4, 0, x + 0.5, y0 + 0.4, 1.1);
    wash.addColorStop(0, 'rgba(255, 210, 140, 0.3)');
    wash.addColorStop(1, 'rgba(255, 210, 140, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(x - 0.7, y0, 2.4, FACADE_H);
  }
  // Encadrement et battants
  ctx.fillStyle = th.trim;
  ctx.fillRect(x + 0.12, y0 + 0.16, 0.76, y1 - y0 - 0.16);
  ctx.fillStyle = '#0f1116';
  ctx.fillRect(x + 0.18, y0 + 0.22, 0.64, y1 - y0 - 0.22);
  for (const lx of [x + 0.2, x + 0.51]) {
    if (th.glass) {
      const g = ctx.createLinearGradient(0, y0 + 0.24, 0, y1);
      g.addColorStop(0, A.lamps ? 'rgba(255, 225, 170, 0.95)' : A.shopA);
      g.addColorStop(1, A.lamps ? 'rgba(220, 150, 80, 0.75)' : A.shopB);
      ctx.fillStyle = g;
      ctx.fillRect(lx + 0.03, y0 + 0.26, 0.23, y1 - y0 - 0.32);
    } else {
      ctx.fillStyle = shade(th.wall, -0.3);
      ctx.fillRect(lx, y0 + 0.24, 0.29, y1 - y0 - 0.25);
      ctx.fillStyle = A.lamps ? 'rgba(255, 220, 160, 0.75)' : A.pane;
      ctx.fillRect(lx + 0.08, y0 + 0.3, 0.13, 0.1);
    }
  }
  ctx.fillStyle = '#ffd36b';
  ctx.fillRect(x + 0.45, y0 + 0.52, 0.03, 0.12);
  ctx.fillRect(x + 0.52, y0 + 0.52, 0.03, 0.12);
  // Seuil en pierre, qui avance sur le trottoir
  ctx.fillStyle = shade(th.trim, 0.15);
  ctx.fillRect(x + 0.06, y1 - 0.03, 0.88, 0.09);
  // Auvent en pente, rayé, liseré vert (la couleur de l'entrée sur les plans)
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 0.15 * s;
  ctx.shadowOffsetY = 0.1 * s;
  ctx.beginPath();
  ctx.moveTo(x + 0.04, y0 + 0.1);
  ctx.lineTo(x + 0.96, y0 + 0.1);
  ctx.lineTo(x + 1.12, y0 + 0.36);
  ctx.lineTo(x - 0.12, y0 + 0.36);
  ctx.closePath();
  ctx.fillStyle = th.awning;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  for (let k = 0; k < 7; k += 2) {
    ctx.beginPath();
    ctx.moveTo(x + 0.04 + k * 0.131, y0 + 0.1);
    ctx.lineTo(x + 0.04 + (k + 1) * 0.131, y0 + 0.1);
    ctx.lineTo(x - 0.12 + (k + 1) * 0.177, y0 + 0.36);
    ctx.lineTo(x - 0.12 + k * 0.177, y0 + 0.36);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = shade(th.awning, -0.35);
  for (let k = 0; k < 7; k++) {
    ctx.beginPath();
    ctx.arc(x - 0.12 + (k + 0.5) * 0.177, y0 + 0.36, 0.088, 0, Math.PI);
    ctx.fill();
  }
  ctx.fillStyle = BP.entry;
  ctx.fillRect(x - 0.12, y0 + 0.33, 1.24, 0.035);
  // Applique sous l'auvent (éteinte de jour)
  ctx.shadowColor = '#ffd27a';
  ctx.shadowBlur = A.lamps ? 0.4 * s : 0;
  ctx.fillStyle = A.lamps ? '#fff0c8' : '#9aa3b0';
  circle(ctx, x + 0.5, y0 + 0.47, 0.045);
  ctx.fill();
  ctx.restore();
}

/** Porte d'entrée sur un autre côté (plans de l'Atelier) : vue d'en haut, auvent qui déborde sur le trottoir. */
function drawRoofEntry(ctx: Ctx, e: EntryInfo, th: Theme, s: number) {
  drawTopDoor(ctx, e.x, e.y, e.ox - e.x, e.oy - e.y, th, s, BP.entry, false);
}

/**
 * Porte vue d'en haut, dans le mur d'enceinte (nx, ny : vers la rue) : auvent qui déborde sur le trottoir, liseré à sa
 * couleur, applique et flaque de lumière. `badge` : une entrée à badge (le badge, à sa couleur, sur l'auvent).
 */
function drawTopDoor(ctx: Ctx, x: number, y: number, nx: number, ny: number, th: Theme, s: number, accent: string, badge: boolean) {
  ctx.save();
  // Repère local : la façade suit l'axe x, le trottoir est du côté des y positifs.
  ctx.translate(x + 0.5 + nx * 0.5, y + 0.5 + ny * 0.5);
  ctx.rotate(Math.atan2(ny, nx) - Math.PI / 2);
  // Flaque de lumière (la nuit) : chaude à la porte d'entrée, à la couleur du badge pour une entrée à badge
  const A = ambient();
  const r0 = badge ? 1.9 : 1.5;
  if (A.lamps) {
    const g = ctx.createRadialGradient(0, 0.45, 0, 0, 0.45, r0);
    g.addColorStop(0, badge ? hexA(accent, 0.42) : 'rgba(255, 214, 150, 0.34)');
    g.addColorStop(1, badge ? hexA(accent, 0) : 'rgba(255, 214, 150, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(-r0 - 0.1, 0, r0 * 2 + 0.2, r0 + 0.4);
  }
  ctx.fillStyle = '#15181f';
  ctx.fillRect(-0.45, -0.26, 0.9, 0.26);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 0.2 * s;
  ctx.shadowOffsetX = 0.08 * s;
  ctx.shadowOffsetY = 0.14 * s;
  ctx.fillStyle = th.awning;
  ctx.fillRect(-0.8, -0.06, 1.6, 0.56);
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (let i = -4; i < 4; i += 2) ctx.fillRect(i * 0.2, -0.06, 0.2, 0.5);
  ctx.fillStyle = accent;
  ctx.fillRect(-0.8, 0.44, 1.6, 0.07);
  if (badge) {
    // Le badge qui l'ouvre, sur l'auvent
    ctx.fillStyle = '#0c0e13';
    rrect(ctx, -0.2, 0.06, 0.4, 0.28, 0.05);
    ctx.fill();
    ctx.fillStyle = accent;
    rrect(ctx, -0.15, 0.1, 0.3, 0.2, 0.04);
    ctx.fill();
    ctx.fillStyle = '#0c0e13';
    ctx.fillRect(-0.1, 0.15, 0.08, 0.05);
  }
  ctx.save();
  ctx.shadowColor = badge ? accent : '#ffd27a';
  ctx.shadowBlur = A.lamps ? (badge ? 0.6 : 0.4) * s : 0;
  ctx.fillStyle = A.lamps ? (badge ? '#eaffef' : '#ffe6b0') : '#9aa3b0';
  circle(ctx, 0, 0.56, badge ? 0.08 : 0.06);
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

const ROOF_SIZE: Record<RoofExtra, [number, number]> = {
  helipad: [4, 4],
  antenna: [1, 1],
  dish: [1, 1],
  flagpole: [1, 1],
  pyramid: [3, 3],
  stacks: [2, 1],
  tank: [2, 2],
  billboard: [3, 1],
};

function drawRoofExtra(ctx: Ctx, kind: RoofExtra, x: number, y: number, th: Theme, s: number, shadow: () => void) {
  switch (kind) {
    case 'helipad': {
      const cx = x + 2,
        cy = y + 2;
      ctx.fillStyle = '#353a45';
      circle(ctx, cx, cy, 1.75);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 204, 77, 0.6)';
      ctx.lineWidth = 0.08;
      circle(ctx, cx, cy, 1.55);
      ctx.stroke();
      ctx.fillStyle = 'rgba(235, 238, 245, 0.55)';
      ctx.fillRect(cx - 0.5, cy - 0.6, 0.18, 1.2);
      ctx.fillRect(cx + 0.32, cy - 0.6, 0.18, 1.2);
      ctx.fillRect(cx - 0.32, cy - 0.09, 0.64, 0.18);
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        ctx.fillStyle = 'rgba(120, 255, 170, 0.7)';
        circle(ctx, cx + Math.cos(a) * 1.68, cy + Math.sin(a) * 1.68, 0.05);
        ctx.fill();
      }
      break;
    }
    case 'antenna': {
      const cx = x + 0.5,
        cy = y + 0.5;
      ctx.save();
      shadow();
      ctx.fillStyle = '#5d6576';
      ctx.fillRect(cx - 0.15, cy - 0.15, 0.3, 0.3);
      ctx.restore();
      ctx.strokeStyle = '#8a93a5';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      for (const [dx, dy] of [
        [-0.42, -0.42],
        [0.42, -0.42],
        [-0.42, 0.42],
        [0.42, 0.42],
      ]) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + dx, cy + dy);
      }
      ctx.stroke();
      break;
    }
    case 'dish': {
      const cx = x + 0.5,
        cy = y + 0.5;
      ctx.save();
      shadow();
      ctx.fillStyle = '#b8bfcc';
      ellipse(ctx, cx, cy, 0.36, 0.3, -0.6);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#8b93a3';
      ellipse(ctx, cx + 0.04, cy + 0.03, 0.24, 0.19, -0.6);
      ctx.fill();
      ctx.strokeStyle = '#5d6576';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 0.28, cy - 0.22);
      ctx.stroke();
      break;
    }
    case 'flagpole': {
      const cx = x + 0.5,
        cy = y + 0.5;
      ctx.fillStyle = '#c8ccd2';
      circle(ctx, cx, cy, 0.06);
      ctx.fill();
      ctx.save();
      shadow();
      ctx.fillStyle = '#c8303c';
      ctx.beginPath();
      ctx.moveTo(cx + 0.05, cy - 0.26);
      ctx.quadraticCurveTo(cx + 0.4, cy - 0.34, cx + 0.75, cy - 0.24);
      ctx.lineTo(cx + 0.75, cy + 0.12);
      ctx.quadraticCurveTo(cx + 0.4, cy + 0.02, cx + 0.05, cy + 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(cx + 0.24, cy - 0.3, 0.1, 0.4);
      ctx.fillRect(cx + 0.05, cy - 0.12, 0.7, 0.08);
      ctx.fillStyle = '#1f3a8a';
      ctx.fillRect(cx + 0.26, cy - 0.3, 0.06, 0.4);
      ctx.fillRect(cx + 0.05, cy - 0.105, 0.7, 0.05);
      break;
    }
    case 'pyramid': {
      const x0 = x + 0.15,
        y0 = y + 0.15,
        w = 2.7,
        cx = x0 + w / 2,
        cy = y0 + w / 2;
      ctx.save();
      shadow();
      ctx.fillStyle = '#3a404d';
      ctx.fillRect(x0, y0, w, w);
      ctx.restore();
      const faces: [string, number, number, number, number][] = [
        ['rgba(255, 214, 150, 0.55)', x0, y0, x0 + w, y0],
        ['rgba(255, 190, 120, 0.4)', x0 + w, y0, x0 + w, y0 + w],
        ['rgba(200, 140, 80, 0.32)', x0 + w, y0 + w, x0, y0 + w],
        ['rgba(255, 225, 170, 0.62)', x0, y0 + w, x0, y0],
      ];
      ctx.save();
      ctx.shadowColor = 'rgba(255, 196, 120, 0.7)';
      ctx.shadowBlur = 0.5 * s;
      for (const [c, ax, ay, bx, by] of faces) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(cx, cy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(40, 44, 54, 0.9)';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + w, y0 + w);
      ctx.moveTo(x0 + w, y0);
      ctx.lineTo(x0, y0 + w);
      for (let k = 1; k < 3; k++) {
        const d = (k * w) / 6;
        ctx.rect(x0 + d, y0 + d, w - 2 * d, w - 2 * d);
      }
      ctx.stroke();
      break;
    }
    case 'stacks':
      for (const cx of [x + 0.5, x + 1.5]) {
        ctx.save();
        shadow();
        ctx.fillStyle = '#6b7383';
        circle(ctx, cx, y + 0.5, 0.32);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#14171c';
        circle(ctx, cx, y + 0.5, 0.2);
        ctx.fill();
        ctx.fillStyle = hexA(th.neon, 0.25);
        circle(ctx, cx, y + 0.5, 0.13);
        ctx.fill();
      }
      break;
    case 'tank': {
      ctx.save();
      shadow();
      ctx.fillStyle = '#6a5a48';
      circle(ctx, x + 1, y + 1, 0.85);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 0.04;
      for (const rr of [0.6, 0.35]) {
        circle(ctx, x + 1, y + 1, rr);
        ctx.stroke();
      }
      ctx.fillStyle = '#4a3e32';
      circle(ctx, x + 1, y + 1, 0.12);
      ctx.fill();
      break;
    }
    case 'billboard': {
      ctx.save();
      shadow();
      ctx.fillStyle = '#2a2d36';
      ctx.fillRect(x + 0.1, y + 0.3, 2.8, 0.4);
      ctx.restore();
      ctx.save();
      ctx.shadowColor = th.neon;
      ctx.shadowBlur = 0.4 * s;
      ctx.fillStyle = hexA(th.neon, 0.85);
      for (let k = 0; k < 5; k++) ctx.fillRect(x + 0.3 + k * 0.52, y + 0.42, 0.34, 0.16);
      ctx.restore();
      break;
    }
  }
}

// ── En direct : enseigne, feux, chevrons ──────────────────────

/** Taille de l'enseigne (1 : caisson d'une case sur 0,42). */
const SIGN_K = 1.2;

/** Le néon grésille : intensité de l'enseigne à l'instant t (s), avec de brèves coupures. */
function flicker(t: number): number {
  const step = Math.floor(t * 9);
  const n = Math.sin(step * 12.9898) * 43758.5453;
  if (n - Math.floor(n) < 0.035) return 0.25;
  return 0.88 + 0.12 * Math.sin(t * 7.3) * Math.sin(t * 2.1);
}

/**
 * Dehors, sous le toit : l'enseigne au néon du bâtiment, les feux des antennes, et des chevrons qui défilent
 * vers la porte. `alpha` : fondu du toit ; `u` : pixels physiques par case (pour les halos).
 */
export function drawEntranceLive(ctx: Ctx, en: Entrance, t: number, alpha: number, u: number, day = false) {
  const { e, theme } = en;
  ctx.save();
  ctx.globalAlpha = alpha;
  // Chevrons sur le trottoir, vers la porte d'entrée et vers les autres entrées (à leur couleur)
  drawChevrons(ctx, e.x, e.y, e.ox - e.x, e.oy - e.y, BP.entry, t);
  for (const o of en.others) drawChevrons(ctx, o.x, o.y, o.nx, o.ny, o.color, t + 0.4);
  // Feux d'obstacle : un éclat rouge toutes les deux secondes (de jour, ils sont éteints)
  const on = !day && (t % 2) < 0.35;
  for (const [bx, by] of en.blinks) {
    ctx.save();
    ctx.shadowColor = '#ff3040';
    ctx.shadowBlur = (on ? 0.5 : 0.15) * u;
    ctx.fillStyle = on ? '#ff5060' : '#5a1c22';
    circle(ctx, bx, by, 0.07);
    ctx.fill();
    ctx.restore();
  }
  // Enseigne : caisson sombre sur le rebord du toit, pictogramme au néon (éteint de jour : tubes ternes, sans halo)
  const f = day ? 0 : flicker(t);
  const { x, y } = en.sign;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(SIGN_K, SIGN_K);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(-0.3, 0.16, 0.05, 0.1);
  ctx.fillRect(0.25, 0.16, 0.05, 0.1);
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.1);
  halo.addColorStop(0, hexA(theme.neon, 0.28 * f));
  halo.addColorStop(1, hexA(theme.neon, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(-1.1, -1.1, 2.2, 2.2);
  ctx.fillStyle = '#0c0e13';
  rrect(ctx, -0.5, -0.21, 1, 0.42, 0.07);
  ctx.fill();
  ctx.strokeStyle = hexA(theme.neon, 0.35 + 0.25 * f);
  ctx.lineWidth = 0.025;
  ctx.stroke();
  ctx.shadowColor = theme.neon;
  ctx.shadowBlur = 0.3 * u * f;
  ctx.strokeStyle = ctx.fillStyle = hexA(theme.neon, (day ? 0.5 : 0.35) + 0.65 * f);
  ctx.lineWidth = 0.04;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawPictogram(ctx, theme.sign, f);
  ctx.restore();
  ctx.restore();
}

/** Trois chevrons qui défilent sur le sol vers la case (x, y), depuis la rue (nx, ny). */
function drawChevrons(ctx: Ctx, x: number, y: number, nx: number, ny: number, color: string, t: number) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  ctx.rotate(Math.atan2(ny, nx) - Math.PI / 2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    const d = 1.35 - i * 0.24;
    const a = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.cos(TAU * (t * 0.9 - i * 0.22)), 3);
    for (const [w, c] of [[0.13, `rgba(5, 8, 16, ${0.6 * a})`], [0.065, hexA(color, a)]] as const) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.moveTo(-0.22, d + 0.12);
      ctx.lineTo(0, d);
      ctx.lineTo(0.22, d + 0.12);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Pictogramme de l'enseigne, centré, environ 0,3 case de haut (trait et remplissage déjà choisis). */
function drawPictogram(ctx: Ctx, kind: SignKind, f: number) {
  switch (kind) {
    case 'gift':
      ctx.strokeRect(-0.13, -0.07, 0.26, 0.19);
      ctx.strokeRect(-0.15, -0.12, 0.3, 0.05);
      ctx.beginPath();
      ctx.moveTo(0, -0.12);
      ctx.lineTo(0, 0.12);
      ctx.moveTo(0, -0.12);
      ctx.quadraticCurveTo(-0.12, -0.24, -0.08, -0.12);
      ctx.moveTo(0, -0.12);
      ctx.quadraticCurveTo(0.12, -0.24, 0.08, -0.12);
      ctx.stroke();
      break;
    case 'cross':
      ctx.fillRect(-0.045, -0.14, 0.09, 0.28);
      ctx.fillRect(-0.14, -0.045, 0.28, 0.09);
      break;
    case 'mail':
      ctx.strokeRect(-0.17, -0.11, 0.34, 0.22);
      ctx.beginPath();
      ctx.moveTo(-0.17, -0.11);
      ctx.lineTo(0, 0.02);
      ctx.lineTo(0.17, -0.11);
      ctx.stroke();
      break;
    case 'diamond':
      ctx.beginPath();
      ctx.moveTo(-0.16, -0.05);
      ctx.lineTo(-0.09, -0.13);
      ctx.lineTo(0.09, -0.13);
      ctx.lineTo(0.16, -0.05);
      ctx.lineTo(0, 0.14);
      ctx.closePath();
      ctx.moveTo(-0.16, -0.05);
      ctx.lineTo(0.16, -0.05);
      ctx.moveTo(-0.05, -0.13);
      ctx.lineTo(0, 0.14);
      ctx.lineTo(0.05, -0.13);
      ctx.stroke();
      break;
    case 'clock':
      circle(ctx, 0, 0, 0.13);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -0.09);
      ctx.moveTo(0, 0);
      ctx.lineTo(0.07, 0.03);
      ctx.stroke();
      break;
    case 'frame':
      ctx.strokeRect(-0.17, -0.12, 0.34, 0.24);
      ctx.beginPath();
      ctx.moveTo(-0.12, 0.08);
      ctx.lineTo(-0.04, -0.02);
      ctx.lineTo(0.02, 0.04);
      ctx.lineTo(0.06, 0);
      ctx.lineTo(0.12, 0.08);
      ctx.stroke();
      circle(ctx, 0.08, -0.06, 0.025);
      ctx.fill();
      break;
    case 'columns':
      ctx.beginPath();
      ctx.moveTo(-0.18, -0.07);
      ctx.lineTo(0, -0.15);
      ctx.lineTo(0.18, -0.07);
      ctx.closePath();
      ctx.moveTo(-0.17, 0.13);
      ctx.lineTo(0.17, 0.13);
      for (const cx of [-0.11, 0, 0.11]) {
        ctx.moveTo(cx, -0.04);
        ctx.lineTo(cx, 0.1);
      }
      ctx.stroke();
      break;
    case 'flask':
      ctx.beginPath();
      ctx.moveTo(-0.04, -0.14);
      ctx.lineTo(-0.04, -0.04);
      ctx.lineTo(-0.14, 0.12);
      ctx.lineTo(0.14, 0.12);
      ctx.lineTo(0.04, -0.04);
      ctx.lineTo(0.04, -0.14);
      ctx.moveTo(-0.07, -0.14);
      ctx.lineTo(0.07, -0.14);
      ctx.moveTo(-0.09, 0.05);
      ctx.lineTo(0.09, 0.05);
      ctx.stroke();
      break;
    case 'coin':
      circle(ctx, 0, 0, 0.14);
      ctx.stroke();
      ctx.font = '800 0.2px "Space Grotesk Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('€', 0, 0.01);
      break;
    case 'spade':
      ctx.beginPath();
      ctx.moveTo(0, -0.15);
      ctx.bezierCurveTo(0.05, -0.08, 0.16, -0.04, 0.12, 0.05);
      ctx.bezierCurveTo(0.09, 0.11, 0.03, 0.08, 0.01, 0.04);
      ctx.lineTo(0.05, 0.14);
      ctx.lineTo(-0.05, 0.14);
      ctx.lineTo(-0.01, 0.04);
      ctx.bezierCurveTo(-0.03, 0.08, -0.09, 0.11, -0.12, 0.05);
      ctx.bezierCurveTo(-0.16, -0.04, -0.05, -0.08, 0, -0.15);
      ctx.fill();
      break;
    case 'flag':
      ctx.beginPath();
      ctx.moveTo(-0.13, 0.15);
      ctx.lineTo(-0.13, -0.15);
      ctx.moveTo(-0.13, -0.13);
      ctx.quadraticCurveTo(0, -0.18, 0.15, -0.12);
      ctx.lineTo(0.15, 0.02);
      ctx.quadraticCurveTo(0, -0.04, -0.13, 0.01);
      ctx.stroke();
      break;
    case 'bars':
      for (const [bx, by] of [
        [-0.09, 0.06],
        [0.09, 0.06],
        [0, -0.06],
      ]) {
        ctx.beginPath();
        ctx.moveTo(bx - 0.08, by + 0.05);
        ctx.lineTo(bx + 0.08, by + 0.05);
        ctx.lineTo(bx + 0.05, by - 0.05);
        ctx.lineTo(bx - 0.05, by - 0.05);
        ctx.closePath();
        ctx.stroke();
      }
      break;
    case 'swiss':
      rrect(ctx, -0.14, -0.14, 0.28, 0.28, 0.03);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = `rgba(255, 255, 255, ${0.4 + 0.6 * f})`;
      ctx.fillRect(-0.03, -0.1, 0.06, 0.2);
      ctx.fillRect(-0.1, -0.03, 0.2, 0.06);
      break;
    case 'key':
      circle(ctx, -0.08, 0, 0.07);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-0.01, 0);
      ctx.lineTo(0.17, 0);
      ctx.moveTo(0.12, 0);
      ctx.lineTo(0.12, 0.06);
      ctx.moveTo(0.16, 0);
      ctx.lineTo(0.16, 0.05);
      ctx.stroke();
      break;
  }
}

// ── La rue et le quartier ───────────────────────────────────

/**
 * La rue du plan hors de vue : la scène éclairée restreinte aux cases du dehors, dans la pénombre du quartier.
 * Rien n'y est caché (les rondes et les joueurs sont dessinés à part, dans le champ de vision seulement).
 */
export function renderStreetDim(level: Level, lit: HTMLCanvasElement, s: number, day = false): HTMLCanvasElement {
  const cv = makeCanvas(GRID_W * s, GRID_H * s);
  const ctx = cv.getContext('2d')!;
  ctx.drawImage(lit, 0, 0, cv.width, cv.height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.scale(s, s);
  ctx.beginPath();
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) if (tileAt(level, x, y) === TILE.OUT) ctx.rect(x, y, 1.002, 1.002);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-atop';
  // De jour, la rue hors de vue reste claire : à peine voilée.
  ctx.fillStyle = day ? DAY_HAZE : NIGHT;
  ctx.fillRect(0, 0, GRID_W, GRID_H);
  return cv;
}

const CAR_TONES = ['#3a4250', '#5a2a2a', '#2f4a3a', '#4a4a52', '#6a5a3a', '#2a3a5a', '#5e5e66'];

/**
 * Quartier autour du plan : les rues qui continuent, les trottoirs d'en face, les immeubles voisins (toits,
 * façades tournées vers la rue), des voitures garées, des arbres et des lampadaires ; il s'assombrit vers les bords.
 * Rendu sur un rectangle plus grand que le plan, à `rect` (en cases).
 */
export function renderCity(level: Level, s: number, day = false, season: SeasonId = 'summer'): { cv: HTMLCanvasElement; rect: { x: number; y: number; w: number; h: number } } {
  setAmbient(day, season);
  const A = ambient();
  const X0 = -CITY_EXT,
    Y0 = -CITY_EXT,
    W = GRID_W + 2 * CITY_EXT,
    H = GRID_H + 2 * CITY_EXT;
  const cs = Math.max(6, Math.min(s, 40));
  const cv = makeCanvas(W * cs, H * cs);
  const ctx = cv.getContext('2d')!;
  ctx.scale(cs, cs);
  ctx.translate(-X0, -Y0);
  const seed = [...(level.theme ?? 'atelier')].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const r = rng(seed);
  const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H;
  const lane = (x: number, y: number) => x === -1 || x === 0 || x === GRID_W - 1 || x === GRID_W || y === -1 || y === 0 || y === GRID_H - 1 || y === GRID_H;
  const walk = (x: number, y: number) => !lane(x, y) && (x === -2 || x === 1 || x === GRID_W - 2 || x === GRID_W + 1 || y === -2 || y === 1 || y === GRID_H - 2 || y === GRID_H + 1);
  // Asphalte
  ctx.fillStyle = A.asphalt;
  ctx.fillRect(X0, Y0, W, H);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = r() < 0.5 ? A.speck : 'rgba(0,0,0,0.22)';
    ctx.fillRect(X0 + r() * W, Y0 + r() * H, 0.04, 0.03);
  }
  // Trottoirs et bordures
  for (let y = Y0; y < Y0 + H; y++)
    for (let x = X0; x < X0 + W; x++) {
      if (inGrid(x, y) || !walk(x, y)) continue;
      const v = hash2(x, y, 3) * 8;
      ctx.fillStyle = A.sidewalk(v);
      ctx.fillRect(x, y, 1.002, 1.002);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(x, y, 1, 0.02);
      ctx.fillRect(x, y, 0.02, 1);
      drawGroundSeason(ctx, season, x, y, day);
    }
  ctx.fillStyle = A.curb;
  for (let y = Y0; y < Y0 + H; y++)
    for (let x = X0; x < X0 + W; x++) {
      if (inGrid(x, y) || !walk(x, y)) continue;
      if (lane(x, y - 1)) ctx.fillRect(x, y - 0.035, 1, 0.07);
      if (lane(x, y + 1)) ctx.fillRect(x, y + 0.965, 1, 0.07);
      if (lane(x - 1, y)) ctx.fillRect(x - 0.035, y, 0.07, 1);
      if (lane(x + 1, y)) ctx.fillRect(x + 0.965, y, 0.07, 1);
    }
  // Marquage : les lignes de la rue du plan continuent
  ctx.strokeStyle = A.marking;
  ctx.lineWidth = 0.06;
  ctx.setLineDash([0.5, 0.5]);
  ctx.beginPath();
  for (const ly of [0.5, GRID_H - 0.5]) {
    ctx.moveTo(X0, ly);
    ctx.lineTo(0.5, ly);
    ctx.moveTo(GRID_W - 0.5, ly);
    ctx.lineTo(X0 + W, ly);
  }
  for (const lx of [0.5, GRID_W - 0.5]) {
    ctx.moveTo(lx, Y0);
    ctx.lineTo(lx, 0.5);
    ctx.moveTo(lx, GRID_H - 0.5);
    ctx.lineTo(lx, Y0 + H);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  drawCrosswalks(ctx);
  // Immeubles voisins, par îlots, découpés en parcelles
  const blocks: [number, number, number, number, boolean][] = [];
  const xs: [number, number][] = [
    [X0, -3],
    [2, GRID_W - 3],
    [GRID_W + 2, X0 + W - 1],
  ];
  const ys: [number, number][] = [
    [Y0, -3],
    [2, GRID_H - 3],
    [GRID_H + 2, Y0 + H - 1],
  ];
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++) {
      if (i === 1 && j === 1) continue;
      const [ax, bx] = xs[i],
        [ay, by] = ys[j];
      // Seuls les îlots du haut et des côtés tournent une façade vers une rue visible.
      blocks.push([ax, ay, bx, by, j < 2]);
    }
  for (const [ax, ay, bx, by, front] of blocks) {
    const horiz = bx - ax >= by - ay;
    let k = horiz ? ax : ay;
    const end = horiz ? bx : by;
    while (k <= end) {
      const len = Math.min(end - k + 1, 3 + Math.floor(r() * 4));
      const lot = horiz ? [k, ay, k + len - 1, by] : [ax, k, bx, k + len - 1];
      // La façade sud ne se voit que si la parcelle donne sur la rue.
      const faces = front && (horiz || k + len - 1 === end);
      drawNeighbor(ctx, lot[0], lot[1], lot[2] - lot[0] + 1, lot[3] - lot[1] + 1, faces, r, cs);
      k += len;
    }
  }
  // Arbres et lampadaires sur les trottoirs d'en face, voitures garées le long des bordures
  for (let y = Y0; y < Y0 + H; y++)
    for (let x = X0; x < X0 + W; x++) {
      if (inGrid(x, y) || !walk(x, y)) continue;
      const nearCorner = (Math.abs(x + 0.5) < 3 || Math.abs(x - GRID_W + 0.5) < 3) && (Math.abs(y + 0.5) < 3 || Math.abs(y - GRID_H + 0.5) < 3);
      if (nearCorner) continue;
      const h = hash2(x, y, 11);
      if (h < 0.17) drawTree(ctx, x + 0.5, y + 0.5, 0.5 + hash2(x, y, 12) * 0.25, cs);
      else if (h > 0.9) drawLamp(ctx, x + 0.5, y + 0.5);
    }
  // (jamais dans un carrefour ni sur un passage piéton)
  const crossing = (v: number, max: number) => Math.abs(v - 0.5) < 3 || Math.abs(v - (max - 0.5)) < 3;
  // (ni devant la porte d'entrée : la ronde de police y passe au pas, voir drawPatrol dans scene.ts)
  const e = entryInfo(level);
  const atDoor = (x: number, y: number) =>
    e.side === 'N' || e.side === 'S' ? Math.abs(y - (e.y + (e.side === 'S' ? 3.5 : -2.5))) < 0.1 && Math.abs(x - e.x - 0.5) < 3.5 : Math.abs(x - (e.x + (e.side === 'E' ? 3.5 : -2.5))) < 0.1 && Math.abs(y - e.y - 0.5) < 3.5;
  const cars: [number, number, number][] = [];
  for (let x = X0 + 1; x < X0 + W - 1; x += 2.4)
    for (const [ly, a] of [
      [-1, Math.PI],
      [GRID_H, 0],
    ] as const)
      if (!crossing(x, GRID_W) && hash2(Math.round(x * 10), ly, 6) < 0.5) cars.push([x, ly + 0.5, a]);
  for (let y = Y0 + 1; y < Y0 + H - 1; y += 2.4)
    for (const [lx, a] of [
      [-1, Math.PI / 2],
      [GRID_W, -Math.PI / 2],
    ] as const)
      if (!crossing(y, GRID_H) && hash2(lx, Math.round(y * 10), 6) < 0.5) cars.push([lx + 0.5, y, a]);
  for (const [cx, cy, a] of cars) if (!atDoor(cx, cy)) drawCar(ctx, cx, cy, a, CAR_TONES[Math.floor(hash2(Math.round(cx * 10), Math.round(cy * 10), 9) * CAR_TONES.length)]);
  // La saison teinte légèrement le quartier
  const tint = seasonTint(season);
  if (tint) {
    ctx.fillStyle = tint;
    ctx.fillRect(X0, Y0, W, H);
  }
  // Nuit : le quartier s'éteint vers les bords de l'écran ; jour : il se perd dans une brume claire
  if (!day) {
    ctx.fillStyle = NIGHT;
    ctx.fillRect(X0, Y0, W, H);
  }
  const fade = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, day ? 'rgba(150, 168, 190, 0)' : 'rgba(4, 7, 13, 0)');
    g.addColorStop(1, day ? DAY_FAR : 'rgba(4, 7, 13, 0.9)');
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  };
  fade(0, 0, X0, 0, X0, Y0, -X0, H);
  fade(GRID_W, 0, X0 + W, 0, GRID_W, Y0, CITY_EXT, H);
  fade(0, 0, 0, Y0, X0, Y0, W, -Y0);
  fade(0, GRID_H, 0, Y0 + H, X0, GRID_H, W, CITY_EXT);
  return { cv, rect: { x: X0, y: Y0, w: W, h: H } };
}

/** Passages piétons aux quatre carrefours, sur les rues qui longent le plan (à cheval sur le plan et le quartier). */
export function drawCrosswalks(ctx: Ctx) {
  ctx.fillStyle = 'rgba(225, 228, 235, 0.42)';
  const zebra = (x0: number, y0: number, w: number, h: number) => {
    // Bandes parallèles à la circulation : on traverse dans le sens le plus court.
    if (w < h) for (let k = 0.05; k < h - 0.05; k += 0.24) ctx.fillRect(x0 + 0.08, y0 + k, w - 0.16, 0.13);
    else for (let k = 0.05; k < w - 0.05; k += 0.24) ctx.fillRect(x0 + k, y0 + 0.08, 0.13, h - 0.16);
  };
  for (const cx of [1, GRID_W - 2])
    for (const cy of [-1, GRID_H - 1]) zebra(cx, cy, 1, 2);
  for (const cy of [1, GRID_H - 2])
    for (const cx of [-1, GRID_W - 1]) zebra(cx, cy, 2, 1);
}

/** Immeuble voisin : toit, rebord, équipements, et sa façade sud s'il donne sur la rue. */
function drawNeighbor(ctx: Ctx, x: number, y: number, w: number, h: number, faces: boolean, r: () => number, s: number) {
  const A = ambient();
  const tone = A.roofTones[Math.floor(r() * A.roofTones.length)];
  const wall = A.wallTones[Math.floor(r() * A.wallTones.length)];
  const d = faces ? h - FACADE_H : h;
  ctx.fillStyle = tone;
  ctx.fillRect(x, y, w, d);
  if (ambientSeason() === 'winter') drawSnowRoof(ctx, x, y, w, d, Math.round(x * 31 + y * 7), A.day);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(x, y, w, 0.12);
  ctx.fillRect(x, y, 0.12, d);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x + w - 0.12, y, 0.12, d);
  ctx.fillRect(x, y + d - 0.12, w, 0.12);
  // Équipements de toit
  for (let n = 0; n < Math.floor(w * h * 0.06) + 1; n++) {
    const ex = x + 0.6 + r() * Math.max(0.1, w - 1.8),
      ey = y + 0.6 + r() * Math.max(0.1, d - 1.6);
    const k = r();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 0.15 * s;
    ctx.shadowOffsetX = 0.06 * s;
    ctx.shadowOffsetY = 0.1 * s;
    if (k < 0.4) {
      ctx.fillStyle = '#4a505c';
      ctx.fillRect(ex, ey, 0.9, 0.55);
    } else if (k < 0.65) {
      ctx.fillStyle = '#4a505c';
      circle(ctx, ex + 0.3, ey + 0.3, 0.22);
      ctx.fill();
    } else {
      // Verrière de l'immeuble : allumée la nuit (une fois sur deux), reflet du ciel de jour
      const lit = r() < 0.5 && A.litRoofGlass > 0;
      ctx.shadowColor = lit ? 'rgba(255, 196, 120, 0.6)' : 'rgba(0,0,0,0.4)';
      ctx.shadowBlur = 0.3 * s;
      ctx.fillStyle = lit ? 'rgba(255, 200, 130, 0.5)' : A.glassA;
      ctx.fillRect(ex, ey, 0.8, 0.8);
    }
    ctx.restore();
  }
  if (!faces) return;
  const y0 = y + d,
    y1 = y + h;
  ctx.fillStyle = wall;
  ctx.fillRect(x, y0, w, FACADE_H);
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, A.facadeTop);
  g.addColorStop(1, A.facadeBottom);
  ctx.fillStyle = g;
  ctx.fillRect(x, y0, w, FACADE_H);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(x, y0, w, 0.06);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x + w - 0.04, y0, 0.04, FACADE_H);
  // Rez-de-chaussée : vitrines (éclairées ou rideau baissé), portes, fenêtres
  for (let i = 0; i < w; i++) {
    const k = r();
    const cx = x + i;
    if (k < 0.25) drawShopWindow(ctx, cx, y0, y1, r() < 0.6);
    else if (k < 0.45) {
      ctx.fillStyle = '#34373e';
      ctx.fillRect(cx + 0.06, y0 + 0.16, 0.88, FACADE_H - 0.24);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      for (let q = y0 + 0.2; q < y1 - 0.1; q += 0.06) ctx.fillRect(cx + 0.06, q, 0.88, 0.015);
    } else if (k < 0.55) {
      ctx.fillStyle = '#15171c';
      ctx.fillRect(cx + 0.3, y0 + 0.24, 0.4, FACADE_H - 0.24);
    } else {
      const lit = r() < A.litWindows;
      ctx.fillStyle = lit ? 'rgba(255, 205, 140, 0.8)' : A.pane;
      ctx.fillRect(cx + 0.28, y0 + 0.22, 0.44, 0.28);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(cx + 0.49, y0 + 0.22, 0.02, 0.28);
    }
  }
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x, y1 - 0.08, w, 0.08);
}

function drawTree(ctx: Ctx, x: number, y: number, rr: number, s: number) {
  const A = ambient();
  drawSeasonTree(ctx, x, y, rr, s, ambientSeason(), A.day, { alpha: A.shadowAlpha, ox: A.shadowOffset[0], oy: A.shadowOffset[1] });
}

function drawLamp(ctx: Ctx, x: number, y: number) {
  const A = ambient();
  if (A.lamps) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, 2.4);
    g.addColorStop(0, 'rgba(255, 196, 110, 0.26)');
    g.addColorStop(1, 'rgba(255, 196, 110, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 2.4, y - 2.4, 4.8, 4.8);
  }
  ctx.fillStyle = '#1a1c21';
  circle(ctx, x, y, 0.1);
  ctx.fill();
  ctx.fillStyle = A.lamps ? '#ffd59a' : '#9aa3b0';
  circle(ctx, x, y, 0.05);
  ctx.fill();
}

/** Voiture garée, vue de dessus (avant = +x). */
function drawCar(ctx: Ctx, x: number, y: number, angle: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rrect(ctx, -0.82, -0.34, 1.7, 0.76, 0.2);
  ctx.fill();
  const g = ctx.createLinearGradient(0, -0.36, 0, 0.36);
  g.addColorStop(0, shade(color, 0.15));
  g.addColorStop(1, shade(color, -0.4));
  ctx.fillStyle = g;
  rrect(ctx, -0.85, -0.36, 1.7, 0.72, 0.22);
  ctx.fill();
  ctx.fillStyle = '#1e2a38';
  rrect(ctx, 0.22, -0.28, 0.24, 0.56, 0.06);
  ctx.fill();
  rrect(ctx, -0.62, -0.26, 0.18, 0.52, 0.05);
  ctx.fill();
  ctx.fillStyle = shade(color, -0.15);
  rrect(ctx, -0.44, -0.29, 0.66, 0.58, 0.08);
  ctx.fill();
  ctx.fillStyle = ambient().carGloss;
  ctx.fillRect(0.26, -0.24, 0.05, 0.2);
  ctx.fillStyle = '#5a1c22';
  ctx.fillRect(-0.86, -0.28, 0.04, 0.12);
  ctx.fillRect(-0.86, 0.16, 0.04, 0.12);
  ctx.restore();
}
