// Déplacement d'un cercle sur une grille de cases solides (glisse le long des murs et des coins).

export type SolidFn = (cx: number, cy: number) => boolean;

function resolve(x: number, y: number, r: number, solid: SolidFn): [number, number] {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    const x0 = Math.floor(x - r),
      x1 = Math.floor(x + r);
    const y0 = Math.floor(y - r),
      y1 = Math.floor(y + r);
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        if (!solid(cx, cy)) continue;
        const nx = Math.max(cx, Math.min(x, cx + 1));
        const ny = Math.max(cy, Math.min(y, cy + 1));
        let dx = x - nx,
          dy = y - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 < 1e-12) {
          // centre à l'intérieur de la case : on sort par le côté le plus proche
          const l = x - cx,
            rr = cx + 1 - x,
            t = y - cy,
            b = cy + 1 - y;
          const m = Math.min(l, rr, t, b);
          if (m === l) x = cx - r;
          else if (m === rr) x = cx + 1 + r;
          else if (m === t) y = cy - r;
          else y = cy + 1 + r;
        } else {
          const d = Math.sqrt(d2);
          const push = r - d;
          dx /= d;
          dy /= d;
          x += dx * push;
          y += dy * push;
        }
        moved = true;
      }
    if (!moved) break;
  }
  return [x, y];
}

export function moveCircle(x: number, y: number, dx: number, dy: number, r: number, solid: SolidFn): [number, number] {
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / (r * 0.45)));
  for (let i = 0; i < steps; i++) {
    x += dx / steps;
    [x, y] = resolve(x, y, r, solid);
    y += dy / steps;
    [x, y] = resolve(x, y, r, solid);
  }
  return [x, y];
}

/** Vrai si le cercle chevauche une case solide. */
export function circleBlocked(x: number, y: number, r: number, solid: SolidFn): boolean {
  const x0 = Math.floor(x - r),
    x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r),
    y1 = Math.floor(y + r);
  for (let cy = y0; cy <= y1; cy++)
    for (let cx = x0; cx <= x1; cx++) {
      if (!solid(cx, cy)) continue;
      const nx = Math.max(cx, Math.min(x, cx + 1));
      const ny = Math.max(cy, Math.min(y, cy + 1));
      if ((x - nx) ** 2 + (y - ny) ** 2 < r * r - 1e-6) return true;
    }
  return false;
}
