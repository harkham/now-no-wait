// Mode développeur : les statistiques d'un bâtiment, pour l'équilibrer avec des données. Le plan, et dessus chaque
// arrestation (par un garde, une caméra, un laser) ; réussites, temps moyen, causes des échecs.
import { GRID_H, GRID_W } from '../../shared/constants';
import { presetLevel } from '../../shared/presets';
import { fmtTime } from '../../shared/scoring';
import { renderBlueprint } from '../render/textures';
import { h, modal } from './dom';

interface LevelStats {
  plays: number;
  wins: number;
  winTime: number;
  fails: Record<string, number>;
  arrests: [number, number, string, number][];
}

const CAUSE: Record<string, [string, string]> = {
  guard: ['#ffd166', 'Garde'],
  camera: ['#ff8fa3', 'Caméra'],
  laser: ['#ff4d6d', 'Laser'],
  other: ['#a0aec0', 'Autre'],
};
const FAILS: Record<string, string> = { police: 'Police arrivée', body: 'Corps découvert', arrest: 'Arrestation (Expert)', unmask: 'Assassin démasqué (Expert)', time: 'Temps écoulé' };

export async function showStats(key: string, name: string) {
  const body = h('div', { class: 'col stats' }, h('h2', null, `Statistiques · ${name}`), h('div', { class: 'muted' }, 'Chargement…'));
  modal(body, { width: 'min(980px, 96vw)' });
  let s: LevelStats;
  try {
    s = await (await fetch(`/api/stats?key=${encodeURIComponent(key)}`)).json();
  } catch {
    body.lastElementChild!.textContent = 'Serveur injoignable';
    return;
  }
  // Le plan, et les arrestations dessus (plus récentes : plus nettes)
  const S = 28;
  const cv = renderBlueprint(presetLevel(key.replace(/^preset:/, '')), S, 1);
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(S, 0, 0, S, 0, 0);
  s.arrests.forEach(([x, y, by], i) => {
    ctx.globalAlpha = 0.35 + 0.65 * ((i + 1) / s.arrests.length);
    ctx.fillStyle = (CAUSE[by] ?? CAUSE.other)[0];
    ctx.beginPath();
    ctx.arc(x, y, 0.22, 0, Math.PI * 2);
    ctx.fill();
  });
  cv.className = 'stats-map';
  cv.style.aspectRatio = `${GRID_W} / ${GRID_H}`;
  const count = (k: string) => s.arrests.filter((a) => (CAUSE[a[2]] ? a[2] : 'other') === k).length;
  const pct = s.plays ? Math.round((100 * s.wins) / s.plays) : 0;
  const fails = Object.entries(s.fails).sort((a, b) => b[1] - a[1]);
  const early = s.arrests.length ? fmtTime(s.arrests.reduce((a, r) => a + r[3], 0) / s.arrests.length) : '—';
  body.replaceChildren(
    h('h2', null, `Statistiques · ${name}`),
    h(
      'div',
      { class: 'row stats-sum' },
      h('div', null, h('b', null, String(s.plays)), ' casses'),
      h('div', null, h('b', null, `${pct} %`), ' réussis'),
      h('div', null, h('b', null, s.wins ? fmtTime(s.winTime / s.wins) : '—'), ' en moyenne'),
      h('div', null, h('b', null, String(s.arrests.length)), ` arrestations (vers ${early})`),
    ),
    cv,
    h('div', { class: 'row stats-legend' }, ...Object.keys(CAUSE).map((k) => h('span', null, h('i', { style: { background: CAUSE[k][0] } }), `${CAUSE[k][1]} · ${count(k)}`))),
    h('div', { class: 'muted small' }, fails.length ? `Échecs : ${fails.map(([k, n]) => `${FAILS[k] ?? k} ×${n}`).join(' · ')}` : 'Aucun échec enregistré.'),
  );
}
