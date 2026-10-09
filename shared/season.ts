// Saison : le décor du bâtiment (feuillage des arbres, sols, toits, ce qui tombe du ciel), fixé par le plan et réglé
// dans l'Atelier. Comme la météo, chaque saison se définit ici, à un seul endroit : le jeu ne la teste que par son nom,
// l'éditeur, le salon et le wiki se construisent depuis cette liste. La saison ne change rien aux règles.
import { rng } from './geometry';
import type { Level } from './types';

export interface SeasonDef {
  icon: string;
  name: string;
  /** ce qui change, pour l'éditeur, le salon et le wiki */
  desc: string;
  /** averses : `for` secondes de pluie toutes les `every` secondes (0 : jamais) ; leur heure est tirée au sort à chaque casse */
  rain: { every: number; for: number };
}

export const SEASONS = {
  summer: { icon: '🌿', name: 'Été', rain: { every: 600, for: 0 }, desc: 'Feuillages verts, rues sèches : la saison de toujours. Il ne pleut pas.' },
  autumn: { icon: '🍂', name: 'Automne', rain: { every: 600, for: 180 }, desc: 'Arbres roux et dorés, feuilles mortes sur les trottoirs, et il en tombe sans cesse. Averses fréquentes.' },
  winter: { icon: '❄️', name: 'Hiver', rain: { every: 600, for: 120 }, desc: 'Neige sur les toits et les trottoirs, arbres nus, et il neige. Quelques giboulées.' },
  spring: { icon: '🌸', name: 'Printemps', rain: { every: 600, for: 60 }, desc: 'Arbres en fleurs, pétales roses sur les trottoirs et dans l’air. Une averse de temps en temps.' },
} satisfies Record<string, SeasonDef>;

export type SeasonId = keyof typeof SEASONS;

export const SEASON_IDS = Object.keys(SEASONS) as SeasonId[];
/** Un plan sans saison se joue en été. */
export const DEFAULT_SEASON: SeasonId = 'summer';
/** Pendant une averse, la pluie couvre les pas : un garde qui vous tourne le dos ne vous sent plus qu'à cette fraction de la distance habituelle. */
export const RAIN_FEEL = 0.5;

export function isSeason(s: unknown): s is SeasonId {
  return typeof s === 'string' && s in SEASONS;
}

/** Saison d'un plan. */
export function levelSeason(level: Pick<Level, 'season'>): SeasonId {
  return level.season ?? DEFAULT_SEASON;
}

/**
 * Les averses d'un casse : des fenêtres [début, fin] (s) selon la saison, `for` s de pluie toutes les `every` s, la
 * première à une heure tirée au sort (`seed`) ; pendant une averse, la pluie couvre les pas (`RAIN_FEEL`).
 */
export function showerWindows(season: SeasonId, duration: number, seed: number): [number, number][] {
  const { every, for: len } = SEASONS[season].rain;
  if (len <= 0 || every <= 0) return [];
  const r = rng(seed);
  const out: [number, number][] = [];
  for (let t0 = r() * every - len; t0 < duration; t0 += every) if (t0 + len > 0) out.push([Math.max(0, Math.round(t0)), Math.round(Math.min(duration, t0 + len))]);
  return out;
}

/** Pleut-il à cet instant ? (pendant les averses de la saison) */
export function rainingAt(t: number, showers: [number, number][] | undefined): boolean {
  return !!showers?.some(([a, b]) => t >= a && t < b);
}
