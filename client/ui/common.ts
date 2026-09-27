// Composants d'interface partagés : réglages audio, wiki, avatars, compte à rebours.
import { PLAYER_COLORS } from '../../shared/constants';
import { sound } from '../audio/sound';
import { allEntries, fillBrowser } from '../game/tutocoach';
import { drawPortrait } from '../render/portrait';
import { LOOKS } from '../render/theme';
import { h, modal, svg } from './dom';
import { FOX, ICONS } from './icons';

export function icon(name: keyof typeof ICONS, cls = '') {
  return svg(ICONS[name], cls);
}

export function avatar(look: number, color: number, size = 44): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, devicePixelRatio || 1);
  c.width = c.height = size * dpr;
  c.style.width = c.style.height = size + 'px';
  c.className = 'avatar';
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr * size, dpr * size);
  const col = PLAYER_COLORS[color]?.color ?? '#8a93a8';
  const g = ctx.createRadialGradient(0.5, 0.35, 0.05, 0.5, 0.5, 0.75);
  g.addColorStop(0, 'rgba(255,255,255,0.14)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1, 1);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, 1, 1, 0.24);
  ctx.clip();
  ctx.translate(0.02, 0.06);
  drawPortrait(ctx, look, col);
  ctx.restore();
  return c;
}

export function emblem(size = 40): HTMLElement {
  const e = svg(FOX, 'emblem');
  e.style.width = e.style.height = size + 'px';
  return e;
}

export function soundButton(): HTMLElement {
  const btn = h('button', { class: 'btn small icon ghost', 'data-tip': 'Son & musique' }, icon('sound'));
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const existing = document.querySelector('.sound-pop');
    if (existing) {
      existing.remove();
      return;
    }
    const r = btn.getBoundingClientRect();
    const pop = h('div', { class: 'sound-pop panel', style: { top: r.bottom + 8 + 'px', right: Math.max(8, innerWidth - r.right) + 'px' } }, ...volumeRows());
    document.body.appendChild(pop);
    const close = (e: PointerEvent) => {
      if (!pop.contains(e.target as Node)) {
        pop.remove();
        document.removeEventListener('pointerdown', close);
      }
    };
    setTimeout(() => document.addEventListener('pointerdown', close), 0);
  });
  return btn;
}

function volumeRows(): HTMLElement[] {
  const mk = (label: string, val: number, set: (v: number) => void) => {
    const input = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: val }) as HTMLInputElement;
    input.addEventListener('input', () => {
      set(Number(input.value));
      sound.click();
    });
    return h('label', { class: 'sound-row' }, h('span', null, label), input);
  };
  return [mk('Musique', sound.musicVol, (v) => sound.setMusic(v)), mk('Effets', sound.sfxVol, (v) => sound.setSfx(v))];
}

// Menu Options (fenêtre centrée), ouvert depuis l'accueil et le menu pause.
export function showOptions() {
  const close = modal(
    h('div', { class: 'col' }, h('h2', null, 'Options'), ...volumeRows(), h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => close() }, 'Fermer'))),
    { width: '360px' },
  );
}

export function optionsButton(): HTMLElement {
  const b = h('button', { class: 'btn small icon ghost', 'data-tip': 'Options' }, icon('gear'));
  b.addEventListener('click', () => {
    sound.click();
    showOptions();
  });
  return b;
}

// Wiki : toutes les fiches de l'entraînement, ouvert depuis l'accueil et le menu pause (par-dessus lui).
export function showWiki() {
  sound.click();
  const back = h('div', { class: 'modal-back tc-back' });
  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    back.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('pointerdown', (e) => e.target === back && close());
  document.body.append(back);
  fillBrowser(back, 'Wiki du casse', 'Échap', allEntries(), 0, close);
}

export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function lookName(look: number) {
  return LOOKS[look % LOOKS.length].name;
}
