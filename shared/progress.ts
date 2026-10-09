// Progression d'un joueur : bâtiments de la campagne débloqués un à un, butin gagné dans les casses (il se dépense au
// marché noir, en peintures du van et en mises), casses réussis, expérience de chaque poste (ses talents), sac de
// matériel, peintures et véhicules achetés.
// Le mode développeur débloque tous les bâtiments, sans rien effacer de la progression.
import type { PaintId, VehicleId } from './cosmetics';
import type { Bag } from './gear';
import { CAMPAIGN } from './presets';
import { POSTS, type Post } from './roles';
import { emptyTalents } from './talents';

export interface Progress {
  /** bâtiments de la campagne réussis, dans l'ordre (le suivant est ouvert) */
  cleared: number;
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
  return { cleared: 0, money: 0, wins: 0, xp: emptyTalents(), bag: {}, paints: [], vehicles: [], feats: {} };
}

export function looksUnlocked(p: Progress, dev: boolean): number {
  return dev ? LOOK_COUNT : Math.min(LOOK_COUNT, START_LOOKS + p.wins);
}

/** Rang dans la campagne (0 = premier bâtiment), -1 hors campagne (plans de l'Atelier, initiation, banc d'essai). */
export function campaignIndex(key: string): number {
  return key.startsWith('preset:') ? CAMPAIGN.indexOf(key.slice(7)) : -1;
}

/**
 * Bâtiment de la campagne pas encore atteint : il se débloque en réussissant le précédent. Hors campagne, tout est
 * ouvert ; en mode développeur aussi.
 */
export function campaignLocked(key: string, p: Progress, dev: boolean): boolean {
  return !dev && campaignIndex(key) > p.cleared;
}

/**
 * Progression après un casse : chacun empoche tout le butin de la manche (une mise perdue peut le rendre négatif :
 * l'argent ne descend pas sous zéro), et l'XP des postes qu'il a tenus. Un bâtiment de la campagne réussi (`key`)
 * ouvre le suivant.
 */
export function afterHeist(p: Progress, loot: number, success: boolean, xp: Partial<Record<Post, number>> = {}, key = ''): Progress {
  const out = { ...p, money: Math.max(0, p.money + loot), wins: p.wins + (success ? 1 : 0), xp: { ...p.xp } };
  for (const post of POSTS) out.xp[post] += Math.max(0, xp[post] ?? 0);
  if (success) out.cleared = Math.max(p.cleared, campaignIndex(key) + 1);
  return out;
}
