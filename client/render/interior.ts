// Intérieur du bâtiment, vu de près : murs en relief (la face sud de chaque mur, avec le décor accroché propre au
// bâtiment), éclairage du plafond (néons qui grésillent, reflets sur les sols brillants), lumière sous les portes,
// gyrophares de l'alarme, faisceau des lampes torches et poussière qui y flotte.
import { GRID_H, GRID_W, TILE, TORCH_FOV } from '../../shared/constants';
import { hash2 } from '../../shared/geometry';
import { idx, isInterior, tileAt } from '../../shared/level';
import type { Level } from '../../shared/types';
import { circle, ellipse, rrect } from './sprites';
import { shade } from './theme';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** Hauteur apparente d'un mur (cases) : sa face sud prend le bas de la case du mur. */
export const WALL_FACE = 0.36;

// ── Murs en relief ──────────────────────────────────────────

type WallDecor = 'painting' | 'shelf' | 'case' | 'clock' | 'slot' | 'lockers' | 'pigeon' | 'screen' | 'portrait' | 'poster' | 'panel';
/** Décor accroché aux murs, par bâtiment de la campagne (sinon des affiches). */
const DECOR: Record<string, WallDecor> = {
  boutique: 'poster',
  pharmacie: 'shelf',
  poste: 'pigeon',
  bijouterie: 'case',
  horlogerie: 'clock',
  galerie: 'painting',
  musee: 'painting',
  labo: 'screen',
  banque: 'lockers',
  casino: 'slot',
  ambassade: 'portrait',
  reserve: 'lockers',
  forteresse: 'panel',
};
/** Part des pans de mur qui en portent. */
const DENSITY: Record<WallDecor, number> = { painting: 0.45, shelf: 0.7, case: 0.5, clock: 0.55, slot: 0.6, lockers: 0.65, pigeon: 0.6, screen: 0.35, portrait: 0.3, poster: 0.35, panel: 0.8 };
const CANVAS = ['#7a2f2f', '#2f5a7a', '#c99a3a', '#3f6a3f', '#5a3f7a', '#b8603a'];
const BOXES = ['#d8dde6', '#7fc8a0', '#e0a0a0', '#9ab8e8', '#f0d080'];

/** Faces sud des murs : enduit éclairé d'en haut, plinthe, et le décor accroché du bâtiment (côté intérieur). */
export function drawWallFaces(ctx: Ctx, level: Level) {
  const decor = DECOR[level.theme ?? ''] ?? 'poster';
  const wall = (x: number, y: number) => tileAt(level, x, y) === TILE.WALL;
  for (let y = 0; y < GRID_H - 1; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (!wall(x, y)) continue;
      const below = tileAt(level, x, y + 1);
      if (below === TILE.WALL || below === TILE.GLASS) continue;
      const y0 = y + 1 - WALL_FACE,
        y1 = y + 1;
      const inside = below !== TILE.OUT && isInterior(x, y + 1);
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, inside ? '#5a6479' : '#3b404c');
      g.addColorStop(1, inside ? '#3c4354' : '#2a2e37');
      ctx.fillStyle = g;
      ctx.fillRect(x, y0, 1.002, WALL_FACE);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(x, y0, 1.002, 0.022);
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(x, y1 - 0.045, 1.002, 0.045);
      // Bouts de mur : arête éclairée à gauche, ombre à droite
      if (!wall(x - 1, y)) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x, y0, 0.03, WALL_FACE);
      }
      if (!wall(x + 1, y)) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(x + 0.97, y0, 0.03, WALL_FACE);
      }
      if (inside && hash2(x, y, 51) < DENSITY[decor]) {
        ctx.save();
        drawDecor(ctx, decor, x, y0, hash2(x, y, 52));
        ctx.restore();
      }
    }
}

/** Un objet accroché sur la face d'un mur (`x`..`x`+1, à partir de `y0`, sur WALL_FACE de haut). */
function drawDecor(ctx: Ctx, kind: WallDecor, x: number, y0: number, h: number) {
  const pick = <T>(a: T[]) => a[Math.floor(h * a.length) % a.length];
  const H = WALL_FACE;
  switch (kind) {
    case 'painting': {
      // Tableau doré, sous son spot
      const w = 0.42 + h * 0.18;
      const sx = x + 0.5 - w / 2;
      const spot = ctx.createRadialGradient(x + 0.5, y0, 0, x + 0.5, y0, 0.5);
      spot.addColorStop(0, 'rgba(255, 225, 170, 0.45)');
      spot.addColorStop(1, 'rgba(255, 225, 170, 0)');
      ctx.fillStyle = spot;
      ctx.fillRect(x, y0, 1, H);
      ctx.fillStyle = '#b8903a';
      ctx.fillRect(sx, y0 + 0.06, w, 0.22);
      ctx.fillStyle = pick(CANVAS);
      ctx.fillRect(sx + 0.03, y0 + 0.09, w - 0.06, 0.16);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(sx + 0.05, y0 + 0.17, (w - 0.1) * 0.5, 0.05);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(sx + w * 0.55, y0 + 0.11, w * 0.3, 0.1);
      break;
    }
    case 'shelf':
      for (const sy of [y0 + 0.13, y0 + 0.27]) {
        let bx = x + 0.08;
        let k = 0;
        while (bx < x + 0.88) {
          const bw = 0.06 + hash2(Math.round(bx * 100), Math.round(sy * 100), 3) * 0.08;
          ctx.fillStyle = BOXES[(Math.floor(h * 10) + k++) % BOXES.length];
          ctx.fillRect(bx, sy - 0.09, Math.min(bw, x + 0.92 - bx), 0.09);
          bx += bw + 0.02;
        }
        ctx.fillStyle = '#6b5a48';
        ctx.fillRect(x + 0.04, sy, 0.92, 0.025);
      }
      break;
    case 'case': {
      // Vitrine murale éclairée, bijoux qui scintillent
      ctx.fillStyle = '#2a2a34';
      ctx.fillRect(x + 0.12, y0 + 0.06, 0.76, 0.24);
      const g = ctx.createLinearGradient(0, y0 + 0.08, 0, y0 + 0.28);
      g.addColorStop(0, 'rgba(220, 240, 255, 0.85)');
      g.addColorStop(1, 'rgba(120, 170, 220, 0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(x + 0.15, y0 + 0.09, 0.7, 0.18);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? '#ffe08a' : '#ffffff';
        circle(ctx, x + 0.24 + i * 0.17, y0 + 0.2, 0.022);
        ctx.fill();
      }
      break;
    }
    case 'clock': {
      const r = 0.08 + h * 0.05;
      const cx = x + 0.5,
        cy = y0 + 0.17;
      ctx.fillStyle = '#6b4a2a';
      circle(ctx, cx, cy, r + 0.025);
      ctx.fill();
      ctx.fillStyle = '#efe6cf';
      circle(ctx, cx, cy, r);
      ctx.fill();
      ctx.strokeStyle = '#2a2018';
      ctx.lineWidth = 0.018;
      ctx.beginPath();
      const a = h * TAU;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * r * 0.75, cy + Math.sin(a) * r * 0.75);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a * 7) * r * 0.5, cy + Math.sin(a * 7) * r * 0.5);
      ctx.stroke();
      break;
    }
    case 'slot': {
      // Machine à sous : écran à trois rouleaux, voyant en haut
      ctx.fillStyle = '#5a1f2f';
      rrect(ctx, x + 0.28, y0 + 0.03, 0.44, 0.31, 0.04);
      ctx.fill();
      ctx.fillStyle = '#ffd36b';
      ctx.fillRect(x + 0.33, y0 + 0.08, 0.34, 0.12);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = ['#ff4d6d', '#5ce1ff', '#7dffb2'][(Math.floor(h * 9) + i) % 3];
        ctx.fillRect(x + 0.35 + i * 0.11, y0 + 0.1, 0.08, 0.08);
      }
      ctx.fillStyle = '#ff4d6d';
      circle(ctx, x + 0.5, y0 + 0.27, 0.025);
      ctx.fill();
      break;
    }
    case 'lockers':
      // Coffres de location : une grille de petites portes
      ctx.fillStyle = '#6a707c';
      ctx.fillRect(x + 0.05, y0 + 0.04, 0.9, 0.28);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 0.015;
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 2; j++) {
          ctx.strokeRect(x + 0.07 + i * 0.172, y0 + 0.06 + j * 0.13, 0.15, 0.11);
          ctx.fillStyle = '#c8b06a';
          circle(ctx, x + 0.2 + i * 0.172, y0 + 0.115 + j * 0.13, 0.012);
          ctx.fill();
        }
      break;
    case 'pigeon':
      // Casiers du tri postal, quelques lettres
      ctx.fillStyle = '#7a5a3a';
      ctx.fillRect(x + 0.05, y0 + 0.04, 0.9, 0.28);
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 2; j++) {
          ctx.fillStyle = '#3a2a1a';
          ctx.fillRect(x + 0.08 + i * 0.145, y0 + 0.07 + j * 0.125, 0.12, 0.1);
          if (hash2(i, j, Math.floor(h * 100)) < 0.45) {
            ctx.fillStyle = '#f0ead8';
            ctx.fillRect(x + 0.1 + i * 0.145, y0 + 0.11 + j * 0.125, 0.08, 0.05);
          }
        }
      break;
    case 'screen': {
      ctx.fillStyle = '#14181f';
      ctx.fillRect(x + 0.2, y0 + 0.05, 0.6, 0.25);
      ctx.strokeStyle = 'rgba(92, 240, 200, 0.85)';
      ctx.lineWidth = 0.018;
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) {
        const px = x + 0.24 + i * 0.065,
          py = y0 + 0.2 - Math.abs(Math.sin(h * 20 + i * 1.3)) * 0.1;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.stroke();
      break;
    }
    case 'portrait':
      ctx.fillStyle = '#8a7a5a';
      ctx.fillRect(x + 0.36, y0 + 0.04, 0.28, 0.27);
      ctx.fillStyle = '#2a3242';
      ctx.fillRect(x + 0.39, y0 + 0.07, 0.22, 0.21);
      ctx.fillStyle = '#c8a888';
      circle(ctx, x + 0.5, y0 + 0.14, 0.045);
      ctx.fill();
      ctx.fillStyle = '#1a1f2a';
      ellipse(ctx, x + 0.5, y0 + 0.27, 0.08, 0.06);
      ctx.fill();
      ctx.fillStyle = '#c8303c';
      ctx.fillRect(x + 0.12, y0 + 0.08, 0.16, 0.1);
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(x + 0.16, y0 + 0.08, 0.03, 0.1);
      ctx.fillRect(x + 0.12, y0 + 0.115, 0.16, 0.03);
      break;
    case 'poster':
      for (let i = 0; i < 3; i++) {
        if (hash2(i, 3, Math.floor(h * 100)) < 0.3) continue;
        ctx.fillStyle = pick(['#d86a4a', '#4a8ad8', '#d8c04a', '#6ad88a', '#c84ad8'].slice(i));
        ctx.fillRect(x + 0.1 + i * 0.28, y0 + 0.06 + (i % 2) * 0.04, 0.2, 0.2);
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fillRect(x + 0.13 + i * 0.28, y0 + 0.2 + (i % 2) * 0.04, 0.14, 0.025);
      }
      break;
    case 'panel':
      ctx.fillStyle = shade('#5a5e66', -0.15);
      ctx.fillRect(x + 0.03, y0 + 0.03, 0.94, 0.28);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      for (const [rx, ry] of [
        [0.08, 0.07],
        [0.92, 0.07],
        [0.08, 0.27],
        [0.92, 0.27],
      ]) {
        circle(ctx, x + rx, y0 + ry, 0.014);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255, 204, 77, 0.55)';
      for (let k = 0; k < 4; k++) ctx.fillRect(x + 0.2 + k * 0.16, y0 + 0.15, 0.08, 0.04);
      break;
  }
}

// ── Éclairage ───────────────────────────────────────────────

export interface CeilLight {
  x: number;
  y: number;
  /** néon froid (carrelage, béton) plutôt que lampe chaude */
  cool: boolean;
  /** tube fatigué qui grésille */
  flicker: boolean;
  /** sol brillant (marbre, carrelage) : il reflète la lampe */
  shiny: boolean;
}

/** Plafonniers, sur une trame régulière des sols intérieurs. */
export function ceilingLights(level: Level): CeilLight[] {
  const out: CeilLight[] = [];
  for (let y = 1; y < GRID_H - 1; y++)
    for (let x = 1; x < GRID_W - 1; x++) {
      if (y % 3 !== 1 || (x + ((y / 3) | 0) * 2) % 4 !== 2) continue;
      if (tileAt(level, x, y) !== TILE.FLOOR || !isInterior(x, y) || hash2(x, y, 61) < 0.2) continue;
      const paint = level.paint[idx(x, y)];
      out.push({ x: x + 0.5, y: y + 0.5, cool: paint === 3 || paint === 4, flicker: hash2(x, y, 62) < 0.14, shiny: paint === 1 || paint === 3 });
    }
  return out;
}

/** Intensité d'un néon fatigué à l'instant t : il grésille et s'éteint par à-coups. */
function buzz(t: number, seed: number): number {
  const n = Math.sin(Math.floor(t * 11 + seed * 17) * 78.233 + seed) * 43758.5453;
  const f = n - Math.floor(n);
  return f < 0.12 ? 0.15 : f < 0.2 ? 0.6 : 1;
}

/** Plafonniers (lumière additive) ; reflets sur les sols brillants. */
export function drawCeilingLights(ctx: Ctx, lights: CeilLight[], t: number, strength = 1) {
  for (const l of lights) {
    const k = (l.flicker ? buzz(t, l.x * 7 + l.y) : 1) * strength;
    const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, 2.5);
    const c = l.cool ? '190, 220, 255' : '255, 214, 160';
    g.addColorStop(0, `rgba(${c}, ${0.16 * k})`);
    g.addColorStop(0.5, `rgba(${c}, ${0.06 * k})`);
    g.addColorStop(1, `rgba(${c}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(l.x - 2.5, l.y - 2.5, 5, 5);
    if (l.shiny) {
      // Le reflet s'étire vers le bas (le regard vient du sud)
      const r = ctx.createRadialGradient(l.x, l.y + 0.3, 0, l.x, l.y + 0.3, 0.55);
      r.addColorStop(0, `rgba(255, 255, 255, ${0.09 * k})`);
      r.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = r;
      ellipse(ctx, l.x, l.y + 0.3, 0.22, 0.55);
      ctx.fill();
    }
  }
}

/** Lumière qui filtre sous une porte fermée, des deux côtés. */
export function drawDoorGlow(ctx: Ctx, x: number, y: number, horiz: boolean) {
  for (const side of [-1, 1]) {
    const [x0, y0, x1, y1] = horiz ? [x + 0.5, y + 0.5 + side * 0.18, x + 0.5, y + 0.5 + side * 0.55] : [x + 0.5 + side * 0.18, y + 0.5, x + 0.5 + side * 0.55, y + 0.5];
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(255, 210, 150, 0.32)');
    g.addColorStop(1, 'rgba(255, 210, 150, 0)');
    ctx.fillStyle = g;
    if (horiz) ctx.fillRect(x + 0.12, Math.min(y0, y1), 0.76, 0.37);
    else ctx.fillRect(Math.min(x0, x1), y + 0.12, 0.37, 0.76);
  }
}

/** Gyrophare de l'alarme : deux faisceaux rouges qui tournent. `k` : intensité de l'alarme (0..1). */
export function drawBeacon(ctx: Ctx, x: number, y: number, t: number, k: number, phase: number) {
  const a = t * 3.4 + phase;
  for (const off of [0, Math.PI]) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, 4.5);
    g.addColorStop(0, `rgba(255, 40, 60, ${0.3 * k})`);
    g.addColorStop(1, 'rgba(255, 40, 60, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, 4.5, a + off - 0.28, a + off + 0.28);
    ctx.closePath();
    ctx.fill();
  }
  const c = ctx.createRadialGradient(x, y, 0, x, y, 0.6);
  c.addColorStop(0, `rgba(255, 80, 90, ${0.7 * k})`);
  c.addColorStop(1, 'rgba(255, 80, 90, 0)');
  ctx.fillStyle = c;
  circle(ctx, x, y, 0.6);
  ctx.fill();
}

/** Faisceau d'une lampe torche (lumière additive) et la poussière qui y flotte. */
export function drawTorchBeam(ctx: Ctx, x: number, y: number, a: number, range: number, t: number, seed: number, dust = true) {
  const g = ctx.createRadialGradient(x, y, 0.2, x, y, range);
  g.addColorStop(0, 'rgba(255, 244, 220, 0.16)');
  g.addColorStop(0.6, 'rgba(255, 238, 205, 0.07)');
  g.addColorStop(1, 'rgba(255, 238, 205, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, range, a - TORCH_FOV / 2, a + TORCH_FOV / 2);
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < (dust ? 28 : 0); i++) {
    const h1 = hash2(i, seed, 71),
      h2 = hash2(i, seed, 72);
    const d = 0.7 + ((h1 + t * 0.04 * (0.5 + h2)) % 1) * (range * 0.8);
    const da = (h2 - 0.5) * TORCH_FOV * 0.85 + Math.sin(t * 0.7 + i) * 0.05;
    const px = x + Math.cos(a + da) * d,
      py = y + Math.sin(a + da) * d;
    const tw = 0.5 + 0.5 * Math.sin(t * 2.3 + i * 1.7);
    ctx.fillStyle = `rgba(255, 245, 225, ${0.28 * tw * (1 - d / range)})`;
    circle(ctx, px, py, 0.018 + h1 * 0.02);
    ctx.fill();
  }
}

/** Brèche d'un gadget : un trou irrégulier dans le mur (gravats autour), ou une vitre découpée (le carreau manque, éclats). */
export function drawHole(ctx: Ctx, x: number, y: number, glass: boolean, t: number) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  if (glass) {
    ctx.fillStyle = 'rgba(8, 12, 20, 0.9)';
    ctx.fillRect(-0.42, -0.14, 0.84, 0.28);
    ctx.strokeStyle = 'rgba(210, 240, 255, 0.7)';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      ctx.moveTo(Math.cos(a) * 0.1, Math.sin(a) * 0.05);
      ctx.lineTo(Math.cos(a) * 0.4, Math.sin(a) * 0.13);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  // Le trou : bord irrégulier, fond sombre ; gravats de part et d'autre
  ctx.fillStyle = '#0a0d14';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = 0.36 + 0.07 * Math.sin(i * 2.7 + x * 3 + y);
    const px = Math.cos(a) * r * 1.15,
      py = Math.sin(a) * r;
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 0.06;
  ctx.stroke();
  for (let i = 0; i < 7; i++) {
    const a = i * 1.9 + x + y * 0.3;
    const d = 0.45 + (i % 3) * 0.1;
    ctx.fillStyle = i % 2 ? '#4a5162' : '#343a48';
    ctx.fillRect(Math.cos(a) * d - 0.04, Math.sin(a) * d - 0.03, 0.08, 0.06);
  }
  // Un peu de poussière qui retombe, les premières secondes après le perçage (le temps est celui du casse)
  void t;
  ctx.restore();
}
