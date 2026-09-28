// Entraînement : l'ouverture, jouée une fois au tout début. D'abord un flashback en bande dessinée : le casse
// raté de Lulu, toute seule (lasers, caméra, garde, tampon « RATÉ »), et sa leçon. Puis le présent : la rue de
// nuit en bandes de cinéma, Lulu qui se présente (voix et sous-titres), et le titre du premier soir.
// Le casse attend pendant ce temps ; un clic ou une touche passe l'ouverture.
import { sound } from '../audio/sound';
import { avatar } from '../ui/common';
import { h } from '../ui/dom';

/** Lulu : sa dégaine et sa couleur (voir server/scene.ts). */
const LULU = { look: 2, color: 5 };

/** Répliques de Lulu au présent, avec leur durée d'affichage (ms). */
const LINES: [string, number][] = [
  ['Salut. Moi c’est Lulu. Oui, cette Lulu.', 2200],
  ['Cette fois, je monte une équipe. Cinq soirs, cinq postes : je veux voir ce que tu vaux.', 3400],
];

/** Une case de la planche : légende en haut, dessin, bruitage et bulle. */
function panel(caption: string, art: HTMLElement, sfx: string, speech: string | null, tone: string): HTMLElement {
  return h(
    'div',
    { class: `op-panel ${tone}` },
    h('div', { class: 'op-caption' }, caption),
    h('div', { class: 'op-art' }, art),
    h('div', { class: 'op-sfx' }, sfx),
    ...(speech ? [h('div', { class: 'op-speech' }, speech)] : []),
  );
}

function lulu(size: number, cls = ''): HTMLElement {
  return h('div', { class: `op-lulu ${cls}` }, avatar(LULU.look, LULU.color, size));
}

/**
 * Joue l'ouverture par-dessus la vue du casse (`view`, dont l'interface est masquée le temps de la scène).
 * `title` : le premier soir (« 🔧 Le passe-muraille »). `done` est appelé à la fin, ou quand le joueur passe.
 */
export function playOpening(view: HTMLElement, title: string, done: () => void): void {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const k = reduced ? 0.6 : 1;

  // Le flashback : une planche de quatre cases, puis le tampon.
  const panels = [
    panel(
      'Il y a trois semaines. Le Musée des Beaux-Diamants.',
      h('div', { class: 'op-scene' }, h('div', { class: 'op-sign' }, '💎 Musée des Beaux-Diamants'), lulu(96, 'proud')),
      '',
      'Une équipe\u00a0? Pour quoi faire\u00a0?',
      'calm',
    ),
    panel('Minute 2.', h('div', { class: 'op-scene' }, h('div', { class: 'op-lasers' }, h('i'), h('i'), h('i')), lulu(72, 'zapped')), 'BZZZT\u00a0!', 'C’était pas là, ça.', 'red'),
    panel('Minute 3. Souriez, vous êtes filmée.', h('div', { class: 'op-scene' }, h('div', { class: 'op-cam' }, '📹'), lulu(72, 'caught')), 'CLIC\u00a0!', null, 'white'),
    panel('Minute 4.', h('div', { class: 'op-scene' }, h('div', { class: 'op-guard' }, '👮'), lulu(64, 'run')), 'WIIIOU WIIIOU', 'HÉ\u00a0! VOUS, LÀ\u00a0!', 'siren'),
  ];
  const stamp = h('div', { class: 'op-stamp' }, 'RATÉ');
  const loot = h('div', { class: 'op-loot' }, 'Butin : un porte-clés de la boutique souvenirs.');
  const page = h('div', { class: 'op-page' }, ...panels, stamp);
  const comic = h('div', { class: 'op-comic' }, page, loot);

  const black = h('div', { class: 'op-black' });
  const typed = h('div', { class: 'op-typed' });
  black.append(typed);
  const flash = h('div', { class: 'op-flash' });
  const sub = h('div', { class: 'op-sub hidden' });
  const card = h('div', { class: 'op-card hidden' }, h('div', { class: 'op-kicker' }, 'Entraînement'), h('div', { class: 'op-title' }, 'Soir 1'), h('div', { class: 'op-name' }, title));
  const skip = h('button', { class: 'btn small ghost op-skip' }, 'Passer');
  const root = h('div', { class: 'opening' }, h('div', { class: 'op-band top' }), h('div', { class: 'op-band bottom' }), sub, card, black, comic, flash, skip);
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

  const shake = () => {
    root.classList.remove('shake');
    void root.offsetWidth;
    root.classList.add('shake');
  };
  const strobe = (cls: string) => {
    flash.className = 'op-flash';
    void flash.offsetWidth;
    flash.classList.add(cls);
  };
  const type = (from: number, text: string) => {
    for (let i = 1; i <= text.length; i++) at(from + i * 36, () => (typed.textContent = text.slice(0, i)));
    return from + text.length * 36;
  };

  // 1. Le flashback : les cases claquent une à une.
  let t = 0;
  at(t, () => sound.intro());
  const beats: [number, () => void][] = [
    [300, () => sound.whoosh()],
    [1700, () => (sound.emp(), strobe('red'), shake())],
    [1700, () => (sound.key(), strobe('white'))],
    [1800, () => (sound.caught(), sound.alarm(), strobe('siren'), shake())],
  ];
  panels.forEach((p, i) => {
    t += beats[i][0];
    at(t, () => {
      p.classList.add('in');
      beats[i][1]();
    });
  });
  // 2. Le tampon.
  t += 2300;
  at(t, () => (stamp.classList.add('in'), sound.stab(), shake()));
  at(t + 450, () => (loot.classList.add('in'), sound.fail()));
  t += 2600;
  // 3. La leçon, dans le noir, puis le présent.
  at(t, () => comic.classList.add('out'));
  t = type(t + 500, 'Leçon n° 1 : on ne braque jamais seule.') + 1100;
  at(t, () => (typed.textContent = ''));
  t = type(t + 200, 'Aujourd’hui. 23 h 40.') + 900;
  // 4. Le noir s'ouvre sur la rue : Lulu se présente.
  at(t, () => black.classList.add('out'));
  t += 900;
  for (const [line, dur] of LINES) {
    at(t, () => {
      sub.classList.remove('hidden');
      sub.replaceChildren(h('strong', null, 'Lulu'), ' — ', line);
      sound.voice(line);
    });
    t += dur;
  }
  // 5. Le premier soir.
  at(t, () => {
    sub.classList.add('hidden');
    card.classList.remove('hidden');
  });
  at(t + 2200, finish);
}
