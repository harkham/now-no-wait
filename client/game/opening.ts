// Entraînement : l'ouverture, jouée une fois au tout début. Écran noir, une ligne qui s'écrit, puis le
// van qui arrive dans la rue en bandes de cinéma, Lulu qui se présente (voix et sous-titres), et le titre
// du premier soir. Le casse attend pendant ce temps ; un clic ou une touche passe l'ouverture.
import { sound } from '../audio/sound';
import { h } from '../ui/dom';

/** Répliques de Lulu, avec leur durée d'affichage (ms). */
const LINES: [string, number][] = [
  ['Salut. Moi c’est Lulu.', 1700],
  ['Je monte une équipe pour un gros coup. Cinq soirs, cinq postes : je veux voir ce que tu vaux.', 3400],
];

/**
 * Joue l'ouverture par-dessus la vue du casse (`view`, dont l'interface est masquée le temps de la scène).
 * `title` : le premier soir (« 🔧 Le passe-muraille »). `done` est appelé à la fin, ou quand le joueur passe.
 */
export function playOpening(view: HTMLElement, title: string, done: () => void): void {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const k = reduced ? 0.5 : 1;
  const black = h('div', { class: 'op-black' });
  const typed = h('div', { class: 'op-typed' });
  black.append(typed);
  const sub = h('div', { class: 'op-sub hidden' });
  const card = h('div', { class: 'op-card hidden' }, h('div', { class: 'op-kicker' }, 'Entraînement'), h('div', { class: 'op-title' }, 'Soir 1'), h('div', { class: 'op-name' }, title));
  const skip = h('button', { class: 'btn small ghost op-skip' }, 'Passer');
  const root = h('div', { class: 'opening' }, h('div', { class: 'op-band top' }), h('div', { class: 'op-band bottom' }), sub, card, black, skip);
  view.classList.add('in-opening');
  document.body.append(root);

  const timers: number[] = [];
  const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms * k));
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    window.removeEventListener('keydown', onKey, true);
    root.classList.add('out');
    view.classList.remove('in-opening');
    window.setTimeout(() => root.remove(), 500);
    done();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space' && e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    finish();
  };
  window.addEventListener('keydown', onKey, true);
  root.addEventListener('pointerdown', (e) => (e.preventDefault(), finish()));

  // 1. Une ligne qui s'écrit, dans le noir.
  const text = '23 h 40.\nUne rue calme. Un van, moteur coupé.';
  for (let i = 1; i <= text.length; i++) at(200 + i * 38, () => (typed.textContent = text.slice(0, i)));
  // 2. Le noir s'ouvre sur la rue : le van arrive.
  let t = 200 + text.length * 38 + 700;
  at(t, () => black.classList.add('out'));
  t += 900;
  // 3. Lulu se présente.
  for (const [line, dur] of LINES) {
    at(t, () => {
      sub.classList.remove('hidden');
      sub.replaceChildren(h('strong', null, 'Lulu'), ' — ', line);
      sound.voice(line);
    });
    t += dur;
  }
  // 4. Le premier soir.
  at(t, () => {
    sub.classList.add('hidden');
    card.classList.remove('hidden');
  });
  at(t + 2200, finish);
}
