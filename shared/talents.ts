// Talents : chaque joueur fait progresser ses postes (niveaux 1 à 5) avec l'argent de ses casses.
// Certains bâtiments exigent des spécialistes d'un niveau minimum dans l'équipe.
import { POST_INFO, POSTS, type Post } from './roles';
import type { Progress } from './progress';

export const MAX_TALENT = 5;
/** Prix du niveau suivant (index = niveau actuel). Un casse réussi rapporte environ 1,2 à 2,5 M€. */
export const TALENT_COST = [300_000, 700_000, 1_400_000, 2_500_000, 4_000_000];

/** Niveau minimum exigé par poste. */
export type Requirement = Partial<Record<Post, number>>;

export function emptyTalents(): Record<Post, number> {
  return { runner: 0, guard: 0, hacker: 0, tech: 0 };
}

/** Achat du niveau suivant d'un poste : nouvelle progression, ou la raison du refus. */
export function buyTalent(p: Progress, post: Post): Progress | string {
  const lvl = p.talents[post];
  if (lvl >= MAX_TALENT) return 'Niveau maximum atteint';
  const cost = TALENT_COST[lvl];
  if (p.money < cost) return 'Pas assez d’argent';
  return { ...p, money: p.money - cost, talents: { ...p.talents, [post]: lvl + 1 } };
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
