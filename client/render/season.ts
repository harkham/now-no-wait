// Saisons à l'écran : feuillage des arbres, feuilles mortes, neige et pétales au sol et sur les toits, et ce qui tombe
// du ciel (feuilles, flocons, pétales), de jour comme de nuit. Tout se dessine à partir du registre shared/season.ts.
import { hash2 } from '../../shared/geometry';
import type { SeasonId } from '../../shared/season';
import { circle, ellipse } from './sprites';
import { shade } from './theme';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** Feuillage de jour, par saison : couronne, feuilles sombres, feuilles claires (l'hiver, l'arbre est nu). */
const TREE: Record<SeasonId, [string, string, string]> = {
  summer: ['#3c7044', '#4f8f55', '#33603a'],
  autumn: ['#b35a26', '#d98a34', '#8a4019'],
  winter: ['#4a4038', '#5a4e44', '#3a302a'],
  spring: ['#5f9d55', '#7fbf6e', '#4c8046'],
};
/** Feuilles mortes et pétales : couleurs des taches au sol et des particules. */
const LEAVES = ['#c8692a', '#e09a3a', '#a84a1c', '#d8b040', '#8a3a18'];
const PETALS = ['#ffb7d5', '#ffd0e4', '#ff9fc4', '#ffe4ef'];
/** Voile de couleur sur la rue et le quartier (source-over, très léger). */
const TINT: Record<SeasonId, string | null> = { summer: null, autumn: 'rgba(255, 160, 70, 0.07)', winter: 'rgba(190, 210, 245, 0.1)', spring: 'rgba(255, 200, 230, 0.05)' };

export function seasonTint(season: SeasonId): string | null {
  return TINT[season];
}

/** Couleurs du feuillage, assombries la nuit. */
export function treeColors(season: SeasonId, day: boolean): [string, string, string] {
  const c = TREE[season];
  return day ? c : (c.map((x) => shade(x, -0.55)) as [string, string, string]);
}

/**
 * Un arbre vu de dessus : couronne ronde (quatre saisons), et l'hiver des branches nues saupoudrées de neige.
 * `s` : pixels par case (pour l'ombre portée), `shadow` : opacité et décalage de l'ombre.
 */
export function drawSeasonTree(ctx: Ctx, x: number, y: number, rr: number, s: number, season: SeasonId, day: boolean, shadow: { alpha: number; ox: number; oy: number }) {
  const [c0, c1, c2] = treeColors(season, day);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x - 0.3, y - 0.3, 0.6, 0.6);
  if (season === 'winter') {
    // Tronc et branches nues, un peu de neige sur chaque branche
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${shadow.alpha * 0.6})`;
    ctx.shadowBlur = 0.2 * s;
    ctx.shadowOffsetX = shadow.ox * 0.6 * s;
    ctx.shadowOffsetY = shadow.oy * 0.6 * s;
    ctx.strokeStyle = c0;
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + rr * 5;
      const len = rr * (0.75 + 0.25 * hash2(i, Math.round(x * 7), 5));
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * len * 0.55, y + Math.sin(a) * len * 0.55);
      ctx.lineTo(x + Math.cos(a + 0.6) * len * 0.85, y + Math.sin(a + 0.6) * len * 0.85);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = c1;
    circle(ctx, x, y, 0.12);
    ctx.fill();
    ctx.fillStyle = day ? 'rgba(240, 245, 255, 0.9)' : 'rgba(200, 210, 235, 0.75)';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + rr * 5;
      const len = rr * (0.75 + 0.25 * hash2(i, Math.round(x * 7), 5));
      circle(ctx, x + Math.cos(a) * len * 0.7, y + Math.sin(a) * len * 0.7, 0.045);
      ctx.fill();
    }
    return;
  }
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${shadow.alpha})`;
  ctx.shadowBlur = 0.3 * s;
  ctx.shadowOffsetX = shadow.ox * 0.8 * s;
  ctx.shadowOffsetY = shadow.oy * 0.8 * s;
  ctx.fillStyle = c0;
  circle(ctx, x, y, rr);
  ctx.fill();
  ctx.restore();
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5 + rr * 7;
    ctx.fillStyle = i % 2 ? c1 : c2;
    circle(ctx, x + Math.cos(a) * rr * 0.45, y + Math.sin(a) * rr * 0.45, rr * 0.5);
    ctx.fill();
  }
  ctx.fillStyle = day ? 'rgba(255, 255, 230, 0.16)' : 'rgba(140, 200, 150, 0.12)';
  circle(ctx, x - rr * 0.3, y - rr * 0.3, rr * 0.45);
  ctx.fill();
  if (season === 'spring') {
    // Fleurs sur la couronne
    for (let i = 0; i < 9; i++) {
      const a = hash2(i, Math.round(y * 7), 8) * TAU;
      const d = hash2(i, Math.round(x * 7), 9) * rr * 0.85;
      ctx.fillStyle = PETALS[i % PETALS.length];
      ctx.globalAlpha = day ? 0.95 : 0.6;
      circle(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, 0.06 + 0.03 * (i % 2));
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (season === 'autumn') {
    // Feuilles tombées au pied
    for (let i = 0; i < 8; i++) {
      const a = hash2(i, Math.round(x * 3), 12) * TAU;
      const d = rr * (1.05 + hash2(i, Math.round(y * 3), 13) * 0.6);
      leaf(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, a, 0.09, LEAVES[i % LEAVES.length], day ? 0.85 : 0.5);
    }
  }
}

function leaf(ctx: Ctx, x: number, y: number, a: number, len: number, color: string, alpha: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ellipse(ctx, 0, 0, len, len * 0.45);
  ctx.fill();
  ctx.restore();
}

/**
 * Le sol d'une case de trottoir : neige (hiver), feuilles mortes (automne) ou pétales (printemps). À dessiner après le
 * revêtement et avant la bordure.
 */
export function drawGroundSeason(ctx: Ctx, season: SeasonId, x: number, y: number, day: boolean) {
  if (season === 'summer') return;
  const r = (k: number) => hash2(x, y, 40 + k);
  if (season === 'winter') {
    // Neige tassée, un peu bleutée dans les creux, avec quelques traces de pas
    ctx.fillStyle = day ? 'rgb(226, 232, 242)' : 'rgb(150, 162, 190)';
    ctx.fillRect(x, y, 1.002, 1.002);
    ctx.fillStyle = day ? 'rgba(170, 190, 225, 0.35)' : 'rgba(80, 95, 130, 0.45)';
    for (let i = 0; i < 3; i++) {
      ellipse(ctx, x + r(i) , y + r(i + 3), 0.18 + r(i + 6) * 0.2, 0.08 + r(i + 9) * 0.08);
      ctx.fill();
    }
    if (r(20) < 0.35) {
      ctx.fillStyle = day ? 'rgba(120, 140, 180, 0.35)' : 'rgba(40, 50, 80, 0.5)';
      for (let i = 0; i < 4; i++) ellipse(ctx, x + 0.2 + i * 0.2, y + 0.4 + (i % 2) * 0.14, 0.05, 0.08), ctx.fill();
    }
    return;
  }
  const n = season === 'autumn' ? 6 : 5;
  for (let i = 0; i < n; i++) {
    if (r(i + 30) < 0.35) continue;
    const px = x + r(i), py = y + r(i + 7);
    if (season === 'autumn') leaf(ctx, px, py, r(i + 14) * TAU, 0.08 + r(i + 21) * 0.05, LEAVES[Math.floor(r(i + 28) * LEAVES.length)], day ? 0.9 : 0.55);
    else leaf(ctx, px, py, r(i + 14) * TAU, 0.05, PETALS[Math.floor(r(i + 28) * PETALS.length)], day ? 0.9 : 0.5);
  }
}

/** Neige sur un toit : une couche claire avec des plaques fondues près des bords et des équipements. */
export function drawSnowRoof(ctx: Ctx, x: number, y: number, w: number, h: number, seed: number, day: boolean) {
  ctx.save();
  ctx.fillStyle = day ? 'rgba(228, 234, 244, 0.88)' : 'rgba(150, 165, 195, 0.8)';
  ctx.fillRect(x, y, w, h);
  // Plaques où la neige est plus mince : le toit se devine en dessous, en douceur
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 0.45;
  const n = Math.max(1, Math.floor(w * h * 0.045));
  for (let i = 0; i < n; i++) {
    const px = x + hash2(i, seed, 61) * w,
      py = y + hash2(i, seed, 62) * h;
    ellipse(ctx, px, py, 0.35 + hash2(i, seed, 63) * 0.7, 0.22 + hash2(i, seed, 64) * 0.45);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Et un peu de relief : des congères claires sur les bords
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = day ? 'rgba(255, 255, 255, 0.35)' : 'rgba(200, 215, 240, 0.25)';
  ctx.fillRect(x, y, w, 0.12);
  ctx.fillRect(x, y, 0.12, h);
  ctx.restore();
}

/**
 * Ce qui tombe du ciel, en pixels d'écran (feuilles, flocons, pétales) ; `alpha` suit le toit (on ne le voit que dehors),
 * `low` : moins de particules.
 */
export function drawSeasonFx(ctx: Ctx, season: SeasonId, w: number, h: number, now: number, alpha: number, low: boolean) {
  if (season === 'summer' || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  if (season === 'winter') {
    const n = low ? 60 : 170;
    ctx.fillStyle = 'rgba(245, 248, 255, 0.85)';
    for (let i = 0; i < n; i++) {
      const sway = Math.sin(now * (0.6 + hash2(i, 4, 77) * 0.6) + i) * 18;
      const x = ((hash2(i, 1, 77) * w + now * 14 + sway) % (w + 30) + w + 30) % (w + 30) - 15;
      const y = ((hash2(i, 2, 77) * h + now * (38 + hash2(i, 3, 77) * 55)) % (h + 30)) - 15;
      circle(ctx, x, y, 1 + hash2(i, 5, 77) * 2.2);
      ctx.fill();
    }
  } else {
    const n = low ? 14 : season === 'autumn' ? 42 : 34;
    const colors = season === 'autumn' ? LEAVES : PETALS;
    for (let i = 0; i < n; i++) {
      const sway = Math.sin(now * (0.8 + hash2(i, 4, 78) * 0.7) + i * 2) * 26;
      const x = ((hash2(i, 1, 78) * w + now * (22 + hash2(i, 6, 78) * 20) + sway) % (w + 60) + w + 60) % (w + 60) - 30;
      const y = ((hash2(i, 2, 78) * h + now * (45 + hash2(i, 3, 78) * 45)) % (h + 40)) - 20;
      const a = now * (1.5 + hash2(i, 7, 78)) + i;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.fillStyle = colors[i % colors.length];
      const len = season === 'autumn' ? 4 + hash2(i, 8, 78) * 3 : 3 + hash2(i, 8, 78) * 2;
      ellipse(ctx, 0, 0, len, len * 0.45 * Math.abs(Math.cos(a * 0.7)) + 0.6);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}
