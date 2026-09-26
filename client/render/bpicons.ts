// Icônes « plan d'architecte » des éléments (éditeur, mémoire des dispositifs aperçus).
import { CAMERA_FOV, CAMERA_RANGE, CHANNELS, GUARD_FOV, GUARD_RANGE, KEY_COLORS } from '../../shared/constants';
import { doorHorizontal, entryInfo } from '../../shared/level';
import { DIR_ANGLE, type Patrol } from '../../shared/patrol';
import type { GuardObj, LObj } from '../../shared/types';
import type { World } from '../../shared/world';
import { circle, drawSymbol, rrect } from './sprites';
import { hexA } from './theme';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export const BP = {
  ink: '#e8f3ff',
  guard: '#ffd166',
  camera: '#ff8fa3',
  laser: '#ff4d6d',
  entry: '#7dffb2',
  gold: '#ffcc4d',
  decor: 'rgba(200, 225, 255, 0.55)',
};

export function label(ctx: Ctx, text: string, x: number, y: number, color: string, size = 0.26) {
  ctx.font = `700 ${size}px "Space Grotesk Variable", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

export interface BpOpts {
  u: number;
  t: number;
  /** angle courant (simulation) pour caméras */
  camAngle?: number;
  /** position courante (simulation) pour gardes */
  guardPose?: { x: number; y: number; a: number };
  conePoly?: number[] | null;
  laserOn?: boolean;
  beam?: { x1: number; y1: number; x2: number; y2: number };
  camOrigin?: { x: number; y: number };
  lever?: { ix: number; iy: number; nx: number; ny: number };
  horiz?: boolean;
}

export function drawBpObject(ctx: Ctx, o: LObj, opts: BpOpts, levelForDoors?: Parameters<typeof doorHorizontal>[0]) {
  const { u } = opts;
  const cx = o.x + 0.5,
    cy = o.y + 0.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (o.kind) {
    case 'entry': {
      if (!levelForDoors) break;
      const e = entryInfo(levelForDoors);
      const dx = e.ix - e.ox,
        dy = e.iy - e.oy;
      ctx.save();
      ctx.translate(e.x + 0.5, e.y + 0.5);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = BP.entry;
      ctx.beginPath();
      ctx.moveTo(0.42, 0);
      ctx.lineTo(0.02, -0.3);
      ctx.lineTo(0.02, -0.12);
      ctx.lineTo(-0.9, -0.12);
      ctx.lineTo(-0.9, 0.12);
      ctx.lineTo(0.02, 0.12);
      ctx.lineTo(0.02, 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      // Van en pointillés
      ctx.save();
      ctx.translate(e.van.x, e.van.y);
      ctx.rotate(e.van.angle);
      ctx.setLineDash([4 * u, 3 * u]);
      ctx.strokeStyle = hexA(BP.entry, 0.8);
      ctx.lineWidth = 1.4 * u;
      rrect(ctx, -1.1, -0.45, 2.2, 0.9, 0.15);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, 'VAN', 0, 0.02, hexA(BP.entry, 0.9), 0.3);
      ctx.restore();
      const lx = e.ox + 0.5 + (e.side === 'W' ? -0.2 : e.side === 'E' ? 0.2 : 0);
      label(ctx, 'ENTRÉE', lx + (e.side === 'N' || e.side === 'S' ? 1.6 : 0), e.oy + 0.5, BP.entry, 0.3);
      break;
    }
    case 'vault': {
      ctx.fillStyle = 'rgba(255, 204, 77, 0.12)';
      ctx.fillRect(o.x + 0.08, o.y + 0.08, 1.84, 1.84);
      ctx.strokeStyle = BP.ink;
      ctx.lineWidth = 2.4 * u;
      ctx.strokeRect(o.x + 0.08, o.y + 0.08, 1.84, 1.84);
      ctx.lineWidth = 1.2 * u;
      ctx.strokeRect(o.x + 0.2, o.y + 0.2, 1.6, 1.6);
      ctx.strokeStyle = BP.gold;
      ctx.lineWidth = 2 * u;
      circle(ctx, o.x + 1, o.y + 1, 0.46);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + opts.t * 0.2;
        ctx.beginPath();
        ctx.moveTo(o.x + 1, o.y + 1);
        ctx.lineTo(o.x + 1 + Math.cos(a) * 0.38, o.y + 1 + Math.sin(a) * 0.38);
        ctx.stroke();
      }
      label(ctx, 'COFFRE', o.x + 1, o.y + 1.72, BP.gold, 0.22);
      break;
    }
    case 'valuable': {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = 'rgba(255, 204, 77, 0.14)';
      ctx.strokeStyle = BP.gold;
      ctx.lineWidth = 1.8 * u;
      ctx.beginPath();
      ctx.moveTo(0, -0.4);
      ctx.lineTo(0.4, 0);
      ctx.lineTo(0, 0.4);
      ctx.lineTo(-0.4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1.4 * u;
      if (o.type === 0) ctx.strokeRect(-0.16, -0.12, 0.32, 0.24);
      else if (o.type === 1) {
        ctx.strokeRect(-0.18, 0.0, 0.16, 0.1);
        ctx.strokeRect(0.02, 0.0, 0.16, 0.1);
        ctx.strokeRect(-0.08, -0.12, 0.16, 0.1);
      } else {
        circle(ctx, 0, 0, 0.14);
        ctx.stroke();
        circle(ctx, 0, 0, 0.06);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'guard': {
      const p = opts.guardPose ?? { x: cx, y: cy, a: DIR_ANGLE(o.dir) };
      if (opts.conePoly) {
        ctx.save();
        clip(ctx, opts.conePoly);
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, GUARD_RANGE);
        g.addColorStop(0, 'rgba(255, 209, 102, 0.3)');
        g.addColorStop(1, 'rgba(255, 209, 102, 0.03)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.arc(p.x, p.y, GUARD_RANGE, p.a - GUARD_FOV / 2, p.a + GUARD_FOV / 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      drawGuardIcon(ctx, p.x, p.y, p.a, u, 1);
      break;
    }
    case 'camera': {
      const org = opts.camOrigin ?? { x: cx, y: cy };
      const base = DIR_ANGLE(o.dir);
      const a = opts.camAngle ?? base;
      const amp = ([0, 30, 60, 90][o.sweep] * Math.PI) / 180;
      const off = o.channel >= 0 && !o.invert ? false : true;
      if (opts.conePoly) {
        ctx.save();
        clip(ctx, opts.conePoly);
        if (amp > 0) {
          ctx.fillStyle = 'rgba(255, 143, 163, 0.06)';
          ctx.beginPath();
          ctx.moveTo(org.x, org.y);
          ctx.arc(org.x, org.y, CAMERA_RANGE, base - amp - CAMERA_FOV / 2, base + amp + CAMERA_FOV / 2);
          ctx.closePath();
          ctx.fill();
        }
        const g = ctx.createRadialGradient(org.x, org.y, 0, org.x, org.y, CAMERA_RANGE);
        g.addColorStop(0, 'rgba(255, 110, 140, 0.34)');
        g.addColorStop(1, 'rgba(255, 110, 140, 0.03)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(org.x, org.y);
        ctx.arc(org.x, org.y, CAMERA_RANGE, a - CAMERA_FOV / 2, a + CAMERA_FOV / 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      void off;
      ctx.save();
      ctx.translate(org.x, org.y);
      ctx.rotate(a);
      ctx.fillStyle = '#0d2342';
      ctx.strokeStyle = BP.camera;
      ctx.lineWidth = 1.8 * u;
      rrect(ctx, -0.12, -0.12, 0.42, 0.24, 0.06);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0.3, -0.08);
      ctx.lineTo(0.42, -0.14);
      ctx.lineTo(0.42, 0.14);
      ctx.lineTo(0.3, 0.08);
      ctx.stroke();
      ctx.restore();
      if (o.channel >= 0) chanBadge(ctx, o.channel, org.x - 0.28, org.y - 0.28, u, o.invert);
      break;
    }
    case 'laser': {
      const b = opts.beam;
      if (b) {
        const on = opts.laserOn ?? true;
        ctx.strokeStyle = hexA(BP.laser, on ? 0.95 : 0.35);
        ctx.lineWidth = (on ? 2.2 : 1.4) * u;
        if (o.mode > 0) ctx.setLineDash([6 * u, 4 * u]);
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
        ctx.setLineDash([]);
        if (on) {
          ctx.strokeStyle = 'rgba(255, 77, 109, 0.18)';
          ctx.lineWidth = 8 * u;
          ctx.beginPath();
          ctx.moveTo(b.x1, b.y1);
          ctx.lineTo(b.x2, b.y2);
          ctx.stroke();
        }
        ctx.fillStyle = BP.laser;
        const sz = 0.12;
        for (const [ex, ey] of [
          [b.x1, b.y1],
          [b.x2, b.y2],
        ])
          ctx.fillRect(ex - sz, ey - sz, sz * 2, sz * 2);
      }
      ctx.strokeStyle = BP.laser;
      ctx.lineWidth = 1.6 * u;
      circle(ctx, cx, cy, 0.14);
      ctx.stroke();
      if (o.channel >= 0) chanBadge(ctx, o.channel, cx + 0.28, cy - 0.3, u, o.invert);
      break;
    }
    case 'gate': {
      const col = CHANNELS[o.channel].color;
      ctx.save();
      ctx.translate(cx, cy);
      if (opts.horiz === false) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = hexA(col, 0.14);
      ctx.fillRect(-0.5, -0.18, 1, 0.36);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      ctx.moveTo(-0.5, 0);
      ctx.lineTo(0.5, 0);
      for (let i = 0; i <= 5; i++) {
        const px = -0.4 + i * 0.16;
        ctx.moveTo(px, -0.16);
        ctx.lineTo(px, 0.16);
      }
      ctx.stroke();
      ctx.restore();
      chanBadge(ctx, o.channel, cx + 0.3, cy - 0.3, u, o.invert);
      break;
    }
    case 'plate': {
      const col = CHANNELS[o.channel].color;
      ctx.fillStyle = hexA(col, 0.16);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8 * u;
      rrect(ctx, o.x + 0.14, o.y + 0.14, 0.72, 0.72, 0.1);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      drawSymbol(ctx, o.channel, cx, cy + 0.02, 0.3);
      ctx.fill();
      break;
    }
    case 'lever': {
      const col = CHANNELS[o.channel].color;
      const lv = opts.lever;
      const px = lv ? lv.ix - lv.nx * 0.42 : cx,
        py = lv ? lv.iy - lv.ny * 0.42 : cy;
      ctx.save();
      ctx.translate(px, py);
      if (lv) ctx.rotate(Math.atan2(lv.ny, lv.nx));
      ctx.fillStyle = '#0d2342';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8 * u;
      rrect(ctx, -0.1, -0.2, 0.2, 0.4, 0.05);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0.3, -0.16);
      ctx.stroke();
      circle(ctx, 0.3, -0.16, 0.05);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = col;
      drawSymbol(ctx, o.channel, px, py, 0.14);
      ctx.fill();
      break;
    }
    case 'console': {
      ctx.fillStyle = '#0d2342';
      ctx.strokeStyle = '#7dffb0';
      ctx.lineWidth = 1.8 * u;
      for (let i = 0; i < 4; i++) {
        rrect(ctx, o.x + 0.1 + (i % 2) * 0.42, o.y + 0.14 + Math.floor(i / 2) * 0.36, 0.38, 0.3, 0.04);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'terminal': {
      const col = CHANNELS[o.channel].color;
      ctx.fillStyle = '#0d2342';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8 * u;
      rrect(ctx, o.x + 0.12, o.y + 0.16, 0.76, 0.5, 0.06);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 0.18, o.y + 0.84);
      ctx.lineTo(cx + 0.18, o.y + 0.84);
      ctx.moveTo(cx, o.y + 0.66);
      ctx.lineTo(cx, o.y + 0.84);
      ctx.stroke();
      ctx.fillStyle = col;
      drawSymbol(ctx, o.channel, cx, o.y + 0.41, 0.22);
      ctx.fill();
      break;
    }
    case 'lockdoor': {
      const col = KEY_COLORS[o.color].color;
      ctx.save();
      ctx.translate(cx, cy);
      if (opts.horiz === false) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = hexA(col, 0.2);
      ctx.fillRect(-0.5, -0.14, 1, 0.28);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6 * u;
      ctx.beginPath();
      ctx.moveTo(-0.5, 0);
      ctx.lineTo(0.5, 0);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#0d2342';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6 * u;
      rrect(ctx, cx - 0.13, cy - 0.06, 0.26, 0.22, 0.04);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy - 0.06, 0.08, Math.PI, 0);
      ctx.stroke();
      break;
    }
    case 'keycard': {
      const col = KEY_COLORS[o.color].color;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.3);
      ctx.fillStyle = hexA(col, 0.25);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8 * u;
      rrect(ctx, -0.24, -0.16, 0.48, 0.32, 0.05);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillRect(-0.24, -0.16, 0.48, 0.09);
      ctx.restore();
      break;
    }
    case 'decor': {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((o.rot * Math.PI) / 2);
      ctx.strokeStyle = BP.decor;
      ctx.fillStyle = 'rgba(200, 225, 255, 0.06)';
      ctx.lineWidth = 1.4 * u;
      switch (o.type) {
        case 0:
          circle(ctx, 0, 0, 0.2);
          ctx.fill();
          ctx.stroke();
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * TAU;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * 0.2, Math.sin(a) * 0.2);
            ctx.lineTo(Math.cos(a) * 0.38, Math.sin(a) * 0.38);
            ctx.stroke();
          }
          break;
        case 1:
          ctx.fillRect(-0.44, -0.28, 0.88, 0.56);
          ctx.strokeRect(-0.44, -0.28, 0.88, 0.56);
          ctx.strokeRect(-0.14, -0.24, 0.3, 0.08);
          break;
        case 2:
          rrect(ctx, -0.46, -0.32, 0.92, 0.64, 0.12);
          ctx.fill();
          ctx.stroke();
          rrect(ctx, -0.34, -0.12, 0.68, 0.38, 0.08);
          ctx.stroke();
          break;
        case 3:
          ctx.fillRect(-0.4, -0.4, 0.8, 0.8);
          ctx.strokeRect(-0.4, -0.4, 0.8, 0.8);
          circle(ctx, 0, 0, 0.18);
          ctx.stroke();
          break;
        case 4:
          ctx.fillRect(-0.4, -0.4, 0.8, 0.8);
          ctx.strokeRect(-0.4, -0.4, 0.8, 0.8);
          ctx.strokeRect(-0.3, -0.3, 0.6, 0.6);
          break;
        default:
          ctx.fillRect(-0.47, -0.24, 0.94, 0.48);
          ctx.strokeRect(-0.47, -0.24, 0.94, 0.48);
          ctx.beginPath();
          for (let i = 1; i < 6; i++) {
            ctx.moveTo(-0.47 + i * 0.157, -0.24);
            ctx.lineTo(-0.47 + i * 0.157, 0.24);
          }
          ctx.stroke();
      }
      ctx.restore();
      break;
    }
  }
}

export function drawGuardIcon(ctx: Ctx, x: number, y: number, a: number, u: number, alpha: number) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(255, 209, 102, 0.25)';
  ctx.strokeStyle = BP.guard;
  ctx.lineWidth = 2 * u;
  circle(ctx, 0, 0, 0.3);
  ctx.fill();
  ctx.stroke();
  ctx.rotate(a);
  ctx.fillStyle = BP.guard;
  ctx.beginPath();
  ctx.moveTo(0.44, 0);
  ctx.lineTo(0.22, -0.14);
  ctx.lineTo(0.22, 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0d2342';
  circle(ctx, 0.02, 0, 0.13);
  ctx.fill();
  ctx.strokeStyle = BP.guard;
  ctx.lineWidth = 1.5 * u;
  ctx.stroke();
  ctx.restore();
}

export function drawRoute(ctx: Ctx, g: GuardObj, patrol: Patrol, u: number, t: number, highlight: boolean) {
  const col = patrol.ok ? BP.guard : '#ff5a5f';
  ctx.save();
  ctx.strokeStyle = hexA(col, highlight ? 0.95 : 0.6);
  ctx.lineWidth = (highlight ? 2.2 : 1.6) * u;
  ctx.setLineDash([5 * u, 4 * u]);
  ctx.lineDashOffset = -t * 20 * u;
  ctx.beginPath();
  if (patrol.ok && patrol.path.length > 1) {
    ctx.moveTo(patrol.path[0][0], patrol.path[0][1]);
    for (const [px, py] of patrol.path.slice(1)) ctx.lineTo(px, py);
  } else {
    ctx.moveTo(g.x + 0.5, g.y + 0.5);
    for (const [wx, wy] of g.route) ctx.lineTo(wx + 0.5, wy + 0.5);
    if (g.loop && g.route.length) ctx.lineTo(g.x + 0.5, g.y + 0.5);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // Flèches de direction
  if (patrol.ok && patrol.path.length > 1) {
    ctx.fillStyle = hexA(col, highlight ? 0.95 : 0.7);
    for (let i = 0; i < patrol.path.length - 1; i++) {
      const [x0, y0] = patrol.path[i];
      const [x1, y1] = patrol.path[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1.2) continue;
      const a = Math.atan2(y1 - y0, x1 - x0);
      ctx.save();
      ctx.translate((x0 + x1) / 2, (y0 + y1) / 2);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0.14, 0);
      ctx.lineTo(-0.08, -0.1);
      ctx.lineTo(-0.08, 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  // Étapes numérotées
  g.route.forEach(([wx, wy], i) => {
    ctx.fillStyle = '#0d2342';
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.6 * u;
    circle(ctx, wx + 0.5, wy + 0.5, 0.2);
    ctx.fill();
    ctx.stroke();
    label(ctx, String(i + 1), wx + 0.5, wy + 0.51, col, 0.24);
  });
  ctx.restore();
}

export function chanBadge(ctx: Ctx, ch: number, x: number, y: number, u: number, invert = false) {
  const col = CHANNELS[ch].color;
  ctx.fillStyle = '#0a1d38';
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.2 * u;
  circle(ctx, x, y, 0.15);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = col;
  drawSymbol(ctx, ch, x, y + 0.01, 0.14);
  ctx.fill();
  if (invert) {
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(x - 0.12, y + 0.12);
    ctx.lineTo(x + 0.12, y - 0.12);
    ctx.stroke();
  }
}

function clip(ctx: Ctx, poly: number[]) {
  if (poly.length < 6) return;
  ctx.beginPath();
  ctx.moveTo(poly[0], poly[1]);
  for (let j = 2; j < poly.length; j += 2) ctx.lineTo(poly[j], poly[j + 1]);
  ctx.closePath();
  ctx.clip();
}

/** Icône mémorisée d'un dispositif aperçu pendant le casse (sur le plan sombre). */
export function drawBpDevice(ctx: Ctx, w: World, id: string, u: number) {
  const cam = w.cams.find((c) => c.o.id === id);
  if (cam) return drawBpObject(ctx, cam.o, { u, t: 0, camOrigin: { x: cam.ox, y: cam.oy } });
  const la = w.lasers.find((l) => l.o.id === id);
  if (la) return drawBpObject(ctx, la.o, { u, t: 0, beam: la, laserOn: false });
  const lv = w.levers.find((l) => l.o.id === id);
  if (lv) return drawBpObject(ctx, lv.o, { u, t: 0, lever: lv });
  const o = w.level.objects.find((x) => x.id === id);
  if (!o) return;
  if (o.kind === 'gate') return drawBpObject(ctx, o, { u, t: 0, horiz: doorHorizontal(w.level, o.x, o.y) });
  drawBpObject(ctx, o, { u, t: 0 }, w.level);
}
