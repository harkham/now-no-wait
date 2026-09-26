// Portraits de face (interface) : buste du cambrioleur avec son couvre-chef et son masque.
import { rrect } from './sprites';
import { LOOKS, shade } from './theme';

type Ctx = CanvasRenderingContext2D;

/** Dessine un portrait dans le carré unité [0,1]×[0,1]. */
export function drawPortrait(ctx: Ctx, lookIdx: number, jacket: string) {
  const L = LOOKS[lookIdx % LOOKS.length];
  const skin = L.hat === 'balaclava' ? '#e9b98f' : L.skin;
  ctx.save();
  // Buste
  const g = ctx.createLinearGradient(0, 0.62, 0, 1);
  g.addColorStop(0, shade(jacket, 0.1));
  g.addColorStop(1, shade(jacket, -0.35));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0.1, 1.02);
  ctx.bezierCurveTo(0.1, 0.78, 0.26, 0.7, 0.5, 0.7);
  ctx.bezierCurveTo(0.74, 0.7, 0.9, 0.78, 0.9, 1.02);
  ctx.closePath();
  ctx.fill();
  // Col roulé sombre
  ctx.fillStyle = '#1b1d24';
  ctx.beginPath();
  ctx.moveTo(0.36, 0.72);
  ctx.quadraticCurveTo(0.5, 0.8, 0.64, 0.72);
  ctx.lineTo(0.62, 0.66);
  ctx.lineTo(0.38, 0.66);
  ctx.closePath();
  ctx.fill();
  // Fermeture éclair
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 0.012;
  ctx.beginPath();
  ctx.moveTo(0.5, 0.78);
  ctx.lineTo(0.5, 1);
  ctx.stroke();
  // Cou + tête
  ctx.fillStyle = shade(skin, -0.12);
  ctx.fillRect(0.44, 0.58, 0.12, 0.1);
  const hg = ctx.createRadialGradient(0.46, 0.42, 0.02, 0.5, 0.46, 0.2);
  hg.addColorStop(0, shade(skin, 0.1));
  hg.addColorStop(1, shade(skin, -0.1));
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.ellipse(0.5, 0.46, 0.155, 0.175, 0, 0, Math.PI * 2);
  ctx.fill();
  // Oreilles
  ctx.fillStyle = shade(skin, -0.05);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(0.5 + s * 0.155, 0.48, 0.03, 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const eyes = (y: number) => {
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.ellipse(0.5 + s * 0.06, y, 0.028, 0.022, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16181f';
      ctx.beginPath();
      ctx.arc(0.5 + s * 0.06 + 0.006, y + 0.002, 0.012, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  const mask = () => {
    ctx.fillStyle = '#111318';
    ctx.beginPath();
    ctx.moveTo(0.33, 0.44);
    ctx.quadraticCurveTo(0.5, 0.39, 0.67, 0.44);
    ctx.lineTo(0.66, 0.5);
    ctx.quadraticCurveTo(0.5, 0.47, 0.34, 0.5);
    ctx.closePath();
    ctx.fill();
    // Nœud du masque
    ctx.beginPath();
    ctx.moveTo(0.66, 0.45);
    ctx.lineTo(0.74, 0.42);
    ctx.lineTo(0.73, 0.49);
    ctx.closePath();
    ctx.fill();
    eyes(0.462);
  };
  const smirk = () => {
    ctx.strokeStyle = shade(skin, -0.45);
    ctx.lineWidth = 0.014;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.46, 0.555);
    ctx.quadraticCurveTo(0.51, 0.575, 0.56, 0.545);
    ctx.stroke();
  };
  switch (L.hat) {
    case 'beanie': {
      mask();
      smirk();
      ctx.fillStyle = L.c1;
      ctx.beginPath();
      ctx.moveTo(0.33, 0.4);
      ctx.bezierCurveTo(0.32, 0.18, 0.68, 0.18, 0.67, 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = shade(L.c1, 0.15);
      rrect(ctx, 0.32, 0.35, 0.36, 0.07, 0.03);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 0.01;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.moveTo(0.345 + i * 0.05, 0.355);
        ctx.lineTo(0.345 + i * 0.05, 0.415);
        ctx.stroke();
      }
      ctx.fillStyle = L.c2;
      ctx.beginPath();
      ctx.arc(0.5, 0.2, 0.045, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'cap': {
      mask();
      smirk();
      ctx.fillStyle = L.c1;
      ctx.beginPath();
      ctx.moveTo(0.34, 0.38);
      ctx.bezierCurveTo(0.33, 0.2, 0.67, 0.2, 0.66, 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = L.c2;
      ctx.beginPath();
      ctx.ellipse(0.5, 0.385, 0.2, 0.035, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = L.c2;
      ctx.beginPath();
      ctx.arc(0.5, 0.235, 0.015, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'beret': {
      mask();
      smirk();
      // Moustache
      ctx.fillStyle = '#2a1a12';
      ctx.beginPath();
      ctx.moveTo(0.5, 0.525);
      ctx.quadraticCurveTo(0.44, 0.51, 0.41, 0.545);
      ctx.quadraticCurveTo(0.45, 0.535, 0.5, 0.54);
      ctx.quadraticCurveTo(0.55, 0.535, 0.59, 0.545);
      ctx.quadraticCurveTo(0.56, 0.51, 0.5, 0.525);
      ctx.fill();
      ctx.fillStyle = L.c1;
      ctx.beginPath();
      ctx.ellipse(0.47, 0.32, 0.2, 0.075, -0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = L.c2;
      ctx.fillRect(0.47, 0.235, 0.012, 0.04);
      break;
    }
    case 'balaclava': {
      ctx.fillStyle = L.c1;
      ctx.beginPath();
      ctx.ellipse(0.5, 0.45, 0.165, 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = skin;
      rrect(ctx, 0.39, 0.43, 0.22, 0.065, 0.03);
      ctx.fill();
      eyes(0.462);
      ctx.fillStyle = '#2a2c33';
      rrect(ctx, 0.46, 0.53, 0.08, 0.03, 0.015);
      ctx.fill();
      break;
    }
    case 'fedora': {
      mask();
      smirk();
      ctx.fillStyle = shade(L.c1, -0.2);
      ctx.beginPath();
      ctx.ellipse(0.5, 0.345, 0.25, 0.045, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = L.c1;
      ctx.beginPath();
      ctx.moveTo(0.36, 0.345);
      ctx.lineTo(0.38, 0.21);
      ctx.quadraticCurveTo(0.5, 0.17, 0.62, 0.21);
      ctx.lineTo(0.64, 0.345);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = L.c2;
      ctx.fillRect(0.365, 0.3, 0.27, 0.035);
      break;
    }
    case 'bandana': {
      eyes(0.44);
      // Bandana de hors-la-loi sur le bas du visage
      ctx.fillStyle = L.c1;
      ctx.beginPath();
      ctx.moveTo(0.34, 0.48);
      ctx.quadraticCurveTo(0.5, 0.46, 0.66, 0.48);
      ctx.lineTo(0.5, 0.66);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = L.c2;
      for (const [x, y] of [
        [0.44, 0.51],
        [0.56, 0.51],
        [0.5, 0.56],
        [0.47, 0.6],
        [0.53, 0.6],
      ]) {
        ctx.beginPath();
        ctx.arc(x, y, 0.009, 0, Math.PI * 2);
        ctx.fill();
      }
      // Cheveux
      ctx.fillStyle = '#1d140f';
      ctx.beginPath();
      ctx.moveTo(0.34, 0.42);
      ctx.bezierCurveTo(0.32, 0.22, 0.68, 0.22, 0.66, 0.42);
      ctx.quadraticCurveTo(0.5, 0.33, 0.34, 0.42);
      ctx.fill();
      break;
    }
    case 'headphones': {
      mask();
      smirk();
      ctx.fillStyle = '#2a1d16';
      ctx.beginPath();
      ctx.moveTo(0.35, 0.4);
      ctx.bezierCurveTo(0.33, 0.24, 0.67, 0.24, 0.65, 0.4);
      ctx.quadraticCurveTo(0.5, 0.31, 0.35, 0.4);
      ctx.fill();
      ctx.strokeStyle = L.c2;
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.arc(0.5, 0.45, 0.19, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.fillStyle = L.c1;
      for (const s of [-1, 1]) {
        rrect(ctx, 0.5 + s * 0.19 - 0.035, 0.42, 0.07, 0.11, 0.03);
        ctx.fill();
      }
      break;
    }
    case 'tophat': {
      // Monocle de gentleman cambrioleur
      eyes(0.462);
      ctx.fillStyle = '#111318';
      ctx.beginPath();
      ctx.ellipse(0.44, 0.462, 0.04, 0.03, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.ellipse(0.44, 0.462, 0.024, 0.018, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = L.c2;
      ctx.lineWidth = 0.012;
      ctx.beginPath();
      ctx.arc(0.56, 0.462, 0.04, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0.6, 0.47);
      ctx.quadraticCurveTo(0.64, 0.56, 0.6, 0.62);
      ctx.stroke();
      smirk();
      ctx.fillStyle = L.c1;
      ctx.beginPath();
      ctx.ellipse(0.5, 0.33, 0.22, 0.04, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(0.38, 0.1, 0.24, 0.23);
      ctx.fillStyle = L.c2;
      ctx.fillRect(0.38, 0.27, 0.24, 0.04);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0.41, 0.11, 0.03, 0.15);
      break;
    }
  }
  ctx.restore();
}
