// Types du format de niveau (plan d'un bâtiment).

import type { SeasonId } from './season';
import type { WeatherId } from './weather';
import type { EveningId } from './evenings';

export type Ch = -1 | 0 | 1 | 2;

interface Base {
  id: string;
  x: number;
  y: number;
}

export interface EntryObj extends Base { kind: 'entry' }
export interface VaultObj extends Base { kind: 'vault' }
export interface ValuableObj extends Base { kind: 'valuable'; type: number }
export interface GuardObj extends Base {
  kind: 'guard';
  route: [number, number][];
  loop: boolean;
  speed: number;
  wait: number;
  dir: number;
  /** porte la clé du coffre (sinon, le porteur est tiré au hasard) */
  key?: boolean;
  /** garde zélé (soirée « Garde zélé ») */
  zeal?: boolean;
  /** rôle particulier (shared/rules.ts) : chef de la sécurité, chien, employé de nuit, opérateur vidéo ; absent : garde ordinaire */
  role?: GuardRole;
  /** binôme : les gardes du même numéro s'appellent à la radio (shared/rules.ts) */
  pair?: number;
  /** renfort : il dort dans la salle de pause jusqu'à l'alerte */
  reserve?: boolean;
  /** porte sur lui le badge de cette couleur (il tombe quand on lui fait les poches ou qu'on l'assomme) */
  card?: number;
}
export type GuardRole = 'chief' | 'dog' | 'staff' | 'monitor';
/** Verrière : (x, y) la case intérieure sous la verrière, (lx, ly) l'échelle de secours dehors, contre le mur. */
export interface SkylightObj extends Base {
  kind: 'skylight';
  lx: number;
  ly: number;
}
/** Outil posé dans le bâtiment : 0 perceuse, 1 charge explosive. */
export interface ToolObj extends Base { kind: 'tool'; type: number }
export interface CameraObj extends Base {
  kind: 'camera';
  dir: number;
  sweep: number;
  speed: number;
  channel: Ch;
  invert: boolean;
}
export interface LaserObj extends Base {
  kind: 'laser';
  vertical: boolean;
  mode: number;
  phase: number;
  channel: Ch;
  invert: boolean;
}
export interface GateObj extends Base { kind: 'gate'; channel: Ch; invert: boolean }
export interface PlateObj extends Base { kind: 'plate'; channel: Ch }
export interface LeverObj extends Base { kind: 'lever'; channel: Ch }
export interface TerminalObj extends Base { kind: 'terminal'; channel: Ch }
export interface LockdoorObj extends Base { kind: 'lockdoor'; color: number }
export interface KeycardObj extends Base { kind: 'keycard'; color: number }
export interface DecorObj extends Base { kind: 'decor'; type: number; rot: number }
/** Console du local technique : branché dessus, on voit et pilote les caméras. */
export interface ConsoleObj extends Base { kind: 'console' }

export type LObj =
  | EntryObj
  | VaultObj
  | ValuableObj
  | GuardObj
  | CameraObj
  | LaserObj
  | GateObj
  | PlateObj
  | LeverObj
  | TerminalObj
  | LockdoorObj
  | KeycardObj
  | DecorObj
  | ConsoleObj
  | SkylightObj
  | ToolObj;

export type ObjKind = LObj['kind'];

export interface Level {
  tiles: number[];
  paint: number[];
  objects: LObj[];
  nextId: number;
  /** bâtiment de la campagne (clé du plan tout prêt) : son enseigne, sa façade et son toit vus de la rue */
  theme?: string;
  /** règles avancées de ce bâtiment (shared/rules.ts) ; absent : les règles de toujours */
  rules?: LevelRules;
  /** météo du casse (shared/weather.ts) ; absente : la nuit */
  weather?: WeatherId;
  /** saison du décor (shared/season.ts) ; absente : l'été */
  season?: SeasonId;
  /** soirée du casse (shared/evenings.ts) ; absente : soirée normale, le bâtiment se joue tel quel */
  evening?: EveningId;
  /** noms des objets de valeur de ce bâtiment, par type (VALUABLE_TYPES) ; absents : les noms de toujours */
  loot?: string[];
}

/** Règles avancées d'un bâtiment (voir shared/rules.ts). */
export interface LevelRules {
  /** paliers d'alerte : méfiance puis alerte (police, renforts) au lieu d'un casse raté sur-le-champ */
  tiers?: boolean;
  /** étapes du casse en chaîne gardées (les autres n'existent pas dans ce bâtiment) */
  stages?: ('service' | 'alarm' | 'key')[];
  /** coffre : le cadran et la clé du chef l'ouvrent sans bruit ; perceuse et explosif, bruyamment */
  vaultWays?: boolean;
  /** défis du bâtiment (shared/rules.ts) */
  feats?: string[];
}

/** Propriétés éditables par type, avec leurs valeurs autorisées. */
export const PROP_SPECS: Partial<Record<ObjKind, Record<string, readonly (number | boolean)[]>>> = {
  guard: { loop: [true, false], speed: [0, 1, 2], wait: [0, 1, 2, 3], dir: [0, 1, 2, 3, 4, 5, 6, 7] },
  camera: {
    dir: [0, 1, 2, 3, 4, 5, 6, 7],
    sweep: [0, 1, 2, 3],
    speed: [0, 1],
    channel: [-1, 0, 1, 2],
    invert: [true, false],
  },
  laser: { vertical: [true, false], mode: [0, 1, 2], phase: [0, 1, 2, 3], channel: [-1, 0, 1, 2], invert: [true, false] },
  gate: { channel: [0, 1, 2], invert: [true, false] },
  plate: { channel: [0, 1, 2] },
  lever: { channel: [0, 1, 2] },
  terminal: { channel: [0, 1, 2] },
  lockdoor: { color: [0, 1, 2] },
  keycard: { color: [0, 1, 2] },
  decor: { type: [0, 1, 2, 3, 4, 5], rot: [0, 1, 2, 3] },
  valuable: { type: [0, 1, 2] },
};

/** État dynamique d'un casse, partagé entre serveur et clients. */
export interface Emp {
  x: number;
  y: number;
  t0: number;
  t1: number;
}

export interface Dyn {
  ch: boolean[];
  unlocked: Record<string, true>;
  emps: Emp[];
  alarms: [number, number][];
  vaultOpen: boolean;
  /** dispositifs neutralisés par un opérateur (caméra ou laser coupé, grille ouverte, garde retourné) */
  ovr: Record<string, true>;
  /** gardes arrêtés (baratin, assommé) : [début, fin, x, y du regard] */
  stops: Record<string, [number, number, number, number][]>;
  /** gardes attirés par un sifflet (ronde suspendue) : détours [début, fin, x0, y0, x1, y1…] */
  lures: Record<string, number[][]>;
  /** gardes à terre, assommés ou neutralisés (ils ne patrouillent plus : leur corps est un objet) */
  ko: Record<string, true>;
  /** porte de service verrouillée : l'entrée est fermée tant qu'on ne l'a pas crochetée */
  sealed: boolean;
  /** gardes endormis sur place (talent Somnifère) : garde → heure du réveil ; ils ne voient plus rien */
  sleep: Record<string, number>;
  /** relève de la garde (soirée) : les rondes accélèrent pendant ces fenêtres [début, fin] (comme une alarme, sans la sirène) */
  rush: [number, number][];
  /** fumigènes (marché noir) : qui est dedans n'est vu ni des gardes ni des caméras */
  smokes: { x: number; y: number; r: number; t0: number; t1: number }[];
  /** pot-de-vin (marché noir) : garde → heure où il regarde de nouveau */
  bribed: Record<string, number>;
  /** trous percés dans les murs et vitres découpées (gadgets) : cases devenues passage, et à travers lesquelles on voit */
  holes: [number, number][];
}

export function emptyDyn(): Dyn {
  return { ch: [false, false, false], unlocked: {}, emps: [], alarms: [], vaultOpen: false, ovr: {}, stops: {}, lures: {}, ko: {}, sealed: false, sleep: {}, rush: [], smokes: [], bribed: {}, holes: [] };
}
