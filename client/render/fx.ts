// Effets : particules, textes flottants, secousses, flashs.

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  kind: 'spark' | 'dust' | 'confetti' | 'ring' | 'glint';
  rot: number;
  vr: number;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  max: number;
  big: boolean;
}

export class FX {
  parts: Particle[] = [];
  texts: FloatText[] = [];
  shake = 0;
  flash = 0;
  flashColor = '255, 40, 70';

  spark(x: number, y: number, n = 6, color = '#ffd27a') {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        v = 1.5 + Math.random() * 3.5;
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.25 + Math.random() * 0.35, size: 0.04 + Math.random() * 0.03, color, kind: 'spark', rot: 0, vr: 0 });
    }
  }

  dust(x: number, y: number) {
    this.parts.push({ x, y, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, life: 0, max: 0.6, size: 0.08, color: 'rgba(200,200,210,', kind: 'dust', rot: 0, vr: 0 });
  }

  confetti(x: number, y: number, n = 60) {
    const cols = ['#ffcc4d', '#ff5a5f', '#5ce1ff', '#7dffb2', '#ff7ab6', '#ffffff'];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        v = 2 + Math.random() * 5;
      this.parts.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 2,
        life: 0,
        max: 1.2 + Math.random() * 1.2,
        size: 0.08 + Math.random() * 0.08,
        color: cols[i % cols.length],
        kind: 'confetti',
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 12,
      });
    }
  }

  ring(x: number, y: number, color: string, size = 3.5, dur = 0.7) {
    this.parts.push({ x, y, vx: 0, vy: 0, life: 0, max: dur, size, color, kind: 'ring', rot: 0, vr: 0 });
  }

  glint(x: number, y: number, color = '#ffffff') {
    this.parts.push({ x, y, vx: 0, vy: -0.4, life: 0, max: 0.6, size: 0.25, color, kind: 'glint', rot: Math.random(), vr: 2 });
  }

  text(x: number, y: number, text: string, color = '#ffcc4d', big = false) {
    this.texts.push({ x, y, text, color, life: 0, max: big ? 2.4 : 1.6, big });
  }

  update(dt: number) {
    for (const p of this.parts) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark') {
        p.vx *= 0.9;
        p.vy *= 0.9;
      } else if (p.kind === 'confetti') {
        p.vx *= 0.96;
        p.vy = p.vy * 0.96 + 3 * dt;
        p.rot += p.vr * dt;
      }
    }
    this.parts = this.parts.filter((p) => p.life < p.max);
    for (const t of this.texts) t.life += dt;
    this.texts = this.texts.filter((t) => t.life < t.max);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.flash = Math.max(0, this.flash - dt * 1.4);
  }

  /** Dessin en coordonnées monde. */
  draw(ctx: CanvasRenderingContext2D) {
    for (const p of this.parts) {
      const k = 1 - p.life / p.max;
      if (p.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = k;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      } else if (p.kind === 'dust') {
        ctx.fillStyle = p.color + (0.18 * k).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.5 - k * 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.save();
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      } else if (p.kind === 'ring') {
        const r = p.size * (1 - k * k * 0.0) * (1 - Math.pow(k, 3));
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = k;
        ctx.lineWidth = 0.12 * k + 0.02;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.01, r), 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'glint') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.sin(k * Math.PI);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot + p.life * p.vr);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        const s = p.size;
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.18, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.18, 0);
        ctx.closePath();
        ctx.moveTo(-s, 0);
        ctx.lineTo(0, s * 0.18);
        ctx.lineTo(s, 0);
        ctx.lineTo(0, -s * 0.18);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
  }

  /** Textes flottants (en coordonnées écran, via une fonction de projection). */
  drawTexts(ctx: CanvasRenderingContext2D, proj: (x: number, y: number) => { x: number; y: number }) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      const k = t.life / t.max;
      const p = proj(t.x, t.y);
      const rise = (t.big ? 60 : 40) * easeOut(k);
      const a = k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1;
      const scale = t.big ? 1 + 0.25 * Math.max(0, 1 - k * 6) : 1;
      ctx.globalAlpha = Math.max(0, a);
      ctx.font = `${t.big ? 700 : 700} ${Math.round((t.big ? 26 : 16) * scale)}px "Space Grotesk Variable", sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(t.text, p.x, p.y - rise);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, p.x, p.y - rise);
    }
    ctx.globalAlpha = 1;
  }
}

function easeOut(k: number) {
  return 1 - Math.pow(1 - k, 3);
}
