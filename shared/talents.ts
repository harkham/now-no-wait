// Talents : chaque mission rapporte de l'expérience (XP) au poste tenu ; l'XP d'un poste le fait monter de niveau
// (1 à 5), et chaque niveau débloque un talent. Certains bâtiments exigent des spécialistes d'un niveau minimum.
import { POST_INFO, POSTS, type Post } from './roles';
import type { Progress } from './progress';

export const MAX_TALENT = 5;
/** XP cumulée d'un poste pour atteindre chaque niveau (index = niveau visé − 1). */
export const TALENT_XP = [100, 300, 600, 1000, 1500];
/**
 * XP d'une mission : casse réussi (`win`, plus `rank` par rang du bâtiment dans la campagne au-delà du premier) ou
 * raté (`fail`) ; contrat rempli : `contract` de plus pour son poste ; mode Expert : `expert` de plus (fraction).
 */
export const XP = { win: 100, rank: 15, fail: 30, contract: 50, expert: 0.5 };

/** Talents du Coureur : niveau à partir duquel chacun est actif (au niveau 4, un coup de sifflet de plus). */
export const RUNNER_TALENT = { soft: 1, sprint: 2, ghost: 3, whistle: 4 } as const;
/** Pas feutré : distance à laquelle un garde vous sent, même de dos (au lieu de GUARD_FEEL). */
export const SOFT_FEEL = 0.7;
/** Sprint : durée (s) et multiplicateur de vitesse, une fois par manche. */
export const SPRINT_TIME = 3;
export const SPRINT_MULT = 1.6;
/** Crochetage (Technicien) : temps pour ouvrir une porte à badge sans badge (s). */
export const LOCKPICK_TIME = 6;
/** Fantôme : invisible pour les gardes et les caméras (s), une fois par manche. */
export const GHOST_TIME = 5;
export type Skill = 'sprint' | 'ghost';

/** Talents du Guetteur actifs en jeu : niveau à partir duquel chacun l'est. */
export const GUARD_TALENT = { neutralize: 3 } as const;

/** Talents du Technicien actifs en jeu : niveau à partir duquel chacun l'est. */
export const TECH_TALENT = { lockpick: 3 } as const;

/** Niveau minimum exigé par poste. */
export type Requirement = Partial<Record<Post, number>>;

export function emptyTalents(): Record<Post, number> {
  return { runner: 0, guard: 0, hacker: 0, tech: 0 };
}

/** Niveau atteint avec cette XP (0 à MAX_TALENT). */
export function levelOf(xp: number): number {
  let lvl = 0;
  while (lvl < MAX_TALENT && xp >= TALENT_XP[lvl]) lvl++;
  return lvl;
}

/** Niveau de chaque poste d'après son XP. */
export function levels(xp: Record<Post, number>): Record<Post, number> {
  const out = emptyTalents();
  for (const post of POSTS) out[post] = levelOf(xp[post]);
  return out;
}

/** XP d'une mission, avant partage entre les postes tenus (`rank` : rang du bâtiment dans la campagne, 0 hors campagne). */
export function missionXp(success: boolean, rank: number, expert: boolean): number {
  const base = success ? XP.win + XP.rank * Math.max(0, rank - 1) : XP.fail;
  return Math.round(base * (expert ? 1 + XP.expert : 1));
}

/**
 * XP gagnée par chaque joueur, poste par poste : l'XP de la mission est partagée au prorata du temps passé à chaque
 * poste (`posts`, en secondes ; sans temps, tout va au poste `post`). Un contrat rempli rapporte en plus à celui qui a
 * tenu son poste le plus longtemps.
 */
export function crewXp(
  crew: { id: string; post: Post; posts?: Partial<Record<Post, number>> }[],
  o: { success: boolean; rank: number; expert: boolean; contracts?: Post[] },
): Record<string, Partial<Record<Post, number>>> {
  const base = missionXp(o.success, o.rank, o.expert);
  const out: Record<string, Partial<Record<Post, number>>> = {};
  const time = (c: (typeof crew)[number], post: Post) => c.posts?.[post] ?? 0;
  for (const c of crew) {
    const total = POSTS.reduce((a, post) => a + time(c, post), 0);
    const gain: Partial<Record<Post, number>> = {};
    if (total <= 0) gain[c.post] = base;
    else for (const post of POSTS) if (time(c, post) > 0) gain[post] = Math.round((base * time(c, post)) / total);
    out[c.id] = gain;
  }
  for (const post of o.contracts ?? []) {
    let best = crew.find((c) => c.post === post);
    for (const c of crew) if (time(c, post) > (best ? time(best, post) : 0)) best = c;
    if (best) out[best.id][post] = (out[best.id][post] ?? 0) + Math.round(XP.contract * (o.expert ? 1 + XP.expert : 1));
  }
  for (const gain of Object.values(out)) for (const post of POSTS) if (gain[post] === 0) delete gain[post];
  return out;
}

/** Mode développeur : l'XP qui manque pour passer le niveau suivant d'un poste, offerte. */
export function devLevelUp(p: Progress, post: Post): Progress | string {
  const lvl = levelOf(p.xp[post]);
  if (lvl >= MAX_TALENT) return 'Niveau maximum atteint';
  return { ...p, xp: { ...p.xp, [post]: TALENT_XP[lvl] } };
}

/** Exigences non remplies par l'équipe (poste tenu par un joueur du niveau requis). */
export function missing(req: Requirement | undefined, crew: { post: Post; talents: Record<Post, number> }[]): [Post, number][] {
  const out: [Post, number][] = [];
  for (const post of POSTS) {
    const need = req?.[post];
    if (need && !crew.some((c) => c.post === post && c.talents[post] >= need)) out.push([post, need]);
  }
  return out;
}

/** « Coureur niv. 3, Guetteur niv. 4 ». */
export function reqText(req: [Post, number][]): string {
  return req.map(([post, n]) => `${POST_INFO[post].name} niv. ${n}`).join(', ');
}
