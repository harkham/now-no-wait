// Arbre de talents : aperçu purement visuel d'une fonctionnalité à venir (aucun effet sur le jeu).
import { ROLE_LIST, RUNNER_INFO, type RoleInfo } from '../../shared/roles';
import { h, modal } from './dom';

interface Branch {
  role: RoleInfo;
  talents: [string, string][];
}

const BRANCHES: Branch[] = [
  {
    role: RUNNER_INFO,
    talents: [
      ['Pas feutré', 'Les gardes vous sentent de moins loin.'],
      ['Sprint', 'Courte accélération, une fois par manche.'],
      ['Crochetage', 'Ouvre lentement une porte verrouillée sans badge.'],
      ['Mains agiles', 'Perce le coffre plus vite.'],
      ['Fantôme', 'Invisible quelques secondes, une fois par manche.'],
    ],
  },
  {
    role: ROLE_LIST[0],
    talents: [
      ['Œil de lynx', 'Voit plus loin dans la lampe des gardes.'],
      ['Diversion longue', 'Un garde reste retourné plus longtemps.'],
      ['Prévision', 'Affiche le prochain point de ronde.'],
      ['Double diversion', 'Retourne deux gardes à la fois.'],
      ['Somnifère', 'Endort un garde 20 s, une fois par manche.'],
    ],
  },
  {
    role: ROLE_LIST[1],
    talents: [
      ['Boucle vidéo', 'Caméras coupées plus longtemps.'],
      ['Recharge rapide', 'Pouvoir disponible plus souvent.'],
      ['Accès distant', 'Pirate un terminal depuis le van.'],
      ['Panne de secteur', 'Coupe toutes les caméras d’une pièce.'],
      ['Régie', 'Voit ce que filment les caméras.'],
    ],
  },
  {
    role: ROLE_LIST[2],
    talents: [
      ['Pince isolante', 'Lasers coupés plus longtemps.'],
      ['Détecteur', 'Le Coureur aperçoit les lasers tout proches.'],
      ['Cale', 'Bloque une grille ouverte.'],
      ['Court-circuit', 'Coupe tout un circuit ▲ ● ■.'],
      ['Maître des circuits', 'Inverse un circuit.'],
    ],
  },
];

/** Exemples de bâtiments exigeant un spécialiste. */
const REQUIREMENTS: [string, string][] = [
  ['Casino Royal Azur', 'Hacker niv. 3'],
  ['Réserve Fédérale', 'Technicien niv. 4'],
  ['Forteresse Helvétique', 'Hacker niv. 5 et Guetteur niv. 5'],
];

export function showTalents() {
  modal(
    h(
      'div',
      { class: 'talents' },
      h('div', { class: 'kicker' }, 'Aperçu · bientôt disponible'),
      h('h2', null, 'Arbre de talents'),
      h(
        'p',
        null,
        'Le butin de vos casses vous rapportera des points de talent. Chacun choisit sa spécialité et la fait progresser jusqu’au niveau 5.',
      ),
      h(
        'div',
        { class: 'talent-tree' },
        ...BRANCHES.map((b) =>
          h(
            'div',
            { class: 'talent-branch', style: `--c: ${b.role.color}` },
            h('div', { class: 'talent-head' }, h('span', { class: 'talent-emoji' }, b.role.emoji), h('b', null, b.role.name)),
            ...b.talents.map(([name, desc], i) =>
              h(
                'div',
                { class: 'talent-node', 'data-tip': 'Bientôt disponible' },
                h('div', { class: 'talent-lvl display' }, String(i + 1)),
                h('div', null, h('b', null, name), h('p', null, desc)),
              ),
            ),
          ),
        ),
      ),
      h('h3', null, 'Spécialistes requis'),
      h('p', null, 'Certains bâtiments ne seront faisables qu’avec un spécialiste de haut niveau dans l’équipe. Par exemple :'),
      h('ul', null, ...REQUIREMENTS.map(([where, who]) => h('li', null, h('b', null, where), ' : ', who))),
    ),
    { width: 'min(1040px, 94vw)' },
  );
}
