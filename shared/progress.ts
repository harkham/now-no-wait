// Progression d'un joueur : butin gagné dans les casses (il se dépense au marché noir, en peintures du van et en
// mises), casses réussis, expérience de chaque poste (ses talents), sac de matériel, peintures et véhicules achetés.
// Le mode développeur débloque tous les bâtiments, sans rien effacer de la progression.
import type { PaintId, VehicleId } from './cosmetics';
import type { Bag } from './gear';
import { POSTS, type Post } from './roles';
import { emptyTalents } from './talents';

export interface Progress {
  /** butin cumulé de tous ses casses */
  money: number;
  /** casses réussis, toutes cibles confondues */
  wins: number;
  /** expérience de chaque poste : elle en fait le niveau (voir levelOf) */
  xp: Record<Post, number>;
  /** matériel acheté au marché noir, en attente d'un casse (shared/gear.ts) */
  bag: Bag;
  /** peintures du van achetées (shared/cosmetics.ts), celle de départ en plus */
  paints: PaintId[];
  /** véhicules de l'équipe achetés (shared/cosmetics.ts), celui de départ en plus */
  vehicles: VehicleId[];
  /** défis réussis, par bâtiment (« preset:<clé> » → défis de shared/rules.ts) */
  feats: Record<string, string[]>;
}

export const LOOK_COUNT = 8;
/** Toutes les dégaines sont disponibles dès le départ. */
export const START_LOOKS = LOOK_COUNT;

export function emptyProgress(): Progress {
  return { money: 0, wins: 0, xp: emptyTalents(), bag: {}, paints: [], vehicles: [], feats: {} };
}

export function looksUnlocked(p: Progress, dev: boolean): number {
  return dev ? LOOK_COUNT : Math.min(LOOK_COUNT, START_LOOKS + p.wins);
}

/**
 * Progression après un casse : chacun empoche tout le butin de la manche (une mise perdue peut le rendre négatif :
 * l'argent ne descend pas sous zéro), et l'XP des postes qu'il a tenus.
 */
export function afterHeist(p: Progress, loot: number, success: boolean, xp: Partial<Record<Post, number>> = {}): Progress {
  const out = { ...p, money: Math.max(0, p.money + loot), wins: p.wins + (success ? 1 : 0), xp: { ...p.xp } };
  for (const post of POSTS) out.xp[post] += Math.max(0, xp[post] ?? 0);
  return out;
}
