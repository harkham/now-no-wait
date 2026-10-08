// Signaux posés sur le plan : un point (clic), ou un ordre choisi dans la roue des signaux (clic droit).
import { PING_KINDS, type PingKind } from '../../shared/protocol';
import { h } from '../ui/dom';

/** Icône, nom et couleur de chaque signal (sans couleur : celle du joueur qui le pose). */
export const PINGS: Record<PingKind, { icon: string; label: string; color?: string }> = {
  here: { icon: '📍', label: 'Ici' },
  stop: { icon: '✋', label: 'Stop', color: '#ff5a5f' },
  go: { icon: '➜', label: 'Fonce', color: '#7dffb2' },
  danger: { icon: '⚠', label: 'Danger', color: '#ffb547' },
};

/** Place de chaque signal dans la roue (angle, en partant du haut). */
const ANGLE: Record<PingKind, number> = { here: -Math.PI / 2, go: 0, stop: Math.PI / 2, danger: Math.PI };

/** Ouvre la roue des signaux à ce point de l'écran ; `pick` reçoit le signal choisi. Un clic à côté ou Échap la ferme. */
export function openPingWheel(parent: HTMLElement, x: number, y: number, pick: (k: PingKind) => void): void {
  const r = parent.getBoundingClientRect();
  const wheel = h('div', { class: 'ping-wheel', style: { left: `${x - r.left}px`, top: `${y - r.top}px` } });
  const close = () => {
    wheel.remove();
    window.removeEventListener('pointerdown', away, true);
    window.removeEventListener('keydown', esc, true);
  };
  const away = (e: PointerEvent) => {
    if (!wheel.contains(e.target as Node)) close();
  };
  const esc = (e: KeyboardEvent) => {
    if (e.code !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  for (const k of PING_KINDS) {
    const a = ANGLE[k];
    wheel.append(
      h(
        'button',
        {
          class: 'pw-btn',
          style: { left: `${Math.cos(a) * 62}px`, top: `${Math.sin(a) * 62}px`, borderColor: PINGS[k].color ?? '' },
          onpointerdown: (e: PointerEvent) => {
            e.stopPropagation();
            close();
            pick(k);
          },
        },
        h('span', { class: 'pw-icon' }, PINGS[k].icon),
        PINGS[k].label,
      ),
    );
  }
  parent.append(wheel);
  window.addEventListener('pointerdown', away, true);
  window.addEventListener('keydown', esc, true);
}
