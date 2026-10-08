// Arbre de talents : chaque poste monte de niveau avec l'XP gagnée à ce poste en mission. Le niveau sert aux exigences
// des bâtiments ; les talents du Coureur et Coup double du Guetteur ont leur effet en jeu (les autres viendront plus tard).
import { POSTS, ROLE_LIST, RUNNER_INFO, type Post, type RoleInfo } from '../../shared/roles';
import { fmtNum } from '../../shared/scoring';
import { GHOST_TIME, levelOf, LOCKPICK_TIME, MAX_TALENT, SPRINT_MULT, SPRINT_TIME, TALENT_XP } from '../../shared/talents';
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
      ['Fantôme', `R : invisible pour les gardes et les caméras pendant ${GHOST_TIME} s, une fois par manche.`],
      ['Double sifflet', 'C : un coup de sifflet de plus par casse pour attirer les gardes proches (un seul sans ce talent).'],
    ],
  },
  {
    role: ROLE_LIST[0],
    talents: [
      ['Diversion longue', 'Au van : un garde retourné le reste plus longtemps.'],
      ['Bagou', 'Déguisé : baratin plus rapide, qui coûte moins de crédibilité.'],
      ['Coup double', 'Une neutralisation de plus par casse.'],
      ['Prévision', 'Au van : le scanner montre où va chaque garde.'],
      ['Somnifère', 'Une fois par casse, depuis le van : un garde s’endort un long moment. Pas de corps à cacher.'],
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
      ['Crochetage', `Maintenez E ${LOCKPICK_TIME} s pour ouvrir une porte à badge sans le badge.`],
      ['Détecteur', 'Le Coureur aperçoit les lasers tout proches.'],
      ['Court-circuit', 'Une fois par casse : coupe tout un circuit ▲ ● ■ (lasers, caméras, grilles reliés).'],
    ],
  },
];

/** Talents débloqués en passant du niveau `from` au niveau `to` d'un poste. */
export function talentsBetween(post: Post, from: number, to: number): string[] {
  return BRANCHES[POSTS.indexOf(post)].talents.slice(from, to).map(([name]) => name);
}

/** XP d'un poste : niveau, palier du niveau atteint et du suivant (au niveau maximum, les deux sont égaux). */
function tier(xp: number) {
  const lvl = levelOf(xp);
  const from = lvl ? TALENT_XP[lvl - 1] : 0;
  return { lvl, from, to: lvl < MAX_TALENT ? TALENT_XP[lvl] : from };
}

/** « 340 / 600 XP », ou « 1 620 XP · niveau max ». */
export function xpLabel(xp: number): string {
  const { lvl, to } = tier(xp);
  return lvl < MAX_TALENT ? `${fmtNum(xp)} / ${fmtNum(to)} XP` : `${fmtNum(xp)} XP · niveau max`;
}

/** Barre d'XP vers le niveau suivant, à la couleur du poste (`--c`) ; `before` : la part gagnée ressort (résultats). */
export function xpBar(xp: number, before = xp): HTMLElement {
  const { lvl, from, to } = tier(xp);
  const k = (v: number) => (lvl < MAX_TALENT ? Math.max(0, Math.min(1, (v - from) / (to - from))) : 1);
  const old = levelOf(before) < lvl ? 0 : k(before);
  return h(
    'div',
    { class: 'xp-bar' },
    h('div', { class: 'xp-fill', style: { width: `${old * 100}%` } }),
    h('div', { class: 'xp-gain', style: { left: `${old * 100}%`, width: `${(k(xp) - old) * 100}%` } }),
  );
}

export function showTalents() {
  const body = h('div', { class: 'talents' });
  let busy = false;
  const render = () => {
    clear(body);
    body.append(
      h('div', { class: 'row talents-top' }, h('h2', null, 'Arbre de talents')),
      h(
        'p',
        null,
        `Chaque mission rapporte de l’XP au poste que vous avez tenu : à chaque palier, il monte d’un niveau (jusqu’au niveau ${MAX_TALENT}) et débloque un talent. `,
        h('span', { class: 'muted' }, 'Talents du Coureur, Coup double du Guetteur et Crochetage du Technicien actifs en jeu ; les autres arrivent bientôt.'),
      ),
      h(
        'div',
        { class: 'talent-tree' },
        ...BRANCHES.map((b, bi) => {
          const post = POSTS[bi];
          const xp = store.progress.xp[post];
          const lvl = levelOf(xp);
          return h(
            'div',
            { class: 'talent-branch', style: `--c: ${b.role.color}` },
            h('div', { class: 'talent-head' }, h('span', { class: 'talent-emoji' }, b.role.emoji), h('b', null, b.role.name), h('span', { class: 'talent-of mono' }, `niv. ${lvl} / ${MAX_TALENT}`)),
            h('div', { class: 'talent-xp' }, xpBar(xp), h('div', { class: 'mono muted' }, xpLabel(xp))),
            ...b.talents.map(([name, desc], i) => {
              const next = i === lvl;
              return h(
                'div',
                { class: 'talent-node' + (i < lvl ? ' owned' : next ? ' next' : '') },
                h('div', { class: 'talent-lvl display' }, String(i + 1)),
                h(
                  'div',
                  { class: 'talent-body' },
                  h('div', { class: 'talent-title' }, h('b', null, name), i >= lvl ? h('span', { class: 'mono muted' }, `${fmtNum(TALENT_XP[i])} XP`) : null),
                  h('p', null, desc),
                  // Mode développeur : le niveau suivant offert, pour essayer les talents.
                  next && store.dev
                    ? h(
                        'button',
                        {
                          class: 'btn small primary',
                          disabled: busy,
                          onclick: async () => {
                            busy = true;
                            render();
                            const err = await store.devLevelUp(post);
                            busy = false;
                            if (err) {
                              toast(err, 'warn');
                              sound.error();
                            } else sound.success();
                            render();
                          },
                        },
                        'Débloquer · gratuit (dev)',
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
