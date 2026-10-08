// Soirées : la soirée choisie au salon (pluie, panne de courant, garde zélé, relève de la garde, ou la surprise).
// En soirée normale, rien ne change : le bâtiment se joue tel qu'il a été conçu. Comme les talents, chaque soirée se
// définit ici, à un seul endroit : le jeu ne la teste que par son nom, le salon et le wiki se construisent depuis cette
// liste.
import { rng } from './geometry';
import { cloneLevel } from './level';
import type { Level } from './types';

export interface EveningDef {
  icon: string;
  name: string;
  /** ce qui change, pour l'annonce du casse et le wiki */
  desc: string;
  /** réglages */
  v: Record<string, number>;
}

const rain = { feel: 0.5 };
const blackout = { time: 40 };
const zeal = { speed: 1 };
const shift = { time: 12, from: 0.35, to: 0.65 };

export const EVENINGS = {
  rain: { icon: '🌧', name: 'Soirée pluvieuse', v: rain, desc: `La pluie couvre vos pas : un garde qui vous tourne le dos ne vous sent plus qu’à moitié moins loin.` },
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

/** Choix du salon (réglage `evening`) : 0 normale, 1 surprise (une soirée au hasard à chaque casse), puis chaque soirée. */
export const EVENING_IDS = Object.keys(EVENINGS) as EveningId[];
export const EVENING_SETTING = [0, 1, ...EVENING_IDS.map((_, i) => i + 2)];

/** Soirée du prochain casse d'après le réglage du salon (rien : soirée normale). */
export function pickEvening(setting: number, rnd: () => number = Math.random): EveningId | undefined {
  if (setting === 1) return EVENING_IDS[Math.floor(rnd() * EVENING_IDS.length)];
  return EVENING_IDS[setting - 2];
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
