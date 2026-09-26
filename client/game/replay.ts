// Rediffusion d'un casse sur le plan du bâtiment : trajets, arrestations, coffre, butin.
import { ALARM_DURATION, CAMERA_RANGE, GUARD_RANGE, TEAMS } from '../../shared/constants';
import { visibilityPolygon } from '../../shared/geometry';
import { doorHorizontal } from '../../shared/level';
import type { HeistResult } from '../../shared/protocol';
import { fmtTime } from '../../shared/scoring';
import { emptyDyn, type Level } from '../../shared/types';
import { World } from '../../shared/world';
import { drawBpObject, label } from '../render/bpicons';
import { circle, drawDiamond, drawRobber } from '../render/sprites';
import { Stage } from '../render/stage';
import { renderBlueprint } from '../render/textures';
import { hexA } from '../render/theme';
import { h, seg } from '../ui/dom';
import { icon } from '../ui/common';

export class ReplayPlayer {
  el: HTMLElement;
  private stage: Stage;
  private world: World;
  private bp: HTMLCanvasElement | null = null;
  private raf = 0;
  private last = performance.now();
  private t = 0;
  private playing = true;
  private speed = 4;
  private duration: number;
  private slider: HTMLInputElement;
  private timeEl: HTMLElement;
  private playBtn: HTMLElement;
  private camPolys = new Map<string, number[]>();

  constructor(
    private level: Level,
    private heist: HeistResult,
    private names: Record<string, { name: string; team: number; look: number }>,
    private team: number,
  ) {
    const box = h('div', { class: 'replay-canvas' });
    this.world = new World(level);
    this.duration = Math.max(1, heist.replay.frames.length * heist.replay.dt);
    this.slider = h('input', { type: 'range', min: 0, max: this.duration, step: 0.05, value: 0 }) as HTMLInputElement;
    this.slider.addEventListener('input', () => {
      this.t = Number(this.slider.value);
    });
    this.timeEl = h('span', { class: 'mono muted', style: { fontSize: '12px', minWidth: '84px', textAlign: 'right' } }, '0:00');
    this.playBtn = h('button', { class: 'btn small icon', onclick: () => this.toggle() }, icon('pause'));
    const speeds = seg(
      [2, 4, 8].map((v) => ({ v, label: `×${v}` })),
      this.speed,
      (v) => {
        this.speed = v;
        speeds.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', [2, 4, 8][i] === v));
      },
    );
    this.el = h('div', { class: 'col' }, box, h('div', { class: 'replay-ctrl' }, this.playBtn, this.slider, this.timeEl, speeds));
    this.stage = new Stage(box, 6);
    this.stage.onResize = () => (this.bp = null);
    this.raf = requestAnimationFrame(() => this.loop());
  }

  private toggle() {
    this.playing = !this.playing;
    if (this.playing && this.t >= this.duration) this.t = 0;
    this.playBtn.innerHTML = '';
    this.playBtn.append(icon(this.playing ? 'pause' : 'play'));
  }

  private loop() {
    this.raf = requestAnimationFrame(() => this.loop());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.playing) {
      this.t += dt * this.speed;
      if (this.t >= this.duration) {
        this.t = this.duration;
        this.playing = false;
        this.playBtn.innerHTML = '';
        this.playBtn.append(icon('play'));
      }
      this.slider.value = String(this.t);
    }
    this.timeEl.textContent = `${fmtTime(this.t)} / ${fmtTime(this.duration)}`;
    this.draw();
  }

  private draw() {
    const st = this.stage;
    const ctx = st.ctx;
    if (!this.bp) this.bp = renderBlueprint(this.level, st.texScale, st.dpr);
    st.clear('#061226');
    st.drawLayer(this.bp);
    st.world(ctx);
    const u = 1 / st.scale;
    const t = this.t;
    const w = this.world;
    const { replay } = this.heist;
    // Alarmes reconstituées à partir des arrestations
    const dyn = emptyDyn();
    for (const [et, ev] of replay.events) {
      if (ev.k !== 'arrest') continue;
      const last = dyn.alarms[dyn.alarms.length - 1];
      if (last && et <= last[1]) last[1] = et + ALARM_DURATION;
      else dyn.alarms.push([et, et + ALARM_DURATION]);
    }
    for (const [et, ev] of replay.events) if (ev.k === 'emp' && et <= t) dyn.emps.push({ x: ev.x, y: ev.y, t0: et, t1: et + 8 });
    // Dispositifs
    for (const o of this.level.objects) {
      if (o.kind === 'guard') continue;
      if (o.kind === 'camera') {
        const c = w.cams.find((x) => x.o.id === o.id)!;
        let poly = this.camPolys.get(o.id);
        if (!poly) this.camPolys.set(o.id, (poly = visibilityPolygon(c.ox, c.oy, w.segs, CAMERA_RANGE + 0.5)));
        const s = w.camState(c, t, dyn);
        drawBpObject(ctx, o, { u, t, camOrigin: { x: c.ox, y: c.oy }, camAngle: s.a, conePoly: s.on ? poly : null });
      } else if (o.kind === 'laser') {
        const l = w.lasers.find((x) => x.o.id === o.id);
        drawBpObject(ctx, o, { u, t, beam: l, laserOn: l ? w.laserState(l, t, dyn).on : false });
      } else if (o.kind === 'lever') drawBpObject(ctx, o, { u, t, lever: w.levers.find((x) => x.o.id === o.id) });
      else if (o.kind === 'gate' || o.kind === 'lockdoor') drawBpObject(ctx, o, { u, t, horiz: doorHorizontal(this.level, o.x, o.y) });
      else drawBpObject(ctx, o, { u, t }, this.level);
    }
    for (const g of w.guards) {
      const p = w.guardPose(g, t, dyn);
      const poly = visibilityPolygon(p.x, p.y, w.segs, GUARD_RANGE + 0.5);
      drawBpObject(ctx, g.o, { u, t, guardPose: p, conePoly: poly });
    }
    // Trajets
    const f = Math.min(replay.frames.length - 1, Math.floor(t / replay.dt));
    const k = Math.min(1, t / replay.dt - f);
    const col = TEAMS[this.team].color;
    replay.ids.forEach((id, pi) => {
      ctx.strokeStyle = hexA(col, 0.55);
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= f; i++) {
        const fr = replay.frames[i];
        const x = fr[pi * 4],
          y = fr[pi * 4 + 1];
        if (x < 0) {
          pen = false;
          continue;
        }
        const prev = i > 0 ? replay.frames[i - 1] : null;
        const jump = prev && Math.hypot(prev[pi * 4] - x, prev[pi * 4 + 1] - y) > 2;
        if (!pen || jump) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        pen = true;
      }
      ctx.stroke();
    });
    // Événements passés
    for (const [et, ev] of replay.events) {
      if (et > t) break;
      const age = t - et;
      if (ev.k === 'arrest') {
        ctx.strokeStyle = '#ff4d5e';
        ctx.lineWidth = 3 * u;
        const s = 0.22;
        ctx.beginPath();
        ctx.moveTo(ev.x - s, ev.y - s);
        ctx.lineTo(ev.x + s, ev.y + s);
        ctx.moveTo(ev.x + s, ev.y - s);
        ctx.lineTo(ev.x - s, ev.y + s);
        ctx.stroke();
        if (age < 1.5) {
          ctx.strokeStyle = hexA('#ff4d5e', 1 - age / 1.5);
          circle(ctx, ev.x, ev.y, 0.3 + age);
          ctx.stroke();
        }
      } else if (ev.k === 'vault' && age < 3) {
        const v = w.vault;
        ctx.strokeStyle = hexA('#ffcc4d', 1 - age / 3);
        ctx.lineWidth = 3 * u;
        circle(ctx, v.x + 1, v.y + 1, 1 + age);
        ctx.stroke();
      } else if (ev.k === 'secure' && age < 3) {
        const v = w.entry.van;
        label(ctx, ev.kind === 'diamond' ? '+ 1 M€' : '+ 150 k€', v.x, v.y - 0.8 - age * 0.3, hexA('#ffcc4d', 1 - age / 3), 0.5);
      } else if (ev.k === 'emp' && age < 8) {
        ctx.strokeStyle = hexA('#8fe9ff', 0.5 * (1 - age / 8));
        ctx.lineWidth = 2 * u;
        circle(ctx, ev.x, ev.y, 3.5);
        ctx.stroke();
      }
    }
    // Cambrioleurs
    if (f >= 0) {
      const fr = replay.frames[f];
      const nx = replay.frames[Math.min(replay.frames.length - 1, f + 1)];
      replay.ids.forEach((id, pi) => {
        const x0 = fr[pi * 4],
          y0 = fr[pi * 4 + 1];
        if (x0 < 0) return;
        let x = x0,
          y = y0;
        const x1 = nx[pi * 4],
          y1 = nx[pi * 4 + 1];
        if (x1 >= 0 && Math.hypot(x1 - x0, y1 - y0) < 2) {
          x = x0 + (x1 - x0) * k;
          y = y0 + (y1 - y0) * k;
        }
        const a = x1 >= 0 && Math.hypot(x1 - x0, y1 - y0) > 0.01 ? Math.atan2(y1 - y0, x1 - x0) : -Math.PI / 2;
        const moving = x1 >= 0 && Math.hypot(x1 - x0, y1 - y0) > 0.05;
        const arrested = fr[pi * 4 + 2] === 1;
        const carry = fr[pi * 4 + 3];
        const n = this.names[id] ?? { name: '?', team: this.team, look: 0 };
        if (arrested) {
          ctx.fillStyle = 'rgba(255, 60, 80, 0.35)';
          circle(ctx, x, y, 0.55);
          ctx.fill();
        }
        drawRobber(ctx, x, y, a, TEAMS[n.team].color, n.look, { walk: t * 12, moving, carry: carry === 1 ? 1 : carry === 2 ? 2 : 0, arrested, t });
        if (carry === 1) drawDiamond(ctx, x, y - 0.55, 0.14, t);
        label(ctx, n.name, x, y - 0.62, hexA(TEAMS[n.team].color, 0.95), 0.3);
      });
    }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.stage.destroy();
  }
}
