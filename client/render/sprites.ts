// Sprites procéduraux (style « scène éclairée »). Toutes les coordonnées sont en cases.
import { hash2, rng } from '../../shared/geometry';
import type { VehicleId } from '../../shared/cosmetics';
import type { GuardRole } from '../../shared/types';
import { C, hexA, LOOKS, shade, type Look } from './theme';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.0001, rx), Math.max(0.0001, ry), rot, 0, TAU);
}

/**
 * Emoji centré en (x, y), haut de `size` cases. Les emoji en couleur ne s'affichent pas avec une police de moins d'un
 * pixel (le monde est en cases) : on les écrit en pixels, à une échelle réduite.
 */
export function emoji(ctx: Ctx, ch: string, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 32, size / 32);
  ctx.font = '32px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, 0, 2);
  ctx.restore();
}

export function circle(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.0001, r), 0, TAU);
}

export function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

/** Symbole de circuit : 0 ▲, 1 ●, 2 ■ */
export function drawSymbol(ctx: Ctx, ch: number, x: number, y: number, s: number) {
  ctx.beginPath();
  if (ch === 0) {
    ctx.moveTo(x, y - s * 0.62);
    ctx.lineTo(x + s * 0.58, y + s * 0.42);
    ctx.lineTo(x - s * 0.58, y + s * 0.42);
    ctx.closePath();
  } else if (ch === 1) ctx.arc(x, y, s * 0.5, 0, TAU);
  else ctx.rect(x - s * 0.44, y - s * 0.44, s * 0.88, s * 0.88);
}

// ── Personnages ─────────────────────────────────────────────

export interface CharOpts {
  walk: number;
  moving: boolean;
  carry: number; // 0 rien, 1 diamant, 2+ objet de valeur (type+2), 10+ outil (type+10)
  arrested: boolean;
  t: number;
  alpha?: number;
}

function drawFeet(ctx: Ctx, step: number, color: string) {
  ctx.fillStyle = color;
  ellipse(ctx, 0.05 + step * 0.11, -0.12, 0.085, 0.058);
  ctx.fill();
  ellipse(ctx, 0.05 - step * 0.11, 0.12, 0.085, 0.058);
  ctx.fill();
}

function drawHat(ctx: Ctx, look: Look) {
  const hx = 0.03;
  switch (look.hat) {
    case 'beanie': {
      ctx.fillStyle = look.c1;
      circle(ctx, hx, 0, 0.17);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 0.018;
      for (const r of [0.07, 0.12]) {
        circle(ctx, hx, 0, r);
        ctx.stroke();
      }
      ctx.fillStyle = look.c2;
      circle(ctx, hx - 0.01, 0, 0.055);
      ctx.fill();
      break;
    }
    case 'cap': {
      ctx.fillStyle = look.c2;
      ellipse(ctx, hx + 0.15, 0, 0.09, 0.13);
      ctx.fill();
      ctx.fillStyle = look.c1;
      circle(ctx, hx, 0, 0.16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 0.015;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx + Math.cos(a) * 0.15, Math.sin(a) * 0.15);
        ctx.stroke();
      }
      ctx.fillStyle = look.c2;
      circle(ctx, hx, 0, 0.025);
      ctx.fill();
      break;
    }
    case 'beret': {
      ctx.fillStyle = look.c1;
      ellipse(ctx, hx - 0.02, 0.03, 0.19, 0.18);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ellipse(ctx, hx - 0.05, -0.02, 0.09, 0.07);
      ctx.fill();
      ctx.fillStyle = look.c2;
      circle(ctx, hx - 0.02, 0.03, 0.025);
      ctx.fill();
      break;
    }
    case 'balaclava': {
      ctx.fillStyle = look.c1;
      circle(ctx, hx, 0, 0.165);
      ctx.fill();
      ctx.fillStyle = look.c2;
      rrect(ctx, hx + 0.08, -0.1, 0.07, 0.2, 0.03);
      ctx.fill();
      ctx.fillStyle = '#fff';
      circle(ctx, hx + 0.12, -0.05, 0.022);
      ctx.fill();
      circle(ctx, hx + 0.12, 0.05, 0.022);
      ctx.fill();
      break;
    }
    case 'fedora': {
      ctx.fillStyle = shade(look.c1, -0.25);
      circle(ctx, hx, 0, 0.235);
      ctx.fill();
      ctx.fillStyle = look.c2;
      circle(ctx, hx, 0, 0.145);
      ctx.fill();
      ctx.fillStyle = look.c1;
      ellipse(ctx, hx, 0, 0.12, 0.13);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.moveTo(hx - 0.1, 0);
      ctx.lineTo(hx + 0.1, 0);
      ctx.stroke();
      break;
    }
    case 'bandana': {
      ctx.fillStyle = look.c1;
      circle(ctx, hx, 0, 0.165);
      ctx.fill();
      ctx.fillStyle = look.c2;
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9;
        circle(ctx, hx + Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0.016);
        ctx.fill();
      }
      ctx.fillStyle = look.c1;
      ellipse(ctx, hx - 0.2, -0.05, 0.07, 0.03, 0.4);
      ctx.fill();
      ellipse(ctx, hx - 0.2, 0.05, 0.07, 0.03, -0.4);
      ctx.fill();
      break;
    }
    case 'headphones': {
      ctx.fillStyle = '#2a1d16';
      circle(ctx, hx, 0, 0.16);
      ctx.fill();
      ctx.strokeStyle = look.c2;
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.moveTo(hx - 0.02, -0.17);
      ctx.quadraticCurveTo(hx - 0.06, 0, hx - 0.02, 0.17);
      ctx.stroke();
      ctx.fillStyle = look.c1;
      for (const s of [-1, 1]) {
        ellipse(ctx, hx - 0.01, s * 0.18, 0.07, 0.05);
        ctx.fill();
      }
      break;
    }
    case 'tophat': {
      ctx.fillStyle = look.c1;
      circle(ctx, hx, 0, 0.21);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 0.015;
      circle(ctx, hx, 0, 0.2);
      ctx.stroke();
      ctx.fillStyle = look.c2;
      circle(ctx, hx, 0, 0.14);
      ctx.fill();
      ctx.fillStyle = shade(look.c1, 0.12);
      circle(ctx, hx, 0, 0.12);
      ctx.fill();
      break;
    }
  }
}

export function drawRobber(ctx: Ctx, x: number, y: number, a: number, teamColor: string, lookIdx: number, o: CharOpts) {
  const look = LOOKS[lookIdx % LOOKS.length];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1.2, 1.2);
  if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ellipse(ctx, 0.05, 0.08, 0.34, 0.3);
  ctx.fill();
  ctx.rotate(a);
  const step = o.moving ? Math.sin(o.walk) : 0;
  const bob = o.moving ? Math.abs(Math.cos(o.walk)) * 0.012 : 0;
  drawFeet(ctx, step, '#101217');
  // Sac à dos
  ctx.fillStyle = shade(teamColor, -0.55);
  rrect(ctx, -0.31, -0.15, 0.17, 0.3, 0.06);
  ctx.fill();
  ctx.fillStyle = shade(teamColor, -0.35);
  rrect(ctx, -0.28, -0.11, 0.08, 0.22, 0.03);
  ctx.fill();
  // Torse
  const g = ctx.createRadialGradient(0.04, -0.04, 0.02, 0, 0, 0.32);
  g.addColorStop(0, shade(teamColor, 0.18));
  g.addColorStop(0.7, teamColor);
  g.addColorStop(1, shade(teamColor, -0.35));
  ctx.fillStyle = g;
  ellipse(ctx, 0, 0, 0.19 + bob, 0.3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 0.02;
  ctx.stroke();
  // Fermeture éclair
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.moveTo(0.18, 0);
  ctx.lineTo(0.1, 0);
  ctx.stroke();
  // Bras / gants
  ctx.fillStyle = '#1a1c22';
  if (o.arrested) {
    circle(ctx, -0.2, -0.07, 0.065);
    ctx.fill();
    circle(ctx, -0.2, 0.07, 0.065);
    ctx.fill();
    ctx.strokeStyle = '#c9ced8';
    ctx.lineWidth = 0.022;
    circle(ctx, -0.22, -0.06, 0.045);
    ctx.stroke();
    circle(ctx, -0.22, 0.06, 0.045);
    ctx.stroke();
  } else {
    const sw = o.moving ? Math.sin(o.walk) * 0.07 : 0;
    const hold = o.carry ? 0.14 : 0;
    circle(ctx, 0.06 - sw + hold, -0.27 + hold * 0.6, 0.068);
    ctx.fill();
    circle(ctx, 0.06 + sw + hold, 0.27 - hold * 0.6, 0.068);
    ctx.fill();
  }
  // Tête
  ctx.fillStyle = look.skin;
  circle(ctx, 0.03, 0, 0.155);
  ctx.fill();
  drawHat(ctx, look);
  // Objet porté
  if (o.carry === 1) {
    ctx.save();
    ctx.translate(0.3, 0);
    ctx.rotate(-a);
    drawDiamond(ctx, 0, 0, 0.2, o.t);
    ctx.restore();
  } else if (o.carry >= 10) {
    ctx.save();
    ctx.translate(0.3, 0);
    drawTool(ctx, o.carry - 10, 0, 0, 0.36, o.t);
    ctx.restore();
  } else if (o.carry >= 2) {
    ctx.save();
    ctx.translate(0.31, 0);
    ctx.rotate(Math.PI / 2);
    drawValuableItem(ctx, o.carry - 2, 0, 0, 0.42, 7);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Garde vu de dessus. `role` (règles avancées) : le chef (casquette rouge à galon doré, plus massif), l'employé de
 * nuit (blouse, balai), l'opérateur vidéo (casque audio). Le chien a son propre dessin (drawDog).
 */
export function drawGuard(ctx: Ctx, x: number, y: number, a: number, o: { walk: number; moving: boolean; t: number; alarm: boolean; role?: GuardRole }) {
  if (o.role === 'staff') return drawStaff(ctx, x, y, a, o);
  const chief = o.role === 'chief';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(chief ? 1.38 : 1.2, chief ? 1.38 : 1.2);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ellipse(ctx, 0.05, 0.08, 0.36, 0.31);
  ctx.fill();
  ctx.rotate(a);
  const step = o.moving ? Math.sin(o.walk) : 0;
  drawFeet(ctx, step, '#0b0d12');
  const g = ctx.createRadialGradient(0.04, -0.05, 0.02, 0, 0, 0.34);
  g.addColorStop(0, '#46598a');
  g.addColorStop(0.7, '#2b3a63');
  g.addColorStop(1, '#18213c');
  ctx.fillStyle = g;
  ellipse(ctx, 0, 0, 0.2, 0.32);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 0.02;
  ctx.stroke();
  // Épaulettes
  ctx.fillStyle = '#d6b45a';
  rrect(ctx, -0.06, -0.3, 0.12, 0.05, 0.02);
  ctx.fill();
  rrect(ctx, -0.06, 0.25, 0.12, 0.05, 0.02);
  ctx.fill();
  // Bras + lampe torche
  const sw = o.moving ? Math.sin(o.walk) * 0.06 : 0;
  ctx.fillStyle = '#20293f';
  circle(ctx, 0.05 - sw, -0.28, 0.07);
  ctx.fill();
  circle(ctx, 0.2, 0.2, 0.07);
  ctx.fill();
  ctx.fillStyle = '#30343d';
  rrect(ctx, 0.2, 0.16, 0.2, 0.08, 0.03);
  ctx.fill();
  ctx.fillStyle = '#fff4c2';
  rrect(ctx, 0.37, 0.155, 0.04, 0.09, 0.02);
  ctx.fill();
  // Casquette (le chef : rouge sombre, galon doré)
  ctx.fillStyle = chief ? '#3a0e14' : '#0f1424';
  ellipse(ctx, 0.17, 0, 0.1, 0.14);
  ctx.fill();
  ctx.fillStyle = chief ? '#7a1a26' : '#1d2744';
  circle(ctx, 0.03, 0, 0.165);
  ctx.fill();
  ctx.strokeStyle = chief ? '#e8c65a' : 'rgba(255,255,255,0.1)';
  ctx.lineWidth = chief ? 0.03 : 0.015;
  circle(ctx, 0.03, 0, 0.12);
  ctx.stroke();
  const blink = o.alarm && Math.floor(o.t * 6) % 2 === 0;
  ctx.fillStyle = blink ? '#ff3b4e' : '#e8c65a';
  circle(ctx, 0.14, 0, chief ? 0.05 : 0.035);
  ctx.fill();
  // Opérateur vidéo : casque audio
  if (o.role === 'monitor') {
    ctx.strokeStyle = '#d8dde8';
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.arc(0.03, 0, 0.17, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();
    ctx.fillStyle = '#d8dde8';
    circle(ctx, 0.03, -0.17, 0.045);
    ctx.fill();
    circle(ctx, 0.03, 0.17, 0.045);
    ctx.fill();
  }
  ctx.restore();
}

/** Employé de nuit : blouse bleu-vert, cheveux, balai à la main. */
function drawStaff(ctx: Ctx, x: number, y: number, a: number, o: { walk: number; moving: boolean; t: number }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1.15, 1.15);
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ellipse(ctx, 0.05, 0.08, 0.34, 0.29);
  ctx.fill();
  ctx.rotate(a);
  const step = o.moving ? Math.sin(o.walk) : 0;
  drawFeet(ctx, step, '#2a2620');
  ctx.fillStyle = '#3f7f80';
  ellipse(ctx, 0, 0, 0.19, 0.3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 0.02;
  ctx.stroke();
  // Balai
  ctx.strokeStyle = '#a07a4a';
  ctx.lineWidth = 0.04;
  ctx.beginPath();
  ctx.moveTo(-0.05, 0.26);
  ctx.lineTo(0.42, 0.18);
  ctx.stroke();
  ctx.fillStyle = '#d8c070';
  rrect(ctx, 0.4, 0.1, 0.08, 0.18, 0.03);
  ctx.fill();
  ctx.fillStyle = '#2f6566';
  circle(ctx, 0.04, -0.26, 0.065);
  ctx.fill();
  circle(ctx, 0.04, 0.26, 0.065);
  ctx.fill();
  // Tête
  ctx.fillStyle = '#e0b48c';
  circle(ctx, 0.03, 0, 0.14);
  ctx.fill();
  ctx.fillStyle = '#5a3b22';
  ctx.beginPath();
  ctx.arc(0.0, 0, 0.145, Math.PI * 0.55, Math.PI * 1.45);
  ctx.fill();
  ctx.restore();
}

/** Chien de garde, vu de dessus : il trottine, la queue remue. */
export function drawDog(ctx: Ctx, x: number, y: number, a: number, o: { walk: number; moving: boolean; t: number; alarm: boolean }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ellipse(ctx, 0.04, 0.07, 0.42, 0.2);
  ctx.fill();
  ctx.rotate(a);
  const step = o.moving ? Math.sin(o.walk * 1.4) : 0;
  // Pattes
  ctx.fillStyle = '#3a2614';
  for (const [px, py, k] of [
    [0.18, -0.12, 1],
    [0.18, 0.12, -1],
    [-0.17, -0.12, -1],
    [-0.17, 0.12, 1],
  ] as const) {
    ellipse(ctx, px + step * 0.06 * k, py, 0.06, 0.04);
    ctx.fill();
  }
  // Queue
  const wag = Math.sin(o.t * (o.moving ? 14 : 6)) * 0.35;
  ctx.strokeStyle = '#6b4520';
  ctx.lineWidth = 0.06;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.26, 0);
  ctx.quadraticCurveTo(-0.38, wag * 0.5, -0.44, wag);
  ctx.stroke();
  // Corps
  const g = ctx.createRadialGradient(0.02, -0.04, 0.02, 0, 0, 0.3);
  g.addColorStop(0, '#9a6a36');
  g.addColorStop(1, '#5e3a1a');
  ctx.fillStyle = g;
  ellipse(ctx, 0, 0, 0.3, 0.14);
  ctx.fill();
  // Dos plus sombre
  ctx.fillStyle = 'rgba(30, 18, 8, 0.55)';
  ellipse(ctx, -0.04, 0, 0.18, 0.07);
  ctx.fill();
  // Tête, museau, oreilles
  ctx.fillStyle = '#7a4e24';
  circle(ctx, 0.3, 0, 0.1);
  ctx.fill();
  ctx.fillStyle = '#c99a62';
  ellipse(ctx, 0.41, 0, 0.06, 0.045);
  ctx.fill();
  ctx.fillStyle = '#1a1008';
  circle(ctx, 0.46, 0, 0.022);
  ctx.fill();
  ctx.fillStyle = '#3a2410';
  ellipse(ctx, 0.27, -0.09, 0.05, 0.03, -0.5);
  ctx.fill();
  ellipse(ctx, 0.27, 0.09, 0.05, 0.03, 0.5);
  ctx.fill();
  // Collier (rouge clignotant en alerte)
  ctx.strokeStyle = o.alarm && Math.floor(o.t * 6) % 2 === 0 ? '#ff3b4e' : '#d23a3a';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  ctx.moveTo(0.21, -0.08);
  ctx.lineTo(0.21, 0.08);
  ctx.stroke();
  ctx.restore();
}

/** Outil posé ou porté : 0 perceuse (jaune), 1 charge explosive (bâtons rouges et minuteur). */
export function drawTool(ctx: Ctx, type: number, x: number, y: number, s: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 0.4, s / 0.4);
  if (type === 0) {
    ctx.fillStyle = '#f2b632';
    rrect(ctx, -0.18, -0.09, 0.26, 0.18, 0.05);
    ctx.fill();
    ctx.fillStyle = '#2a2d36';
    rrect(ctx, -0.14, 0.05, 0.08, 0.16, 0.03);
    ctx.fill();
    ctx.fillStyle = '#b8bec8';
    ctx.fillRect(0.08, -0.025, 0.16, 0.05);
    ctx.fillStyle = '#7d838e';
    for (let k = 0; k < 3; k++) ctx.fillRect(0.11 + k * 0.045, -0.035, 0.015, 0.07);
  } else {
    ctx.fillStyle = '#c8302c';
    for (let k = -1; k <= 1; k++) {
      rrect(ctx, -0.17, k * 0.07 - 0.03, 0.34, 0.06, 0.025);
      ctx.fill();
    }
    ctx.fillStyle = '#2a2d36';
    ctx.fillRect(-0.06, -0.13, 0.12, 0.26);
    const on = Math.floor(t * 3) % 2 === 0;
    ctx.fillStyle = on ? '#ff4040' : '#5a1818';
    circle(ctx, 0, 0, 0.035);
    ctx.fill();
  }
  ctx.restore();
}

/** Verrière, vue d'en dessous : une dalle de verre au plafond et la corde qui pend. */
export function drawSkylight(ctx: Ctx, x: number, y: number, t: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(150, 200, 255, 0.16)';
  ctx.fillRect(x + 0.06, y + 0.06, 0.88, 0.88);
  ctx.strokeStyle = 'rgba(190, 225, 255, 0.55)';
  ctx.lineWidth = 0.04;
  ctx.strokeRect(x + 0.06, y + 0.06, 0.88, 0.88);
  ctx.beginPath();
  ctx.moveTo(x + 0.5, y + 0.06);
  ctx.lineTo(x + 0.5, y + 0.94);
  ctx.moveTo(x + 0.06, y + 0.5);
  ctx.lineTo(x + 0.94, y + 0.5);
  ctx.stroke();
  // Corde
  const sw = Math.sin(t * 1.3) * 0.05;
  ctx.strokeStyle = '#c9a46a';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, y + 0.5);
  ctx.quadraticCurveTo(x + 0.55 + sw, y + 0.68, x + 0.5 + sw * 2, y + 0.86);
  ctx.stroke();
  ctx.restore();
}

/**
 * Leurre déguisé : 0 mamie (perruque bouclée, sac à main), 1 femme de ménage (seau), 2 touriste
 * (chapeau de paille, appareil photo), 3 livreur (casquette, carton de pizza).
 */
export function drawDisguised(ctx: Ctx, x: number, y: number, a: number, kind: number, dress: string, hair: string, o: CharOpts) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1.2, 1.2);
  if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ellipse(ctx, 0.05, 0.08, 0.36, 0.32);
  ctx.fill();
  ctx.rotate(a);
  const step = o.moving ? Math.sin(o.walk) : 0;
  drawFeet(ctx, step, kind === 0 ? '#6b3b2a' : '#101217');
  // Robe ou blouse, un peu évasée
  const g = ctx.createRadialGradient(0.03, -0.04, 0.02, 0, 0, 0.36);
  g.addColorStop(0, shade(dress, 0.2));
  g.addColorStop(0.7, dress);
  g.addColorStop(1, shade(dress, -0.35));
  ctx.fillStyle = g;
  ellipse(ctx, -0.02, 0, 0.24, 0.32);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 0.02;
  ctx.stroke();
  // Motif (fleurs pour la mamie, chemise hawaïenne pour le touriste)
  if (kind === 0 || kind === 2) {
    ctx.fillStyle = kind === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(40,160,120,0.7)';
    for (const [fx, fy] of [
      [-0.1, -0.15],
      [0.06, 0.12],
      [-0.12, 0.14],
      [0.1, -0.1],
    ]) {
      circle(ctx, fx, fy, 0.035);
      ctx.fill();
    }
  }
  // Bras et accessoire
  const sw = o.moving ? Math.sin(o.walk) * 0.07 : 0;
  ctx.fillStyle = '#e8b890';
  circle(ctx, 0.06 - sw, -0.28, 0.06);
  ctx.fill();
  circle(ctx, 0.06 + sw, 0.28, 0.06);
  ctx.fill();
  if (kind === 0) {
    ctx.fillStyle = '#3a2418';
    rrect(ctx, 0.02 + sw, 0.3, 0.16, 0.12, 0.03);
    ctx.fill();
  } else if (kind === 1) {
    ctx.fillStyle = '#4d9dff';
    circle(ctx, 0.12 + sw, 0.36, 0.09);
    ctx.fill();
    ctx.fillStyle = 'rgba(200,230,255,0.7)';
    circle(ctx, 0.12 + sw, 0.36, 0.06);
    ctx.fill();
  } else if (kind === 2) {
    ctx.fillStyle = '#222';
    rrect(ctx, 0.2, -0.08, 0.1, 0.16, 0.02);
    ctx.fill();
    ctx.fillStyle = '#8fd8ff';
    circle(ctx, 0.3, 0, 0.035);
    ctx.fill();
  } else {
    ctx.fillStyle = '#e0c08a';
    rrect(ctx, 0.14, -0.2, 0.3, 0.4, 0.02);
    ctx.fill();
    ctx.strokeStyle = '#b8904e';
    ctx.lineWidth = 0.015;
    ctx.stroke();
    ctx.fillStyle = '#c0392b';
    circle(ctx, 0.29, 0, 0.06);
    ctx.fill();
  }
  // Tête et coiffure
  ctx.fillStyle = '#f0c8a0';
  circle(ctx, 0.03, 0, 0.15);
  ctx.fill();
  ctx.fillStyle = hair;
  if (kind === 0) {
    for (let i = 0; i < 8; i++) {
      const an = (i / 8) * TAU;
      circle(ctx, 0.0 + Math.cos(an) * 0.13, Math.sin(an) * 0.13, 0.075);
      ctx.fill();
    }
    circle(ctx, -0.02, 0, 0.12);
    ctx.fill();
  } else if (kind === 1) {
    circle(ctx, -0.02, 0, 0.14);
    ctx.fill();
    circle(ctx, -0.16, 0, 0.07);
    ctx.fill();
  } else if (kind === 2) {
    ctx.fillStyle = '#e8d08a';
    circle(ctx, 0.02, 0, 0.26);
    ctx.fill();
    ctx.fillStyle = '#c8a860';
    circle(ctx, 0.02, 0, 0.14);
    ctx.fill();
    ctx.fillStyle = '#d8453a';
    ctx.fillRect(-0.12, -0.14, 0.03, 0.28);
  } else {
    ctx.fillStyle = '#c0392b';
    circle(ctx, 0.0, 0, 0.16);
    ctx.fill();
    ellipse(ctx, 0.17, 0, 0.1, 0.13);
    ctx.fill();
  }
  ctx.restore();
}

/** Console du local technique : bureau et mur d'écrans de surveillance. */
export function drawConsole(ctx: Ctx, x: number, y: number, t: number, active: boolean) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  rrect(ctx, -0.44, -0.36, 0.94, 0.8, 0.06);
  ctx.fill();
  ctx.fillStyle = '#2a2f3a';
  rrect(ctx, -0.46, -0.4, 0.92, 0.8, 0.06);
  ctx.fill();
  // Quatre écrans
  for (let i = 0; i < 4; i++) {
    const sx = -0.4 + (i % 2) * 0.42,
      sy = -0.34 + Math.floor(i / 2) * 0.3;
    ctx.fillStyle = '#05080e';
    rrect(ctx, sx, sy, 0.38, 0.26, 0.02);
    ctx.fill();
    const flick = 0.55 + 0.25 * Math.sin(t * 3 + i * 1.7);
    ctx.fillStyle = active ? `rgba(120, 255, 170, ${flick})` : `rgba(90, 170, 255, ${flick * 0.6})`;
    rrect(ctx, sx + 0.03, sy + 0.03, 0.32, 0.2, 0.015);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(sx + 0.05, sy + 0.05 + ((t * 0.3 + i * 0.1) % 1) * 0.16, 0.28, 0.015);
  }
  ctx.fillStyle = '#ff3b4e';
  circle(ctx, 0.36, 0.3, 0.03 + 0.01 * Math.sin(t * 4));
  ctx.fill();
  ctx.restore();
}

/** Garde à terre, étendu au sol : assommé, des étoiles tournent au-dessus de sa tête ; neutralisé (`dead`), une tête de mort flotte immobile. */
export function drawBody(ctx: Ctx, x: number, y: number, a: number, t: number, dead = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a + Math.PI / 2);
  ctx.scale(1, 0.8);
  drawGuard(ctx, 0, 0, 0, { walk: 0, moving: false, t, alarm: false });
  ctx.restore();
  if (dead) {
    drawSkull(ctx, x, y - 0.42 + Math.sin(t * 1.5) * 0.02);
    return;
  }
  ctx.fillStyle = '#ffe07a';
  for (let i = 0; i < 3; i++) {
    const an = t * 3 + (i * Math.PI * 2) / 3;
    ctx.save();
    ctx.translate(x + Math.cos(an) * 0.28, y - 0.35 + Math.sin(an) * 0.1);
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 ? 0.035 : 0.08;
      const b = (k * Math.PI) / 5 - Math.PI / 2;
      ctx.lineTo(Math.cos(b) * r, Math.sin(b) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

/** Petite tête de mort : crâne, mâchoire, orbites et nez. */
function drawSkull(ctx: Ctx, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#f2eee4';
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 0.015;
  ctx.beginPath();
  ctx.arc(0, -0.02, 0.1, Math.PI * 0.8, Math.PI * 2.2);
  ctx.lineTo(0.055, 0.09);
  ctx.lineTo(-0.055, 0.09);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1b1d24';
  circle(ctx, -0.04, 0.0, 0.028);
  ctx.fill();
  circle(ctx, 0.04, 0.0, 0.028);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 0.03);
  ctx.lineTo(-0.013, 0.055);
  ctx.lineTo(0.013, 0.055);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-0.03, 0.07, 0.008, 0.02);
  ctx.fillRect(-0.004, 0.07, 0.008, 0.02);
  ctx.fillRect(0.022, 0.07, 0.008, 0.02);
  ctx.restore();
}

// ── Objets précieux ───────────────────────────────────────

export function drawDiamond(ctx: Ctx, x: number, y: number, s: number, t: number, glow = true) {
  ctx.save();
  ctx.translate(x, y);
  if (glow) {
    const pulse = 0.75 + 0.25 * Math.sin(t * 3);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 2.4);
    g.addColorStop(0, hexA(C.diamond, 0.55 * pulse));
    g.addColorStop(1, hexA(C.diamond, 0));
    ctx.fillStyle = g;
    circle(ctx, 0, 0, s * 2.4);
    ctx.fill();
  }
  // Taille brillant vue de dessus : octogone à facettes.
  const n = 8;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + Math.PI / 8;
    pts.push([Math.cos(a) * s, Math.sin(a) * s]);
  }
  const g2 = ctx.createLinearGradient(-s, -s, s, s);
  g2.addColorStop(0, '#f2feff');
  g2.addColorStop(0.5, '#7fe6ff');
  g2.addColorStop(1, '#2a8fd6');
  ctx.fillStyle = g2;
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = s * 0.07;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(20,90,150,0.55)';
  ctx.lineWidth = s * 0.05;
  const inner: [number, number][] = pts.map(([px, py]) => [px * 0.5, py * 0.5]);
  ctx.beginPath();
  inner.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.moveTo(pts[i][0], pts[i][1]);
    ctx.lineTo(inner[i][0], inner[i][1]);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.moveTo(inner[5][0], inner[5][1]);
  ctx.lineTo(inner[6][0], inner[6][1]);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
  // Éclat
  const sp = (Math.sin(t * 2.3) + 1) / 2;
  ctx.strokeStyle = `rgba(255,255,255,${0.4 + sp * 0.6})`;
  ctx.lineWidth = s * 0.06;
  const k = s * (0.5 + sp * 0.5);
  ctx.beginPath();
  ctx.moveTo(-s * 0.35 - k, -s * 0.35);
  ctx.lineTo(-s * 0.35 + k, -s * 0.35);
  ctx.moveTo(-s * 0.35, -s * 0.35 - k);
  ctx.lineTo(-s * 0.35, -s * 0.35 + k);
  ctx.stroke();
  ctx.restore();
}

/** Objet de valeur seul (tableau, lingots, vase). */
export function drawValuableItem(ctx: Ctx, type: number, x: number, y: number, s: number, seed: number) {
  ctx.save();
  ctx.translate(x, y);
  if (type === 0) {
    const w = s,
      h = s * 0.74;
    ctx.fillStyle = '#b8862b';
    rrect(ctx, -w / 2, -h / 2, w, h, s * 0.04);
    ctx.fill();
    ctx.strokeStyle = '#f5d47a';
    ctx.lineWidth = s * 0.05;
    ctx.stroke();
    const r = rng(seed * 77 + 3);
    const pal = ['#2d6cdf', '#f25f5c', '#ffe066', '#247ba0', '#70c1b3', '#ff9f1c', '#9b5de5'];
    ctx.fillStyle = '#f3ead2';
    ctx.fillRect(-w / 2 + s * 0.1, -h / 2 + s * 0.1, w - s * 0.2, h - s * 0.2);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = pal[Math.floor(r() * pal.length)];
      const bx = -w / 2 + s * 0.1 + r() * (w - s * 0.35),
        by = -h / 2 + s * 0.1 + r() * (h - s * 0.35);
      if (r() < 0.5) {
        circle(ctx, bx + s * 0.08, by + s * 0.08, s * (0.05 + r() * 0.08));
        ctx.fill();
      } else ctx.fillRect(bx, by, s * (0.1 + r() * 0.2), s * (0.06 + r() * 0.14));
    }
  } else if (type === 1) {
    const bw = s * 0.46,
      bh = s * 0.2;
    const pos: [number, number][] = [
      [-bw * 0.52, bh * 0.55],
      [bw * 0.52, bh * 0.55],
      [0, -bh * 0.45],
    ];
    for (const [px, py] of pos) {
      const g = ctx.createLinearGradient(px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2);
      g.addColorStop(0, '#fff1a8');
      g.addColorStop(0.45, '#f2c230');
      g.addColorStop(1, '#a8740f');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(px - bw / 2, py + bh / 2);
      ctx.lineTo(px + bw / 2, py + bh / 2);
      ctx.lineTo(px + bw / 2 - bh * 0.3, py - bh / 2);
      ctx.lineTo(px - bw / 2 + bh * 0.3, py - bh / 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(90,60,0,0.6)';
      ctx.lineWidth = s * 0.02;
      ctx.stroke();
    }
  } else {
    const r = s * 0.36;
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#cfd8ea');
    ctx.fillStyle = g;
    circle(ctx, 0, 0, r);
    ctx.fill();
    ctx.strokeStyle = '#1f4fb3';
    ctx.lineWidth = s * 0.035;
    circle(ctx, 0, 0, r * 0.72);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.14, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = '#10204a';
    circle(ctx, 0, 0, r * 0.28);
    ctx.fill();
  }
  ctx.restore();
}

export function drawValuableOnPedestal(ctx: Ctx, type: number, x: number, y: number, seed: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  rrect(ctx, -0.36, -0.3, 0.8, 0.72, 0.08);
  ctx.fill();
  const g = ctx.createLinearGradient(-0.4, -0.4, 0.4, 0.4);
  g.addColorStop(0, '#3a3f4c');
  g.addColorStop(1, '#1f222b');
  ctx.fillStyle = g;
  rrect(ctx, -0.4, -0.36, 0.8, 0.72, 0.08);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,140,0.35)';
  ctx.lineWidth = 0.02;
  ctx.stroke();
  const pulse = 0.5 + 0.5 * Math.sin(t * 2 + seed);
  const gg = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.55);
  gg.addColorStop(0, `rgba(255, 214, 110, ${0.18 + pulse * 0.1})`);
  gg.addColorStop(1, 'rgba(255, 214, 110, 0)');
  ctx.fillStyle = gg;
  circle(ctx, 0, 0, 0.55);
  ctx.fill();
  drawValuableItem(ctx, type, 0, 0, 0.56, seed);
  ctx.restore();
}

export function drawKeycard(ctx: Ctx, x: number, y: number, color: string, t: number) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 2.5) * 0.03);
  ctx.scale(1.25, 1.25);
  ctx.rotate(-0.35);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.45);
  g.addColorStop(0, hexA(color, 0.35));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  circle(ctx, 0, 0, 0.45);
  ctx.fill();
  ctx.fillStyle = '#f4f6fb';
  rrect(ctx, -0.2, -0.13, 0.4, 0.26, 0.04);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect(-0.2, -0.13, 0.4, 0.08);
  ctx.fillStyle = '#d8b24a';
  rrect(ctx, -0.14, -0.01, 0.1, 0.08, 0.015);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0.02, 0.02, 0.13, 0.025);
  ctx.fillRect(0.02, 0.06, 0.09, 0.025);
  ctx.restore();
}

/** Clé du coffre : une grosse clé en laiton (anneau, tige, panneton), pour ne pas la confondre avec un badge. */
export function drawVaultKey(ctx: Ctx, x: number, y: number, t: number) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 2.5) * 0.03);
  ctx.scale(1.25, 1.25);
  ctx.rotate(-0.6);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.45);
  g.addColorStop(0, 'rgba(255, 204, 77, 0.35)');
  g.addColorStop(1, 'rgba(255, 204, 77, 0)');
  ctx.fillStyle = g;
  circle(ctx, 0, 0, 0.45);
  ctx.fill();
  const brass = ctx.createLinearGradient(0, -0.1, 0, 0.1);
  brass.addColorStop(0, '#ffe08a');
  brass.addColorStop(1, '#b8872a');
  ctx.fillStyle = brass;
  ctx.strokeStyle = '#6e4d12';
  ctx.lineWidth = 0.02;
  // Anneau
  ctx.beginPath();
  ctx.arc(-0.17, 0, 0.1, 0, Math.PI * 2);
  ctx.arc(-0.17, 0, 0.045, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  ctx.stroke();
  // Tige et panneton à dents
  ctx.beginPath();
  ctx.moveTo(-0.075, -0.025);
  ctx.lineTo(0.25, -0.025);
  ctx.lineTo(0.25, 0.1);
  ctx.lineTo(0.21, 0.1);
  ctx.lineTo(0.21, 0.06);
  ctx.lineTo(0.17, 0.06);
  ctx.lineTo(0.17, 0.11);
  ctx.lineTo(0.12, 0.11);
  ctx.lineTo(0.12, 0.025);
  ctx.lineTo(-0.075, 0.025);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Reflet
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillRect(-0.06, -0.018, 0.27, 0.012);
  ctx.restore();
}

// ── Coffre ────────────────────────────────────────────────

export function drawVault(ctx: Ctx, vx: number, vy: number, o: { progress: number; open: boolean; hasDiamond: boolean; t: number; drilling: boolean }) {
  const x = vx + 1,
    y = vy + 1;
  ctx.save();
  ctx.translate(x, y);
  // Ombre et caisson
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rrect(ctx, -0.9, -0.84, 1.9, 1.9, 0.14);
  ctx.fill();
  const g = ctx.createLinearGradient(-1, -1, 1, 1);
  g.addColorStop(0, '#8e98a8');
  g.addColorStop(0.5, '#5b6474');
  g.addColorStop(1, '#343a46');
  ctx.fillStyle = g;
  rrect(ctx, -0.95, -0.95, 1.9, 1.9, 0.14);
  ctx.fill();
  ctx.strokeStyle = '#20242d';
  ctx.lineWidth = 0.05;
  ctx.stroke();
  // Rivets
  ctx.fillStyle = '#b8c0cc';
  for (const sx of [-0.8, 0.8])
    for (const sy of [-0.8, 0.8]) {
      circle(ctx, sx, sy, 0.045);
      ctx.fill();
    }
  if (o.open) {
    // Intérieur doré
    const gi = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 0.9);
    gi.addColorStop(0, '#ffe7a3');
    gi.addColorStop(0.5, '#b6862c');
    gi.addColorStop(1, '#3d2a0c');
    ctx.fillStyle = gi;
    rrect(ctx, -0.72, -0.72, 1.44, 1.44, 0.08);
    ctx.fill();
    if (o.hasDiamond) {
      ctx.fillStyle = '#3a1f4a';
      rrect(ctx, -0.3, -0.3, 0.6, 0.6, 0.08);
      ctx.fill();
      drawDiamond(ctx, 0, 0, 0.24, o.t);
    }
    // Porte pivotée
    ctx.save();
    ctx.translate(-0.95, 0.95);
    ctx.rotate(0.45 * Math.PI);
    const gd = ctx.createLinearGradient(0, -1.9, 0.2, 0);
    gd.addColorStop(0, '#9aa4b4');
    gd.addColorStop(1, '#4b5362');
    ctx.fillStyle = gd;
    rrect(ctx, 0, -1.9, 0.26, 1.9, 0.05);
    ctx.fill();
    ctx.strokeStyle = '#20242d';
    ctx.lineWidth = 0.04;
    ctx.stroke();
    ctx.restore();
  } else {
    // Porte blindée + volant
    const gd = ctx.createRadialGradient(-0.2, -0.2, 0.1, 0, 0, 1);
    gd.addColorStop(0, '#aab3c2');
    gd.addColorStop(1, '#4e5767');
    ctx.fillStyle = gd;
    circle(ctx, 0, 0, 0.72);
    ctx.fill();
    ctx.strokeStyle = '#2a2f3a';
    ctx.lineWidth = 0.06;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 0.02;
    circle(ctx, 0, 0, 0.62);
    ctx.stroke();
    ctx.save();
    ctx.rotate(o.progress * Math.PI * 3);
    ctx.strokeStyle = '#d7dde7';
    ctx.lineWidth = 0.07;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 0.46, Math.sin(a) * 0.46);
      ctx.stroke();
      ctx.fillStyle = '#e9edf3';
      circle(ctx, Math.cos(a) * 0.48, Math.sin(a) * 0.48, 0.07);
      ctx.fill();
    }
    ctx.fillStyle = '#39404d';
    circle(ctx, 0, 0, 0.12);
    ctx.fill();
    ctx.restore();
    if (o.progress > 0) {
      ctx.strokeStyle = '#ffcc4d';
      ctx.lineWidth = 0.07;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 0.84, -Math.PI / 2, -Math.PI / 2 + o.progress * TAU);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ── Portes, grilles, mécanismes ─────────────────────────

export function drawDoor(ctx: Ctx, x: number, y: number, horiz: boolean, k: number, style: { metal?: boolean; color?: string }) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  if (!horiz) ctx.rotate(Math.PI / 2);
  // Seuil
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(-0.5, -0.07, 1, 0.14);
  // Battant : pivote autour de la charnière gauche.
  ctx.translate(-0.47, 0);
  ctx.rotate(-k * Math.PI * 0.46);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0.02, -0.04, 0.94, 0.14);
  if (style.metal) {
    const g = ctx.createLinearGradient(0, -0.08, 0, 0.08);
    g.addColorStop(0, '#9aa3b2');
    g.addColorStop(1, '#4c5463');
    ctx.fillStyle = g;
  } else {
    const g = ctx.createLinearGradient(0, -0.08, 0, 0.08);
    g.addColorStop(0, '#a4703f');
    g.addColorStop(1, '#5e3b1d');
    ctx.fillStyle = g;
  }
  rrect(ctx, 0, -0.07, 0.94, 0.14, 0.02);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.02;
  ctx.stroke();
  if (style.color) {
    ctx.fillStyle = style.color;
    ctx.fillRect(0.3, -0.07, 0.34, 0.14);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    circle(ctx, 0.47, 0, 0.035);
    ctx.fill();
  } else {
    ctx.fillStyle = '#e6c068';
    circle(ctx, 0.82, 0.0, 0.035);
    ctx.fill();
  }
  ctx.restore();
}

export function drawGate(ctx: Ctx, x: number, y: number, horiz: boolean, k: number, color: string, t: number) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  if (!horiz) ctx.rotate(Math.PI / 2);
  // Montants
  ctx.fillStyle = '#2b303b';
  ctx.fillRect(-0.5, -0.1, 0.1, 0.2);
  ctx.fillRect(0.4, -0.1, 0.1, 0.2);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(-0.49, -0.03, 0.08, 0.06);
  ctx.fillRect(0.41, -0.03, 0.08, 0.06);
  ctx.globalAlpha = 1;
  // Barreaux qui se rétractent
  const n = 6;
  const span = 0.8 * (1 - k);
  if (span > 0.02) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-0.4, -0.02, span, 0.12);
    for (let i = 0; i < n; i++) {
      const px = -0.4 + (i / (n - 1)) * span;
      const g = ctx.createLinearGradient(px - 0.03, 0, px + 0.03, 0);
      g.addColorStop(0, '#d9dee8');
      g.addColorStop(1, '#6b7382');
      ctx.fillStyle = g;
      circle(ctx, px, 0, 0.045);
      ctx.fill();
    }
    ctx.strokeStyle = '#9aa3b2';
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.moveTo(-0.4, 0);
    ctx.lineTo(-0.4 + span, 0);
    ctx.stroke();
    // Liseré lumineux du circuit
    ctx.strokeStyle = hexA(color, 0.5 + 0.3 * Math.sin(t * 4));
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.moveTo(-0.4, 0.07);
    ctx.lineTo(-0.4 + span, 0.07);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPlate(ctx: Ctx, x: number, y: number, color: string, ch: number, pressed: boolean) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  rrect(ctx, -0.34, -0.3, 0.72, 0.7, 0.08);
  ctx.fill();
  const g = ctx.createLinearGradient(-0.35, -0.35, 0.35, 0.35);
  g.addColorStop(0, pressed ? '#4a5160' : '#8a93a3');
  g.addColorStop(1, pressed ? '#2a2f39' : '#4c5462');
  ctx.fillStyle = g;
  rrect(ctx, -0.36, -0.36, 0.72, 0.72, 0.08);
  ctx.fill();
  ctx.strokeStyle = pressed ? color : 'rgba(0,0,0,0.5)';
  ctx.lineWidth = pressed ? 0.05 : 0.03;
  ctx.stroke();
  ctx.fillStyle = pressed ? color : hexA(color, 0.55);
  drawSymbol(ctx, ch, 0, 0.01, 0.3);
  ctx.fill();
  ctx.restore();
}

export function drawLever(ctx: Ctx, ix: number, iy: number, nx: number, ny: number, on: boolean, color: string, ch: number) {
  ctx.save();
  // Boîtier sur la face du mur
  const bx = ix - nx * 0.5,
    by = iy - ny * 0.5;
  ctx.translate(bx, by);
  ctx.rotate(Math.atan2(ny, nx));
  ctx.fillStyle = '#2f343f';
  rrect(ctx, -0.02, -0.2, 0.16, 0.4, 0.04);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.02;
  ctx.stroke();
  // Manette
  ctx.strokeStyle = '#c9ced8';
  ctx.lineWidth = 0.05;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0.08, 0);
  ctx.lineTo(0.28, on ? 0.14 : -0.14);
  ctx.stroke();
  ctx.fillStyle = on ? color : '#e14b4b';
  circle(ctx, 0.28, on ? 0.14 : -0.14, 0.055);
  ctx.fill();
  ctx.fillStyle = on ? color : hexA(color, 0.35);
  drawSymbol(ctx, ch, 0.06, 0, 0.12);
  ctx.fill();
  ctx.restore();
}

export function drawTerminal(ctx: Ctx, x: number, y: number, color: string, ch: number, active: boolean, remain: number, t: number) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  rrect(ctx, -0.4, -0.3, 0.86, 0.7, 0.06);
  ctx.fill();
  const g = ctx.createLinearGradient(0, -0.35, 0, 0.35);
  g.addColorStop(0, '#3a404d');
  g.addColorStop(1, '#22262f');
  ctx.fillStyle = g;
  rrect(ctx, -0.42, -0.34, 0.84, 0.68, 0.06);
  ctx.fill();
  // Écran
  ctx.fillStyle = '#05080e';
  rrect(ctx, -0.32, -0.28, 0.64, 0.34, 0.03);
  ctx.fill();
  ctx.fillStyle = active ? hexA(color, 0.9) : hexA(color, 0.35 + 0.1 * Math.sin(t * 5));
  rrect(ctx, -0.29, -0.25, 0.58, 0.28, 0.02);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  for (let i = 0; i < 4; i++) ctx.fillRect(-0.25, -0.21 + i * 0.06, 0.2 + ((i * 37) % 5) * 0.05, 0.02);
  ctx.fillStyle = active ? '#05080e' : hexA(color, 0.8);
  drawSymbol(ctx, ch, 0.18, -0.11, 0.12);
  ctx.fill();
  // Clavier
  ctx.fillStyle = '#4a5160';
  rrect(ctx, -0.3, 0.1, 0.6, 0.16, 0.03);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  for (let i = 0; i < 8; i++) ctx.fillRect(-0.27 + i * 0.07, 0.13, 0.05, 0.04);
  for (let i = 0; i < 8; i++) ctx.fillRect(-0.27 + i * 0.07, 0.19, 0.05, 0.04);
  if (active && remain > 0) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.arc(0, 0, 0.5, -Math.PI / 2, -Math.PI / 2 + remain * TAU);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawCamera(ctx: Ctx, ox: number, oy: number, a: number, wall: boolean, on: boolean, t: number) {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(1.3, 1.3);
  if (!wall) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    circle(ctx, 0.03, 0.05, 0.22);
    ctx.fill();
    const g = ctx.createRadialGradient(-0.06, -0.06, 0.02, 0, 0, 0.22);
    g.addColorStop(0, '#5b6272');
    g.addColorStop(1, '#1d2028');
    ctx.fillStyle = g;
    circle(ctx, 0, 0, 0.2);
    ctx.fill();
  }
  ctx.rotate(a);
  // Support
  ctx.fillStyle = '#20242c';
  rrect(ctx, -0.08, -0.06, 0.14, 0.12, 0.03);
  ctx.fill();
  // Boîtier
  const g = ctx.createLinearGradient(0, -0.1, 0, 0.1);
  g.addColorStop(0, '#e9ecf1');
  g.addColorStop(1, '#9ea5b2');
  ctx.fillStyle = g;
  rrect(ctx, 0.0, -0.1, 0.34, 0.2, 0.05);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 0.02;
  ctx.stroke();
  ctx.fillStyle = '#12151b';
  rrect(ctx, 0.3, -0.075, 0.08, 0.15, 0.03);
  ctx.fill();
  ctx.fillStyle = on ? '#3b6db3' : '#2a2d33';
  circle(ctx, 0.37, 0, 0.045);
  ctx.fill();
  const blink = on && Math.floor(t * 2) % 2 === 0;
  ctx.fillStyle = on ? (blink ? '#ff3048' : '#8a1a28') : '#3a3d44';
  circle(ctx, 0.08, 0, 0.03);
  ctx.fill();
  ctx.restore();
}

export function drawLaserEmitter(ctx: Ctx, x: number, y: number, dx: number, dy: number, on: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.fillStyle = '#23262e';
  rrect(ctx, -0.02, -0.14, 0.13, 0.28, 0.03);
  ctx.fill();
  ctx.fillStyle = on ? '#ff3b55' : '#4a1d25';
  circle(ctx, 0.1, 0, 0.04);
  ctx.fill();
  ctx.restore();
}

// ── Décor ─────────────────────────────────────────────────

export function drawDecor(ctx: Ctx, type: number, x: number, y: number, rot: number, seed: number) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  ctx.rotate((rot * Math.PI) / 2);
  const r = rng(seed * 31 + 7);
  switch (type) {
    case 0: {
      // Plante
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      circle(ctx, 0.05, 0.07, 0.36);
      ctx.fill();
      ctx.fillStyle = '#8a5a35';
      circle(ctx, 0, 0, 0.22);
      ctx.fill();
      ctx.fillStyle = '#3a2412';
      circle(ctx, 0, 0, 0.17);
      ctx.fill();
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + r() * 0.4;
        const len = 0.28 + r() * 0.12;
        ctx.fillStyle = i % 2 ? '#2f8f4e' : '#46b366';
        ellipse(ctx, Math.cos(a) * len * 0.55, Math.sin(a) * len * 0.55, len * 0.55, 0.075, a);
        ctx.fill();
      }
      ctx.fillStyle = '#5fd07f';
      circle(ctx, 0, 0, 0.07);
      ctx.fill();
      break;
    }
    case 1: {
      // Bureau
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      rrect(ctx, -0.42, -0.26, 0.9, 0.6, 0.05);
      ctx.fill();
      const g = ctx.createLinearGradient(-0.45, -0.3, 0.45, 0.3);
      g.addColorStop(0, '#8b5e36');
      g.addColorStop(1, '#5a3a1f');
      ctx.fillStyle = g;
      rrect(ctx, -0.46, -0.3, 0.92, 0.6, 0.05);
      ctx.fill();
      ctx.fillStyle = '#16181f';
      rrect(ctx, -0.14, -0.26, 0.34, 0.08, 0.02);
      ctx.fill();
      ctx.fillStyle = '#2b3a5a';
      ctx.fillRect(-0.12, -0.25, 0.3, 0.05);
      ctx.fillStyle = '#f2efe6';
      ctx.save();
      ctx.rotate(0.15);
      ctx.fillRect(-0.36, -0.08, 0.2, 0.26);
      ctx.restore();
      ctx.fillStyle = '#e8e2d2';
      ctx.fillRect(-0.3, -0.04, 0.2, 0.26);
      ctx.fillStyle = '#d65a3a';
      circle(ctx, 0.3, 0.12, 0.06);
      ctx.fill();
      ctx.fillStyle = '#2a1a10';
      circle(ctx, 0.3, 0.12, 0.04);
      ctx.fill();
      break;
    }
    case 2: {
      // Canapé
      const col = ['#6d2b3d', '#27476e', '#2f5d4a', '#7a5a2a'][Math.floor(r() * 4)];
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      rrect(ctx, -0.44, -0.3, 0.94, 0.66, 0.12);
      ctx.fill();
      ctx.fillStyle = shade(col, -0.3);
      rrect(ctx, -0.47, -0.34, 0.94, 0.66, 0.12);
      ctx.fill();
      ctx.fillStyle = col;
      rrect(ctx, -0.36, -0.14, 0.72, 0.4, 0.08);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.moveTo(0, -0.12);
      ctx.lineTo(0, 0.24);
      ctx.stroke();
      ctx.fillStyle = shade(col, 0.15);
      ellipse(ctx, -0.18, 0.06, 0.14, 0.13);
      ctx.fill();
      ellipse(ctx, 0.18, 0.06, 0.14, 0.13);
      ctx.fill();
      break;
    }
    case 3: {
      // Statue sur socle
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      rrect(ctx, -0.36, -0.3, 0.78, 0.74, 0.04);
      ctx.fill();
      ctx.fillStyle = '#d9d4c9';
      rrect(ctx, -0.4, -0.4, 0.8, 0.8, 0.04);
      ctx.fill();
      ctx.strokeStyle = '#a49e91';
      ctx.lineWidth = 0.03;
      ctx.strokeRect(-0.32, -0.32, 0.64, 0.64);
      const g = ctx.createRadialGradient(-0.07, -0.07, 0.02, 0, 0, 0.26);
      g.addColorStop(0, '#fbfaf6');
      g.addColorStop(1, '#9d978b');
      ctx.fillStyle = g;
      ellipse(ctx, 0, 0.04, 0.24, 0.16);
      ctx.fill();
      circle(ctx, 0, -0.06, 0.13);
      ctx.fill();
      break;
    }
    case 4: {
      // Vitrine
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      rrect(ctx, -0.38, -0.34, 0.82, 0.78, 0.04);
      ctx.fill();
      ctx.fillStyle = '#2a2f3a';
      rrect(ctx, -0.42, -0.42, 0.84, 0.84, 0.04);
      ctx.fill();
      ctx.fillStyle = 'rgba(170, 220, 255, 0.35)';
      rrect(ctx, -0.34, -0.34, 0.68, 0.68, 0.03);
      ctx.fill();
      ctx.strokeStyle = 'rgba(220,240,255,0.7)';
      ctx.lineWidth = 0.02;
      ctx.stroke();
      ctx.fillStyle = ['#e14b8b', '#4be1c3', '#ffd166'][Math.floor(r() * 3)];
      circle(ctx, 0, 0, 0.1);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.moveTo(-0.26, -0.1);
      ctx.lineTo(-0.1, -0.26);
      ctx.moveTo(-0.26, 0.04);
      ctx.lineTo(0.04, -0.26);
      ctx.stroke();
      break;
    }
    case 5: {
      // Étagère de livres
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      rrect(ctx, -0.44, -0.22, 0.94, 0.5, 0.03);
      ctx.fill();
      ctx.fillStyle = '#4a2f1a';
      rrect(ctx, -0.48, -0.26, 0.96, 0.5, 0.03);
      ctx.fill();
      let px = -0.44;
      const cols = ['#b23a48', '#2e5aa8', '#e0a93b', '#3c8d5a', '#6a3fa0', '#d9d2c3', '#1f2a3a'];
      while (px < 0.42) {
        const w = 0.05 + r() * 0.06;
        ctx.fillStyle = cols[Math.floor(r() * cols.length)];
        ctx.fillRect(px, -0.2 + r() * 0.05, Math.min(w, 0.44 - px), 0.36);
        px += w + 0.01;
      }
      break;
    }
  }
  ctx.restore();
}

/** Voiture de police (avant = +x), gyrophare qui alterne rouge et bleu. */
export function drawPoliceCar(ctx: Ctx, x: number, y: number, angle: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rrect(ctx, -0.98, -0.4, 2.0, 0.9, 0.2);
  ctx.fill();
  ctx.fillStyle = '#f2f4f8';
  rrect(ctx, -1.0, -0.42, 2.0, 0.84, 0.22);
  ctx.fill();
  ctx.fillStyle = '#1d3f8f';
  ctx.fillRect(-1.0, -0.1, 2.0, 0.2);
  ctx.fillStyle = '#2a3548';
  rrect(ctx, -0.55, -0.34, 1.05, 0.68, 0.12);
  ctx.fill();
  ctx.fillStyle = '#5b86b8';
  rrect(ctx, 0.3, -0.3, 0.22, 0.6, 0.06);
  ctx.fill();
  // Gyrophare
  const blue = Math.floor(t * 6) % 2 === 0;
  ctx.fillStyle = blue ? '#3b7bff' : '#5a1520';
  rrect(ctx, -0.18, -0.3, 0.14, 0.28, 0.04);
  ctx.fill();
  ctx.fillStyle = blue ? '#4a1a22' : '#ff3048';
  rrect(ctx, -0.18, 0.02, 0.14, 0.28, 0.04);
  ctx.fill();
  const gl = ctx.createRadialGradient(-0.11, 0, 0, -0.11, 0, 1.8);
  gl.addColorStop(0, blue ? 'rgba(70, 130, 255, 0.45)' : 'rgba(255, 50, 70, 0.45)');
  gl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gl;
  circle(ctx, -0.11, 0, 1.8);
  ctx.fill();
  ctx.fillStyle = '#fff3cc';
  rrect(ctx, 0.93, -0.34, 0.07, 0.14, 0.03);
  ctx.fill();
  rrect(ctx, 0.93, 0.2, 0.07, 0.14, 0.03);
  ctx.fill();
  ctx.restore();
}

/** Encombrement d'un véhicule (demi-longueur, demi-largeur, en cases) : le fourgon fait 2,2 × 0,92. */
export const VEHICLE_SIZE: Record<VehicleId, [number, number]> = {
  van: [1.1, 0.46],
  plombier: [1.1, 0.46],
  pizza: [1.1, 0.46],
  glace: [1.15, 0.47],
  foodtruck: [1.2, 0.47],
  camping: [1.3, 0.47],
  demenagement: [1.35, 0.5],
  bus: [1.4, 0.47],
  corbillard: [1.3, 0.42],
  limousine: [1.45, 0.4],
};

/** Carrosserie vue de dessus (avant = +x) : dégradé du flanc gauche au flanc droit, pour donner le volume. */
function vehicleBody(ctx: Ctx, x0: number, x1: number, hw: number, light: string, mid: string, dark: string, r = 0.18) {
  const g = ctx.createLinearGradient(0, -hw, 0, hw);
  g.addColorStop(0, light);
  g.addColorStop(0.5, mid);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  rrect(ctx, x0, -hw, x1 - x0, 2 * hw, r);
  ctx.fill();
}

/** Pare-brise (avant = +x), avec son reflet. */
function windshield(ctx: Ctx, x: number, w: number, hw: number, color = '#3c5a78') {
  ctx.fillStyle = color;
  rrect(ctx, x, -hw, w, 2 * hw, 0.08);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(x + 0.04, -hw + 0.04, Math.min(0.06, w * 0.25), hw * 0.8);
}

/** Phares à l'avant (x1), feux rouges à l'arrière (x0), et le halo des phares allumés. */
function lamps(ctx: Ctx, x0: number, x1: number, hw: number, lights: boolean) {
  if (lights) {
    const gl = ctx.createRadialGradient(x1, 0, 0, x1, 0, 1.6);
    gl.addColorStop(0, 'rgba(255, 240, 200, 0.25)');
    gl.addColorStop(1, 'rgba(255, 240, 200, 0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.moveTo(x1, -0.3);
    ctx.lineTo(x1 + 1.5, -0.9);
    ctx.lineTo(x1 + 1.5, 0.9);
    ctx.lineTo(x1, 0.3);
    ctx.fill();
  }
  ctx.fillStyle = '#fff3cc';
  rrect(ctx, x1 - 0.08, -hw + 0.08, 0.07, 0.14, 0.03);
  ctx.fill();
  rrect(ctx, x1 - 0.08, hw - 0.22, 0.07, 0.14, 0.03);
  ctx.fill();
  ctx.fillStyle = '#c0283a';
  ctx.fillRect(x0 - 0.01, -hw + 0.08, 0.05, 0.12);
  ctx.fillRect(x0 - 0.01, hw - 0.2, 0.05, 0.12);
}

/**
 * Le véhicule de l'équipe, vu de dessus (avant = +x) : le fourgon de toujours ou l'un des véhicules du marché noir
 * (shared/cosmetics.ts). Chacun garde quelque part la bande à la couleur de la peinture (`teamColor`).
 */
export function drawVan(ctx: Ctx, x: number, y: number, angle: number, teamColor: string, lights: boolean, vehicle: VehicleId = 'van') {
  const [hl, hw] = VEHICLE_SIZE[vehicle] ?? VEHICLE_SIZE.van;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  // Ombre portée
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rrect(ctx, -hl + 0.02, -hw + 0.02, 2 * hl, 2 * hw + 0.06, 0.18);
  ctx.fill();
  switch (vehicle) {
    case 'plombier': {
      // Camionnette blanche, deux filets de couleur sur les flancs, échelle en aluminium sur le toit
      vehicleBody(ctx, -hl, hl, hw, '#eeece6', '#d9d6cd', '#b9b6ad');
      windshield(ctx, 0.62, 0.26, hw - 0.08);
      ctx.fillStyle = '#e2e0d9';
      rrect(ctx, -0.98, -0.36, 1.52, 0.72, 0.1);
      ctx.fill();
      ctx.fillStyle = teamColor;
      ctx.fillRect(-1.0, -hw + 0.04, 1.56, 0.06);
      ctx.fillRect(-1.0, hw - 0.1, 1.56, 0.06);
      // Échelle : deux montants, des barreaux
      ctx.strokeStyle = '#9ea4ad';
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(-1.0, -0.16);
      ctx.lineTo(0.75, -0.16);
      ctx.moveTo(-1.0, 0.16);
      ctx.lineTo(0.75, 0.16);
      for (let i = 0; i < 7; i++) {
        ctx.moveTo(-0.9 + i * 0.27, -0.16);
        ctx.lineTo(-0.9 + i * 0.27, 0.16);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 0.012;
      ctx.beginPath();
      ctx.moveTo(-1.0, -0.175);
      ctx.lineTo(0.75, -0.175);
      ctx.stroke();
      break;
    }
    case 'pizza': {
      // Camion rouge, toit blanc, une pizza géante dessus
      vehicleBody(ctx, -hl, hl, hw, '#e0503f', '#c8382c', '#8f2419');
      windshield(ctx, 0.62, 0.26, hw - 0.08);
      ctx.fillStyle = '#f1ede4';
      rrect(ctx, -0.98, -0.36, 1.52, 0.72, 0.1);
      ctx.fill();
      ctx.fillStyle = teamColor;
      ctx.fillRect(-0.98, -0.36, 1.52, 0.07);
      ctx.fillRect(-0.98, 0.29, 1.52, 0.07);
      // Pizza : pâte, sauce, fromage, pepperoni, parts
      const px = -0.22;
      ctx.fillStyle = '#d8a356';
      circle(ctx, px, 0, 0.3);
      ctx.fill();
      ctx.fillStyle = '#c0392b';
      circle(ctx, px, 0, 0.25);
      ctx.fill();
      ctx.fillStyle = '#f4d35e';
      circle(ctx, px, 0, 0.22);
      ctx.fill();
      ctx.fillStyle = '#a12a1e';
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        circle(ctx, px + Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0.035);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(120, 60, 20, 0.5)';
      ctx.lineWidth = 0.012;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI;
        ctx.moveTo(px - Math.cos(a) * 0.22, -Math.sin(a) * 0.22);
        ctx.lineTo(px + Math.cos(a) * 0.22, Math.sin(a) * 0.22);
      }
      ctx.stroke();
      break;
    }
    case 'glace': {
      // Camion crème, bande pastel, guichet sur le flanc, cornet géant sur le toit
      vehicleBody(ctx, -hl, hl, hw, '#fbf8f0', '#f0ece2', '#cfcabd');
      windshield(ctx, 0.66, 0.26, hw - 0.08);
      ctx.fillStyle = '#f7f4ea';
      rrect(ctx, -1.03, -0.37, 1.56, 0.74, 0.1);
      ctx.fill();
      ctx.fillStyle = teamColor;
      ctx.fillRect(-1.03, -0.37, 1.56, 0.08);
      ctx.fillRect(-1.03, 0.29, 1.56, 0.08);
      // Guichet (flanc droit, +y) : un auvent rayé
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i % 2 ? '#ffffff' : '#ff7fa8';
        ctx.fillRect(-0.8 + i * 0.14, 0.3, 0.14, 0.16);
      }
      // Cornet : gaufrette, boule de glace, cerise
      ctx.fillStyle = '#d9a066';
      ctx.beginPath();
      ctx.moveTo(-0.72, 0);
      ctx.lineTo(-0.2, -0.17);
      ctx.lineTo(-0.2, 0.17);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 70, 20, 0.45)';
      ctx.lineWidth = 0.012;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        ctx.moveTo(-0.62 + i * 0.14, -0.14 + i * 0.045);
        ctx.lineTo(-0.3 + i * 0.03, 0.17 - i * 0.14);
      }
      ctx.stroke();
      ctx.fillStyle = '#ffb3c6';
      circle(ctx, -0.14, 0, 0.21);
      ctx.fill();
      ctx.fillStyle = '#fff4f7';
      circle(ctx, -0.2, -0.07, 0.07);
      ctx.fill();
      ctx.fillStyle = '#c62839';
      circle(ctx, 0.0, -0.04, 0.05);
      ctx.fill();
      break;
    }
    case 'foodtruck': {
      // Camion vert-bleu, auvent déplié sur le flanc, guirlande d'ampoules sur le toit
      vehicleBody(ctx, -hl, hl, hw, '#3f8d86', '#2b6f6a', '#1b4a47');
      windshield(ctx, 0.7, 0.26, hw - 0.08);
      ctx.fillStyle = '#245f5b';
      rrect(ctx, -1.08, -0.37, 1.64, 0.74, 0.1);
      ctx.fill();
      ctx.fillStyle = teamColor;
      ctx.fillRect(-1.08, -0.05, 1.64, 0.1);
      // Auvent rayé, qui déborde côté trottoir (+y)
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = i % 2 ? '#f3efe4' : teamColor;
        ctx.fillRect(-0.95 + i * 0.16, 0.2, 0.16, 0.36);
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 0.02;
      ctx.strokeRect(-0.95, 0.2, 1.12, 0.36);
      // Guirlande
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = lights || i % 2 ? '#ffe28a' : '#d9b85a';
        circle(ctx, -0.9 + i * 0.3, -0.22, 0.04);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      rrect(ctx, 0.12, -0.3, 0.3, 0.2, 0.03);
      ctx.fill();
      break;
    }
    case 'camping': {
      // Camping-car blanc, bande de couleur sur les flancs, lanterneau, panneau solaire, aérateur
      vehicleBody(ctx, -hl, hl, hw, '#f4f2ea', '#e6e3d8', '#c3c0b4');
      windshield(ctx, 0.84, 0.3, hw - 0.06);
      ctx.fillStyle = '#eeeceb';
      rrect(ctx, -1.2, -0.37, 1.95, 0.74, 0.1);
      ctx.fill();
      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.moveTo(-1.2, -hw + 0.04);
      ctx.lineTo(0.75, -hw + 0.04);
      ctx.lineTo(0.3, -hw + 0.12);
      ctx.lineTo(-1.2, -hw + 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-1.2, hw - 0.04);
      ctx.lineTo(0.75, hw - 0.04);
      ctx.lineTo(0.3, hw - 0.12);
      ctx.lineTo(-1.2, hw - 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2a3b6b';
      rrect(ctx, -1.05, -0.26, 0.6, 0.52, 0.03);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 0.012;
      ctx.strokeRect(-1.05, -0.26, 0.6, 0.52);
      ctx.beginPath();
      ctx.moveTo(-0.75, -0.26);
      ctx.lineTo(-0.75, 0.26);
      ctx.stroke();
      ctx.fillStyle = '#d4d7dd';
      rrect(ctx, -0.25, -0.22, 0.44, 0.44, 0.05);
      ctx.fill();
      ctx.fillStyle = '#8fb4d8';
      rrect(ctx, -0.2, -0.17, 0.34, 0.34, 0.04);
      ctx.fill();
      ctx.fillStyle = '#b6b9bf';
      circle(ctx, 0.45, 0.1, 0.09);
      ctx.fill();
      break;
    }
    case 'demenagement': {
      // Cabine sombre à l'avant, grande caisse claire à l'arrière, bande de couleur et nervures
      vehicleBody(ctx, 0.55, hl, hw - 0.04, '#3b414d', '#262a33', '#15181e', 0.12);
      windshield(ctx, 1.08, 0.2, hw - 0.12);
      vehicleBody(ctx, -hl, 0.6, hw, '#e4e1d6', '#cfcbc0', '#aaa69b', 0.08);
      ctx.fillStyle = teamColor;
      ctx.fillRect(-hl + 0.02, -hw + 0.06, 1.9, 0.09);
      ctx.fillRect(-hl + 0.02, hw - 0.15, 1.9, 0.09);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 0.015;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        ctx.moveTo(-hl + 0.2 + i * 0.24, -hw + 0.16);
        ctx.lineTo(-hl + 0.2 + i * 0.24, hw - 0.16);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(-hl - 0.02, -hw + 0.06, 0.06, 2 * hw - 0.12);
      break;
    }
    case 'bus': {
      // Bus jaune, bande noire et bande de couleur sur les flancs, trappes sur le toit, capot
      vehicleBody(ctx, -hl, hl, hw, '#f8c943', '#f2b826', '#b7851a', 0.14);
      ctx.fillStyle = '#e5a81d';
      rrect(ctx, 0.95, -hw + 0.04, 0.4, 2 * hw - 0.08, 0.08);
      ctx.fill();
      windshield(ctx, 0.72, 0.22, hw - 0.08);
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(-hl + 0.04, -hw + 0.05, 1.72, 0.05);
      ctx.fillRect(-hl + 0.04, hw - 0.1, 1.72, 0.05);
      ctx.fillStyle = teamColor;
      ctx.fillRect(-hl + 0.04, -hw + 0.12, 1.72, 0.05);
      ctx.fillRect(-hl + 0.04, hw - 0.17, 1.72, 0.05);
      ctx.fillStyle = '#d9a21c';
      for (const tx of [-0.95, -0.15, 0.4]) {
        rrect(ctx, tx, -0.2, 0.36, 0.4, 0.04);
        ctx.fill();
      }
      ctx.fillStyle = '#fbe08a';
      for (const tx of [-0.95, -0.15, 0.4]) {
        rrect(ctx, tx + 0.04, -0.16, 0.28, 0.32, 0.03);
        ctx.fill();
      }
      ctx.fillStyle = '#c0283a';
      circle(ctx, -hl + 0.12, -hw + 0.12, 0.05);
      ctx.fill();
      circle(ctx, -hl + 0.12, hw - 0.12, 0.05);
      ctx.fill();
      break;
    }
    case 'corbillard': {
      // Long, noir et laqué : chrome fin, grande vitre arrière, couronne de fleurs derrière
      vehicleBody(ctx, -hl, hl, hw, '#30323a', '#15161a', '#08090b', 0.16);
      windshield(ctx, 0.5, 0.26, hw - 0.07, '#2c3d52');
      ctx.fillStyle = '#1e2733';
      rrect(ctx, -hl + 0.1, -hw + 0.08, 1.3, 2 * hw - 0.16, 0.08);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(-hl + 0.14, -hw + 0.1, 1.2, 0.08);
      ctx.strokeStyle = teamColor;
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(-hl + 0.06, -hw + 0.03);
      ctx.lineTo(hl - 0.3, -hw + 0.03);
      ctx.moveTo(-hl + 0.06, hw - 0.03);
      ctx.lineTo(hl - 0.3, hw - 0.03);
      ctx.stroke();
      ctx.fillStyle = '#f4f1ea';
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        circle(ctx, -0.55 + Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.04);
        ctx.fill();
      }
      ctx.fillStyle = '#4b7d3e';
      circle(ctx, -0.55, 0, 0.05);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      rrect(ctx, hl - 0.5, -hw + 0.06, 0.1, 2 * hw - 0.12, 0.03);
      ctx.fill();
      break;
    }
    case 'limousine': {
      // Très longue, laquée, filet de couleur sur le toit, rangée de vitres teintées, toit ouvrant
      vehicleBody(ctx, -hl, hl, hw, '#2c2f38', '#1c1e24', '#0c0d10', 0.16);
      windshield(ctx, hl - 0.5, 0.22, hw - 0.07, '#2a3a4d');
      ctx.fillStyle = '#2a3a4d';
      rrect(ctx, -hl + 0.2, -hw + 0.07, 0.2, 2 * hw - 0.14, 0.06);
      ctx.fill();
      ctx.fillStyle = '#20252e';
      rrect(ctx, -hl + 0.45, -hw + 0.08, 1.9, 2 * hw - 0.16, 0.08);
      ctx.fill();
      ctx.fillStyle = '#4a6a8c';
      for (let i = 0; i < 5; i++) {
        ctx.fillRect(-hl + 0.55 + i * 0.37, -hw + 0.1, 0.3, 0.07);
        ctx.fillRect(-hl + 0.55 + i * 0.37, hw - 0.17, 0.3, 0.07);
      }
      ctx.fillStyle = teamColor;
      ctx.fillRect(-hl + 0.45, -0.025, 1.9, 0.05);
      ctx.fillStyle = '#3a4a60';
      rrect(ctx, 0.1, -0.16, 0.36, 0.32, 0.04);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(-hl + 0.5, -hw + 0.09, 1.8, 0.02);
      break;
    }
    default: {
      // Le fourgon : caisse sombre, toit, bande de couleur, nervures
      vehicleBody(ctx, -hl, hl, hw, '#2b2f38', '#1a1d23', '#101216');
      windshield(ctx, 0.62, 0.26, hw - 0.08);
      ctx.fillStyle = '#23262e';
      rrect(ctx, -0.98, -0.36, 1.52, 0.72, 0.1);
      ctx.fill();
      ctx.fillStyle = teamColor;
      ctx.fillRect(-0.98, -0.05, 1.52, 0.1);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      for (let i = 0; i < 4; i++) ctx.fillRect(-0.9 + i * 0.36, -0.3, 0.02, 0.6);
    }
  }
  lamps(ctx, -hl, hl, hw, lights);
  ctx.restore();
}

// ── Sols ──────────────────────────────────────────────────

export const PAINT_BASE = ['#7a5534', '#d2ccc0', '#6e1d2b', '#2c5563', '#5d6168'];

export function drawFloorCell(ctx: Ctx, x: number, y: number, paint: number) {
  const r = rng(hash2(x, y, paint) * 1e9);
  switch (paint) {
    case 0: {
      // Parquet : longues lames décalées, motif continu d'une case à l'autre
      const rows = 5,
        rh = 1 / rows,
        L = 2.4;
      for (let i = 0; i < rows; i++) {
        const gy = y * rows + i;
        const off = hash2(gy, 7, 1) * L;
        const py = y + i * rh;
        for (let k = Math.floor((x - off) / L); ; k++) {
          const p0 = off + k * L,
            p1 = p0 + L;
          if (p0 >= x + 1) break;
          const x0 = Math.max(x, p0),
            x1 = Math.min(x + 1, p1);
          if (x1 <= x0) continue;
          const v = hash2(gy, k, 3);
          ctx.fillStyle = `rgb(${(108 + v * 34) | 0}, ${(72 + v * 22) | 0}, ${(42 + v * 14) | 0})`;
          ctx.fillRect(x0, py, x1 - x0 + 0.002, rh + 0.002);
          ctx.fillStyle = 'rgba(60, 34, 16, 0.2)';
          ctx.fillRect(x0, py + rh * (0.25 + hash2(gy, k, 5) * 0.5), x1 - x0, 0.007);
          ctx.fillStyle = 'rgba(255, 220, 170, 0.05)';
          ctx.fillRect(x0, py + rh * (0.15 + hash2(gy, k, 9) * 0.6), x1 - x0, 0.006);
          if (p0 >= x && p0 < x + 1) {
            ctx.fillStyle = 'rgba(35, 18, 8, 0.55)';
            ctx.fillRect(p0, py, 0.012, rh);
          }
        }
        ctx.fillStyle = 'rgba(35, 18, 8, 0.42)';
        ctx.fillRect(x, py, 1, 0.009);
        ctx.fillStyle = 'rgba(255, 225, 180, 0.05)';
        ctx.fillRect(x, py + 0.011, 1, 0.01);
      }
      void r;
      break;
    }
    case 1: {
      // Marbre : damier avec veines
      const light = (x + y) % 2 === 0;
      ctx.fillStyle = light ? '#dcd6ca' : '#b9b2a4';
      ctx.fillRect(x, y, 1, 1);
      ctx.strokeStyle = light ? 'rgba(140, 130, 115, 0.35)' : 'rgba(250, 245, 235, 0.3)';
      ctx.lineWidth = 0.012;
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        let px = x + r(),
          py = y;
        ctx.moveTo(px, py);
        for (let k = 0; k < 4; k++) {
          px += (r() - 0.5) * 0.4;
          py += 0.25;
          ctx.lineTo(Math.max(x, Math.min(x + 1, px)), py);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(80, 70, 60, 0.3)';
      ctx.lineWidth = 0.015;
      ctx.strokeRect(x + 0.0075, y + 0.0075, 0.985, 0.985);
      break;
    }
    case 2: {
      // Moquette à motifs
      ctx.fillStyle = '#6e1d2b';
      ctx.fillRect(x, y, 1, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let i = 0; i < 18; i++) ctx.fillRect(x + r(), y + r(), 0.03, 0.03);
      ctx.strokeStyle = 'rgba(220, 170, 90, 0.28)';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, y + 0.1);
      ctx.lineTo(x + 0.9, y + 0.5);
      ctx.lineTo(x + 0.5, y + 0.9);
      ctx.lineTo(x + 0.1, y + 0.5);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = 'rgba(220, 170, 90, 0.3)';
      circle(ctx, x + 0.5, y + 0.5, 0.05);
      ctx.fill();
      break;
    }
    case 3: {
      // Carrelage
      ctx.fillStyle = '#1b3a44';
      ctx.fillRect(x, y, 1, 1);
      const n = 3;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const v = r() * 0.12;
          ctx.fillStyle = `rgb(${(44 + v * 90) | 0}, ${(88 + v * 120) | 0}, ${(100 + v * 120) | 0})`;
          ctx.fillRect(x + i / n + 0.012, y + j / n + 0.012, 1 / n - 0.024, 1 / n - 0.024);
        }
      break;
    }
    default: {
      // Béton
      const v = r() * 10;
      ctx.fillStyle = `rgb(${(88 + v) | 0}, ${(92 + v) | 0}, ${(99 + v) | 0})`;
      ctx.fillRect(x, y, 1, 1);
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.06)';
        ctx.fillRect(x + r(), y + r(), 0.025, 0.025);
      }
      if (x % 3 === 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.fillRect(x, y, 0.012, 1);
      }
    }
  }
}
