// ─────────────────────────────────────────────────────────────
//  Constantes de jeu partagées client / serveur
//  Toutes les distances sont exprimées en cases (tiles).
// ─────────────────────────────────────────────────────────────

/** Nom du jeu, affiché partout (logo, titre de la page, textes). Le dernier mot du logo est en couleur. */
export const GAME_NAME = 'Now! No WAIT!';

export const GRID_W = 32;
export const GRID_H = 20;
export const MARGIN = 2;
/** Bornes du bâtiment (murs d'enceinte inclus). */
export const BX0 = MARGIN;
export const BY0 = MARGIN;
export const BX1 = GRID_W - MARGIN - 1;
export const BY1 = GRID_H - MARGIN - 1;

export const TILE = { OUT: 0, FLOOR: 1, WALL: 2, GLASS: 3, DOOR: 4 } as const;
export type Tile = (typeof TILE)[keyof typeof TILE];

export const PAINTS = ['Parquet', 'Marbre', 'Moquette', 'Carrelage', 'Béton'] as const;

// ── Cambrioleurs ────────────────────────────────────────────
export const PLAYER_R = 0.3;
export const PLAYER_SPEED = 3.3;
export const SPEED_WITH_DIAMOND = 3.0;
export const SPEED_WITH_VALUABLE = 2.5;
export const INTERACT_RANGE = 1.25;
export const VISION_NEAR = 7.5;
/** Lampe torche (de nuit) : dans le bâtiment, on voit au loin dans ce faisceau (rad), et tout près autour de soi (cases). */
export const TORCH_FOV = 1.9;
export const TORCH_NEAR = 2.3;
export const EMP_RADIUS = 3.5;
export const EMP_DURATION = 8;
export const EMP_CHARGES = 1;

// ── Sécurité ────────────────────────────────────────────────
export const GUARD_RANGE = 5.5;
export const GUARD_FOV = (70 * Math.PI) / 180;
export const GUARD_TOUCH = 0.62;
export const GUARD_FEEL = 1.05;
export const GUARD_SPEEDS = [1.5, 2.1, 2.8];
export const GUARD_WAITS = [0, 1, 2, 3];
export const GUARD_TURN_SPEED = 4.2; // rad/s

export const CAMERA_RANGE = 6.5;
export const CAMERA_FOV = (52 * Math.PI) / 180;
export const CAMERA_PERIODS = [9, 5];
export const CAMERA_SWEEPS = [0, 30, 60, 90];

/** Modes de laser : [durée allumé, durée éteint] (0 = toujours allumé). */
export const LASER_MODES: [number, number][] = [
  [1, 0],
  [1.5, 2.0],
  [0.8, 1.4],
];

export const ALARM_DURATION = 12;
export const ALARM_GUARD_BOOST = 0.6;

// ── Mécanismes & objectifs ─────────────────────────────────
export const VAULT_TIME = 7;
/** Coffre percé : l'alarme sonne, il reste ce temps (s) pour ramener le diamant au van avant la police. */
export const ESCAPE_TIME = 30;
/** Arrivée du van, pendant les dernières secondes du compte à rebours (s). */
export const VAN_ARRIVAL = 3;
/** Tableau de préparation : tracés au plus, points par trait, lettres par texte. */
export const BOARD_MAX = 200;
export const BOARD_POINTS = 300;
export const BOARD_TEXT = 24;
/** Compte à rebours partagé (« 3, 2, 1, maintenant ! ») : durée, et délai avant d'en relancer un (s). */
export const COUNT_TIME = 3;
export const COUNT_COOLDOWN = 5;
/** Longueur maximale du nom de l'équipe. */
export const CREW_NAME_MAX = 24;
export const TERMINAL_HACK = 2.5;
export const TERMINAL_ACTIVE = 12;
export const FREE_TIME = 1.5;
export const RESPAWN_TIME = 10;
export const IMMUNITY_TIME = 1.6;
export const VALUABLE_COUNT = 3;

// ── Équipe : van ou terrain ─────────────────────────────────
/** Leurre : durée maximale d'un baratin (s), délai avant de rebaratiner le même garde (s), crédibilité perdue, baratins par casse. */
export const BARATIN_TIME = 6;
export const BARATIN_COOLDOWN = 12;
export const BARATIN_COST = 0.2;
export const BARATIN_MAX = 2;
export const BARATIN_RANGE = 1.5;
/** Crédibilité perdue par seconde quand on voit le Leurre faire quelque chose de louche. */
export const CRED_DECAY = 0.45;
/** Autour du coffre, un visiteur n'a rien à faire (cases). */
export const RESTRICTED_RANGE = 3;
/** Pince du Technicien : couper un laser, caler une grille ouverte (s). */
export const CUT_TIME = 2.5;
/** Pince : lasers coupés pour de bon par casse. */
export const LASER_CUTS = 1;
export const WEDGE_TIME = 1.5;
/** Local technique : recharge des pouvoirs à la console (s), caméras détruites par casse. */
export const CONSOLE_COOLDOWN = 6;
export const CAM_DESTROY = 1;
/** Coffre à cadran : alarme après une mauvaise validation (s). */
export const DIAL_ALARM = 6;
/** Assommer un garde par derrière (cases) ; porter un corps ralentit ; un garde qui voit un corps donne l'alerte (s). */
export const TAKEDOWN_RANGE = 1.3;
export const SPEED_WITH_BODY = 2.1;
export const BODY_SPOT_TIME = 0.4;
/**
 * Assommé, un garde se relève au bout de ce délai (s) ; neutralisations (garde hors jeu pour de bon) par casse,
 * et temps pour neutraliser (R maintenu, s) : un garde debout reste maîtrisé sur place pendant ce temps.
 */
export const STUN_TIME = 20;
export const NEUTRALIZE = 1;
export const NEUTRALIZE_TIME = 5;
/**
 * Assommé par un autre que le Guetteur (un coup moins propre) : le garde se relève plus vite (s), et le bruit attire
 * les gardes à cette distance à pied (cases). Seul le Guetteur fouille un garde à terre (s : clé, badge) ; neutraliser
 * un garde assommé depuis moins de NEUTRALIZE_FRESH s ne prend que NEUTRALIZE_TIME_FRESH s (le coup à deux).
 */
export const STUN_TIME_ROUGH = 12;
export const KO_NOISE_RANGE = 5;
export const SEARCH_TIME = 2;
export const NEUTRALIZE_FRESH = 6;
export const NEUTRALIZE_TIME_FRESH = 2;
/** Sifflet du Coureur : coups de sifflet par casse, portée (cases à pied) et temps passé à fouiller sur place (s). */
export const WHISTLE = 1;
export const WHISTLE_RANGE = 9;
export const WHISTLE_WAIT = 4;
/** Casse en chaîne : couper l'alarme du coffre (s ; seul le responsable de l'étape peut la faire). La porte de service : voir la serrure (shared/crew.ts). */
export const ALARM_CUT = 5;
/** Fuite : brouiller l'appel à la police depuis la console (s gagnées, nombre par casse). */
export const JAM_TIME = 10;
export const JAMS = 1;
/** Effet « permanent » d'un pouvoir (laser coupé à la pince, grille calée). */
export const FOREVER = 1e9;

// ── Suspicion ───────────────────────────────────────────────
export const SUSP_DECAY = 0.55;

// ── Économie ────────────────────────────────────────────────
export const COSTS: Record<string, number> = {
  guard: 10,
  camera: 6,
  laser: 5,
  gate: 3,
  plate: 2,
  lever: 2,
  terminal: 2,
  lockdoor: 4,
  keycard: 0,
  decor: 0,
  valuable: 0,
  vault: 0,
  entry: 0,
  console: 3,
};

export const SCORE = {
  diamond: 1_000_000,
  valuable: 150_000,
  vaultOpened: 200_000,
  diamondTouched: 100_000,
  contract: 100_000,
};

// ── Couleurs logiques (circuits, badges, équipes) ──────────
export const CHANNELS = [
  { name: 'Triangle', short: '▲', color: '#ffd23f' },
  { name: 'Rond', short: '●', color: '#ff5cd6' },
  { name: 'Carré', short: '■', color: '#38f0e0' },
];

export const KEY_COLORS = [
  { name: 'rouge', color: '#ff5a5f' },
  { name: 'verte', color: '#3ddc84' },
  { name: 'bleue', color: '#4d9dff' },
];

/** Une partie se joue de 2 à 4 joueurs. */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

/** Couleurs des joueurs, une par joueur. Pas de rouge : c'est celui des gardes. */
export const PLAYER_COLORS = [
  { name: 'Orange', color: '#ff7847' },
  { name: 'Bleu', color: '#5cc8ff' },
  { name: 'Jaune', color: '#ffcc4d' },
  { name: 'Vert', color: '#6ee35a' },
  { name: 'Violet', color: '#b69cff' },
  { name: 'Rose', color: '#ff7ab6' },
  { name: 'Citron', color: '#e6ff6b' },
  { name: 'Blanc', color: '#eef2f8' },
  { name: 'Indigo', color: '#6f7dff' },
  { name: 'Marron', color: '#c08457' },
  { name: 'Magenta', color: '#e05cff' },
  { name: 'Turquoise', color: '#2ec4b6' },
];

export const DECOR_TYPES = ['Plante', 'Bureau', 'Canapé', 'Statue', 'Vitrine', 'Étagère'];
export const VALUABLE_TYPES = ['Tableau', 'Lingots', 'Vase Ming'];

/** Durée typique d'un casse (s) : sert à placer les événements d'une soirée (relève de la garde) ; le casse lui-même n'a pas de chrono. */
export const HEIST_PACE = 240;
/** Horizon des averses (s) : au-delà, plus d'averse tirée au sort (aucun casse ne dure autant). */
export const SHOWER_HORIZON = 3600;

export const DEFAULT_SETTINGS = {
  designTime: 300,
  /** 0 : pas de chrono, le casse dure tant qu'il faut ; en dev (CT_DEBUG), une durée en secondes peut être imposée pour les tests de bout en bout */
  heistTime: 0,
  budget: 100,
  expert: 0,
  board: 1,
  evening: 0,
};

export const SETTING_CHOICES = {
  designTime: [180, 300, 420, 600],
  heistTime: [0],
  budget: [60, 100, 150],
  expert: [0, 1],
  board: [0, 1],
  /** soirée : 0 normale, 1 surprise, puis chaque soirée de shared/evenings.ts (EVENING_SETTING) */
  evening: [0, 1, 2, 3, 4, 5],
};
