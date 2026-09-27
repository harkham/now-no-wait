// Arbre de talents : chaque poste monte de niveau avec l'argent des casses. Le niveau sert aux exigences des
// bâtiments ; les talents du Coureur ont leur effet en jeu (ceux des opérateurs viendront plus tard).
import { POSTS, ROLE_LIST, RUNNER_INFO, type RoleInfo } from '../../shared/roles';
import { fmtMoney } from '../../shared/scoring';
import { GHOST_TIME, LOCKPICK_TIME, MAX_TALENT, SPRINT_MULT, SPRINT_TIME, TALENT_COST } from '../../shared/talents';
import { sound } from '../audio/sound';
import { store } from '../store';
import { clear, h, modal, toast } from './dom';

interface Branch {
  role: RoleInfo;
  talents: [string, string][];
}

const BRANCHES: Branch[] = [
  {
    role: RUNNER_INFO,
    talents: [
      ['Pas feutré', 'Les gardes vous sentent de moins loin quand ils vous tournent le dos.'],
      ['Sprint', `Maj : vitesse ×${SPRINT_MULT} pendant ${SPRINT_TIME} s, une fois par manche.`],
      ['Crochetage', `Maintenez E ${LOCKPICK_TIME} s pour ouvrir une porte à badge sans le badge.`],
      ['Fantôme', `R : invisible pour les gardes et les caméras pendant ${GHOST_TIME} s, une fois par manche.`],
      ['Métier', 'Pas de nouveau talent : ce niveau compte pour les bâtiments qui exigent un Coureur expérimenté.'],
    ],
  },
  {
    role: ROLE_LIST[0],
    talents: [
      ['Diversion longue', 'Au van : un garde retourné le reste plus longtemps.'],
      ['Bagou', 'Déguisé : baratin plus rapide, qui coûte moins de crédibilité.'],
      ['Carnet annoté', 'Radio : un bluff de plus par casse, et plus de temps pour répondre aux pointages.'],
      ['Prévision', 'Au van : le scanner montre où va chaque garde.'],
      ['Somnifère', 'Une fois par casse, depuis le van : un garde s’endort un long moment. Pas de corps à cacher, pas de pointage.'],
    ],
  },
  {
    role: ROLE_LIST[1],
    talents: [
      ['Boucle vidéo', 'Console : caméras coupées plus longtemps.'],
      ['Sabotage', 'Une caméra de plus à détruire par casse.'],
      ['Transfert rapide', 'Console : alarme du coffre coupée et fichiers copiés plus vite.'],
      ['Accès distant', 'Branché à la console : pirate aussi les terminaux à distance.'],
      ['Panne de secteur', 'Une fois par casse, depuis la console : toutes les caméras du bâtiment s’éteignent quelques secondes.'],
    ],
  },
  {
    role: ROLE_LIST[2],
    talents: [
      ['Dérivation', 'Au van : lasers coupés et grilles ouvertes plus longtemps.'],
      ['Pince de rechange', 'Un laser de plus à couper pour de bon par casse.'],
      ['Stéthoscope', 'Cadran du coffre : les vibrations sont plus nettes, le bon nombre plus facile à repérer.'],
      ['Détecteur', 'Le Coureur aperçoit les lasers tout proches.'],
      ['Court-circuit', 'Une fois par casse : coupe tout un circuit ▲ ● ■ (lasers, caméras, grilles reliés).'],
    ],
  },
];

export function showTalents() {
  const body = h('div', { class: 'talents' });
  let busy = false;
  const render = () => {
    const money = store.progress.money;
    clear(body);
    body.append(
      h('div', { class: 'row talents-top' }, h('h2', null, 'Arbre de talents'), h('div', { class: 'talent-money display' }, store.dev ? '∞' : fmtMoney(money))),
      h(
        'p',
        null,
        'Le butin de vos casses fait monter vos postes jusqu’au niveau 5. ',
        h('span', { class: 'muted' }, 'Talents du Coureur actifs en jeu ; ceux des opérateurs arrivent bientôt.'),
      ),
      h(
        'div',
        { class: 'talent-tree' },
        ...BRANCHES.map((b, bi) => {
          const post = POSTS[bi];
          const lvl = store.progress.talents[post];
          return h(
            'div',
            { class: 'talent-branch', style: `--c: ${b.role.color}` },
            h('div', { class: 'talent-head' }, h('span', { class: 'talent-emoji' }, b.role.emoji), h('b', null, b.role.name), h('span', { class: 'talent-of mono' }, `${lvl} / ${MAX_TALENT}`)),
            ...b.talents.map(([name, desc], i) => {
              const cost = TALENT_COST[i];
              const next = i === lvl;
              return h(
                'div',
                { class: 'talent-node' + (i < lvl ? ' owned' : next ? ' next' : '') },
                h('div', { class: 'talent-lvl display' }, String(i + 1)),
                h(
                  'div',
                  { class: 'talent-body' },
                  h('div', { class: 'talent-title' }, h('b', null, name), i > lvl ? h('span', { class: 'mono muted' }, fmtMoney(cost)) : null),
                  h('p', null, desc),
                  next
                    ? h(
                        'button',
                        {
                          class: 'btn small' + (store.dev || money >= cost ? ' primary' : ''),
                          disabled: (!store.dev && money < cost) || busy,
                          onclick: async () => {
                            busy = true;
                            render();
                            const err = await store.buyTalent(post);
                            busy = false;
                            if (err) {
                              toast(err, 'warn');
                              sound.error();
                            } else sound.success();
                            render();
                          },
                        },
                        store.dev ? 'Débloquer · gratuit (dev)' : `Débloquer · ${fmtMoney(cost)}`,
                      )
                    : null,
                ),
              );
            }),
          );
        }),
      ),
    );
  };
  render();
  const off = store.on('profile', render);
  void store.loadProgress();
  modal(body, { width: 'min(1200px, 96vw)', onClose: off });
}
