// Écran d'accueil : un casse joue en fond sur le plan de la banque, formulaire pour créer / rejoindre.
import { BX0, BY0, GAME_NAME, MAX_PLAYERS, MIN_PLAYERS } from '../../shared/constants';
import { buildPatrol, patrolPose } from '../../shared/patrol';
import { CAMPAIGN, presetLevel } from '../../shared/presets';
import { POST_INFO, POSTS } from '../../shared/roles';
import { fmtMoney } from '../../shared/scoring';
import { TUTO_STAGES } from '../../shared/tutorial';
import { emptyDyn, type GuardObj } from '../../shared/types';
import { sound } from '../audio/sound';
import { resetTutoOpening } from '../game/tutocoach';
import { joinRoom, type Screen } from '../main';
import { Scene, type Actor } from '../render/scene';
import { Stage } from '../render/stage';
import { VAN_COLOR } from '../render/theme';
import { store } from '../store';
import { h, modal, svg, toast } from '../ui/dom';
import { icon, optionsButton, showWiki } from '../ui/common';
import { showTalents } from '../ui/talents';
import { showShop } from '../ui/shop';

const L = (x: number, y: number): [number, number] => [BX0 + x, BY0 + y];

export function logo(size = 120): HTMLElement {
  const cut = GAME_NAME.lastIndexOf(' ');
  return h(
    'div',
    { class: 'logo', style: { fontSize: size + 'px' } },
    h('span', { class: 'blind' }, GAME_NAME.slice(0, cut).toUpperCase()),
    h('span', { class: 'heist' }, GAME_NAME.slice(cut + 1).toUpperCase()),
  );
}

// Vignettes des tuiles, façon plan (120×56).
const art = (body: string) => `<svg viewBox="0 0 120 56" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ART = {
  // Des murs tracés, une porte, le coffre, et un mur en cours de dessin.
  atelier: art(
    '<path d="M8 8h104v40H8zM52 8v12M52 30v18M52 28h26M92 28h20" stroke="#6fb2ff" stroke-width="2.4"/>' +
      '<path d="M52 20a10 10 0 0 1 10 10" stroke="#6fb2ff" stroke-width="1.2" stroke-dasharray="2 2"/>' +
      '<rect x="86" y="34" width="10" height="10" rx="1.5" stroke="#ffcc4d" stroke-width="1.8"/><circle cx="91" cy="39" r="2" stroke="#ffcc4d" stroke-width="1.4"/>' +
      '<path d="M18 30h22" stroke="#ffcc4d" stroke-width="2.4" stroke-dasharray="3 3"/><circle cx="40" cy="30" r="3" fill="#ffcc4d"/>',
  ),
  // Une mallette de billets
  shop: art(
    '<rect x="34" y="14" width="52" height="30" rx="4" stroke="#ffcc4d" stroke-width="2.4"/><path d="M50 14v-5h20v5" stroke="#ffcc4d" stroke-width="2"/>' +
      '<rect x="44" y="22" width="32" height="14" rx="2" fill="#3ddc97" fill-opacity=".85"/><circle cx="60" cy="29" r="4" stroke="#0b1426" stroke-width="1.6"/>',
  ),
  // Une barre par poste, à la couleur du rôle, qui monte vers l'étincelle.
  talents: art(
    POSTS.map((post, i) => `<rect x="${22 + i * 20}" y="${40 - (i + 1) * 7}" width="12" height="${(i + 1) * 7}" rx="2" fill="${POST_INFO[post].color}" fill-opacity=".85"/>`).join('') +
      '<path d="M14 44h92" stroke="#6fb2ff" stroke-width="1.5"/>' +
      '<path d="M100 4l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#ffcc4d"/>',
  ),
};

const TALENTS_SUB = 'Vos postes montent avec l’XP';
const SHOP_SUB = 'Matériel, peintures et véhicules';

// Tuile d'accès aux modes secondaires (atelier, talents).
function modeTile(ic: Parameters<typeof icon>[0], pic: string, title: string, sub: string, onclick: () => void): HTMLElement {
  return h(
    'button',
    { class: 'mode-tile', onclick },
    h('span', { class: 'mode-art' }, svg(pic)),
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

    // Progression (lue sur le serveur) et mode développeur.
    const progressLine = h('div', { class: 'muted progress-line' });
    const devLabel = h('span');
    const devBtn = h('button', { class: 'btn ghost small', 'data-tip': 'Débloque tous les bâtiments', onclick: () => (sound.click(), store.setDev(!store.dev)) }, icon('bolt'), devLabel);
    const resetBtn = h('button', { class: 'btn ghost small', 'data-tip': 'Mode développeur : repartir de zéro', onclick: () => (sound.click(), askReset()) }, icon('undo'), 'Réinitialiser');
    // Créer une partie et les talents : bientôt disponibles (le mode développeur y donne accès).
    let renderLocks = () => {};
    const soon = () => {
      toast('Bientôt disponible', 'info');
      sound.error();
    };
    const renderProgress = () => {
      // Dégaine devenue indisponible (mode développeur coupé) : retour à la première.
      if (store.look >= store.looks) store.setProfile(store.name, 0);
      const { money, wins, cleared } = store.progress;
      progressLine.textContent =
        (store.dev ? 'Mode développeur : tous les bâtiments · ' : `Campagne : ${cleared}/${CAMPAIGN.length} · `) + `${fmtMoney(money)} de butin · ${wins} casse${wins > 1 ? 's' : ''} réussi${wins > 1 ? 's' : ''}`;
      devLabel.textContent = store.dev ? 'Mode dev : activé' : 'Mode dev';
      devBtn.classList.toggle('dev-on', store.dev);
      resetBtn.classList.toggle('hidden', !store.dev);
      renderLocks();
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
      if (!store.dev) return soon();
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
      resetTutoOpening();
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
    const createBtn = h('button', { class: 'btn big', onclick: create });
    // L'entraînement est la porte d'entrée du jeu : bouton principal, sauf quand on arrive avec un code.
    const trainBtn = h(
      'button',
      { class: `btn big train-btn${hasInvite ? '' : ' primary'}`, onclick: tutorial },
      icon('flag'),
      h(
        'span',
        { class: 'train-label' },
        h('span', { class: 'train-title' }, 'Campagne d’initiation'),
        h('span', { class: 'train-sub' }, `Entraînement en solo · ${TUTO_STAGES.length} soirs, chaque poste`),
      ),
    );
    const talentsTile = modeTile('sparkle', ART.talents, 'Talents', TALENTS_SUB, () => {
      if (!store.dev) return soon();
      sound.click();
      showTalents();
    });
    const shopTile = modeTile('coins', ART.shop, 'Marché noir', SHOP_SUB, () => {
      if (!store.dev) return soon();
      sound.click();
      showShop();
    });
    this.el = h(
      'div',
      { class: 'screen home' },
      bg,
      h('div', { class: 'home-shade' }),
      h('div', { class: 'corner-tools' }, resetBtn, devBtn, optionsButton()),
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
          progressLine,
          hasInvite
            ? h(
                'div',
                { class: 'col' },
                h('button', { class: 'btn primary big', onclick: join }, icon('users'), `Rejoindre la partie ${codeInput.value}`),
                h('div', { class: 'or' }, h('span', null, 'ou')),
                createBtn,
                trainBtn,
              )
            : h(
                'div',
                { class: 'col' },
                trainBtn,
                h('div', { class: 'or' }, h('span', null, 'ou en équipe')),
                createBtn,
                h('div', { class: 'or' }, h('span', null, 'ou rejoindre avec un code')),
                h('div', { class: 'row' }, codeInput, h('button', { class: 'btn big', onclick: join }, 'Rejoindre')),
              ),
        ),
        h(
          'div',
          { class: 'home-modes' },
          modeTile('wall', ART.atelier, 'Atelier de plans', 'Créer et tester vos bâtiments', atelier),
          talentsTile,
          shopTile,
        ),
        h(
          'div',
          { class: 'home-foot' },
          h('button', { class: 'btn ghost small', onclick: () => showWiki() }, icon('map'), 'Wiki'),
          h('span', { class: 'muted' }, `${MIN_PLAYERS} à ${MAX_PLAYERS} joueurs`),
          online,
        ),
      ),
    );

    renderLocks = () => {
      const open = store.dev;
      createBtn.classList.toggle('soon', !open);
      const label = hasInvite ? 'Créer ma propre partie' : 'Créer une partie';
      createBtn.replaceChildren(...(open ? [icon('plus'), label] : [icon('lock'), label, h('span', { class: 'soon-tag' }, 'Bientôt disponible')]));
      talentsTile.classList.toggle('soon', !open);
      talentsTile.querySelector('.mode-sub')!.textContent = open ? TALENTS_SUB : 'Bientôt disponible';
      shopTile.classList.toggle('soon', !open);
      shopTile.querySelector('.mode-sub')!.textContent = open ? SHOP_SUB : 'Bientôt disponible';
    };
    renderLocks();

    // ── Fond animé ──
    const level = presetLevel('banque');
    this.stage = new Stage(bg, 0);
    this.stage.cover = true;
    this.stage.view = { x: 1, y: 1, w: 30, h: 18 };
    this.stage.fit();
    this.scene = new Scene(this.stage, level, VAN_COLOR);
    this.stage.onResize = () => this.scene.rebuild();
    const routes: [number, number][][] = [
      [L(13, 13), L(13, 9), L(22, 8), L(23, 4), L(25, 2), L(22, 8)],
      [L(16, 12), L(19, 12), L(24, 13), L(25, 11), L(19, 12), L(18, 8)],
      [L(11, 13), L(11, 8), L(16, 7), L(18, 9), L(15, 13)],
    ];
    const robbers = routes.map((r, i) => {
      const g: GuardObj = { id: 'r' + i, kind: 'guard', x: r[0][0], y: r[0][1], route: r.slice(1), loop: true, speed: 0, wait: 1, dir: 0 };
      return { g, p: buildPatrol(level, g), look: [0, 4, 6][i], color: [0, 1, 2][i], name: ['Le Chat', 'Lupin', 'La Fouine'][i] };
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
        return { id: r.g.id, x: p.x, y: p.y, a: p.a, moving: p.moving, walk: t * 8, color: r.color, look: r.look, carry: 0, arrested: false, name: r.name, local: false, susp: 0, respawnIn: 0, act: 0 };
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
      h('p', null, 'Butin, casses réussis et XP des postes sont effacés, ainsi que le nom, la dégaine et le mode développeur. Vous repartez comme un nouveau joueur. C’est définitif.'),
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
