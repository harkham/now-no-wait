// Canevas plein conteneur avec transformation monde (cases) → écran.
import { GRID_H, GRID_W } from '../../shared/constants';

export class Stage {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  dpr = 1;
  w = 0;
  h = 0;
  /** pixels CSS par case */
  scale = 32;
  ox = 0;
  oy = 0;
  pad: { l: number; r: number; t: number; b: number };
  private ro: ResizeObserver;
  onResize: () => void = () => {};
  /** zone du monde à cadrer (en cases) */
  view = { x: 0, y: 0, w: GRID_W, h: GRID_H };
  /** remplir tout le conteneur (quitte à rogner) plutôt que tout montrer */
  cover = false;
  /** plafond de densité de pixels (qualité adaptative) */
  maxDpr = 2;

  constructor(
    public container: HTMLElement,
    pad: number | { l: number; r: number; t: number; b: number } = 16,
  ) {
    this.pad = typeof pad === 'number' ? { l: pad, r: pad, t: pad, b: pad } : pad;
    this.canvas = document.createElement('canvas');
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)),
      h = Math.max(1, Math.round(r.height));
    const dpr = Math.min(this.maxDpr, window.devicePixelRatio || 1);
    const changed = w !== this.w || h !== this.h || dpr !== this.dpr;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.fit();
    if (changed) this.onResize();
  }

  fit() {
    const { l, r, t, b } = this.pad;
    const aw = Math.max(50, this.w - l - r),
      ah = Math.max(50, this.h - t - b);
    this.scale = this.cover ? Math.max(aw / this.view.w, ah / this.view.h) : Math.min(aw / this.view.w, ah / this.view.h);
    this.ox = l + (aw - this.view.w * this.scale) / 2 - this.view.x * this.scale;
    this.oy = t + (ah - this.view.h * this.scale) / 2 - this.view.y * this.scale;
  }

  /** Résolution (px physiques par case) conseillée pour les calques statiques. */
  get texScale(): number {
    return Math.max(8, Math.min(96, Math.round(this.scale * this.dpr)));
  }

  toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: (clientX - r.left - this.ox) / this.scale, y: (clientY - r.top - this.oy) / this.scale };
  }

  toScreen(x: number, y: number): { x: number; y: number } {
    return { x: this.ox + x * this.scale, y: this.oy + y * this.scale };
  }

  /** Transformation écran (px CSS). */
  screen(ctx = this.ctx) {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  /** Transformation monde (unités = cases). */
  world(ctx = this.ctx) {
    const k = this.dpr * this.scale;
    ctx.setTransform(k, 0, 0, k, this.dpr * this.ox, this.dpr * this.oy);
  }

  clear(color?: string) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (color) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    } else ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Dessine un calque (rendu à texScale px/case) couvrant toute la grille. */
  drawLayer(layer: CanvasImageSource, ctx = this.ctx) {
    this.screen(ctx);
    ctx.drawImage(layer, this.ox, this.oy, GRID_W * this.scale, GRID_H * this.scale);
  }

  destroy() {
    this.ro.disconnect();
    this.canvas.remove();
  }
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
