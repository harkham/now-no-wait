// Géométrie 2D : segments de vision, polygone de visibilité, ligne de vue sur grille.
import { GRID_H, GRID_W } from './constants';

export const TAU = Math.PI * 2;

export function angleDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + angleDiff(b, a) * t;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Extrait les arêtes entre cases bloquantes et non bloquantes, fusionnées en longs segments.
 * Renvoie un tableau plat [x1, y1, x2, y2, ...].
 */
export function buildSegments(block: Uint8Array, w = GRID_W, h = GRID_H): number[] {
  const out: number[] = [];
  const B = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : block[y * w + x]);
  // Arêtes horizontales : entre (x, y-1) et (x, y), à la ligne y.
  for (let y = 0; y <= h; y++) {
    let run = -1;
    let runKind = 0;
    for (let x = 0; x <= w; x++) {
      let kind = 0;
      if (x < w) {
        const a = B(x, y - 1),
          b = B(x, y);
        if (a && !b) kind = 1;
        else if (!a && b) kind = 2;
      }
      if (kind !== runKind) {
        if (runKind) out.push(run, y, x, y);
        run = x;
        runKind = kind;
      }
    }
  }
  // Arêtes verticales : entre (x-1, y) et (x, y), à la colonne x.
  for (let x = 0; x <= w; x++) {
    let run = -1;
    let runKind = 0;
    for (let y = 0; y <= h; y++) {
      let kind = 0;
      if (y < h) {
        const a = B(x - 1, y),
          b = B(x, y);
        if (a && !b) kind = 1;
        else if (!a && b) kind = 2;
      }
      if (kind !== runKind) {
        if (runKind) out.push(x, run, x, y);
        run = y;
        runKind = kind;
      }
    }
  }
  return out;
}

/**
 * Polygone de visibilité depuis (ox, oy), borné par un carré de demi-côté `radius`.
 * `segs` : segments plats. Renvoie un tableau plat de points [x, y, ...] triés par angle.
 * Si `a0`/`a1` sont fournis, limite le polygone au secteur [a0, a1] (origine incluse).
 */
export function visibilityPolygon(
  ox: number,
  oy: number,
  segs: number[],
  radius: number,
  bounds = { x0: 0, y0: 0, x1: GRID_W, y1: GRID_H },
): number[] {
  const bx0 = Math.max(bounds.x0, ox - radius),
    by0 = Math.max(bounds.y0, oy - radius);
  const bx1 = Math.min(bounds.x1, ox + radius),
    by1 = Math.min(bounds.y1, oy + radius);
  // Segments retenus (intersectant la boîte) + bords de la boîte.
  const S: number[] = [bx0, by0, bx1, by0, bx1, by0, bx1, by1, bx1, by1, bx0, by1, bx0, by1, bx0, by0];
  for (let i = 0; i < segs.length; i += 4) {
    const x1 = segs[i],
      y1 = segs[i + 1],
      x2 = segs[i + 2],
      y2 = segs[i + 3];
    if (Math.max(x1, x2) < bx0 || Math.min(x1, x2) > bx1 || Math.max(y1, y2) < by0 || Math.min(y1, y2) > by1) continue;
    S.push(x1, y1, x2, y2);
  }
  // Angles vers chaque extrémité (dédupliquées).
  const angles: number[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < S.length; i += 2) {
    const x = S[i],
      y = S[i + 1];
    const key = Math.round(x * 64) * 100003 + Math.round(y * 64);
    if (seen.has(key)) continue;
    seen.add(key);
    const a = Math.atan2(y - oy, x - ox);
    angles.push(a - 0.0001, a, a + 0.0001);
  }
  angles.sort((p, q) => p - q);
  const pts: number[] = [];
  const n = S.length;
  for (let k = 0; k < angles.length; k++) {
    const a = angles[k];
    const dx = Math.cos(a),
      dy = Math.sin(a);
    let best = Infinity;
    for (let i = 0; i < n; i += 4) {
      const ax = S[i],
        ay = S[i + 1];
      const sx = S[i + 2] - ax,
        sy = S[i + 3] - ay;
      const den = dx * sy - dy * sx;
      if (den > -1e-12 && den < 1e-12) continue;
      const qx = ax - ox,
        qy = ay - oy;
      const t = (qx * sy - qy * sx) / den;
      if (t < 0 || t >= best) continue;
      const u = (qx * dy - qy * dx) / den;
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      best = t;
    }
    if (best === Infinity) continue;
    pts.push(ox + dx * best, oy + dy * best);
  }
  return pts;
}

/**
 * Ligne de vue sur la grille (traversée DDA) : faux si une case bloquante sépare A de B.
 * La case de départ et la case d'arrivée sont ignorées.
 */
export function losClear(
  block: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w = GRID_W,
  h = GRID_H,
): boolean {
  let cx = Math.floor(x0),
    cy = Math.floor(y0);
  const ex = Math.floor(x1),
    ey = Math.floor(y1);
  const dx = x1 - x0,
    dy = y1 - y0;
  const stepX = dx > 0 ? 1 : -1,
    stepY = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tmx = dx !== 0 ? (dx > 0 ? cx + 1 - x0 : x0 - cx) * tdx : Infinity;
  let tmy = dy !== 0 ? (dy > 0 ? cy + 1 - y0 : y0 - cy) * tdy : Infinity;
  const isBlock = (x: number, y: number) =>
    x < 0 || y < 0 || x >= w || y >= h ? true : !!block[y * w + x] && !(x === ex && y === ey);
  let guard = 0;
  while ((cx !== ex || cy !== ey) && guard++ < 200) {
    if (Math.min(tmx, tmy) > 1) break;
    if (Math.abs(tmx - tmy) < 1e-9) {
      // passage exact par un coin : les deux voisines doivent être libres
      if (isBlock(cx + stepX, cy) || isBlock(cx, cy + stepY)) return false;
      cx += stepX;
      cy += stepY;
      tmx += tdx;
      tmy += tdy;
    } else if (tmx < tmy) {
      cx += stepX;
      tmx += tdx;
    } else {
      cy += stepY;
      tmy += tdy;
    }
    if (cx === ex && cy === ey) break;
    if (isBlock(cx, cy)) return false;
  }
  return true;
}

/** Distance d'un point à un segment. */
export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax,
    vy = by - ay;
  const l2 = vx * vx + vy * vy;
  let t = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  t = clamp(t, 0, 1);
  const cx = ax + vx * t - px,
    cy = ay + vy * t - py;
  return Math.hypot(cx, cy);
}

/** Distance minimale entre deux segments [p0,p1] et [q0,q1]. */
export function segSegDist(
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  q0x: number,
  q0y: number,
  q1x: number,
  q1y: number,
): number {
  if (segmentsIntersect(p0x, p0y, p1x, p1y, q0x, q0y, q1x, q1y)) return 0;
  return Math.min(
    distToSegment(p0x, p0y, q0x, q0y, q1x, q1y),
    distToSegment(p1x, p1y, q0x, q0y, q1x, q1y),
    distToSegment(q0x, q0y, p0x, p0y, p1x, p1y),
    distToSegment(q1x, q1y, p0x, p0y, p1x, p1y),
  );
}

export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const d1 = cross(dx - cx, dy - cy, ax - cx, ay - cy);
  const d2 = cross(dx - cx, dy - cy, bx - cx, by - cy);
  const d3 = cross(bx - ax, by - ay, cx - ax, cy - ay);
  const d4 = cross(bx - ax, by - ay, dx - ax, dy - ay);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function cross(ax: number, ay: number, bx: number, by: number) {
  return ax * by - ay * bx;
}

/** Petit générateur pseudo-aléatoire déterministe (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x: number, y: number, s = 0): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
