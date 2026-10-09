// Soirées : panne de courant, garde zélé, relève de la garde. La soirée est une propriété du plan (`Level.evening`),
// réglée dans l'Atelier (opération `evening`) ou par le `PresetSpec` d'un bâtiment de la campagne. Sans soirée, rien ne
// change : le bâtiment se joue tel qu'il a été conçu. Comme les talents, chaque soirée se définit ici, à un seul
// endroit : le jeu ne la teste que par son nom, l'éditeur, le salon et le wiki se construisent depuis cette liste.
// (La pluie n'est pas une soirée : elle vient des averses de la saison, voir shared/season.ts.)
import { rng } from './geometry';
import { cloneLevel } from './level';
import type { Level } from './types';

export interface EveningDef {
  icon: string;
  name: string;
  /** ce qui change, pour l'éditeur, l'annonce du casse et le wiki */
  desc: string;
  /** réglages */
  v: Record<string, number>;
}

const blackout = { time: 40 };
const zeal = { speed: 1 };
const shift = { time: 12, from: 0.35, to: 0.65 };

export const EVENINGS = {
  blackout: {
    icon: '🔌',
    name: 'Panne de courant',
    v: blackout,
    desc: `Le bâtiment est dans le noir et les caméras sont coupées pendant les ${blackout.time} premières secondes, le temps que le groupe électrogène démarre.`,
  },
  zeal: { icon: '👮', name: 'Garde zélé', v: zeal, desc: 'Un des gardes fait sa ronde au pas de course. Repérez-le vite.' },
  shift: {
    icon: '🔄',
    name: 'Relève de la garde',
    v: shift,
    desc: `À un moment imprévu du casse, la relève arrive : les rondes accélèrent pendant ${shift.time} s. Elle s’annonce dans le fil.`,
  },
} satisfies Record<string, EveningDef>;

export type EveningId = keyof typeof EVENINGS;

export const EVENING_IDS = Object.keys(EVENINGS) as EveningId[];

export function isEvening(e: unknown): e is EveningId {
  return typeof e === 'string' && e in EVENINGS;
}

/** Soirée normale (le plan n'en fixe aucune), pour l'Atelier et le forçage en mode dev. */
export const NORMAL_EVENING = { icon: '🌃', name: 'Soirée normale', desc: 'Rien d’imprévu : le bâtiment se joue exactement tel qu’il a été conçu.' };

/** Choix d'une soirée : une des soirées, ou `'normal'` (aucune). */
export type EveningPick = EveningId | 'normal';
export const EVENING_PICKS: EveningPick[] = ['normal', ...EVENING_IDS];

export function isEveningPick(e: unknown): e is EveningPick {
  return e === 'normal' || isEvening(e);
}

/** Soirée d'un plan : la sienne, ou `'normal'`. */
export function levelEvening(level: Pick<Level, 'evening'>): EveningPick {
  return level.evening ?? 'normal';
}

/** Icône et nom d'un choix de soirée (pour l'Atelier, le salon et le wiki). */
export function eveningLabel(pick: EveningPick): { icon: string; name: string; desc: string } {
  return pick === 'normal' ? NORMAL_EVENING : EVENINGS[pick];
}

/**
 * Le bâtiment de ce casse : tel qu'il a été conçu (les plans se règlent au dixième de seconde près), sauf soirée
 * « Garde zélé » : un garde plus rapide.
 */
export function eveningLevel(level: Level, seed: number, evening?: EveningId): Level {
  if (evening !== 'zeal') return level;
  const out = cloneLevel(level);
  const r = rng(seed);
  const guards = out.objects.filter((o) => o.kind === 'guard');
  // De préférence un garde qui n'est pas déjà au pas de course.
  const slow = guards.filter((g) => g.speed < 2);
  const pool = slow.length ? slow : guards;
  if (!pool.length) return out;
  const g = pool[Math.floor(r() * pool.length)];
  g.speed = Math.min(2, g.speed + EVENINGS.zeal.v.speed);
  g.zeal = true;
  return out;
}
