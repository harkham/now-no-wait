// Calques statiques pré-rendus : scène éclairée, brouillard (plan sombre), plan d'architecte (éditeur).
import { BX0, BX1, BY0, BY1, GRID_H, GRID_W, PAINTS, TILE } from '../../shared/constants';
import { hash2, rng } from '../../shared/geometry';
import { doorHorizontal, entryInfo, idx, isInterior, tileAt, type EntryInfo } from '../../shared/level';
import type { Level } from '../../shared/types';
import type { World } from '../../shared/world';
import { BP } from './bpicons';
import { drawDecor, drawFloorCell, drawVan, rrect } from './sprites';
import { makeCanvas } from './stage';
import { C } from './theme';

type Ctx = CanvasRenderingContext2D;

const isWallish = (l: Level, x: number, y: number) => {
  const t = tileAt(l, x, y);
  return t === TILE.WALL || t === TILE.GLASS;
};

function ring(x: number, y: number): number {
  const dx = x < BX0 ? BX0 - x : x > BX1 ? x - BX1 : 0;
  const dy = y < BY0 ? BY0 - y : y > BY1 ? y - BY1 : 0;
  return Math.max(dx, dy);
}

/** Vitre : orientation d'après les voisins. */
function glassHoriz(l: Level, x: number, y: number) {
  const lr = isWallish(l, x - 1, y) || isWallish(l, x + 1, y);
  const ud = isWallish(l, x, y - 1) || isWallish(l, x, y + 1);
  return lr || !ud;
}

function drawOutside(ctx: Ctx, level: Level) {
  // Asphalte
  ctx.fillStyle = C.asphalt;
  ctx.fillRect(0, 0, GRID_W, GRID_H);
  const r = rng(12345);
  for (let i = 0; i < 1600; i++) {
    const x = r() * GRID_W,
      y = r() * GRID_H;
    if (ring(Math.floor(x), Math.floor(y)) === 0) continue;
    ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.25)';
    ctx.fillRect(x, y, 0.03 + r() * 0.03, 0.03);
  }
  // Trottoir (premier anneau)
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (ring(x, y) !== 1) continue;
      const v = hash2(x, y, 3) * 8;
      ctx.fillStyle = `rgb(${(56 + v) | 0}, ${(60 + v) | 0}, ${(68 + v) | 0})`;
      ctx.fillRect(x, y, 1, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(x, y, 1, 0.02);
      ctx.fillRect(x, y, 0.02, 1);
    }
  // Bordure du trottoir
  ctx.strokeStyle = '#6b717c';
  ctx.lineWidth = 0.07;
  ctx.strokeRect(BX0 - 1, BY0 - 1, BX1 - BX0 + 3, BY1 - BY0 + 3);
  // Marquage au sol
  ctx.strokeStyle = 'rgba(230, 215, 150, 0.35)';
  ctx.lineWidth = 0.06;
  ctx.setLineDash([0.5, 0.5]);
  ctx.strokeRect(BX0 - 1.5, BY0 - 1.5, BX1 - BX0 + 4, BY1 - BY0 + 4);
  ctx.setLineDash([]);
  // Lampadaires : halos chauds
  const lamps: [number, number][] = [
    [BX0 - 0.6, BY0 - 0.6],
    [BX1 + 1.6, BY0 - 0.6],
    [BX0 - 0.6, BY1 + 1.6],
    [BX1 + 1.6, BY1 + 1.6],
    [(BX0 + BX1) / 2 - 6, BY1 + 1.6],
    [(BX0 + BX1) / 2 + 7, BY1 + 1.6],
    [(BX0 + BX1) / 2, BY0 - 0.6],
  ];
  for (const [lx, ly] of lamps) {
    const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 2.4);
    g.addColorStop(0, 'rgba(255, 196, 110, 0.32)');
    g.addColorStop(1, 'rgba(255, 196, 110, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - 2.4, ly - 2.4, 4.8, 4.8);
    ctx.fillStyle = '#1a1c21';
    ctx.beginPath();
    ctx.arc(lx, ly, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd59a';
    ctx.beginPath();
    ctx.arc(lx, ly, 0.05, 0, Math.PI * 2);
    ctx.fill();
  }
  void level;
}

/** Scène éclairée statique : sols, murs ombrés, vitres, décor, rue et van. */
export function renderLitStatic(level: Level, world: World, s: number, vanColor: string, van = true): HTMLCanvasElement {
  const cv = makeCanvas(GRID_W * s, GRID_H * s);
  const ctx = cv.getContext('2d')!;
  ctx.scale(s, s);
  drawOutside(ctx, level);
  // Sols
  for (let y = BY0; y <= BY1; y++)
    for (let x = BX0; x <= BX1; x++) {
      const t = level.tiles[idx(x, y)];
      if (t === TILE.WALL && !isInterior(x, y)) continue;
      drawFloorCell(ctx, x, y, isInterior(x, y) && t !== TILE.OUT ? level.paint[idx(x, y)] : 4);
    }
  // Occlusion ambiante le long des murs
  for (let y = BY0; y <= BY1; y++)
    for (let x = BX0; x <= BX1; x++) {
      if (level.tiles[idx(x, y)] === TILE.WALL) continue;
      const sides: [number, number, number, number, number, number][] = [
        [0, -1, x, y, x, y + 0.35],
        [0, 1, x, y + 1, x, y + 0.65],
        [-1, 0, x, y, x + 0.35, y],
        [1, 0, x + 1, y, x + 0.65, y],
      ];
      for (const [dx, dy, x0, y0, x1, y1] of sides) {
        if (tileAt(level, x + dx, y + dy) !== TILE.WALL) continue;
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, 'rgba(0,0,0,0.42)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  // Ombres portées des murs
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 0.35 * s;
  ctx.shadowOffsetX = 0.1 * s;
  ctx.shadowOffsetY = 0.16 * s;
  ctx.fillStyle = C.wallTop;
  ctx.beginPath();
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) if (level.tiles[idx(x, y)] === TILE.WALL) ctx.rect(x, y, 1, 1);
  ctx.fill();
  ctx.restore();
  // Dessus des murs : surface continue, léger grain, arêtes éclairées
  ctx.fillStyle = '#343a48';
  ctx.beginPath();
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) if (level.tiles[idx(x, y)] === TILE.WALL) ctx.rect(x, y, 1.002, 1.002);
  ctx.fill();
  const r = rng(99);
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (level.tiles[idx(x, y)] !== TILE.WALL) continue;
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.12)';
        ctx.fillRect(x + r(), y + r(), 0.04, 0.04);
      }
      const edge = (dx: number, dy: number) => tileAt(level, x + dx, y + dy) !== TILE.WALL;
      ctx.fillStyle = C.wallEdge;
      if (y > 0 && edge(0, -1)) ctx.fillRect(x, y, 1, 0.07);
      if (x > 0 && edge(-1, 0)) ctx.fillRect(x, y, 0.07, 1);
      ctx.fillStyle = C.wallDark;
      if (y < GRID_H - 1 && edge(0, 1)) ctx.fillRect(x, y + 0.93, 1, 0.07);
      if (x < GRID_W - 1 && edge(1, 0)) ctx.fillRect(x + 0.93, y, 0.07, 1);
    }
  // Vitres
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (level.tiles[idx(x, y)] !== TILE.GLASS) continue;
      ctx.save();
      ctx.translate(x + 0.5, y + 0.5);
      if (!glassHoriz(level, x, y)) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(-0.5, -0.1, 1, 0.3);
      ctx.fillStyle = '#2a303c';
      ctx.fillRect(-0.5, -0.15, 0.1, 0.3);
      ctx.fillRect(0.4, -0.15, 0.1, 0.3);
      ctx.fillStyle = 'rgba(150, 210, 255, 0.42)';
      ctx.fillRect(-0.4, -0.12, 0.8, 0.24);
      ctx.strokeStyle = 'rgba(210, 240, 255, 0.85)';
      ctx.lineWidth = 0.025;
      ctx.strokeRect(-0.4, -0.12, 0.8, 0.24);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.moveTo(-0.25, 0.1);
      ctx.lineTo(-0.1, -0.1);
      ctx.moveTo(-0.05, 0.1);
      ctx.lineTo(0.08, -0.08);
      ctx.stroke();
      ctx.restore();
    }
  // Socles des objets de valeur
  for (const o of world.valuables) drawPedestal(ctx, o.x + 0.5, o.y + 0.5);
  // Décor
  for (const o of level.objects) if (o.kind === 'decor') drawDecor(ctx, o.type, o.x, o.y, o.rot, Number(o.id.slice(1)) || 1);
  // Paillasson d'entrée + van
  const e = world.entry;
  ctx.fillStyle = '#5a1f25';
  rrect(ctx, e.ox + 0.1, e.oy + 0.1, 0.8, 0.8, 0.08);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 210, 150, 0.35)';
  ctx.lineWidth = 0.03;
  ctx.stroke();
  if (van) drawVan(ctx, e.van.x, e.van.y, e.van.angle, vanColor, false);
  return cv;
}

export function drawPedestal(ctx: Ctx, x: number, y: number) {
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
  ctx.restore();
}

/** Plan sombre : ce que les cambrioleurs savent du bâtiment sans le voir. */
/** Toit du bâtiment : il cache l'intérieur tant qu'on n'y est pas entré (arrivée du van, trottoir). */
export function renderRoof(level: Level, s: number): HTMLCanvasElement {
  const cv = makeCanvas(GRID_W * s, GRID_H * s);
  const ctx = cv.getContext('2d')!;
  ctx.scale(s, s);
  const on = (x: number, y: number) => x >= BX0 && x <= BX1 && y >= BY0 && y <= BY1 && tileAt(level, x, y) !== TILE.OUT;
  const cells = (w: number) => {
    ctx.beginPath();
    for (let y = BY0; y <= BY1; y++) for (let x = BX0; x <= BX1; x++) if (on(x, y)) ctx.rect(x, y, w, w);
  };
  // Dalle de bitume, ombre portée sur la rue
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 0.5 * s;
  ctx.shadowOffsetX = 0.15 * s;
  ctx.shadowOffsetY = 0.25 * s;
  ctx.fillStyle = '#2b2f38';
  cells(1.002);
  ctx.fill();
  ctx.restore();
  // Gravillons
  const r = rng(17);
  for (let y = BY0; y <= BY1; y++)
    for (let x = BX0; x <= BX1; x++) {
      if (!on(x, y)) continue;
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.18)';
        ctx.fillRect(x + r(), y + r(), 0.05, 0.05);
      }
    }
  // Acrotère : rebord le long du contour, arête éclairée côté extérieur
  const P = 0.2;
  for (let y = BY0; y <= BY1; y++)
    for (let x = BX0; x <= BX1; x++) {
      if (!on(x, y)) continue;
      const sides: [number, number, number, number, number, number][] = [
        [0, -1, x, y, 1, P],
        [0, 1, x, y + 1 - P, 1, P],
        [-1, 0, x, y, P, 1],
        [1, 0, x + 1 - P, y, P, 1],
      ];
      for (const [dx, dy, rx, ry, rw, rh] of sides) {
        if (on(x + dx, y + dy)) continue;
        ctx.fillStyle = '#4a5162';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.fillStyle = dy < 0 || dx < 0 ? C.wallEdge : C.wallDark;
        ctx.fillRect(dx > 0 ? rx + rw - 0.04 : rx, dy > 0 ? ry + rh - 0.04 : ry, dx ? 0.04 : rw, dy ? 0.04 : rh);
      }
    }
  // Équipements : groupes de clim, verrières, aérations (sur des emplacements entièrement couverts)
  const free = (x: number, y: number, w: number, h: number) => {
    for (let j = -1; j <= h; j++) for (let i = -1; i <= w; i++) if (!on(x + i, y + j)) return false;
    return true;
  };
  const used: [number, number, number, number][] = [];
  const place = (w: number, h: number, draw: (x: number, y: number) => void) => {
    for (let k = 0; k < 40; k++) {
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
        ctx.beginPath();
        ctx.arc(cx, y + 0.5, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#8a93a5';
        ctx.lineWidth = 0.04;
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI * 2) / 3;
          ctx.moveTo(cx, y + 0.5);
          ctx.lineTo(cx + Math.cos(a) * 0.26, y + 0.5 + Math.sin(a) * 0.26);
        }
        ctx.stroke();
      }
    });
  for (let n = 0; n < 2; n++)
    place(2, 2, (x, y) => {
      ctx.save();
      shadow();
      ctx.fillStyle = '#3a404d';
      ctx.fillRect(x + 0.15, y + 0.15, 1.7, 1.7);
      ctx.restore();
      ctx.fillStyle = 'rgba(110, 160, 210, 0.35)';
      ctx.fillRect(x + 0.3, y + 0.3, 1.4, 1.4);
      ctx.strokeStyle = '#3a404d';
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(x + 1, y + 0.3);
      ctx.lineTo(x + 1, y + 1.7);
      ctx.moveTo(x + 0.3, y + 1);
      ctx.lineTo(x + 1.7, y + 1);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(210, 235, 255, 0.35)';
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
      ctx.beginPath();
      ctx.arc(x + 0.5, y + 0.5, 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#1b1e25';
      ctx.beginPath();
      ctx.arc(x + 0.5, y + 0.5, 0.12, 0, Math.PI * 2);
      ctx.fill();
    });
  drawRoofEntry(ctx, entryInfo(level), s);
  return cv;
}

/** Porte d'entrée vue du dehors : le rebord du toit s'interrompt, un auvent déborde sur le trottoir, une applique l'éclaire. */
function drawRoofEntry(ctx: Ctx, e: EntryInfo, s: number) {
  const nx = e.ox - e.x,
    ny = e.oy - e.y;
  ctx.save();
  // Repère local : la façade suit l'axe x, le trottoir est du côté des y positifs.
  ctx.translate(e.x + 0.5 + nx * 0.5, e.y + 0.5 + ny * 0.5);
  ctx.rotate(Math.atan2(ny, nx) - Math.PI / 2);
  const g = ctx.createRadialGradient(0, 0.4, 0, 0, 0.4, 1.2);
  g.addColorStop(0, 'rgba(255, 214, 150, 0.3)');
  g.addColorStop(1, 'rgba(255, 214, 150, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(-1.3, 0, 2.6, 1.6);
  ctx.fillStyle = '#15181f';
  ctx.fillRect(-0.42, -0.24, 0.84, 0.24);
  // Auvent en tôle nervurée, liseré vert (la couleur de l'entrée sur les plans)
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 0.2 * s;
  ctx.shadowOffsetX = 0.08 * s;
  ctx.shadowOffsetY = 0.14 * s;
  ctx.fillStyle = '#5b6273';
  ctx.fillRect(-0.64, -0.06, 1.28, 0.48);
  ctx.restore();
  ctx.strokeStyle = '#464c5a';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  for (let i = -3; i <= 3; i++) {
    ctx.moveTo(i * 0.18, -0.04);
    ctx.lineTo(i * 0.18, 0.34);
  }
  ctx.stroke();
  ctx.fillStyle = BP.entry;
  ctx.fillRect(-0.64, 0.35, 1.28, 0.07);
  // Applique
  ctx.save();
  ctx.shadowColor = '#ffd27a';
  ctx.shadowBlur = 0.35 * s;
  ctx.fillStyle = '#ffe6b0';
  ctx.beginPath();
  ctx.arc(0, 0.47, 0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

export function renderFog(level: Level, s: number, dpr: number): HTMLCanvasElement {
  const cv = makeCanvas(GRID_W * s, GRID_H * s);
  const ctx = cv.getContext('2d')!;
  ctx.scale(s, s);
  const u = dpr / s; // un pixel CSS
  ctx.fillStyle = C.fogBg;
  ctx.fillRect(0, 0, GRID_W, GRID_H);
  ctx.fillStyle = C.fogIn;
  ctx.fillRect(BX0, BY0, BX1 - BX0 + 1, BY1 - BY0 + 1);
  ctx.strokeStyle = C.fogGrid;
  ctx.lineWidth = u;
  ctx.beginPath();
  for (let x = BX0; x <= BX1 + 1; x++) {
    ctx.moveTo(x, BY0);
    ctx.lineTo(x, BY1 + 1);
  }
  for (let y = BY0; y <= BY1 + 1; y++) {
    ctx.moveTo(BX0, y);
    ctx.lineTo(BX1 + 1, y);
  }
  ctx.stroke();
  // Cours et retraits dans l'emprise du bâtiment
  ctx.fillStyle = C.fogBg;
  for (let y = BY0; y <= BY1; y++) for (let x = BX0; x <= BX1; x++) if (level.tiles[idx(x, y)] === TILE.OUT) ctx.fillRect(x, y, 1.001, 1.001);
  // Rue : pointillés
  ctx.strokeStyle = 'rgba(90, 140, 220, 0.12)';
  ctx.setLineDash([0.4, 0.4]);
  ctx.strokeRect(BX0 - 1.5, BY0 - 1.5, BX1 - BX0 + 4, BY1 - BY0 + 4);
  ctx.setLineDash([]);
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      const t = level.tiles[idx(x, y)];
      if (t === TILE.WALL) {
        ctx.fillStyle = C.fogWall;
        ctx.fillRect(x, y, 1.001, 1.001);
      }
    }
  // Contours des murs
  ctx.strokeStyle = C.fogWallLine;
  ctx.lineWidth = 1.4 * u;
  ctx.beginPath();
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (level.tiles[idx(x, y)] !== TILE.WALL) continue;
      if (tileAt(level, x, y - 1) !== TILE.WALL && y > 0) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + 1, y);
      }
      if (tileAt(level, x, y + 1) !== TILE.WALL && y < GRID_H - 1) {
        ctx.moveTo(x, y + 1);
        ctx.lineTo(x + 1, y + 1);
      }
      if (tileAt(level, x - 1, y) !== TILE.WALL && x > 0) {
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 1);
      }
      if (tileAt(level, x + 1, y) !== TILE.WALL && x < GRID_W - 1) {
        ctx.moveTo(x + 1, y);
        ctx.lineTo(x + 1, y + 1);
      }
    }
  ctx.stroke();
  // Vitres et portes
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      const t = level.tiles[idx(x, y)];
      if (t === TILE.GLASS) {
        ctx.save();
        ctx.translate(x + 0.5, y + 0.5);
        if (!glassHoriz(level, x, y)) ctx.rotate(Math.PI / 2);
        ctx.strokeStyle = C.fogGlass;
        ctx.lineWidth = 1.2 * u;
        ctx.beginPath();
        ctx.moveTo(-0.5, -0.08);
        ctx.lineTo(0.5, -0.08);
        ctx.moveTo(-0.5, 0.08);
        ctx.lineTo(0.5, 0.08);
        ctx.stroke();
        ctx.restore();
      } else if (t === TILE.DOOR) drawDoorSymbol(ctx, level, x, y, 'rgba(90, 150, 230, 0.55)', u);
    }
  for (const o of level.objects) if (o.kind === 'lockdoor') drawDoorSymbol(ctx, level, o.x, o.y, 'rgba(90, 150, 230, 0.55)', u);
  return cv;
}

export function drawDoorSymbol(ctx: Ctx, level: Level, x: number, y: number, color: string, u: number) {
  ctx.save();
  ctx.translate(x + 0.5, y + 0.5);
  if (!doorHorizontal(level, x, y)) ctx.rotate(Math.PI / 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3 * u;
  ctx.beginPath();
  ctx.moveTo(-0.5, 0);
  ctx.lineTo(-0.5, -0.92);
  ctx.stroke();
  ctx.setLineDash([3 * u, 3 * u]);
  ctx.beginPath();
  ctx.arc(-0.5, 0, 0.92, -Math.PI / 2, 0);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

/** Plan d'architecte (éditeur) : fond, trame, murs hachurés, vitres, portes, revêtements. */
export function renderBlueprint(level: Level, s: number, dpr: number): HTMLCanvasElement {
  const cv = makeCanvas(GRID_W * s, GRID_H * s);
  const ctx = cv.getContext('2d')!;
  ctx.scale(s, s);
  const u = dpr / s;
  const bg = ctx.createRadialGradient(GRID_W / 2, GRID_H / 2, 2, GRID_W / 2, GRID_H / 2, GRID_W * 0.7);
  bg.addColorStop(0, '#12396a');
  bg.addColorStop(1, C.bpBg1);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, GRID_W, GRID_H);
  // Extérieur hachuré
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, GRID_W, GRID_H);
  ctx.rect(BX0, BY0, BX1 - BX0 + 1, BY1 - BY0 + 1);
  for (let y = BY0; y <= BY1; y++) for (let x = BX0; x <= BX1; x++) if (level.tiles[idx(x, y)] === TILE.OUT) ctx.rect(x, y, 1, 1);
  ctx.clip('evenodd');
  ctx.fillStyle = 'rgba(3, 12, 28, 0.45)';
  ctx.fillRect(0, 0, GRID_W, GRID_H);
  ctx.strokeStyle = 'rgba(120, 180, 255, 0.07)';
  ctx.lineWidth = u;
  ctx.beginPath();
  for (let k = -GRID_H; k < GRID_W; k += 0.5) {
    ctx.moveTo(k, GRID_H);
    ctx.lineTo(k + GRID_H, 0);
  }
  ctx.stroke();
  ctx.restore();
  // Revêtements (discrets)
  for (let y = BY0 + 1; y < BY1; y++)
    for (let x = BX0 + 1; x < BX1; x++) {
      const p = level.paint[idx(x, y)];
      if (level.tiles[idx(x, y)] === TILE.WALL || level.tiles[idx(x, y)] === TILE.OUT) continue;
      drawPaintHint(ctx, x, y, p, u);
    }
  // Trame
  ctx.strokeStyle = C.bpGrid;
  ctx.lineWidth = u;
  ctx.beginPath();
  for (let x = 0; x <= GRID_W; x++) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, GRID_H);
  }
  for (let y = 0; y <= GRID_H; y++) {
    ctx.moveTo(0, y);
    ctx.lineTo(GRID_W, y);
  }
  ctx.stroke();
  ctx.strokeStyle = C.bpGrid2;
  ctx.beginPath();
  for (let x = BX0; x <= BX1 + 1; x += 4) {
    ctx.moveTo(x, BY0);
    ctx.lineTo(x, BY1 + 1);
  }
  for (let y = BY0; y <= BY1 + 1; y += 4) {
    ctx.moveTo(BX0, y);
    ctx.lineTo(BX1 + 1, y);
  }
  ctx.stroke();
  // Murs
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      const t = level.tiles[idx(x, y)];
      if (t !== TILE.WALL) continue;
      ctx.fillStyle = isInterior(x, y) ? C.bpWall : 'rgba(190, 215, 245, 0.85)';
      ctx.fillRect(x, y, 1.001, 1.001);
    }
  ctx.save();
  ctx.beginPath();
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) if (level.tiles[idx(x, y)] === TILE.WALL) ctx.rect(x, y, 1, 1);
  ctx.clip();
  ctx.strokeStyle = C.bpHatch;
  ctx.lineWidth = 1.1 * u;
  ctx.beginPath();
  for (let k = -GRID_H; k < GRID_W; k += 0.25) {
    ctx.moveTo(k, GRID_H);
    ctx.lineTo(k + GRID_H, 0);
  }
  ctx.stroke();
  ctx.restore();
  // Contours nets
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6 * u;
  ctx.beginPath();
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (level.tiles[idx(x, y)] !== TILE.WALL) continue;
      if (tileAt(level, x, y - 1) !== TILE.WALL && y > 0) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + 1, y);
      }
      if (tileAt(level, x, y + 1) !== TILE.WALL && y < GRID_H - 1) {
        ctx.moveTo(x, y + 1);
        ctx.lineTo(x + 1, y + 1);
      }
      if (tileAt(level, x - 1, y) !== TILE.WALL && x > 0) {
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 1);
      }
      if (tileAt(level, x + 1, y) !== TILE.WALL && x < GRID_W - 1) {
        ctx.moveTo(x + 1, y);
        ctx.lineTo(x + 1, y + 1);
      }
    }
  ctx.stroke();
  // Vitres, portes
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      const t = level.tiles[idx(x, y)];
      if (t === TILE.GLASS) {
        ctx.save();
        ctx.translate(x + 0.5, y + 0.5);
        if (!glassHoriz(level, x, y)) ctx.rotate(Math.PI / 2);
        ctx.fillStyle = 'rgba(143, 227, 255, 0.18)';
        ctx.fillRect(-0.5, -0.16, 1, 0.32);
        ctx.strokeStyle = C.bpGlass;
        ctx.lineWidth = 1.6 * u;
        ctx.beginPath();
        ctx.moveTo(-0.5, -0.16);
        ctx.lineTo(0.5, -0.16);
        ctx.moveTo(-0.5, 0.16);
        ctx.lineTo(0.5, 0.16);
        ctx.moveTo(-0.5, 0);
        ctx.lineTo(0.5, 0);
        ctx.stroke();
        ctx.restore();
      } else if (t === TILE.DOOR) {
        drawDoorSymbol(ctx, level, x, y, 'rgba(230, 242, 255, 0.95)', u);
      }
    }
  // Cartouche d'architecte
  ctx.fillStyle = 'rgba(227, 240, 255, 0.5)';
  ctx.font = `600 ${0.36}px "Space Grotesk Variable", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText('RUE', BX0 + 0.2, BY1 + 1.5);
  return cv;
}

function drawPaintHint(ctx: Ctx, x: number, y: number, p: number, u: number) {
  ctx.save();
  switch (p) {
    case 0:
      ctx.strokeStyle = 'rgba(210, 160, 110, 0.13)';
      ctx.lineWidth = u;
      ctx.beginPath();
      for (let i = 1; i < 4; i++) {
        ctx.moveTo(x, y + i / 4);
        ctx.lineTo(x + 1, y + i / 4);
      }
      ctx.stroke();
      break;
    case 1:
      if ((x + y) % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, y, 1, 1);
      }
      break;
    case 2:
      ctx.fillStyle = 'rgba(255, 80, 110, 0.13)';
      ctx.fillRect(x, y, 1, 1);
      ctx.fillStyle = 'rgba(255, 120, 150, 0.2)';
      ctx.beginPath();
      ctx.arc(x + 0.5, y + 0.5, 0.05, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 3:
      ctx.fillStyle = 'rgba(80, 220, 255, 0.07)';
      ctx.fillRect(x, y, 1, 1);
      ctx.strokeStyle = 'rgba(80, 220, 255, 0.14)';
      ctx.lineWidth = u;
      ctx.beginPath();
      for (let i = 1; i < 3; i++) {
        ctx.moveTo(x + i / 3, y);
        ctx.lineTo(x + i / 3, y + 1);
        ctx.moveTo(x, y + i / 3);
        ctx.lineTo(x + 1, y + i / 3);
      }
      ctx.stroke();
      break;
    case 4:
      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.fillRect(x, y, 1, 1);
      break;
  }
  ctx.restore();
}

export const PAINT_NAMES = PAINTS;
