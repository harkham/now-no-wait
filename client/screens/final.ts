// Bilan final : butin cumulé de l'équipe, manche par manche, et distinctions.
import { fmtMoney } from '../../shared/scoring';
import { sound } from '../audio/sound';
import { quitGame, type Screen } from '../main';
import { VAN_COLOR } from '../render/theme';
import { net } from '../net';
import { store } from '../store';
import { h, modal, toast } from '../ui/dom';
import { emblem, icon, soundButton } from '../ui/common';
import { highlights, renderShareCard } from '../ui/sharecard';
import { computeAwards } from './results';

export class FinalScreen implements Screen {
  el: HTMLElement;
  private raf = 0;
  private canvas: HTMLCanvasElement;
  private actions = h('div', { class: 'r-actions' });
  private off: () => void;

  constructor() {
    const room = store.room!;
    const won = room.history.filter((r) => r.heist.success).length;
    this.canvas = h('canvas', { class: 'confetti-layer' }) as HTMLCanvasElement;
    const awards = computeAwards(room.history);
    const hero = h(
      'div',
      { class: 'final-hero' },
      h('div', { class: 'emblem', style: { width: '150px', height: '150px' } }, emblem(150)),
      room.crew ? h('div', { class: 'final-crew' }, room.crew) : null,
      h('div', { class: 'kicker' }, `${won} casse${won > 1 ? 's' : ''} réussi${won > 1 ? 's' : ''} sur ${room.history.length}`),
      h('div', { class: 'ft', style: { color: 'var(--gold)' } }, fmtMoney(room.score)),
      h('div', { style: { fontSize: '20px', fontWeight: '700', marginTop: '8px' } }, 'Butin total de l’équipe'),
      h('div', { class: 'final-highlights' }, ...highlights(room).map((l) => h('div', null, l))),
    );
    const table = h(
      'div',
      { class: 'panel', style: { padding: '18px 22px' } },
      h('div', { class: 'kicker', style: { marginBottom: '10px' } }, 'Manche par manche'),
      ...room.history.map((r) =>
        h(
          'div',
          { class: 'r-line' },
          h('div', { class: 'rl' }, `Manche ${r.round} · ${r.levelName}`),
          h('div', { class: 'ra', style: { color: r.heist.success ? 'var(--gold)' : '#ff8a95' } }, `${r.heist.success ? '💎' : '✗'} ${fmtMoney(r.total)}`),
        ),
      ),
      h('div', { class: 'r-line', style: { borderBottom: '0' } }, h('div', { class: 'rl', style: { fontSize: '16px' } }, 'Total'), h('div', { class: 'ra', style: { fontSize: '16px', color: 'var(--gold)' } }, fmtMoney(room.score))),
    );
    this.el = h(
      'div',
      { class: 'screen final' },
      this.canvas,
      h('div', { class: 'corner-tools' }, soundButton()),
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
    this.confetti(VAN_COLOR);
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
      h('button', { class: 'btn big', onclick: () => (sound.click(), void this.share()) }, icon('trophy'), 'Partager la soirée'),
      h('button', { class: 'btn big ghost', onclick: () => quitGame() }, icon('exit'), 'Quitter'),
    );
  }

  /** Carte de la soirée : aperçu, à télécharger ou à copier pour l'envoyer à ses amis. */
  private async share() {
    const room = store.room;
    if (!room) return;
    const cv = await renderShareCard(room);
    const name = `${(room.crew || 'soiree').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.png`;
    const download = () => {
      const a = h('a', { href: cv.toDataURL('image/png'), download: name }) as HTMLAnchorElement;
      a.click();
      sound.click();
    };
    const copy = () =>
      cv.toBlob(async (blob) => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob! })]);
          toast('Image copiée : collez-la dans votre conversation', 'good');
          sound.success();
        } catch {
          toast('Copie impossible ici : téléchargez l’image', 'warn');
        }
      }, 'image/png');
    const img = h('img', { src: cv.toDataURL('image/png'), class: 'share-preview', alt: 'Carte de la soirée' });
    const close = modal(
      h(
        'div',
        { class: 'col' },
        h('h2', null, 'Partager la soirée'),
        img,
        h(
          'div',
          { class: 'row', style: { justifyContent: 'flex-end', gap: '8px' } },
          h('button', { class: 'btn', onclick: () => copy() }, 'Copier l’image'),
          h('button', { class: 'btn primary', onclick: () => download() }, 'Télécharger'),
          h('button', { class: 'btn ghost', onclick: () => close() }, 'Fermer'),
        ),
      ),
      { width: 'min(860px, 96vw)' },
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
