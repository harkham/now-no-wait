// Progression d'un joueur : argent gagné dans les casses, talents achetés, dégaines gagnées au fil des casses réussis.
// Le mode développeur débloque tous les bâtiments et toutes les dégaines, sans rien effacer de la progression.
import type { Post } from './roles';
import { emptyTalents } from './talents';

export interface Progress {
  /** argent disponible pour les talents */
  money: number;
  /** casses réussis, toutes cibles confondues */
  wins: number;
  /** niveau de chaque poste (0 à 5) */
  talents: Record<Post, number>;
}

export const LOOK_COUNT = 8;
/** Dégaines disponibles dès le départ ; une de plus par casse réussi. */
export const START_LOOKS = 2;

export function emptyProgress(): Progress {
  return { money: 0, wins: 0, talents: emptyTalents() };
}

export function looksUnlocked(p: Progress, dev: boolean): number {
  return dev ? LOOK_COUNT : Math.min(LOOK_COUNT, START_LOOKS + p.wins);
}

/** Progression après un casse : chacun empoche tout le butin de la manche. */
export function afterHeist(p: Progress, loot: number, success: boolean): Progress {
  return { ...p, money: p.money + Math.max(0, loot), wins: p.wins + (success ? 1 : 0) };
}
