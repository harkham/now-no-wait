// Podium final : l'équipe au plus gros butin cumulé remporte « le casse du siècle ».
import { TEAMS } from '../../shared/constants';
import { fmtMoney } from '../../shared/scoring';
import { sound } from '../audio/sound';
import { leaveRoom, type Screen } from '../main';
import { net } from '../net';
import { store } from '../store';
import { h } from '../ui/dom';
import { emblem, helpButton, icon, soundButton } from '../ui/common';
import { computeAwards } from './results';

export class FinalScreen implements Screen {
  el: HTMLElement;
  private raf = 0;
  private canvas: HTMLCanvasElement;
  private actions = h('div', { class: 'r-actions' });
  private off: () => void;

  constructor() {
    const room = store.room!;
    const s = room.teams.map((t) => t.score);
    const counts = [0, 1].map((t) => room.players.filter((p) => p.team === t).length);
    const solo = room.solo;
    const winner = solo ? (counts[0] ? 0 : 1) : s[0] === s[1] ? -1 : s[0] > s[1] ? 0 : 1;
    this.canvas = h('canvas', { class: 'confetti-layer' }) as HTMLCanvasElement;
    const awards = computeAwards(room.history);
    const hero =
      winner >= 0
        ? h(
            'div',
            { class: 'final-hero' },
            h('div', { class: 'emblem', style: { width: '150px', height: '150px' } }, emblem(winner, 150)),
            h('div', { class: 'kicker' }, solo ? 'Entraînement terminé' : 'Vainqueurs'),
            h('div', { class: 'ft', style: { color: TEAMS[winner].color } }, TEAMS[winner].name),
            h('div', { style: { fontSize: '20px', fontWeight: '700', marginTop: '8px' } }, solo ? `Butin total : ${fmtMoney(s[winner])}` : 'remportent le casse du siècle !'),
          )
        : h('div', { class: 'final-hero' }, h('div', { class: 'ft' }, 'ÉGALITÉ PARFAITE'), h('div', { style: { fontSize: '20px', fontWeight: '700' } }, 'Les deux équipes repartent… avec exactement le même butin.'));
    const table = h(
      'div',
      { class: 'panel', style: { padding: '18px 22px' } },
      h('div', { class: 'kicker', style: { marginBottom: '10px' } }, 'Manche par manche'),
      ...room.history.map((r) =>
        h(
          'div',
          { class: 'r-line' },
          h('div', { class: 'rl' }, `Manche ${r.round}`),
          h(
            'div',
            { class: 'ra', style: { display: 'flex', gap: '18px' } },
            ...r.teams.map((t) => h('span', { style: { color: TEAMS[t.team].color } }, t.played ? fmtMoney(t.total) : '—')),
          ),
        ),
      ),
      h(
        'div',
        { class: 'r-line', style: { borderBottom: '0' } },
        h('div', { class: 'rl', style: { fontSize: '16px' } }, 'Total'),
        h('div', { class: 'ra', style: { display: 'flex', gap: '18px', fontSize: '16px' } }, ...[0, 1].map((t) => h('span', { style: { color: TEAMS[t].color } }, fmtMoney(s[t])))),
      ),
    );
    this.el = h(
      'div',
      { class: 'screen final' },
      this.canvas,
      h('div', { class: 'corner-tools' }, helpButton(), soundButton()),
      h(
        'div',
        { class: 'results-wrap' },
        hero,
        table,
        awards.length
          ? h(
              'div',
              { class: 'awards' },
              ...awards.map((a) => h('div', { class: 'award panel' }, h('div', { class: 'aw-ic' }, a.icon), h('div', null, h('div', { class: 'aw-t' }, a.title), h('div', null, h('b', null, a.who)), h('div', { class: 'aw-d' }, a.desc)))),
            )
          : null,
        this.actions,
      ),
    );
    sound.music('results');
    sound.success();
    this.confetti(winner >= 0 ? TEAMS[winner].color : '#ffcc4d');
    this.renderActions();
    this.off = store.on('room', () => this.renderActions());
  }

  /** L'hôte peut changer (départ) : les boutons sont recalculés à chaque mise à jour du salon. */
  private renderActions() {
    this.actions.replaceChildren(
      store.isHost
        ? h(
            'button',
            {
              class: 'btn primary big',
              onclick: () => {
                sound.click();
                net.send({ t: 'lobby' });
              },
            },
            icon('play'),
            'Rejouer (retour au salon)',
          )
        : h('div', { class: 'muted' }, 'L’hôte peut relancer une partie.'),
      h('button', { class: 'btn big ghost', onclick: () => leaveRoom() }, icon('exit'), 'Quitter'),
    );
  }

  private confetti(main: string) {
    const c = this.canvas;
    const ctx = c.getContext('2d')!;
    const cols = [main, '#ffcc4d', '#ffffff', '#5ce1ff', '#ff7ab6'];
    const parts = Array.from({ length: 160 }, () => ({
      x: Math.random(),
      y: -Math.random() * 0.6,
      vx: (Math.random() - 0.5) * 0.08,
      vy: 0.08 + Math.random() * 0.12,
      r: Math.random() * 6,
      vr: (Math.random() - 0.5) * 8,
      s: 6 + Math.random() * 8,
      c: cols[Math.floor(Math.random() * cols.length)],
    }));
    let last = performance.now();
    const t0 = last;
    const loop = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = (c.width = innerWidth),
        hh = (c.height = innerHeight);
      ctx.clearRect(0, 0, w, hh);
      const fade = Math.max(0, 1 - (now - t0 - 5000) / 3000);
      for (const p of parts) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += p.vr * dt;
        if (p.y > 1.05 && fade > 0.5) {
          p.y = -0.05;
          p.x = Math.random();
        }
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x * w, p.y * hh);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (fade > 0) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.off();
  }
}
