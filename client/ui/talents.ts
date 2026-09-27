// Arbre de talents : chaque poste monte de niveau avec l'argent des casses. Le niveau sert aux exigences des
// bâtiments ; les talents du Coureur ont leur effet en jeu (ceux des opérateurs viendront plus tard).
import { CAMPAIGN, PRESET_SPECS, REQUIREMENTS } from '../../shared/presets';
import { POSTS, ROLE_LIST, RUNNER_INFO, type RoleInfo } from '../../shared/roles';
import { fmtMoney } from '../../shared/scoring';
import { GHOST_TIME, LOCKPICK_TIME, MAX_TALENT, reqText, SPRINT_MULT, SPRINT_TIME, TALENT_COST } from '../../shared/talents';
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

export function showTalents() {
  const body = h('div', { class: 'talents' });
  let busy = false;
  const render = () => {
    const money = store.progress.money;
    clear(body);
    body.append(
      h('div', { class: 'row talents-top' }, h('h2', null, 'Arbre de talents'), h('div', { class: 'talent-money display' }, fmtMoney(money))),
      h(
        'p',
        null,
        'Chaque casse vous rapporte tout le butin de la manche. Dépensez-le pour faire monter vos postes jusqu’au niveau 5 : certains bâtiments exigent des spécialistes. ',
        h('span', { class: 'muted' }, 'Les talents du Coureur sont actifs en jeu ; ceux des opérateurs arrivent bientôt.'),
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
                  null,
                  h('b', null, name),
                  h('p', null, desc),
                  next
                    ? h(
                        'button',
                        {
                          class: 'btn small' + (money >= cost ? ' primary' : ''),
                          disabled: money < cost || busy,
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
                        `Débloquer · ${fmtMoney(cost)}`,
                      )
                    : i > lvl
                      ? h('p', { class: 'mono muted' }, fmtMoney(cost))
                      : null,
                ),
              );
            }),
          );
        }),
      ),
      h('h3', null, 'Spécialistes requis'),
      h('p', null, 'Pour lancer un casse, l’équipe doit compter, au bon poste, des joueurs du niveau exigé :'),
      h(
        'ul',
        { class: 'talent-reqs' },
        ...CAMPAIGN.map((key) => {
          const req = REQUIREMENTS[key];
          const list = req ? POSTS.filter((p) => req[p]).map((p) => [p, req[p]!] as [typeof p, number]) : [];
          return h('li', null, h('b', null, PRESET_SPECS[key].name), ' : ', list.length ? reqText(list) : 'aucun spécialiste');
        }),
      ),
    );
  };
  render();
  const off = store.on('profile', render);
  void store.loadProgress();
  modal(body, { width: 'min(1040px, 94vw)', onClose: off });
}
