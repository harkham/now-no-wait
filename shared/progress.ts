// Progression d'un joueur : bâtiments de la campagne débloqués un à un, dégaines gagnées au fil des casses réussis.
// Le mode développeur débloque tout, sans rien effacer de la progression.
import { CAMPAIGN } from './presets';

export interface Progress {
  /** nombre de bâtiments de la campagne réussis (le suivant est jouable) */
  cleared: number;
  /** casses réussis, toutes cibles confondues */
  wins: number;
}

export const LOOK_COUNT = 8;
/** Dégaines disponibles dès le départ ; une de plus par casse réussi. */
export const START_LOOKS = 2;

export function emptyProgress(): Progress {
  return { cleared: 0, wins: 0 };
}

export function looksUnlocked(p: Progress, dev: boolean): number {
  return dev ? LOOK_COUNT : Math.min(LOOK_COUNT, START_LOOKS + p.wins);
}

/** Rang dans la campagne (0 = premier bâtiment), -1 hors campagne (plans de l'Atelier). */
export function campaignIndex(key: string): number {
  return key.startsWith('preset:') ? CAMPAIGN.indexOf(key.slice(7)) : -1;
}

export function levelLocked(key: string, p: Progress, dev: boolean): boolean {
  return !dev && campaignIndex(key) > p.cleared;
}

/** Progression après un casse réussi sur `key`. */
export function afterWin(p: Progress, key: string): Progress {
  return { cleared: Math.max(p.cleared, campaignIndex(key) + 1), wins: p.wins + 1 };
}
