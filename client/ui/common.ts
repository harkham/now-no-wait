// Composants d'interface partagés : réglages audio, règles, avatars, compte à rebours.
import { EMP_DURATION, ESCAPE_TIME, NEUTRALIZE, SCORE, PLAYER_COLORS, STUN_TIME, VALUABLE_COUNT } from '../../shared/constants';
import { POWER_COOLDOWN, ROLE_LIST } from '../../shared/roles';
import { EXPERT_BONUS, fmtMoney } from '../../shared/scoring';
import { sound } from '../audio/sound';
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

export function helpButton(): HTMLElement {
  const b = h('button', { class: 'btn small icon ghost', 'data-tip': 'Règles du jeu' }, icon('help'));
  b.addEventListener('click', () => {
    sound.click();
    showRules();
  });
  return b;
}

export function showRules() {
  const k = (s: string) => h('kbd', null, s);
  modal(
    h(
      'div',
      { class: 'rules' },
      h('div', { class: 'kicker' }, 'Mode d’emploi du parfait monte-en-l’air'),
      h('h2', null, 'Comment jouer'),
      h(
        'p',
        null,
        'Le ',
        h('b', null, 'Coureur'),
        ' entre dans le bâtiment. Il voit les gardes qui sont devant lui… mais ni les caméras dissimulées ni les lasers infrarouges. Tout le monde commence au van (le Coureur en sort quand il veut), devant l’écran du scanner : chacun y voit une partie de la sécurité, même derrière les murs (les gardes en échos, au passage du faisceau), et le guide à la voix. Sur certains bâtiments, ils peuvent le rejoindre à l’intérieur, mais n’y voient plus que ce qui est devant eux.',
      ),
      h(
        'div',
        { class: 'rules-steps' },
        ...ROLE_LIST.map((r, i) => step(String(i + 1), `${r.emoji} ${r.name}`, `Voit ${r.sees}. ${r.perk} Recharge : ${POWER_COOLDOWN} s.`)),
      ),
      h('p', null, 'Une partie se joue de 2 à 4 joueurs. Chacun choisit son poste au salon. À moins de 4, chacun ne voit que la couche de son poste, mais peut changer de poste en plein casse, depuis le van (Tab), pour surveiller ce qui manque. Chaque casse rapporte de l’argent pour monter vos postes dans l’arbre de talents ; certains bâtiments exigent des spécialistes.'),
      h('h3', null, 'L’Atelier'),
      h(
        'p',
        null,
        'Depuis l’accueil, l’',
        h('b', null, 'Atelier'),
        ' permet de dessiner vos propres bâtiments, en solo. Réussissez un test du plan pour pouvoir le sauvegarder : il apparaît alors dans la liste des niveaux des parties.',
      ),
      h('h3', null, 'Pendant le casse'),
      h(
        'ul',
        null,
        h('li', null, 'Les gardes voient devant eux (lampe torche) et vous sentent si vous les frôlez. Les caméras balaient leur zone. Toucher un laser déclenche l’alarme.'),
        h('li', null, 'Repéré ? Une jauge « ? » se remplit. Pleine : vous êtes arrêté et repartez du van quelques secondes plus tard (frais d’avocat en prime).'),
        h('li', null, 'Chaque arrestation déclenche l’alarme : les gardes accélèrent pendant quelques secondes.'),
        h('li', null, `Mode Expert (réglage du salon) : aucune erreur n’est permise. Une arrestation ou un Leurre démasqué, et le casse est raté ; en échange, butin +${EXPERT_BONUS * 100} %.`),
        h('li', null, `Coffre percé : l’alarme sonne et la police arrive ${ESCAPE_TIME} s plus tard. Si le diamant n’est pas au van d’ici là, le casse est raté.`),
        h('li', null, `Au test d’un plan de l’Atelier, joué seul, le brouilleur (IEM) coupe caméras et lasers alentour pendant ${EMP_DURATION} s. En partie, ce sont les opérateurs qui neutralisent les dispositifs.`),
      ),
      h('h3', null, 'Le travail d’équipe'),
      h(
        'ul',
        null,
        h('li', null, h('b', null, '🔐 Coffre à cadran'), ' : devant le coffre, E pour s’installer au cadran, ← → pour le tourner, Espace pour valider un nombre. Le Coureur ne sent rien : c’est le Technicien, au van, qui voit les vibrations du mécanisme. Le pic, c’est le bon nombre : il y en a 3, et au 3e le coffre s’ouvre. Un mauvais nombre déclenche l’alarme et tout est à refaire.'),
        h('li', null, h('b', null, '🚪 Van ou terrain'), ' : un opérateur peut entrer dans le bâtiment (bouton « Sortir du van ») et remonter dans le van depuis le trottoir, le Coureur aussi (au van, il surveille les gardes). Seul le Coureur vole les objets de valeur. Sur le terrain, il ne voit plus que ce qui est dans son champ de vision : s’il n’y a plus personne au van, l’équipe joue à l’aveugle.'),
        h('li', null, h('b', null, '🎭 Le Leurre'), ' : le Guetteur entre déguisé. Gardes et caméras le laissent passer tant qu’il reste crédible : porter du butin, s’activer ou rôder près du coffre le trahit. Maintenez E près d’un garde pour le baratiner : il s’arrête et le regarde.'),
        h('li', null, h('b', null, '💫 Assommer, neutraliser'), ` : c’est le métier du Guetteur, et de lui seul. Dans le bâtiment, arrivez dans le dos d’un garde. Appuyez sur E pour l’assommer : il se relève au bout de ${STUN_TIME} s, le temps de laisser passer le Coureur. Appuyez sur R pour le neutraliser : il ne se relève plus (${NEUTRALIZE} fois par casse, plus avec les talents). Portez son corps (E) et cachez-le (G pour le déposer). Si un autre garde voit un corps à terre, l’alerte générale est donnée et le casse est raté.`),
        h('li', null, h('b', null, '✂️ La pince'), ' : sur le terrain, le Technicien coupe un laser à sa source (une fois par casse) ou cale une grille ouverte, pour tout le casse.'),
        h('li', null, h('b', null, '🖥 Le local technique'), ' : sur certains bâtiments, les caméras ne se coupent que depuis la console, où seul le Hacker peut se brancher. Branché, il voit tout le réseau vidéo : il coupe une caméra quelques secondes, ou en détruit une pour de bon (une seule fois par casse).'),
      ),
      h('p', { class: 'muted' }, 'Ces mécaniques sont actives sur tous les bâtiments. L’entraînement, joué seul, les fait essayer rôle par rôle : Guetteur, Hacker, Technicien, puis Coureur (on y voit soi-même les vibrations du cadran).'),
      h('h3', null, 'Mécanismes'),
      h(
        'p',
        null,
        'Les circuits ▲ ● ■ relient des déclencheurs (plaque : tant qu’on se tient dessus, levier : interrupteur, terminal : 12 s après piratage) à des appareils (grille : s’ouvre, laser et caméra : s’éteignent, ou l’inverse en mode « inversé »). Les badges de couleur ouvrent les portes de la même couleur. Les gardes aussi appuient sur les plaques en passant !',
      ),
      h('h3', null, 'Le butin'),
      h(
        'ul',
        null,
        h('li', null, `Diamant rapporté au van : ${fmtMoney(SCORE.diamond)} + ${fmtMoney(SCORE.perSecond)} par seconde d’avance.`),
        h('li', null, `Objets de valeur (${VALUABLE_COUNT}) : ${fmtMoney(SCORE.valuable)} chacun, s’ils sont au van avant la fin.`),
        h('li', null, `Échec : coffre percé ${fmtMoney(SCORE.vaultOpened)}, diamant effleuré ${fmtMoney(SCORE.diamondTouched)}.`),
        h('li', null, 'Frais d’avocat : −50 000 € par arrestation.'),
      ),
      h('h3', null, 'Commandes'),
      h(
        'div',
        { class: 'keys-grid' },
        h('div', null, k('Z'), k('Q'), k('S'), k('D'), ' / ', k('W'), k('A'), k('S'), k('D'), ' / flèches'),
        h('div', null, 'Se déplacer'),
        h('div', null, k('E'), ' ou ', k('Espace')),
        h('div', null, 'Interagir (maintenir pour percer, pirater, libérer)'),
        h('div', null, k('G')),
        h('div', null, 'Lâcher l’objet porté'),
        h('div', null, k('F')),
        h('div', null, 'Brouilleur IEM'),
        h('div', null, 'Clic'),
        h('div', null, 'Signaler un point à l’équipe'),
      ),
      h('h3', null, 'Éditeur'),
      h(
        'div',
        { class: 'keys-grid' },
        h('div', null, 'Clic / glisser'),
        h('div', null, 'Poser, peindre des murs'),
        h('div', null, 'Clic droit'),
        h('div', null, 'Effacer'),
        h('div', null, k('R')),
        h('div', null, 'Pivoter (caméra, laser, décor)'),
        h('div', null, k('Maj'), ' + glisser'),
        h('div', null, 'Ligne droite'),
        h('div', null, k('Ctrl'), ' + ', k('Z')),
        h('div', null, 'Annuler'),
        h('div', null, k('Suppr')),
        h('div', null, 'Supprimer la sélection'),
        h('div', null, k('Espace')),
        h('div', null, 'Aperçu de nuit'),
      ),
    ),
    { width: 'min(820px, 94vw)' },
  );
}

function step(n: string, title: string, text: string) {
  return h('div', { class: 'rule-step' }, h('div', { class: 'rule-n display' }, n), h('div', null, h('b', null, title), h('p', null, text)));
}

export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function lookName(look: number) {
  return LOOKS[look % LOOKS.length].name;
}
