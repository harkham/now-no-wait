// Arbre de talents : chaque poste monte de niveau avec l'XP gagnée à ce poste en mission. Le niveau sert aux exigences
// des bâtiments, et chaque niveau débloque un talent. Les talents viennent tous du registre (shared/talents.ts).
import { POST_INFO, POSTS, type Post } from '../../shared/roles';
import { fmtNum } from '../../shared/scoring';
import { levelOf, MAX_TALENT, TALENT_XP, talentsOf, type TalentDef } from '../../shared/talents';
import { sound } from '../audio/sound';
import { rich } from '../game/tutocoach';
import { store } from '../store';
import { clear, h, modal, toast } from './dom';

/** Talents débloqués en passant du niveau `from` au niveau `to` d'un poste. */
export function talentsBetween(post: Post, from: number, to: number): string[] {
  return talentsOf(post)
    .filter(([, t]) => t.level > from && t.level <= to)
    .map(([, t]) => t.name);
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
        `Chaque mission rapporte de l’XP au poste que vous avez tenu : à chaque palier, il monte d’un niveau (jusqu’au niveau ${MAX_TALENT}) et débloque un talent. Les talents ne servent qu’à leur poste. Les gadgets 🧰 sont des outils : un seul emporté par casse, choisi au salon.`,
      ),
      h(
        'div',
        { class: 'talent-tree' },
        ...POSTS.map((post) => {
          const role = POST_INFO[post];
          const xp = store.progress.xp[post];
          const lvl = levelOf(xp);
          // Un nœud par niveau : le talent qu'il débloque (s'il y en a un).
          const byLevel = new Map<number, TalentDef>(talentsOf(post).map(([, t]) => [t.level, t]));
          return h(
            'div',
            { class: 'talent-branch', style: `--c: ${role.color}` },
            h('div', { class: 'talent-head' }, h('span', { class: 'talent-emoji' }, role.emoji), h('b', null, role.name), h('span', { class: 'talent-of mono' }, `niv. ${lvl} / ${MAX_TALENT}`)),
            h('div', { class: 'talent-xp' }, xpBar(xp), h('div', { class: 'mono muted' }, xpLabel(xp))),
            ...Array.from({ length: MAX_TALENT }, (_, i) => {
              const next = i === lvl;
              const tl = byLevel.get(i + 1);
              return h(
                'div',
                { class: 'talent-node' + (i < lvl ? ' owned' : next ? ' next' : '') },
                h('div', { class: 'talent-lvl display' }, String(i + 1)),
                h(
                  'div',
                  { class: 'talent-body' },
                  h(
                    'div',
                    { class: 'talent-title' },
                    h('b', null, tl?.name ?? 'Niveau supérieur'),
                    tl?.gadget ? h('span', { class: 'mono muted', 'data-tip': 'Gadget : un seul emporté par casse, choisi au salon' }, '🧰 gadget') : null,
                    tl?.soon ? h('span', { class: 'mono muted' }, 'bientôt') : i >= lvl ? h('span', { class: 'mono muted' }, `${fmtNum(TALENT_XP[i])} XP`) : null,
                  ),
                  h('p', null, ...(tl ? rich(tl.desc) : ['Pas de nouveau talent à ce niveau.'])),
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
