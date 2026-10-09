import '@fontsource/bebas-neue';
import '@fontsource-variable/space-grotesk';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import './styles/main.css';
import './styles/screens.css';

import { GAME_NAME } from '../shared/constants';
import { applyPatch } from '../shared/edit';
import { sound } from './audio/sound';
import { net } from './net';
import { DesignScreen } from './screens/design';
import { FinalScreen } from './screens/final';
import { HeistScreen } from './screens/heist';
import { HomeScreen } from './screens/home';
import { LobbyScreen } from './screens/lobby';
import { ResultsScreen } from './screens/results';
import { store } from './store';
import { prefs } from './prefs';
import { BP } from './render/bpicons';
import { setColorblind } from './render/theme';
import { h, installTooltips, modal, toast } from './ui/dom';

export interface Screen {
  el: HTMLElement;
  destroy(): void;
}

const app = document.getElementById('app')!;
let current: { key: string; screen: Screen } | null = null;
let connBanner: HTMLElement | null = null;

/** Écran d'attente (le plan n'est pas encore arrivé après une reconnexion). */
class LoadingScreen implements Screen {
  el = h(
    'div',
    { class: 'screen' },
    h('div', { class: 'overlay-center' }, h('div', { class: 'panel row', style: { padding: '22px 28px' } }, h('div', { class: 'spinner' }), 'Chargement de la partie…')),
  );
  destroy() {}
}

function desiredKey(): string {
  const r = store.room;
  if (!r || !store.me) return 'home';
  if (r.phase === 'design' && !store.level) return 'loading';
  // La manche fait partie de la clé : une reconnexion à la manche suivante reconstruit l'écran.
  if (r.phase === 'design' || r.phase === 'heist' || r.phase === 'results') return `${r.phase}:${r.round}`;
  return r.phase;
}

function route(force = false) {
  const key = desiredKey();
  if (!force && current?.key === key) return;
  current?.screen.destroy();
  current?.screen.el.remove();
  let screen: Screen;
  switch (key.split(':')[0]) {
    case 'loading':
      screen = new LoadingScreen();
      break;
    case 'lobby':
      screen = new LobbyScreen();
      break;
    case 'design':
      screen = new DesignScreen();
      break;
    case 'heist':
      screen = new HeistScreen();
      break;
    case 'results':
      screen = new ResultsScreen();
      break;
    case 'final':
      screen = new FinalScreen();
      break;
    default:
      screen = new HomeScreen();
  }
  current = { key, screen };
  app.appendChild(screen.el);
}

// ── Messages serveur ─────────────────────────────────────
net.on('welcome', (m) => {
  // Le serveur renvoie juste après le plan, les casses en cours et les résultats :
  // on oublie les casses d'une éventuelle manche précédente.
  store.heists.clear();
  store.me = m.you;
  store.room = m.room;
  net.setRejoin(m.room.code);
  // L'Atelier et l'entraînement se jouent seuls : pas de code à partager dans l'adresse.
  const hash = m.room.kind === 'atelier' || m.room.tutorial ? '' : '#' + m.room.code;
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + hash);
  store.emit('room');
  route();
});

net.on('room', (m) => {
  const prev = store.room?.phase;
  store.room = m.room;
  if (prev && prev !== m.room.phase) {
    if (m.room.phase !== 'heist') store.heists.clear();
    sound.whoosh();
  }
  store.emit('room');
  route();
});

net.on('level', (m) => {
  store.level = m.level;
  store.levelVersion = m.version;
  store.emit('level');
  route();
});

net.on('patch', (m) => {
  if (!store.level) return;
  applyPatch(store.level, m.patch);
  store.levelVersion = m.version;
  store.emit('level');
});

net.on('heist', (m) => {
  // Un nouveau casse remplace le précédent (l'entraînement enchaîne les rôles sans quitter la phase de casse).
  for (const [id, i] of store.heists) if (id !== m.info.id && i.mode === m.info.mode) store.heists.delete(id);
  store.heists.set(m.info.id, m.info);
  store.emit('heist');
});

net.on('round', (m) => {
  store.lastRound = m.result;
  store.emit('round');
});

net.on('toast', (m) => toast(m.msg, m.kind ?? 'info'));

net.on('error', (m) => {
  toast(m.msg, 'bad', 4500);
  if (m.fatal) {
    net.close();
    store.room = null;
    store.me = '';
    history.replaceState(null, '', location.pathname);
    route();
  }
});

function hideBanner() {
  connBanner?.remove();
  connBanner = null;
}

net.onStatus = (s) => {
  if (s === 'lost' && store.room) {
    if (!connBanner) {
      connBanner = h('div', { class: 'conn-lost' }, h('div', { class: 'spinner' }), 'Connexion perdue — reconnexion…');
      document.body.appendChild(connBanner);
    }
  } else if (s === 'replaced') {
    hideBanner();
    const code = store.room?.code;
    connBanner = h(
      'div',
      { class: 'conn-lost' },
      'Cette partie est ouverte dans un autre onglet.',
      code
        ? h(
            'button',
            {
              class: 'btn small',
              onclick: () => {
                hideBanner();
                joinRoom({ code });
              },
            },
            'Jouer ici',
          )
        : null,
    );
    document.body.appendChild(connBanner);
  } else hideBanner();
};

// ── Démarrage ────────────────────────────────────────────
export function joinRoom(opts: { create?: boolean; atelier?: boolean; tutorial?: boolean; code?: string }) {
  sound.unlock();
  net.connect({ t: 'hello', session: store.session, profile: store.profile, name: store.name || 'Anonyme', look: store.look, color: store.color, create: !!opts.create, atelier: !!opts.atelier, tutorial: !!opts.tutorial, room: opts.code, dev: store.dev });
}

export function leaveRoom() {
  net.close();
  hideBanner();
  store.room = null;
  store.me = '';
  store.level = null;
  store.heists.clear();
  store.lastRound = null;
  history.replaceState(null, '', location.pathname);
  route();
}

/**
 * Quitter une partie : l'hôte la dissout pour tout le monde, on lui demande donc confirmation.
 */
export function quitGame() {
  const room = store.room;
  const others = room?.players.filter((p) => p.id !== store.me && p.online).length ?? 0;
  const dissolves = room?.kind === 'game' && store.isHost && others > 0;
  if (!dissolves) return leaveRoom();
  const close = modal(
    h(
      'div',
      { class: 'col' },
      h('h2', null, 'Annuler la partie ?'),
      h('p', { class: 'muted' }, `Vous êtes l’hôte : ${others > 1 ? `les ${others} autres joueurs seront renvoyés` : 'l’autre joueur sera renvoyé'} à l’accueil.`),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn', onclick: () => close() }, 'Rester'),
        h('button', { class: 'btn primary', onclick: () => (close(), leaveRoom()) }, 'Annuler la partie'),
      ),
    ),
    { width: '420px' },
  );
}

// Accès de débogage (tests automatisés, console).
(window as unknown as { __ct: unknown }).__ct = { net, store };

installTooltips();
// Préférences d'affichage : la palette de la sécurité suit l'option daltonisme.
const applyPrefs = () => {
  setColorblind(prefs.colorblind);
  BP.camera = prefs.colorblind ? '#5aa2ff' : '#ff8fa3';
  BP.laser = prefs.colorblind ? '#ffb020' : '#ff4d6d';
};
applyPrefs();
prefs.on(applyPrefs);
// Un bouton cliqué ne garde pas le focus : Espace / Entrée restent des touches de jeu.
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest?.('button');
  if (b) setTimeout(() => b.blur(), 0);
});
document.addEventListener('pointerdown', () => sound.unlock(), { once: true });
document.addEventListener('keydown', () => sound.unlock(), { once: true });
document.addEventListener('contextmenu', (e) => {
  if ((e.target as HTMLElement).tagName === 'CANVAS') e.preventDefault();
});

// Second onglet du mode dev : l'adresse perd son marqueur, pour qu'un rechargement garde la même place.
if (location.search) history.replaceState(null, '', location.pathname + location.hash);
const hashCode = location.hash.replace('#', '').toUpperCase();
if (/^[A-Z]{4}$/.test(hashCode) && store.name) {
  joinRoom({ code: hashCode });
  route();
} else route();

// Code de partie tapé dans l'adresse d'un onglet déjà ouvert (la page ne se recharge pas).
window.addEventListener('hashchange', () => {
  const code = location.hash.replace('#', '').toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return;
  if (store.room) {
    if (code === store.room.code) return;
    history.replaceState(null, '', '#' + store.room.code);
    toast('Quittez d’abord la partie en cours', 'warn');
    return;
  }
  if (store.name) joinRoom({ code });
  // Sans nom de code, l'accueil affiche l'invitation à rejoindre.
  else route(true);
});

if (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches) {
  const w = h('div', { class: 'touch-warning' }, `${GAME_NAME} se joue au clavier et à la souris : ouvrez-le sur un ordinateur pour une meilleure expérience.`);
  document.body.appendChild(w);
  setTimeout(() => w.remove(), 8000);
}
