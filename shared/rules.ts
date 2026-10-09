// Règles avancées d'un bâtiment (Level.rules) : rôles de gardes, binômes à la radio, paliers d'alerte, verrière,
// façons d'ouvrir le coffre, défis. Elles ne s'appliquent qu'aux bâtiments qui les demandent ; tous les autres se
// jouent comme toujours. Chaque réglage et chaque défi se définit ici, à un seul endroit.
import { VALUABLE_COUNT } from './constants';
import type { GuardObj, GuardRole, Level } from './types';

// ── Rôles des gardes ────────────────────────────────────────

export interface RoleDef {
  icon: string;
  name: string;
  /** effet, pour le wiki */
  desc: string;
}

export const GUARD_ROLES: Record<GuardRole, RoleDef> = {
  chief: {
    icon: '⭐',
    name: 'Chef de la sécurité',
    desc: 'Il voit à travers les déguisements et ne se laisse pas baratiner. Trop costaud pour un seul : le Guetteur ne le maîtrise qu’avec un coéquipier dans son dos. Il a la clé du coffre sur lui.',
  },
  dog: {
    icon: '🐕',
    name: 'Chien de garde',
    desc: 'Il ne voit pas loin, mais il vous sent tout autour de lui, même déguisé ou dans la fumée. Il suit l’odeur de vos pas : s’il tombe sur votre piste, il la remonte jusqu’à vous et aboie (méfiance). On ne l’assomme pas : attirez-le ailleurs ou endormez-le.',
  },
  staff: {
    icon: '🧹',
    name: 'Employé de nuit',
    desc: 'Il n’arrête personne, mais s’il vous voit, il donne l’alerte. Il a sur lui le badge de l’entrée du personnel : faites-lui les poches, ou assommez-le.',
  },
  monitor: {
    icon: '📺',
    name: 'Opérateur vidéo',
    desc: 'Il surveille les caméras depuis le poste de sécurité : une caméra qui vous filme ne vous arrête pas, c’est lui qui donne l’alerte. Assommé, endormi, soudoyé ou attiré loin de son bureau, plus personne ne regarde les écrans : les caméras ne servent plus à rien.',
  },
};

export function roleOf(g: GuardObj): GuardRole | undefined {
  return g.role;
}

/** Ce garde arrête-t-il ceux qu'il voit (l'employé et l'opérateur vidéo donnent l'alerte à la place) ? */
export function arrests(g: GuardObj): boolean {
  return g.role !== 'staff' && g.role !== 'monitor';
}

/** Peut-on baratiner ce garde ? */
export function talkable(g: GuardObj): boolean {
  return g.role !== 'chief' && g.role !== 'dog';
}

/** Peut-on l'assommer ou le neutraliser ? Le chien, non. */
export function strikable(g: GuardObj): boolean {
  return g.role !== 'dog';
}

// ── Chien ────────────────────────────────────────────────────

/** Le chien vous sent à cette distance, de tous côtés (cases) ; vitesse de repérage (par seconde). */
export const DOG_SMELL = 2.2;
export const DOG_SMELL_RATE = 2.4;
/** Une piste reste fraîche ce temps (s) ; le chien la flaire à cette distance (cases) et la remonte sur ce trajet au plus (cases à pied). */
export const SCENT_TIME = 12;
export const SCENT_RANGE = 1.1;
export const SCENT_FOLLOW = 16;
/** Arrivé au bout de la piste, le chien fouille ce temps (s) avant de retourner à sa ronde. */
export const DOG_SNIFF = 2.5;

// ── Binômes ──────────────────────────────────────────────────

/** Les gardes d'un binôme s'appellent à la radio toutes les RADIO_PERIOD s (premier appel après ce délai). */
export const RADIO_PERIOD = 15;

/** Heure du prochain appel radio d'un binôme après l'instant t (même horloge pour tous). */
export function nextRadio(t: number): number {
  return (Math.floor(Math.max(0, t) / RADIO_PERIOD) + 1) * RADIO_PERIOD;
}

// ── Paliers d'alerte ─────────────────────────────────────────

/** Calme, méfiance (les gardes pressent le pas), alerte (la police est appelée, les renforts se lèvent). */
export type AlertLevel = 0 | 1 | 2;
export const ALERT_NAMES = ['Calme', 'Méfiance', 'Alerte'] as const;
/** Méfiance : durée (s) ; une nouvelle cause de méfiance pendant ce temps fait passer en alerte. */
export const WARY_TIME = 25;
/** Alerte : la police arrive au bout de ce temps (s). */
export const ALERT_POLICE = 60;
/** En alerte, les gardes à cette distance (cases à pied) viennent là où quelqu'un a été repéré. */
export const ALERT_CALL = 12;

/** Ce qui déclenche la méfiance (méfiance : `wary`) ou l'alerte (`alert`), pour le fil et le wiki. */
export const ALERT_CAUSES = {
  arrest: { lvl: 1, text: 'un cambrioleur arrêté' },
  dial: { lvl: 1, text: 'un mauvais nombre au cadran' },
  unmask: { lvl: 1, text: 'le Guetteur démasqué' },
  bark: { lvl: 1, text: 'le chien aboie' },
  drill: { lvl: 1, text: 'le bruit de la perceuse' },
  body: { lvl: 2, text: 'un corps découvert' },
  radio: { lvl: 2, text: 'un garde ne répond plus à la radio' },
  staff: { lvl: 2, text: 'un employé vous a vu' },
  camera: { lvl: 2, text: 'l’opérateur vidéo vous a vu' },
  boom: { lvl: 2, text: 'l’explosion du coffre' },
} as const;
export type AlertCause = keyof typeof ALERT_CAUSES;

// ── Verrière et outils ───────────────────────────────────────

/** Monter par l'échelle et descendre par la verrière, ou remonter (s, les mains vides). */
export const ROPE_TIME = 1.5;

export const TOOLS = [
  { icon: '🔩', name: 'Perceuse' },
  { icon: '🧨', name: 'Charge explosive' },
] as const;
/** Perceuse : temps pour percer le coffre (s) ; un bruit toutes les DRILL_NOISE s attire les gardes alentour. */
export const DRILL_TIME = 15;
export const DRILL_NOISE = 3;
/** Charge explosive : temps pour la poser (s), délai avant l'explosion (s), rayon du souffle (cases : on est arrêté). */
export const CHARGE_PLANT = 1.5;
export const CHARGE_DELAY = 5;
export const BLAST_RADIUS = 2;

// ── Défis ────────────────────────────────────────────────────

/** Ce qu'il faut savoir d'un casse pour juger ses défis. */
export interface FeatFacts {
  success: boolean;
  time: number;
  arrests: number;
  /** palier d'alerte le plus haut atteint */
  alert: AlertLevel;
  takedowns: number;
  roof: boolean;
  vault?: VaultWay;
  valuables: number;
}

/** Comment le coffre a été ouvert. */
export type VaultWay = 'dial' | 'key' | 'drill' | 'boom' | 'plain';

export interface FeatDef {
  icon: string;
  name: string;
  desc: string;
  /** comment le réussir (infobulle du casse, wiki) */
  how: string;
  /** ce qui le fait perdre (infobulle du casse, wiki) */
  lose: string;
  test: (f: FeatFacts) => boolean;
}

/** Prime d'un défi réussi, à chaque casse. */
export const FEAT_BONUS = 50_000;
/** Défi « Éclair » : le diamant au van avant ce temps de casse (s). */
export const FEAT_FAST = 150;

/** « 2 min 30 », « 45 s » */
function fmtTime(s: number): string {
  const m = Math.floor(s / 60),
    r = s % 60;
  return m ? `${m} min${r ? ` ${String(r).padStart(2, '0')}` : ''}` : `${r} s`;
}
const num = (v: number) => String(v).replace('.', ',');
const WARY_CAUSES = Object.values(ALERT_CAUSES)
  .map((c) => c.text)
  .join(', ');

export const FEATS = {
  ghost: {
    icon: '👻',
    name: 'Fantômes',
    desc: 'Réussir sans méfiance, sans alerte et sans arrestation',
    how: 'Passez sans vous faire remarquer : contournez les gardes, évitez ou coupez les caméras, éloignez le chien. Mettre un garde à terre est permis, tant que personne ne s’en aperçoit (corps caché, binôme qui ne l’appelle pas à la radio).',
    lose: `Une seule arrestation, ou la moindre méfiance : ${WARY_CAUSES}.`,
    test: (f) => f.success && f.alert === 0 && f.arrests === 0,
  },
  pacifist: {
    icon: '🕊',
    name: 'Sans violence',
    desc: 'Réussir sans assommer ni neutraliser personne',
    how: 'Baratin, sifflet, somnifère, pot-de-vin et fumigène sont permis : ils ne font de mal à personne.',
    lose: 'Un seul garde assommé ou neutralisé, quel qu’il soit (le chef, l’employé de nuit et l’opérateur vidéo comptent aussi).',
    test: (f) => f.success && f.takedowns === 0,
  },
  roof: {
    icon: '🪢',
    name: 'Par le toit',
    desc: 'Réussir en étant entré par la verrière',
    how: `Un membre de l’équipe au moins entre par la verrière : au pied de l’échelle de secours, dehors contre le mur, E maintenu ${num(ROPE_TIME)} s, les mains vides, pour monter sur le toit et descendre à la corde.`,
    lose: 'Personne n’est descendu par la verrière avant la fin du casse.',
    test: (f) => f.success && f.roof,
  },
  key: {
    icon: '🗝',
    name: 'La clé du chef',
    desc: 'Réussir en ouvrant le coffre avec la clé du chef',
    how: 'Le chef de la sécurité ⭐ a la clé du coffre. Le Guetteur le maîtrise par derrière, un coéquipier dans son dos ; la clé tombe, le Coureur la ramasse et ouvre le coffre avec, sans bruit. (On ne réussit pas en même temps « Sans violence ».)',
    lose: 'Le coffre ouvert autrement : au cadran, à la perceuse ou à l’explosif.',
    test: (f) => f.success && f.vault === 'key',
  },
  boom: {
    icon: '💥',
    name: 'Feu d’artifice',
    desc: 'Réussir en faisant sauter le coffre',
    how: `Trouvez la charge explosive 🧨 dans le bâtiment, posez-la contre le coffre (E maintenu ${num(CHARGE_PLANT)} s) et éloignez-vous à plus de ${BLAST_RADIUS} cases : elle saute ${CHARGE_DELAY} s plus tard. L’explosion donne l’alerte. (On ne réussit pas en même temps « Fantômes ».)`,
    lose: 'Le coffre ouvert autrement : au cadran, avec la clé du chef ou à la perceuse.',
    test: (f) => f.success && f.vault === 'boom',
  },
  fast: {
    icon: '⏱',
    name: 'Éclair',
    desc: `Réussir en moins de ${fmtTime(FEAT_FAST)}`,
    how: `Le diamant doit arriver au van avant ${fmtTime(FEAT_FAST)} de casse : partagez-vous les tâches dès le départ.`,
    lose: `Plus de ${fmtTime(FEAT_FAST)} de casse écoulées.`,
    test: (f) => f.success && f.time < FEAT_FAST,
  },
  sweep: {
    icon: '🖼',
    name: 'Rafle',
    desc: `Réussir avec les ${VALUABLE_COUNT} objets de valeur`,
    how: `Le Coureur ramène les ${VALUABLE_COUNT} objets de valeur au van avant le diamant : le casse s’arrête dès que le diamant y arrive.`,
    lose: `Le diamant arrive au van avant les ${VALUABLE_COUNT} objets de valeur.`,
    test: (f) => f.success && f.valuables >= VALUABLE_COUNT,
  },
} satisfies Record<string, FeatDef>;
export type FeatId = keyof typeof FEATS;

/** Défis d'un bâtiment. */
export function levelFeats(level: Level): FeatId[] {
  return (level.rules?.feats ?? []).filter((id): id is FeatId => id in FEATS);
}

/** Défis réussis pendant ce casse. */
export function featsWon(level: Level, f: FeatFacts): FeatId[] {
  return levelFeats(level).filter((id) => FEATS[id].test(f));
}
