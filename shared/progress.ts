// Progression d'un joueur : butin gagné dans les casses, casses réussis, expérience de chaque poste (ses talents).
// Le mode développeur débloque tous les bâtiments, sans rien effacer de la progression.
import { POSTS, type Post } from './roles';
import { emptyTalents } from './talents';

export interface Progress {
  /** butin cumulé de tous ses casses */
  money: number;
  /** casses réussis, toutes cibles confondues */
  wins: number;
  /** expérience de chaque poste : elle en fait le niveau (voir levelOf) */
  xp: Record<Post, number>;
}

export const LOOK_COUNT = 8;
/** Toutes les dégaines sont disponibles dès le départ. */
export const START_LOOKS = LOOK_COUNT;

export function emptyProgress(): Progress {
  return { money: 0, wins: 0, xp: emptyTalents() };
}

export function looksUnlocked(p: Progress, dev: boolean): number {
  return dev ? LOOK_COUNT : Math.min(LOOK_COUNT, START_LOOKS + p.wins);
}

/** Progression après un casse : chacun empoche tout le butin de la manche, et l'XP des postes qu'il a tenus. */
export function afterHeist(p: Progress, loot: number, success: boolean, xp: Partial<Record<Post, number>> = {}): Progress {
  const out = { ...p, money: p.money + Math.max(0, loot), wins: p.wins + (success ? 1 : 0), xp: { ...p.xp } };
  for (const post of POSTS) out.xp[post] += Math.max(0, xp[post] ?? 0);
  return out;
}
