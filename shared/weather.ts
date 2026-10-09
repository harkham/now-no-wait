// Météo : le moment du casse, fixé par le plan du bâtiment (de nuit, ou en plein jour) et réglé dans l'Atelier.
// Comme les soirées, chaque météo se définit ici, à un seul endroit : le jeu ne la teste que par son nom, l'éditeur,
// le salon et le wiki se construisent depuis cette liste. De jour, la lampe torche n'a pas lieu d'être : on voit tout
// autour de soi.
import type { Level } from './types';

export interface WeatherDef {
  icon: string;
  name: string;
  /** ce qui change, pour l'éditeur, le salon et le wiki */
  desc: string;
  /** réglages : `torch` 1 si la lampe torche (réglage du salon) peut servir, 0 sinon */
  v: { torch: number };
}

export const WEATHERS = {
  night: { icon: '🌙', name: 'Nuit', v: { torch: 1 }, desc: 'Le casse se fait de nuit : dans le bâtiment, avec la lampe torche, on ne voit bien que devant soi.' },
  day: { icon: '☀️', name: 'Jour', v: { torch: 0 }, desc: 'Le casse se fait en plein jour : dans le bâtiment, on voit tout autour de soi, la lampe torche ne sert à rien.' },
} satisfies Record<string, WeatherDef>;

export type WeatherId = keyof typeof WEATHERS;

export const WEATHER_IDS = Object.keys(WEATHERS) as WeatherId[];
/** Un plan sans météo se joue de nuit. */
export const DEFAULT_WEATHER: WeatherId = 'night';

export function isWeather(w: unknown): w is WeatherId {
  return typeof w === 'string' && w in WEATHERS;
}

/** Météo d'un plan. */
export function levelWeather(level: Pick<Level, 'weather'>): WeatherId {
  return level.weather ?? DEFAULT_WEATHER;
}

/** La lampe torche (réglage du salon) a-t-elle lieu d'être par cette météo ? */
export function torchAllowed(w: WeatherId): boolean {
  return WEATHERS[w].v.torch === 1;
}
