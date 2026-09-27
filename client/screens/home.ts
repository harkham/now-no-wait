// Écran d'accueil : un casse joue en fond sur le plan de la banque, formulaire pour créer / rejoindre.
import { BX0, BY0, TEAMS } from '../../shared/constants';
import { buildPatrol, patrolPose } from '../../shared/patrol';
import { presetLevel } from '../../shared/presets';
import { fmtMoney } from '../../shared/scoring';
import { emptyDyn, type GuardObj } from '../../shared/types';
import { sound } from '../audio/sound';
import { joinRoom, type Screen } from '../main';
import { Scene, type Actor } from '../render/scene';
import { Stage } from '../render/stage';
import { LOOKS } from '../render/theme';
import { store } from '../store';
import { h, modal, toast } from '../ui/dom';
import { avatar, helpButton, icon, optionsButton, showRules } from '../ui/common';
import { showTalents } from '../ui/talents';
import { lookButton } from './lobby';

const L = (x: number, y: number): [number, number] => [BX0 + x, BY0 + y];

export function logo(size = 120): HTMLElement {
  return h(
    'div',
    { class: 'logo', style: { fontSize: size + 'px' } },
    h('span', { class: 'blind' }, 'BLIND'),
    h('span', { class: 'heist' }, 'HEIST'),
  );
}

// Tuile d'accès aux modes secondaires (entraînement, atelier, talents).
function modeTile(ic: Parameters<typeof icon>[0], title: string, sub: string, onclick: () => void): HTMLElement {
  return h(
    'button',
    { class: 'mode-tile', onclick },
    h('span', { class: 'mode-icon' }, icon(ic)),
    h('span', { class: 'mode-title' }, title),
    h('span', { class: 'mode-sub' }, sub),
  );
}

export class HomeScreen implements Screen {
  el: HTMLElement;
  private stage: Stage;
  private scene: Scene;
  private raf = 0;
  private t0 = performance.now();
  private last = performance.now();
  private unsub: () => void;
  private onlineTimer: number;

  constructor() {
    const bg = h('div', { class: 'home-bg' });
    const nameInput = h('input', { class: 'input', maxlength: 16, placeholder: 'Votre nom de code', value: store.name, spellcheck: 'false' }) as HTMLInputElement;
    const codeInput = h('input', { class: 'input code', maxlength: 4, placeholder: 'CODE', value: location.hash.replace('#', '').toUpperCase().slice(0, 4), spellcheck: 'false' }) as HTMLInputElement;
    const lookName = h('div', { class: 'look-name' }, LOOKS[store.look].name);
    const looks = h('div', { class: 'looks' });
    const renderLooks = () => {
      looks.innerHTML = '';
      LOOKS.forEach((lk, i) => {
        const b = lookButton(i, i === store.look, avatar(i, -1, 46));
        if (i >= store.looks) return looks.appendChild(b);
        b.addEventListener('click', () => {
          store.setProfile(store.name, i);
          lookName.textContent = lk.name;
          sound.click();
          renderLooks();
        });
        looks.appendChild(b);
      });
    };
    renderLooks();

    // Progression (lue sur le serveur) et mode développeur.
    const progressLine = h('div', { class: 'muted progress-line' });
    const devLabel = h('span');
    const devBtn = h('button', { class: 'btn ghost small', 'data-tip': 'Débloque tous les bâtiments', onclick: () => (sound.click(), store.setDev(!store.dev)) }, icon('bolt'), devLabel);
    const resetBtn = h('button', { class: 'btn ghost small', 'data-tip': 'Mode développeur : repartir de zéro', onclick: () => (sound.click(), askReset()) }, icon('undo'), 'Réinitialiser');
    const renderProgress = () => {
      // Dégaine devenue indisponible (mode développeur coupé) : retour à la première.
      if (store.look >= store.looks) store.setProfile(store.name, 0);
      lookName.textContent = LOOKS[store.look].name;
      renderLooks();
      const { money, wins } = store.progress;
      progressLine.textContent =
        (store.dev ? 'Mode développeur : tous les bâtiments · ' : '') + `${fmtMoney(money)} en poche · ${wins} casse${wins > 1 ? 's' : ''} réussi${wins > 1 ? 's' : ''}`;
      devLabel.textContent = store.dev ? 'Mode dev : activé' : 'Mode dev';
      devBtn.classList.toggle('dev-on', store.dev);
      resetBtn.classList.toggle('hidden', !store.dev);
    };
    this.unsub = store.on('profile', renderProgress);
    renderProgress();
    void store.loadProgress();

    const ensureName = (): boolean => {
      const n = nameInput.value.trim();
      if (!n) {
        nameInput.classList.remove('shake');
        void nameInput.offsetWidth;
        nameInput.classList.add('shake');
        nameInput.focus();
        toast('Choisissez d’abord un nom de code', 'warn');
        sound.error();
        return false;
      }
      store.setProfile(n.slice(0, 16), store.look);
      return true;
    };
    const create = () => {
      if (!ensureName()) return;
      sound.click();
      joinRoom({ create: true });
    };
    const atelier = () => {
      if (!ensureName()) return;
      sound.click();
      joinRoom({ create: true, atelier: true });
    };
    const tutorial = () => {
      if (!ensureName()) return;
      sound.click();
      joinRoom({ create: true, tutorial: true });
    };
    const join = () => {
      if (!ensureName()) return;
      const code = codeInput.value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) {
        toast('Le code de partie fait 4 lettres', 'warn');
        codeInput.focus();
        sound.error();
        return;
      }
      sound.click();
      joinRoom({ code });
    };
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') (codeInput.value.length === 4 ? join : create)();
    });
    codeInput.addEventListener('input', () => (codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z]/g, '')));
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') join();
    });

    // Joueurs actuellement en partie (toutes salles confondues), rafraîchi régulièrement.
    const online = h('span', { class: 'muted' });
    const refreshOnline = async () => {
      try {
        const { players } = (await (await fetch('/api/players')).json()) as { players: number };
        online.textContent = `· ${players} joueur${players > 1 ? 's' : ''} en partie`;
      } catch {}
    };
    void refreshOnline();
    this.onlineTimer = window.setInterval(refreshOnline, 15_000);

    const hasInvite = codeInput.value.length === 4;
    this.el = h(
      'div',
      { class: 'screen home' },
      bg,
      h('div', { class: 'home-shade' }),
      h('div', { class: 'corner-tools' }, resetBtn, devBtn, helpButton(), optionsButton()),
      h(
        'div',
        { class: 'home-ui' },
        h('div', { class: 'kicker home-kicker' }, 'Jeu de braquage coopératif · en vocal'),
        logo(128),
        h('p', { class: 'tagline' }, 'Chacun ne voit qu’une partie de la sécurité. ', h('br'), 'Guidez-vous… ou tombez ensemble.'),
        h(
          'div',
          { class: 'home-card panel' },
          h('label', { class: 'field-label' }, 'Nom de code'),
          nameInput,
          h('div', { class: 'row look-row' }, h('label', { class: 'field-label' }, 'Dégaine'), lookName),
          looks,
          progressLine,
          hasInvite
            ? h(
                'div',
                { class: 'col' },
                h('button', { class: 'btn primary big', onclick: join }, icon('users'), `Rejoindre la partie ${codeInput.value}`),
                h('div', { class: 'or' }, h('span', null, 'ou')),
                h('button', { class: 'btn big', onclick: create }, icon('plus'), 'Créer ma propre partie'),
              )
            : h(
                'div',
                { class: 'col' },
                h('button', { class: 'btn primary big', onclick: create }, icon('plus'), 'Créer une partie'),
                h('div', { class: 'or' }, h('span', null, 'ou rejoindre avec un code')),
                h('div', { class: 'row' }, codeInput, h('button', { class: 'btn big', onclick: join }, 'Rejoindre')),
              ),
        ),
        h(
          'div',
          { class: 'home-modes' },
          modeTile('flag', 'Entraînement', 'Chaque rôle et ses pouvoirs, en solo', tutorial),
          modeTile('wall', 'Atelier de plans', 'Créer et tester vos bâtiments', atelier),
          modeTile('sparkle', 'Talents', 'Dépenser le butin pour vos postes', () => (sound.click(), showTalents())),
        ),
        h(
          'div',
          { class: 'home-foot' },
          h('button', { class: 'btn ghost small', onclick: () => showRules() }, icon('help'), 'Comment jouer ?'),
          h('span', { class: 'muted' }, '1 à 6 joueurs'),
          online,
        ),
      ),
    );

    // ── Fond animé ──
    const level = presetLevel('banque');
    this.stage = new Stage(bg, 0);
    this.stage.cover = true;
    this.stage.view = { x: 1, y: 1, w: 30, h: 18 };
    this.stage.fit();
    this.scene = new Scene(this.stage, level, TEAMS[0].color);
    this.stage.onResize = () => this.scene.rebuild();
    const routes: [number, number][][] = [
      [L(13, 13), L(13, 9), L(22, 8), L(23, 4), L(25, 2), L(22, 8)],
      [L(16, 12), L(19, 12), L(24, 13), L(25, 11), L(19, 12), L(18, 8)],
      [L(11, 13), L(11, 8), L(16, 7), L(18, 9), L(15, 13)],
    ];
    const robbers = routes.map((r, i) => {
      const g: GuardObj = { id: 'r' + i, kind: 'guard', x: r[0][0], y: r[0][1], route: r.slice(1), loop: true, speed: 0, wait: 1, dir: 0 };
      return { g, p: buildPatrol(level, g), look: [0, 4, 6][i], team: i === 1 ? 1 : 0, name: ['Le Chat', 'Lupin', 'La Fouine'][i] };
    });
    const dyn = emptyDyn();
    const items = [
      ...level.objects.flatMap((o) => (o.kind === 'valuable' ? [{ id: o.id, k: 'valuable' as const, type: o.type, x: o.x + 0.5, y: o.y + 0.5, c: null, sec: false }] : [])),
    ];
    const loop = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      const t = (now - this.t0) / 1000 + 4;
      const actors: Actor[] = robbers.map((r) => {
        const p = patrolPose(r.p, t * 0.85 + Number(r.g.id.slice(1)) * 7, r.g);
        return { id: r.g.id, x: p.x, y: p.y, a: p.a, moving: p.moving, walk: t * 8, team: r.team, look: r.look, carry: 0, arrested: false, name: r.name, local: false, susp: 0, respawnIn: 0, act: 0 };
      });
      // Vision réduite pour l'ambiance, pas d'étiquettes
      this.scene.render({
        t,
        dt,
        dyn,
        levers: {},
        terms: {},
        vault: 0,
        vaultOpen: false,
        drilling: false,
        items,
        cardsTaken: new Set(),
        actors,
        labels: false,
        fullVision: false,
        viewers: actors.map((a) => ({ x: a.x, y: a.y })),
        watchers: new Map(),
        alarm: 0,
        highlight: null,
        pings: [],
        now: Date.now(),
      });
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    setTimeout(() => (hasInvite ? nameInput : store.name ? codeInput : nameInput).focus(), 60);
    sound.music('lobby');
  }

  destroy() {
    this.unsub();
    clearInterval(this.onlineTimer);
    cancelAnimationFrame(this.raf);
    this.stage.destroy();
  }
}

/** Mode développeur : confirmation avant d'effacer toute la progression du joueur. */
function askReset() {
  const close = modal(
    h(
      'div',
      null,
      h('h2', null, 'Réinitialiser le joueur ?'),
      h('p', null, 'Argent, casses réussis et talents débloqués sont effacés, ainsi que le nom, la dégaine et le mode développeur. Vous repartez comme un nouveau joueur. C’est définitif.'),
      h(
        'div',
        { class: 'row', style: { justifyContent: 'flex-end', marginTop: '18px' } },
        h('button', { class: 'btn', onclick: () => close() }, 'Annuler'),
        h('button', { class: 'btn danger', onclick: () => void store.reset() }, icon('undo'), 'Réinitialiser'),
      ),
    ),
    { width: 'min(480px, 92vw)' },
  );
}
