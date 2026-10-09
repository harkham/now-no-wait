// Lumière ambiante de la scène : la nuit (lampadaires, enseignes, fenêtres allumées, ombres courtes et dures) ou le
// plein jour (lumière du ciel, ombres longues et douces, tout ce qui brille est éteint). Les calques statiques sont
// rendus avec la palette du moment (voir setAmbient dans exterior.ts et textures.ts) ; la scène y ajoute les lumières
// vivantes (phares, néons, plafonniers) seulement la nuit.

import type { SeasonId } from '../../shared/season';

export interface Ambient {
  day: boolean;
  /** rue et quartier */
  asphalt: string;
  speck: string;
  sidewalk: (v: number) => string;
  curb: string;
  marking: string;
  /** toit du bâtiment et des immeubles voisins */
  roof: string;
  parapet: string;
  roofTones: string[];
  wallTones: string[];
  /** ombres portées : opacité et décalage (le soleil vient du nord-ouest, la nuit l'éclairage de la rue) */
  shadowAlpha: number;
  shadowOffset: [number, number];
  shadowBlur: number;
  /** part des fenêtres, vitrines et verrières allumées (0 de jour) */
  litWindows: number;
  litShops: number;
  litRoofGlass: number;
  /** vitre éteinte : fond et reflet */
  pane: string;
  paneReflect: string;
  /** vitrine éteinte et verrière éteinte : dégradés */
  shopA: string;
  shopB: string;
  glassA: string;
  glassB: string;
  /** façade : haut et bas */
  facadeTop: string;
  facadeBottom: string;
  /** lampadaires, appliques, flaques de lumière : seulement la nuit */
  lamps: boolean;
  /** feuillage des arbres */
  tree: [string, string, string];
  /** voitures garées : éclat de carrosserie */
  carGloss: string;
}

export const NIGHT: Ambient = {
  day: false,
  asphalt: '#1b1e24',
  speck: 'rgba(255,255,255,0.035)',
  sidewalk: (v) => `rgb(${(56 + v) | 0}, ${(60 + v) | 0}, ${(68 + v) | 0})`,
  curb: '#6b717c',
  marking: 'rgba(230, 215, 150, 0.35)',
  roof: '#2b2f38',
  parapet: '#4a5162',
  roofTones: ['#262a32', '#2d2a29', '#23292b', '#2b2d35', '#2f2b26', '#28262e'],
  wallTones: ['#4c4a48', '#55504a', '#46505a', '#5a4a40', '#4a4e56', '#504846'],
  shadowAlpha: 0.7,
  shadowOffset: [0.15, 0.25],
  shadowBlur: 0.5,
  litWindows: 0.3,
  litShops: 0.6,
  litRoofGlass: 0.75,
  pane: '#141a24',
  paneReflect: 'rgba(180, 210, 255, 0.18)',
  shopA: 'rgba(180, 225, 255, 0.7)',
  shopB: 'rgba(70, 120, 170, 0.55)',
  glassA: 'rgba(110, 160, 210, 0.3)',
  glassB: 'rgba(60, 90, 130, 0.3)',
  facadeTop: 'rgba(0,0,0,0.42)',
  facadeBottom: 'rgba(0,0,0,0.05)',
  lamps: true,
  tree: ['#1d3326', '#244232', '#1a2e22'],
  carGloss: 'rgba(255,255,255,0.14)',
};

export const DAY: Ambient = {
  day: true,
  asphalt: '#4e535c',
  speck: 'rgba(255,255,255,0.06)',
  sidewalk: (v) => `rgb(${(146 + v) | 0}, ${(149 + v) | 0}, ${(154 + v) | 0})`,
  curb: '#b0b6c0',
  marking: 'rgba(250, 240, 200, 0.6)',
  roof: '#555c6a',
  parapet: '#858d9e',
  roofTones: ['#5e636d', '#66625e', '#5a6466', '#626674', '#6b665c', '#605d68'],
  wallTones: ['#8e8c88', '#979188', '#89939c', '#9c8c82', '#8c9098', '#928a88'],
  shadowAlpha: 0.42,
  shadowOffset: [0.32, 0.46],
  shadowBlur: 0.7,
  litWindows: 0,
  litShops: 0,
  litRoofGlass: 0,
  pane: '#93a9c0',
  paneReflect: 'rgba(255, 255, 255, 0.45)',
  shopA: 'rgba(205, 225, 245, 0.85)',
  shopB: 'rgba(130, 160, 195, 0.7)',
  glassA: 'rgba(190, 215, 240, 0.75)',
  glassB: 'rgba(130, 165, 205, 0.6)',
  facadeTop: 'rgba(255,255,255,0.16)',
  facadeBottom: 'rgba(0,0,0,0.2)',
  lamps: false,
  tree: ['#3c7044', '#4f8f55', '#33603a'],
  carGloss: 'rgba(255,255,255,0.32)',
};

let current: Ambient = NIGHT;
let season: SeasonId = 'summer';

/** Palette du moment pour les calques statiques (le rendu est synchrone : on la règle avant de dessiner). */
export function setAmbient(day: boolean, s: SeasonId = 'summer') {
  current = day ? DAY : NIGHT;
  season = s;
}

/** Saison en cours de rendu. */
export function ambientSeason(): SeasonId {
  return season;
}

export function ambient(): Ambient {
  return current;
}
