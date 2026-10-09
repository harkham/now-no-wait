// Plans prédéfinis (modèles de départ, adversaire en mode solo, décor de l'écran d'accueil).
import { BX0, BY0, ESCAPE_TIME, TILE } from './constants';
import { createBaseLevel, idx, newId } from './level';
import { NO_FEATURES, type Features } from './crew';
import type { Post } from './roles';
import type { Requirement } from './talents';
import type { CameraObj, GuardObj, LaserObj, Level, LevelRules, LObj } from './types';
import type { SeasonId } from './season';
import type { WeatherId } from './weather';
import type { EveningId } from './evenings';

/*
 Légende :
  #  mur            g  vitre          D  porte          E  entrée (sur l'enceinte)
  (espace)  extérieur : cour ou rue dans l'emprise, pour les bâtiments non rectangulaires
  V  coffre (2x2)   1 2 3  objets de valeur (tableau, lingots, vase)
  G  garde          C  caméra murale  c  caméra au plafond   L  laser
  X  grille         P  plaque         K  levier (mural)       T  terminal
  R  porte à badge  k  badge          S  console du local technique
  p plante  b bureau  s canapé  u statue  v vitrine  e étagère
  O  verrière (case intérieure)       H  échelle de secours (dehors, contre le mur ; la n-ième va avec la n-ième verrière)
  F  perceuse       B  charge explosive
 Les gardes (G), caméras (C, c) et lasers (L) prennent leurs réglages dans `guards`, `cameras` et `lasers` dans l'ordre
 de lecture du plan : ligne par ligne, de gauche à droite.
*/

interface PresetSpec {
  name: string;
  rows: string[];
  paint?: [number, number, number, number, number][];
  guards?: Partial<GuardObj>[];
  cameras?: Partial<CameraObj>[];
  lasers?: Partial<LaserObj>[];
  channel?: Record<string, number[]>;
  keyColor?: number[];
  /**
   * consignes affichées quand le Coureur (ou soi-même, sur le terrain) entre dans une zone [x0, y0, x1, y1, texte],
   * réservées à un poste si indiqué ; la première qui convient l'emporte
   */
  hints?: [number, number, number, number, string, Post?][];
  /** campagne : ce que ce bâtiment apprend (une ligne, affichée au salon) */
  intro?: string;
  /** règles avancées (shared/rules.ts) */
  rules?: LevelRules;
  /** météo du casse (shared/weather.ts) ; absente : la nuit */
  weather?: WeatherId;
  /** saison du décor (shared/season.ts) ; absente : l'été */
  season?: SeasonId;
  /** soirée du casse (shared/evenings.ts) ; absente : soirée normale */
  evening?: EveningId;
  /** noms des trois objets de valeur (par type : tableau, lingots, vase) ; absents : les noms de toujours */
  loot?: [string, string, string];
}

const DECOR: Record<string, number> = { p: 0, b: 1, s: 2, u: 3, v: 4, e: 5 };

export function buildPreset(spec: PresetSpec): Level {
  const level = createBaseLevel();
  level.objects = [];
  level.nextId = 1;
  const counters: Record<string, number> = {};
  const next = (k: string) => (counters[k] = (counters[k] ?? -1) + 1);
  let vaultDone = false;
  const add = (o: Record<string, unknown>) => level.objects.push({ ...(o as unknown as LObj), id: newId(level) });
  const ladders: [number, number][] = [];
  const skylights: [number, number][] = [];
  for (let y = 0; y < spec.rows.length; y++) {
    const row = spec.rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const X = BX0 + x,
        Y = BY0 + y;
      const i = idx(X, Y);
      let tile: number = TILE.FLOOR;
      if (ch === ' ') tile = TILE.OUT;
      else if (ch === '#' || ch === 'C' || ch === 'K') tile = TILE.WALL;
      else if (ch === 'g') tile = TILE.GLASS;
      else if (ch === 'D' || ch === 'E') tile = TILE.DOOR;
      level.tiles[i] = tile;
      switch (ch) {
        case 'E':
          add({ kind: 'entry', x: X, y: Y });
          break;
        case 'V':
          if (!vaultDone) add({ kind: 'vault', x: X, y: Y });
          vaultDone = true;
          break;
        case '1':
        case '2':
        case '3':
          add({ kind: 'valuable', x: X, y: Y, type: Number(ch) - 1 });
          break;
        case 'G': {
          const g = spec.guards?.[next('G')] ?? {};
          add({
            kind: 'guard',
            x: X,
            y: Y,
            route: (g.route ?? []).map(([rx, ry]) => [BX0 + rx, BY0 + ry] as [number, number]),
            loop: g.loop ?? true,
            speed: g.speed ?? 1,
            wait: g.wait ?? 1,
            dir: g.dir ?? 2,
            ...(g.key ? { key: true } : {}),
            ...(g.role ? { role: g.role } : {}),
            ...(g.pair !== undefined ? { pair: g.pair } : {}),
            ...(g.reserve ? { reserve: true } : {}),
            ...(g.card !== undefined ? { card: g.card } : {}),
          });
          break;
        }
        case 'C':
        case 'c': {
          const c = spec.cameras?.[next('C')] ?? {};
          add({ kind: 'camera', x: X, y: Y, dir: c.dir ?? 2, sweep: c.sweep ?? 2, speed: c.speed ?? 0, channel: c.channel ?? -1, invert: c.invert ?? false });
          break;
        }
        case 'L': {
          const l = spec.lasers?.[next('L')] ?? {};
          add({ kind: 'laser', x: X, y: Y, vertical: l.vertical ?? false, mode: l.mode ?? 0, phase: l.phase ?? 0, channel: l.channel ?? -1, invert: l.invert ?? false });
          break;
        }
        case 'X': {
          const k = next('X');
          add({ kind: 'gate', x: X, y: Y, channel: (spec.channel?.X?.[k] ?? 0) as 0, invert: false });
          break;
        }
        case 'P':
          add({ kind: 'plate', x: X, y: Y, channel: (spec.channel?.P?.[next('P')] ?? 0) as 0 });
          break;
        case 'K':
          add({ kind: 'lever', x: X, y: Y, channel: (spec.channel?.K?.[next('K')] ?? 0) as 0 });
          break;
        case 'T':
          add({ kind: 'terminal', x: X, y: Y, channel: (spec.channel?.T?.[next('T')] ?? 0) as 0 });
          break;
        case 'R':
          add({ kind: 'lockdoor', x: X, y: Y, color: spec.keyColor?.[next('R')] ?? 0 });
          break;
        case 'k':
          add({ kind: 'keycard', x: X, y: Y, color: spec.keyColor?.[next('k')] ?? 0 });
          break;
        case 'S':
          add({ kind: 'console', x: X, y: Y });
          break;
        case 'H':
          level.tiles[i] = TILE.OUT;
          ladders.push([X, Y]);
          break;
        case 'O':
          skylights.push([X, Y]);
          break;
        case 'F':
        case 'B':
          add({ kind: 'tool', x: X, y: Y, type: ch === 'F' ? 0 : 1 });
          break;
        default:
          if (ch in DECOR) add({ kind: 'decor', x: X, y: Y, type: DECOR[ch], rot: 0 });
      }
    }
  }
  skylights.forEach(([x, y], k) => {
    const l = ladders[k];
    if (l) add({ kind: 'skylight', x, y, lx: l[0], ly: l[1] });
  });
  for (const [x0, y0, x1, y1, p] of spec.paint ?? [])
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) level.paint[idx(BX0 + x, BY0 + y)] = p;
  return level;
}

export const PRESET_SPECS: Record<string, PresetSpec> = {
  banque: {
    name: 'Banque Centrale',
    rows: [
      '############################',
      '#1.......#e....c.e#.......2#',
      '#..G.....#...VV...#........#',
      '#...b....#...VV...#....b...#',
      '#........#........#.....G..#',
      '#k.......#...L....#........#',
      '####D###C####X#####C###D####',
      '#..........................#',
      '#....u................u....#',
      '#............L.............#',
      '########......G.....########',
      '#T.....#............#.....3#',
      '#......D............R......#',
      '#..p...#.G..........#.Gcv..#',
      '#.....S#....p..p....#......#',
      '#############E##############',
    ],
    paint: [
      [1, 1, 8, 5, 2],
      [19, 1, 26, 5, 2],
      [10, 1, 17, 5, 1],
      [1, 7, 26, 9, 1],
      [8, 10, 19, 14, 1],
      [1, 11, 6, 14, 3],
      [21, 11, 26, 14, 3],
    ],
    guards: [
      {
        route: [
          [7, 2],
          [7, 4],
          [3, 4],
        ],
        loop: true,
        speed: 1,
        wait: 1,
      },
      { dir: 4, route: [] },
      {
        route: [
          [3, 8],
          [24, 8],
        ],
        loop: true,
        speed: 1,
        wait: 1,
      },
      { route: [[18, 13]], loop: false, speed: 0, wait: 1 },
      { route: [[22, 11]], loop: false, speed: 0, wait: 2 },
    ],
    cameras: [
      { dir: 3, sweep: 2, speed: 0 },
      { dir: 2, sweep: 2, speed: 0 },
      { dir: 2, sweep: 2, speed: 0 },
      { dir: 6, sweep: 2, speed: 0 },
    ],
    lasers: [
      { mode: 1, phase: 0 },
      { mode: 2, phase: 2 },
    ],
    channel: { X: [0], T: [0] },
    keyColor: [0, 0],
  },
  musee: {
    name: 'Musée des Beaux-Arts',
    // En croix : une rotonde vitrée au centre, deux ailes d'exposition, le coffre au nord.
    rows: [
      '         ##########         ',
      '         #u..VV..u#         ',
      '         #...VV...#         ',
      '         #..L.....#         ',
      '###########C#D########C#####',
      '#v......v#u..L...u#v......v#',
      '#...1....g....c...g......2.#',
      '#........D...uu...g........#',
      '#S.G.....g...uu...D.....G..#',
      '#........g.G....3.g........#',
      '#v......v#u......u#v......v#',
      '##########gg#D#gg###########',
      '         #.c......#         ',
      '         #p....G.p#         ',
      '         #e......e#         ',
      '         ####E#####         ',
    ],
    paint: [
      [10, 1, 17, 3, 1],
      [1, 5, 8, 10, 0],
      [10, 5, 17, 10, 1],
      [19, 5, 26, 10, 0],
      [10, 12, 17, 14, 3],
    ],
    guards: [
      {
        route: [
          [7, 6],
          [7, 9],
          [2, 9],
        ],
        loop: true,
        speed: 1,
        wait: 1,
      },
      {
        route: [
          [20, 6],
          [20, 9],
        ],
        loop: true,
        speed: 1,
        wait: 1,
      },
      { route: [[11, 6], [16, 6], [16, 9]], loop: true, speed: 0, wait: 1 },
      { route: [[12, 13]], loop: false, speed: 0, wait: 2 },
    ],
    cameras: [
      { dir: 6, sweep: 2, speed: 1 },
      { dir: 2, sweep: 3, speed: 0 },
      { dir: 2, sweep: 3, speed: 1 },
      { dir: 0, sweep: 2, speed: 0 },
    ],
    lasers: [
      { mode: 2, phase: 0 },
      { mode: 1, phase: 1 },
    ],
    keyColor: [],
  },
};

PRESET_SPECS.labo = {
  name: 'Laboratoire Zéro',
  // En Z : laboratoires au nord-ouest, salle blanche traversante, accueil au sud-est.
  rows: [
    '##################          ',
    '#.....#.G...#....#          ',
    '#.VV..#..k..#.1..#          ',
    '#.VV..#.....#..G.#          ',
    '#...2.#..L..#..c.#          ',
    '#.....#.....#....#          ',
    '###X######D####D####C#######',
    '#..........................#',
    'C.....L......G........L....#',
    '#..........................#',
    '###########D######D#####R###',
    '          #...S#......#...G#',
    '          #.T..D......#..3.#',
    '          #....#..c...#....K',
    '          #p..e#p....p#e..e#',
    '          #########E########',
  ],
  paint: [
    [1, 1, 5, 5, 4],
    [7, 1, 11, 5, 3],
    [13, 1, 16, 5, 2],
    [1, 7, 26, 9, 4],
    [11, 11, 14, 14, 3],
    [16, 11, 21, 14, 1],
    [23, 11, 26, 14, 2],
  ],
  guards: [
    { route: [[10, 1], [10, 3], [8, 3]], loop: true, speed: 0, wait: 1 },
    {
      route: [
        [15, 8],
        [22, 8],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [25, 8],
        [1, 8],
      ],
      loop: false,
      speed: 1,
      wait: 1,
    },
    { route: [[24, 11]], loop: false, speed: 0, wait: 2 },
  ],
  cameras: [
    { dir: 5, sweep: 2, speed: 0 },
    { dir: 2, sweep: 3, speed: 0, channel: 1 },
    { dir: 0, sweep: 2, speed: 1 },
    { dir: 6, sweep: 3, speed: 0 },
  ],
  lasers: [
    { mode: 2, phase: 0 },
    { vertical: true, mode: 1, phase: 0 },
    { vertical: true, mode: 2, phase: 1 },
  ],
  channel: { X: [0], K: [0], T: [1] },
  keyColor: [0],
};

// ── Campagne : bâtiments supplémentaires, du plus simple au plus gardé ──
/**
 * Coureur (dernier rôle de l'entraînement, voir shared/tutorial.ts et server/scene.ts) : il voit comme en vrai
 * casse, seulement les gardes devant lui ; Lulu, au van, voit et coupe pour lui la caméra et le laser.
 * Un tableau à voler dans la salle de gauche, sous une caméra, à mettre au van avant le coffre. Au-delà de la porte
 * de droite, un mur coupe la salle en deux couloirs ; une sentinelle garde la porte du coffre : on la siffle depuis
 * le couloir du bas, on passe par celui du haut, barré par un laser. On ressort par la grille de gauche de la salle
 * du coffre (son levier est à l'intérieur), loin de la sentinelle revenue à son poste.
 */
PRESET_SPECS.entrainement = {
  name: 'Entraînement · Coureur',
  rows: [
    '############################',
    '#..........................#',
    '#...........VV.............#',
    '#...........VV.............#',
    '#.......K..................#',
    '#####C####X##########D######',
    '#.......#......L.....G.....#',
    '#.......#..................#',
    '#.......#...########.......#',
    '#....1..#..................#',
    '#.e.....#..................#',
    '####D####D##################',
    '#..........................#',
    '#.p......................p.#',
    '#..........................#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 26, 4, 1],
    [1, 6, 7, 10, 2],
    [9, 6, 26, 10, 4],
    [1, 12, 26, 14, 3],
  ],
  // La caméra regarde le tableau (vers le sud), sans balayer.
  cameras: [{ dir: 2, sweep: 0, speed: 0 }],
  lasers: [{ vertical: true, mode: 0 }],
  guards: [
    // La sentinelle, devant la porte de la salle du coffre, face aux couloirs.
    { route: [], dir: 2, speed: 0 },
  ],
  // Sortie de secours : la grille de gauche de la salle du coffre, ouverte de l'intérieur par son levier.
  channel: { X: [0], K: [0] },
};

/**
 * Dernier rôle de l'entraînement (« Le chef d'orchestre ») : seul au van avec Lulu sur le terrain, on change de
 * poste pour tenir chaque piège. Une caméra au mur du hall regarde l'entrée ; la porte de la salle du coffre (8, 7),
 * un laser devant le coffre.
 */
PRESET_SPECS.tuto_duo = {
  name: 'Entraînement · Chef d’orchestre',
  rows: [
    '############################',
    '#..........................#',
    '#...........VV.............#',
    '#...........VV.............#',
    '#..........................#',
    '#L.........................#',
    '#..........................#',
    '########D####C##############',
    '#..........................#',
    '#.p......................p.#',
    '#..........................#',
    '#..........................#',
    '#..........................#',
    '#..........................#',
    '#..........................#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 26, 6, 1],
    [1, 8, 26, 14, 3],
  ],
  // La caméra regarde vers l'entrée, sans balayer.
  cameras: [{ dir: 2, sweep: 0, speed: 0 }],
  lasers: [{ mode: 0 }],
};

// ── Entraînement des opérateurs (voir shared/tutorial.ts) : un tout petit plan par rôle ──
/**
 * Guetteur : un garde qui regarde l'entrée, celui qui a la clé du coffre face à la porte de la salle de gauche,
 * une sentinelle dos à la porte de la salle du coffre (à droite), et un recoin où cacher un corps.
 * Tous immobiles, et aucun ne voit le chemin de la salle du coffre au recoin.
 */
PRESET_SPECS.tuto_guetteur = {
  name: 'Entraînement · Guetteur',
  rows: [
    '############################',
    '#.......#.........#........#',
    '#...G...#.........#...VV...#',
    '#.......#.........#...VV...#',
    '#..e....#...b.....#........#',
    '#.......#.........#...G....#',
    '####D########D#########D####',
    '#..........................#',
    '#..........................#',
    '#.p......................p.#',
    '#..........................#',
    '#......................#####',
    '#............G.........#...#',
    '#..........................#',
    '#......................#...#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 7, 5, 2],
    [9, 1, 17, 5, 2],
    [19, 1, 26, 5, 2],
    [1, 7, 26, 14, 1],
    // Recoin où cacher le corps (voir la scène du Guetteur, server/scene.ts).
    [24, 12, 26, 14, 4],
  ],
  guards: [
    // Salle de gauche : il regarde la porte, on arrive face à lui pour le baratiner. Il a la clé du coffre.
    { dir: 2, route: [], key: true },
    // Salle du coffre : il fait face au coffre, dos à la porte, pour qu'on l'assomme par derrière.
    { dir: 6, route: [] },
    // Hall : il regarde l'entrée.
    { dir: 2, route: [] },
  ],
};

/**
 * Hacker : console dans le local technique (à gauche), grille de la salle du coffre et terminal qui l'ouvre en haut
 * à droite du hall, sous l'œil d'une caméra fixe (son angle mort : juste sous elle).
 */
PRESET_SPECS.tuto_hacker = {
  name: 'Entraînement · Hacker',
  rows: [
    '############################',
    '#..........................#',
    '#...........VV.............#',
    '#...........VV.............#',
    '#..........................#',
    '######################X#####',
    '#......#................T..C',
    '#......#...................#',
    '#..S...D...................#',
    '#......#...................#',
    '#.e....#...................#',
    '########...................#',
    '#..........................#',
    '#.p......................p.#',
    '#..........................#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 26, 4, 1],
    [1, 6, 6, 10, 4],
    [8, 6, 26, 14, 3],
    [1, 12, 7, 14, 3],
  ],
  // Une seule caméra, fixe, sur la grille et le terminal : trop loin de la console pour qu'une coupure suffise.
  cameras: [{ dir: 4, sweep: 0, speed: 0 }],
  channel: { X: [0], T: [0] },
};

/** Technicien : un laser qui barre le hall, une grille sans levier (elle s'ouvre depuis le van) devant la salle du coffre, un second laser devant le coffre. */
PRESET_SPECS.tuto_technicien = {
  name: 'Entraînement · Technicien',
  rows: [
    '############################',
    '#..........................#',
    '#...........VV.............#',
    '#...........VV.............#',
    '#..........................#',
    '#L.........................#',
    '#..........................#',
    '#######X####################',
    '#..........................#',
    '#.p......................p.#',
    '#..........................#',
    '#L.........................#',
    '#..........................#',
    '#..........................#',
    '#..........................#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 26, 6, 1],
    [1, 8, 26, 14, 3],
  ],
  lasers: [{ mode: 0 }, { mode: 0 }],
  channel: { X: [0] },
};

/**
 * Casse d'initiation : un grand tuto à quatre (Coureur, Guetteur, Hacker, Technicien), hors campagne.
 * Toutes les mécaniques y sont, peu gardées : porte de service, local technique, badge, terminal, plaque,
 * grille, levier, deux lasers, deux caméras lentes, trois gardes lents (deux de dos, dont le porteur de la clé
 * du coffre, dans la réserve), coffre à cadran.
 * Chaque poste a sa consigne, selon où se trouve le Coureur (ou soi-même, une fois entré).
 */
PRESET_SPECS.initiation = {
  name: 'Casse d’initiation',
  rows: [
    '############################',
    '#1.....e#p......p#....VV...#',
    '#.......#...G....#....VV...#',
    '#..e....#........#.........K',
    '#.......#..b..k..#.......2.#',
    '#.......#........#.........#',
    '####R#######D########X###X##',
    '#..........T........P......#',
    '#........L........L.....c..#',
    '#........................G.#',
    '#############D##############',
    '#.S....#............#......#',
    '#......D............D..G...C',
    '#......#..u......u..#.3....#',
    '#....e.#p..........p#v....v#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 7, 5, 2],
    [9, 1, 16, 5, 0],
    [18, 1, 26, 5, 1],
    [1, 7, 26, 9, 3],
    [8, 11, 19, 14, 1],
    [1, 11, 6, 14, 4],
    [21, 11, 26, 14, 4],
  ],
  guards: [
    // Le garde du bureau tourne le dos à la porte : on l'approche sans risque.
    { dir: 6, route: [] },
    { dir: 4, route: [[14, 9]], loop: true, speed: 0, wait: 2 },
    // Le porteur de la clé du coffre, dans la réserve, dos à la porte.
    { dir: 0, route: [], key: true },
  ],
  cameras: [
    { dir: 4, sweep: 2, speed: 0 },
    { dir: 4, sweep: 1, speed: 0 },
  ],
  lasers: [
    { vertical: true, mode: 1, phase: 0, channel: 2 },
    { vertical: true, mode: 1, phase: 2 },
  ],
  channel: { X: [0, 1], P: [0], K: [1], T: [2] },
  keyColor: [0],
  hints: [
    // Dehors, devant le van
    [0, 16, 27, 17, '🏃 Porte verrouillée : le Technicien la crochète à l’aveugle. Vous voyez les goupilles : criez « Maintenant ! » dans la zone verte, « Stop ! » si une ronde arrive. Ensuite, ni caméras ni lasers pour vous : écoutez l’équipe.', 'runner'],
    [0, 16, 27, 17, '👁 Au van, le scanner capte les gardes au passage du faisceau. Celui de la réserve (à droite du hall) a la clé 🔑 : sortez du van déguisé et baratinez-le (E) jusqu’au bout pour la lui prendre… ou restez guider le Coureur.', 'guard'],
    [0, 16, 27, 17, '📡 Dès que la porte s’ouvre, entrez : le local technique est à gauche du hall. Les caméras ne se coupent que depuis sa console.', 'hacker'],
    [0, 16, 27, 17, '🔧 Tout commence par vous : cliquez « Sortir du van », puis maintenez E devant la porte. Vous ne sentez rien : relâchez au « Maintenant ! » de l’équipe, et lâchez tout à leur « Stop ! ».', 'tech'],
    // Hall d'entrée
    [8, 11, 19, 15, '🏃 Le garde de la réserve (à droite) a la clé du coffre 🔑. Le couloir est au nord : le badge rouge est dans le bureau (au milieu), le coffre au nord-est derrière une grille.', 'runner'],
    [8, 11, 19, 15, '👁 Au van, clic sur l’écho d’un garde : il se retourne 3 s. Si un garde repère quelqu’un, c’est l’arrestation : guidez bien le Coureur.', 'guard'],
    [8, 11, 19, 15, '📡 Local technique à gauche : branchez-vous à la console (E), coupez l’alarme du coffre, puis copiez les fichiers (votre contrat).', 'hacker'],
    [8, 11, 19, 15, '🔧 Deux lasers barrent le couloir : coupez-en un à la pince (E, une seule fois par casse : votre contrat) ; l’autre, depuis le van. Puis revenez au van : le capteur du cadran ne se lit que là-bas.', 'tech'],
    // Local technique
    [1, 11, 7, 14, '🏃 Rien à voler ici : c’est le poste du Hacker.', 'runner'],
    [1, 11, 7, 14, '📡 Branché : coupez l’alarme, copiez les fichiers. Touche 1 puis clic sur une caméra : coupée. Touche 2 : détruite pour de bon (une seule fois). Pendant la fuite, « Brouiller » retarde la police de 10 s.', 'hacker'],
    // Réserve
    [20, 11, 26, 14, '🏃 Ce garde a la clé du coffre 🔑. Le Guetteur déguisé la lui subtilise… ou l’assomme par derrière : la clé tombe, et c’est à vous de la ramasser. Une caméra veille : attendez que le Hacker la coupe.', 'runner'],
    [20, 11, 26, 14, '👁 Voici le porteur de la clé 🔑 : baratinez-le (E) jusqu’au bout, ou assommez-le par derrière (E dans son dos) : la clé tombe, le Coureur la ramasse. Assommé, il se relève 20 s plus tard.', 'guard'],
    [20, 11, 26, 14, '📡 Réserve : coupez sa caméra depuis la console (clic), le temps de s’occuper du garde à la clé.', 'hacker'],
    // Bureau
    [9, 1, 16, 6, '🏃 Le garde vous tourne le dos : ramassez le badge en silence. Si le Guetteur le neutralise, cachez le corps (E pour le porter, G pour le lâcher) : un garde qui le voit fait tout rater.', 'runner'],
    [9, 1, 16, 6, '👁 Garde du bureau : baratinez-le jusqu’au bout pour lui faire les poches, ou assommez-le (vous seul le pouvez) : il se relève 20 s plus tard.', 'guard'],
    // Archives
    [1, 1, 7, 6, '🏃 Les archives : un objet de valeur (bonus). Portez-le jusqu’au van, puis revenez chercher le diamant.', 'runner'],
    // Couloir ouest : terminal et premier laser
    [1, 7, 12, 9, '🏃 Terminal : le Hacker le pirate, le laser de gauche s’éteint 12 s. La porte rouge des archives s’ouvre avec le badge.', 'runner'],
    [1, 7, 12, 9, '📡 Terminal : vous seul pouvez le pirater (maintenez E) ; le laser de gauche s’éteint 12 s, le temps que le Coureur passe.', 'hacker'],
    [1, 7, 12, 9, '🔧 Clic sur un laser : coupé 5 s. Dites au Coureur quand passer ; sur le terrain, la pince le coupe pour de bon.', 'tech'],
    // Couloir est : ronde, caméra, plaque et grille du coffre
    [13, 7, 26, 10, '🏃 Un garde fait sa ronde et une caméra veille. La grille du coffre s’ouvre tant que quelqu’un se tient sur la plaque… ou quand le Technicien la déclenche.', 'runner'],
    [13, 7, 26, 10, '👁 Le garde du couloir fait des allers-retours : prévenez le Coureur, et clic sur son écho pour le retourner au bon moment.', 'guard'],
    [13, 7, 26, 10, '📡 La caméra du couloir couvre la grille du coffre : coupez-la depuis la console, ou détruisez-la pour de bon.', 'hacker'],
    [13, 7, 26, 10, '🔧 Clic sur la grille du coffre : ouverte 5 s. Ou bien un coéquipier se tient sur la plaque.', 'tech'],
    // Salle du coffre
    [18, 1, 26, 6, `🏃 Une fois l’alarme coupée et la clé trouvée : E au cadran, ← → pour tourner, Espace au bon nombre (le Technicien vous guide). Percez, prenez le diamant : ${ESCAPE_TIME} s avant la police ! Le levier (mur est) ouvre la grille de droite.`, 'runner'],
    [18, 1, 26, 6, '👁 Pendant le cadran, surveillez le garde du couloir : c’est lui qui menace la sortie.', 'guard'],
    [18, 1, 26, 6, '📡 Coffre percé : bouton « Brouiller » à la console pour gagner 10 s. Puis sortez : au départ du van, tout le monde doit être dehors.', 'hacker'],
    [18, 1, 26, 6, '🔧 Au van : lisez le capteur du cadran et guidez le Coureur jusqu’au pic, trois fois. Un mauvais nombre déclenche l’alarme.', 'tech'],
  ],
};

// ── Campagne, premiers bâtiments : un bâtiment, une mécanique ───────────────────────────────────────────
// Chaque bâtiment ajoute une mécanique à celles d'avant et se résout de plusieurs façons : un chemin par poste,
// des rondes qui se croisent (les fenêtres se lisent depuis le van), des recoins où attendre. Les quatre premiers se
// cambriolent en plein jour (on voit tout autour de soi) ; l'Horlogerie est le premier casse de nuit, à la lampe torche. Les rondes sont
// déterministes : les fenêtres indiquées dans les commentaires se vérifient avec les horloges du jeu.
// Chacun a son butin à lui (`loot`, affiché dans le casse à la place de « Tableau, Lingots, Vase Ming ») et un ou deux
// défis (`rules.feats`, shared/rules.ts) qui vont avec sa mécanique : 50 000 € de plus par défi réussi, et 🏅 au salon.

/**
 * 1. Boutique Souvenirs : les bases. Trois pièces au nord (réserve, salle du coffre, bureau), le magasin au sud.
 * Trois entrées dans la salle du coffre, une par poste : la porte de la réserve derrière un laser (Technicien),
 * la porte du magasin sous une caméra (Hacker, depuis la console du local), la porte du bureau derrière le garde
 * qui a la clé (Guetteur). Un vigile fait le tour des rayonnages du magasin : on se cache derrière, on passe de
 * l'autre côté quand il arrive.
 */
PRESET_SPECS.boutique = {
  name: 'Boutique Souvenirs',
  weather: 'day',
  intro: 'Les bases : un garde en ronde, une caméra, un laser, trois chemins vers le coffre',
  loot: ['Affiche « Visitez la côte »', 'Tour Eiffel en or massif', 'Boule à neige géante'],
  // Défis : rafler les trois souvenirs (le Coureur apprend à voler en passant), sans mettre personne à terre.
  rules: { feats: ['sweep', 'pacifist'] },
  rows: [
    '                            ',
    '                            ',
    '    ####################    ',
    '    #e....#.VV...#b..2.#    ',
    '    #....L#.VV...#.....#    ',
    '    #..1..D......D..G..#    ',
    '    #.....#......#.....#    ',
    '    #e...e#......#e...e#    ',
    '    ###D####D#######D###    ',
    '    #..................#    ',
    '    #.v.###......###.v.#    ',
    '    #...###.c....###...#    ',
    '    #G.............#####    ',
    '    #.v...3........#eS.#    ',
    '    #p.............D...#    ',
    '    #########E##########    ',
  ],
  paint: [
    [5, 3, 9, 7, 4],
    [11, 3, 16, 7, 1],
    [18, 3, 22, 7, 2],
    [5, 9, 18, 14, 0],
    [20, 13, 22, 14, 4],
  ],
  guards: [
    // Le bureau : le gérant de nuit a la clé du coffre, face à la porte du magasin (on l'aborde de face… ou par la salle du coffre).
    { dir: 2, route: [], key: true },
    // Le vigile du magasin : le tour des rayonnages, lentement.
    { route: [[5, 9], [18, 9], [18, 12]], loop: true, speed: 0, wait: 1 },
  ],
  // Caméra au plafond de l'allée centrale : elle regarde la porte de la salle du coffre.
  cameras: [{ dir: 6, sweep: 1, speed: 0 }],
  // Laser clignotant devant la porte de la réserve.
  lasers: [{ vertical: true, mode: 1, phase: 0 }],
  hints: [
    [0, 16, 27, 17, '🏃 Trois portes mènent à la salle du coffre : par la réserve (un laser), par le magasin (une caméra), par le bureau (un garde). Choisissez avec l’équipe. Le vigile fait le tour des rayonnages : passez de l’autre côté.', 'runner'],
    [0, 16, 27, 17, '👁 Le gérant du bureau (en haut à droite) a la clé du coffre 🔑. Déguisé, baratinez-le de face depuis le magasin, ou passez par la salle du coffre pour l’assommer dans le dos.', 'guard'],
    [0, 16, 27, 17, '📡 La console est dans le local du magasin, en bas à droite : branchez-vous pour couper l’alarme du coffre et la caméra de l’allée centrale.', 'hacker'],
    [0, 16, 27, 17, '🔧 Après la porte : le laser de la réserve (à gauche) se coupe 5 s depuis le van, ou pour de bon à la pince. Puis revenez au van pour lire le cadran.', 'tech'],
    [5, 9, 18, 14, '🏃 Les rayonnages cachent : quand le vigile est d’un côté, passez de l’autre. La porte du milieu est sous la caméra : attendez le signal du Hacker.', 'runner'],
    [5, 3, 9, 7, '🏃 Le laser barre la porte de la salle du coffre : le Technicien le coupe quand vous êtes prêt. Le tableau est à vous.', 'runner'],
    [18, 3, 22, 7, '🏃 Le gérant garde la clé 🔑 : seul le Guetteur peut la lui prendre. La porte de gauche donne sur le coffre.', 'runner'],
  ],
};

/**
 * 2. Pharmacie du Port : vitres et croisement. Le laboratoire a une vitrine sur le couloir : on voit le garde de dos
 * à travers, lui ne voit pas ce qui se passe derrière lui. Deux rondes se croisent dans le couloir : la vigile
 * va et vient d'un bout à l'autre, le préparateur monte de l'officine à la réserve et redescend ; leurs fenêtres se
 * lisent sur le scanner. Le coffre s'atteint par la réserve (laser) ou par le couloir (caméra au bout).
 */
PRESET_SPECS.pharmacie = {
  name: 'Pharmacie du Port',
  weather: 'day',
  intro: 'Nouveau : les vitres, et deux rondes qui se croisent dans le couloir',
  loot: ['Diplôme d’Hippocrate', 'Balance en laiton', 'Sirop de 1912'],
  // Défis : dans une pharmacie, on ne fait de mal à personne (le pharmacien a la clé : le baratin jusqu'au bout), et
  // les croisements du couloir se lisent assez vite pour l'Éclair.
  rules: { feats: ['pacifist', 'fast'] },
  rows: [
    '                            ',
    '                            ',
    '  ########################  ',
    '  #eb...1#e......#..VV...#  ',
    '  #.G....#.......#..VV...#  ',
    '  #......#..e.L..D.......#  ',
    '  #......#.......#.......#  ',
    '  #e....e#e.....e#e.....e#  ',
    '  #ggDggg##D########D#####  ',
    '  #......................#  ',
    '  #G.....................C  ',
    '  #########D####C#####D###  ',
    '  #S..#..v.......v..#....#  ',
    '  #...D.............D.2..#  ',
    '  #p..#....G......3.#e..e#  ',
    '  ######E#################  ',
  ],
  paint: [
    [3, 3, 8, 7, 3],
    [10, 3, 16, 7, 4],
    [18, 3, 24, 7, 1],
    [3, 9, 24, 10, 3],
    [3, 12, 5, 14, 4],
    [7, 12, 19, 14, 0],
    [21, 12, 24, 14, 4],
  ],
  guards: [
    // Le pharmacien de garde, à sa paillasse, le dos à la vitrine : il a la clé du coffre.
    { dir: 6, route: [], key: true },
    // La vigile du couloir : d'un bout à l'autre, au pas.
    { route: [[24, 10]], loop: false, speed: 1, wait: 2 },
    // Le préparateur : de l'officine à la réserve et retour, en traversant le couloir.
    { route: [[11, 5]], loop: false, speed: 0, wait: 2 },
  ],
  cameras: [
    // Au bout du couloir, vers la porte sud de la salle du coffre.
    { dir: 4, sweep: 1, speed: 0 },
    // Au-dessus du comptoir de l'officine.
    { dir: 2, sweep: 2, speed: 0 },
  ],
  // Laser clignotant au milieu de la réserve, entre ses deux portes.
  lasers: [{ vertical: true, mode: 1, phase: 0 }],
  hints: [
    [0, 16, 27, 17, '🏃 Le pharmacien a la clé 🔑 : il travaille dos à la vitrine du laboratoire, en haut à gauche. Le coffre est en haut à droite : par la réserve (un laser) ou par le couloir (une caméra au bout).', 'runner'],
    [0, 16, 27, 17, '👁 Deux rondes se croisent dans le couloir : la vigile va d’un bout à l’autre, le préparateur monte et descend par la porte du milieu. Annoncez les croisements : quand ils se tournent le dos, le couloir est libre.', 'guard'],
    [0, 16, 27, 17, '📡 Le local technique est tout à gauche de l’officine. Deux caméras : celle du comptoir et celle du bout du couloir, qui garde la porte sud du coffre.', 'hacker'],
    [0, 16, 27, 17, '🔧 Le laser coupe la réserve en deux, entre sa porte sud et la porte du coffre. Depuis le van, 5 s ; à la pince, pour de bon.', 'tech'],
    [3, 9, 24, 10, '🏃 Le laboratoire est vitré : vous voyez le pharmacien à travers, de dos. Lui ne voit que devant lui. Les vitres arrêtent les pas, pas les regards.', 'runner'],
    [3, 9, 24, 10, '👁 Vitrine du laboratoire : le pharmacien tourne le dos au couloir. Entrez par sa porte et assommez-le, ou baratinez-le de face.', 'guard'],
  ],
};

/**
 * 3. Bureau de Poste : la plaque. En U autour d'un jardin vitré. La salle du coffre est fermée par une grille dont
 * la plaque est au bout de la pièce voisine : le facteur de nuit s'y arrête à chaque tour pour regarder le jardin,
 * la grille s'ouvre dans son dos. Un recoin derrière un pilier, barré d'un laser, permet d'attendre.
 * Autres façons : le Technicien ouvre la grille depuis le van ou la cale, un coéquipier reste sur la plaque.
 */
PRESET_SPECS.poste = {
  name: 'Bureau de Poste',
  weather: 'day',
  intro: 'Nouveau : la plaque et la grille ▲ (les gardes aussi appuient sur les plaques)',
  loot: ['Planche de timbres rares', 'Colis plombé', 'Encrier du guichet'],
  // Défi : le courrier passe sans qu'on le voie (le facteur ouvre la grille lui-même : aucune arrestation).
  rules: { feats: ['ghost'] },
  rows: [
    '                            ',
    '                            ',
    '  ########################  ',
    '  #VV...3#         #e...2#  ',
    '  #VV....#         #.....#  ',
    '  #......#         #..G..#  ',
    '  #X######         #.....#  ',
    '  #.L....g         g.....#  ',
    '  #.#....g         g.....#  ',
    '  #.#..P.g         g.....#  ',
    '  ###D####ggggggggg###D###  ',
    '  #.....G................#  ',
    '  #..b.......1.......b#S.#  ',
    '  #...G...............D..#  ',
    '  #p.........c.......p#.e#  ',
    '  ###########E############  ',
  ],
  paint: [
    [3, 3, 8, 5, 1],
    [3, 7, 8, 9, 2],
    [19, 3, 24, 9, 2],
    [3, 11, 20, 14, 0],
    [22, 12, 24, 14, 4],
  ],
  guards: [
    // Le colis : le réceptionnaire a la clé du coffre, il regarde le jardin.
    { dir: 4, route: [], key: true },
    // Le guichetier : d'un bout à l'autre du hall, le long des vitres du jardin ; il croise le facteur.
    { route: [[19, 11]], loop: false, speed: 1, wait: 1 },
    // Le facteur de nuit : du hall à la pièce voisine du coffre, où il s'arrête sur la plaque, face à la vitre du jardin.
    { route: [[5, 8], [7, 9]], loop: true, speed: 0, wait: 3 },
  ],
  cameras: [
    // Au bout du hall, vers l'entrée : la traverse du hall se fait le long du mur sud.
    { dir: 6, sweep: 2, speed: 0 },
  ],
  // Laser du recoin : il barre l'accès au pilier.
  lasers: [{ vertical: true, mode: 1, phase: 0 }],
  channel: { X: [0], P: [0] },
  hints: [
    [0, 16, 27, 17, '🏃 La salle du coffre (en haut à gauche) est fermée par une grille ▲. Sa plaque est dans la pièce d’à côté : le facteur de nuit s’y arrête à chaque tour, la grille s’ouvre dans son dos. Derrière le pilier, un recoin pour attendre.', 'runner'],
    [0, 16, 27, 17, '👁 Le réceptionnaire du colis (aile droite) a la clé 🔑 : il regarde le jardin, dos à la porte. Le guichetier longe les vitres du hall ; le facteur de nuit fait le tour par l’aile gauche : annoncez ses arrêts sur la plaque.', 'guard'],
    [0, 16, 27, 17, '📡 Local technique au bout du hall, à droite. La caméra du hall regarde vers le nord depuis l’entrée : longez le mur sud.', 'hacker'],
    [0, 16, 27, 17, '🔧 Vous aussi pouvez ouvrir la grille ▲ : 5 s depuis le van, ou calez-la (E) pendant qu’elle est ouverte. Le laser du recoin se coupe depuis le van.', 'tech'],
    [3, 7, 8, 9, '🏃 La plaque ▲ est au bout, devant la vitre : quand le facteur s’y arrête, la grille s’ouvre 3 s. Attendez dans le recoin, derrière le pilier, hors de son regard.', 'runner'],
    [3, 3, 8, 5, '🏃 Pour ressortir, il faut rouvrir la grille : le prochain tour du facteur, un coéquipier sur la plaque ou le Technicien depuis le van.', 'runner'],
  ],
};

/**
 * 4. Bijouterie Lumière : levier et terminal. L'atelier de l'étage (au nord) abrite le coffre, qu'on atteint par la
 * grille du magasin (terminal ▲ du bureau : le Hacker la pirate 12 s) ou par l'atelier et sa porte barrée d'un
 * laser fixe (levier ● du couloir : il coupe le laser, mais allume la caméra de l'atelier). Le bijoutier fait le
 * tour du comptoir avec la clé ; un vigile va et vient dans le couloir de service, étroit.
 */
PRESET_SPECS.bijouterie = {
  name: 'Bijouterie Lumière',
  weather: 'day',
  intro: 'Nouveau : le terminal ▲ et le levier ●, qui coupe un laser… et allume une caméra',
  loot: ['Croquis de la parure royale', 'Montre en or', 'Coupe aux perles'],
  // Défis : vider les vitrines (les bijoux sont dans le champ du comptable), et sans arrestation.
  rules: { feats: ['sweep', 'ghost'] },
  rows: [
    '                            ',
    '                            ',
    '  ##################        ',
    '  #VV...#.e..b..e#.#        ',
    '  #VV..LD........D.#        ',
    '  #..1..#..b..b..C.#        ',
    '  ###X######D#####.#######  ',
    '  #..........v..3#G#..T.2#  ',
    '  #..............D.D.....#  ',
    '  #.......####..v#.#..G..#  ',
    '  #...G...####...#.#.....#  ',
    '  #.......####...#.K######  ',
    '  #.......####...C.#.....#  ',
    '  #v......v......D.D..S..#  ',
    '  #p............p#.#p...e#  ',
    '  #########E##############  ',
  ],
  paint: [
    [3, 3, 7, 5, 1],
    [9, 3, 16, 5, 4],
    [3, 7, 16, 14, 0],
    [18, 3, 18, 14, 3],
    [20, 7, 24, 10, 2],
    [20, 12, 24, 14, 4],
  ],
  guards: [
    // Le vigile du couloir de service : il va et vient dans le couloir étroit.
    { route: [[18, 14]], loop: false, speed: 0, wait: 2 },
    // Le comptable, à son bureau, dos à la porte.
    { dir: 0, route: [] },
    // Le bijoutier : le tour du comptoir, avec la clé du coffre.
    { route: [[6, 8], [15, 8], [15, 13], [6, 13]], loop: true, speed: 0, wait: 1, key: true },
  ],
  cameras: [
    // Atelier : éteinte… tant que le levier ● n'est pas tiré.
    { dir: 4, sweep: 1, speed: 0, channel: 1, invert: true },
    // Magasin : le côté est, où donnent les portes du couloir.
    { dir: 4, sweep: 2, speed: 1 },
  ],
  // Laser fixe de la porte de l'atelier vers le coffre : le levier ● le coupe.
  lasers: [{ vertical: true, mode: 0, phase: 0, channel: 1 }],
  channel: { X: [0], T: [0], K: [1] },
  hints: [
    [0, 16, 27, 17, '🏃 Le coffre est à l’étage, en haut à gauche : par la grille du magasin ▲ (le Hacker pirate le terminal du bureau : 12 s), ou par l’atelier et sa porte barrée d’un laser fixe. Le bijoutier tourne autour du comptoir avec la clé 🔑.', 'runner'],
    [0, 16, 27, 17, '👁 Le bijoutier fait le tour du comptoir avec la clé 🔑 : baratinez-le dans le magasin, ou assommez-le quand il vous tourne le dos. Le comptable (bureau de droite) ne quitte pas sa chaise ; le vigile du couloir va et vient.', 'guard'],
    [0, 16, 27, 17, '📡 Le terminal ▲ est dans le bureau, derrière le comptable (E maintenu 2,5 s) : la grille du coffre s’ouvre 12 s. Lancez le compte à rebours (T) pour que le Coureur soit prêt. La console est dans la pièce du bas du couloir.', 'hacker'],
    [0, 16, 27, 17, '🔧 Le levier ● du couloir de service coupe le laser fixe de l’atelier… et allume la caméra de l’atelier. Un coup pour passer, un coup pour éteindre. Ou la pince, directement sur le laser.', 'tech'],
    [9, 3, 16, 5, '🏃 L’atelier : la porte du coffre, à gauche, est barrée d’un laser fixe. Tant que le levier ● est tiré, la caméra du mur de droite est allumée : restez hors de son champ, ou faites vite.', 'runner'],
    [18, 3, 18, 14, '🏃 Couloir de service : un vigile va et vient, et on ne peut pas s’y croiser. Entrez derrière lui, sortez par une porte avant qu’il revienne.', 'runner'],
    [20, 7, 24, 10, '📡 Le comptable regarde vers la droite : passez derrière lui par la gauche. Le terminal ▲ est dans l’angle en haut : E maintenu depuis la case à sa gauche.', 'hacker'],
    [20, 7, 24, 10, '🏃 Le comptable regarde vers la droite : tout ce qui est devant lui est vu. Les bijoux du fond sont dans son champ : attendez que le Guetteur s’en occupe.', 'runner'],
  ],
};

/**
 * 5. Horlogerie Kessler : les badges. En U autour d'une cour vitrée. La salle du coffre a deux portes à badge : la
 * rouge côté bureau du directeur (le badge rouge est sur son bureau, sous une caméra), la verte côté atelier (le
 * badge vert est dans la poche du chef d'atelier, qui fait sa ronde). Quatre gardes dont trois en ronde, qui se
 * croisent dans le couloir ; les vitres de la cour laissent voir d'une aile à l'autre.
 */
PRESET_SPECS.horlogerie = {
  name: 'Horlogerie Kessler',
  intro: 'Nouveau : les badges et les portes à badge (sur un bureau, ou dans une poche), et le premier casse de nuit',
  // Chez un horloger, la relève arrive à l'heure pile : une fois par casse, à un moment imprévu, les rondes accélèrent.
  evening: 'shift',
  loot: ['Cadran d’astronome', 'Montre à gousset en or', 'Pendule Empire'],
  // Défis : montre en main (l'Éclair), et sans mettre personne à terre (deux badges à prendre par le baratin ou la ruse).
  rules: { feats: ['fast', 'pacifist'] },
  rows: [
    '                            ',
    '                            ',
    '  ######################C#  ',
    '  #.b...#..VV...#.b.....k#  ',
    '  #G....R..VV...R..G.....#  ',
    '  #....1#.......#........#  ',
    '  ###D##############D#####  ',
    '  #..........3...........#  ',
    '  #G.....................#  ',
    '  ###D###gggggggggg###D###  ',
    '  #.....g          g...2.#  ',
    '  #..L..g          g.....#  ',
    '  #.....g          g..G..#  ',
    '  #S.#..g          g.....C  ',
    '  #..#..g          g...p.#  ',
    '  ####E##          #######  ',
  ],
  paint: [
    [3, 3, 7, 5, 2],
    [9, 3, 15, 5, 1],
    [17, 3, 24, 5, 2],
    [3, 7, 24, 8, 3],
    [3, 10, 7, 14, 3],
    [20, 10, 24, 14, 0],
  ],
  guards: [
    // Le comptable : de son bureau (aile gauche) au couloir et retour ; il croise la ronde du couloir.
    { route: [[5, 7]], loop: false, speed: 0, wait: 2 },
    // Le gardien du bureau du directeur : il a la clé du coffre et regarde la pendule du mur nord.
    { dir: 6, route: [], key: true },
    // La ronde du couloir : d'un bout à l'autre.
    { route: [[24, 8]], loop: false, speed: 1, wait: 1 },
    // Le chef d'atelier (aile droite) : il a le badge vert sur lui ; il monte au couloir et redescend.
    { route: [[22, 10], [22, 8], [17, 8]], loop: true, speed: 0, wait: 2, card: 1 },
  ],
  cameras: [
    // Bureau du directeur : au-dessus du badge rouge, en large.
    { dir: 2, sweep: 2, speed: 0 },
    // Atelier : vers le mur ouest.
    { dir: 4, sweep: 2, speed: 0 },
  ],
  // Laser de l'aile gauche, en travers du passage vers le couloir.
  lasers: [{ mode: 2, phase: 0 }],
  keyColor: [0, 1, 0],
  hints: [
    [0, 16, 27, 17, '🏃 Deux portes à badge ferment le coffre : la rouge à gauche (badge sur le bureau du directeur, en haut à droite, sous une caméra), la verte à droite (badge dans la poche du chef d’atelier). Un badge ramassé sert à toute l’équipe.', 'runner'],
    [0, 16, 27, 17, '👁 Le chef d’atelier (aile droite) a le badge vert 🪪 sur lui : baratin complet ou assommé, il tombe. Le gardien du bureau du directeur a la clé 🔑, dos à la porte. Le comptable (aile gauche) descend au couloir et remonte.', 'guard'],
    [0, 16, 27, 17, '📡 La console est dans l’aile gauche, près de l’entrée. Deux caméras : le coin du badge rouge dans le bureau du directeur, et l’atelier.', 'hacker'],
    [0, 16, 27, 17, '🔧 Un laser rapide barre l’aile gauche vers le couloir. Avec le Crochetage (talent), une porte à badge s’ouvre sans badge en 6 s.', 'tech'],
    [3, 7, 24, 8, '🏃 Le couloir : une ronde d’un bout à l’autre, et le chef d’atelier qui y monte. Les portes du coffre sont au milieu : rouge à gauche, verte à droite. Les vitres de la cour laissent voir d’une aile à l’autre.', 'runner'],
    [17, 3, 24, 5, '🏃 Le badge rouge est sur le bureau, dans l’angle de la caméra : attendez que le Hacker la coupe, ou qu’elle regarde ailleurs. Le gardien a la clé 🔑 : lui, c’est l’affaire du Guetteur.', 'runner'],
    [3, 3, 7, 5, '🏃 Le comptable va et vient entre son bureau et le couloir : entrez quand il est assis, passez dans son dos jusqu’à la porte rouge.', 'runner'],
  ],
};

PRESET_SPECS.galerie = {
  name: 'Galerie Vermeer',
  // Galeries en anneau autour d'un patio : le coffre ne s'atteint que par les salles d'angle.
  rows: [
    '##########C#################',
    '#....G.#............#......#',
    '#.1....#.....VV.....#...2..#',
    'C......D.....VV.....D......#',
    '#u....u#.L........L.#u....u#',
    '####D###..u......u..####D###',
    '#.......gggggggggggg.......#',
    '#.G.....g          g.......#',
    '#.......g          g..G....#',
    '#.......g          g.......#',
    '#.......gggggggggggg.......#',
    '#####D###..........###D#####',
    '#..v...c#.L........#.....Se#',
    '#.3.....D..........D...s...#',
    '#e.....e#..p....p..#eG....e#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 6, 4, 2],
    [8, 1, 19, 5, 1],
    [21, 1, 26, 4, 2],
    [1, 6, 7, 10, 0],
    [20, 6, 26, 10, 0],
    [1, 12, 7, 14, 2],
    [9, 11, 18, 14, 1],
    [20, 12, 26, 14, 2],
  ],
  guards: [
    { route: [[1, 1]], loop: false, speed: 0, wait: 1 },
    {
      route: [
        [6, 7],
        [6, 9],
        [2, 9],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [24, 4],
        [16, 4],
      ],
      loop: false,
      speed: 1,
      wait: 1,
    },
    { route: [[23, 12]], loop: false, speed: 0, wait: 2 },
  ],
  cameras: [
    { dir: 2, sweep: 2, speed: 1 },
    { dir: 0, sweep: 2, speed: 0 },
    { dir: 4, sweep: 2, speed: 0 },
  ],
  lasers: [
    { vertical: true, mode: 1, phase: 0 },
    { vertical: true, mode: 1, phase: 2 },
    { vertical: true, mode: 2, phase: 0 },
  ],
};

PRESET_SPECS.casino = {
  name: 'Casino Royal Azur',
  // En T renversé : la salle de jeux en bas, la tour de comptage et le coffre au-dessus.
  rows: [
    '        ############        ',
    '        #e..g..VV..#        ',
    '        #.1.g..VV..#        ',
    '        #...g......#        ',
    '        #...X..L...#        ',
    '        #..cg......#        ',
    '##########D####C####C#######',
    '#.....#.G....u.......#.....#',
    '#..2..#..b...b...b...#..G..#',
    '#.....D.............LD..3..#',
    '#.T...#L.s...b...s...#.....#',
    '#.....#........G.....#.....#',
    '#..c..#..b...b...b...#.....#',
    '#...G.#.....G........#.....#',
    '#e...e#p....p...p...p#e...S#',
    '#############E##############',
  ],
  paint: [
    [9, 1, 11, 5, 1],
    [13, 1, 18, 5, 4],
    [1, 7, 5, 14, 3],
    [7, 7, 20, 14, 2],
    [22, 7, 26, 14, 0],
  ],
  guards: [
    {
      route: [
        [19, 7],
        [19, 13],
        [8, 13],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    { route: [[24, 13]], loop: false, speed: 1, wait: 1 },
    { route: [[10, 11]], loop: false, speed: 2, wait: 1 },
    { route: [[4, 8]], loop: false, speed: 0, wait: 1 },
    { route: [[12, 9]], loop: false, speed: 1, wait: 1 },
  ],
  cameras: [
    { dir: 6, sweep: 1, speed: 0 },
    { dir: 6, sweep: 2, speed: 1 },
    { dir: 2, sweep: 3, speed: 1 },
    { dir: 6, sweep: 3, speed: 0 },
  ],
  lasers: [
    { mode: 2, phase: 0 },
    { vertical: true, mode: 1, phase: 2 },
    { vertical: true, mode: 1, phase: 0 },
  ],
  channel: { X: [0], T: [0] },
};

PRESET_SPECS.ambassade = {
  name: 'Ambassade de Norvaland',
  // En H : deux ailes reliées par une galerie vitrée entre deux jardins.
  rows: [
    '#########          #########',
    '#e..k..e#          #e.2...e#',
    '#.G.....#          #....VV.C',
    '#..3..s.#          #....VV.#',
    '#.....c.#          #.L.....#',
    '###D#####gggggggggg####R####',
    '#.......#..........D......S#',
    '#.G.....#..u....u.L#.....G.#',
    '#.......D.....c....#....k..#',
    '#.......#.........G#.......#',
    '###D#####gggggggggg####R####',
    '#.......#          #.L.....#',
    '#.......#          #..1....C',
    '#.....c.#          #.....G.#',
    '#e.....e#          #e.....e#',
    '####E####          #########',
  ],
  paint: [
    [1, 1, 7, 4, 2],
    [20, 1, 26, 4, 1],
    [1, 6, 7, 9, 1],
    [9, 6, 18, 9, 1],
    [20, 6, 26, 9, 1],
    [1, 11, 7, 14, 3],
    [20, 11, 26, 14, 0],
  ],
  guards: [
    { route: [[6, 2]], loop: false, speed: 0, wait: 2 },
    {
      route: [
        [6, 6],
        [6, 9],
        [2, 9],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    { route: [[21, 8]], loop: false, speed: 2, wait: 1 },
    {
      route: [
        [10, 9],
        [10, 6],
        [17, 6],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    { route: [[21, 13]], loop: false, speed: 0, wait: 2 },
  ],
  cameras: [
    { dir: 4, sweep: 2, speed: 0 },
    { dir: 5, sweep: 2, speed: 0 },
    { dir: 2, sweep: 3, speed: 1 },
    { dir: 4, sweep: 2, speed: 0 },
    { dir: 5, sweep: 2, speed: 0 },
  ],
  lasers: [
    { mode: 2, phase: 0 },
    { vertical: true, mode: 1, phase: 0 },
    { mode: 1, phase: 1 },
  ],
  keyColor: [0, 1],
};

PRESET_SPECS.reserve = {
  name: 'Réserve Fédérale',
  // Octogone : chambre forte vitrée au centre, cernée par un anneau de ronde.
  rows: [
    '   ##########C###########   ',
    '  ##...#............#...##  ',
    ' ##....#G...........#....## ',
    '##...c.#............#.G...##',
    '#..k...D............D......#',
    '#.G....#..########..#...2..#',
    '#...1..#..g.L....g..#.....e#',
    '#.e...e#..X..VV..g..#e.....#',
    '########L.g..VV..g.L########',
    '#.....S#..g.....cg..#......#',
    '#.T....#..########..#.G....C',
    '#......D............R...3..#',
    '##b..G.#...L........#.u...##',
    ' ##....#....p..p...G#....e# ',
    '  ##...#............#...##  ',
    '   ##########E###########   ',
  ],
  paint: [
    [1, 1, 6, 7, 4],
    [8, 1, 19, 14, 1],
    [11, 6, 16, 9, 4],
    [21, 1, 26, 7, 4],
    [1, 9, 6, 14, 3],
    [21, 9, 26, 14, 3],
  ],
  guards: [
    {
      route: [
        [19, 2],
        [19, 13],
        [8, 13],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [25, 3],
        [25, 6],
        [22, 6],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    { route: [[5, 5], [5, 2]], loop: true, speed: 0, wait: 1 },
    { route: [[25, 10], [25, 12]], loop: true, speed: 0, wait: 1 },
    {
      route: [
        [5, 9],
        [2, 9],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    { route: [[19, 4]], loop: false, speed: 2, wait: 2 },
  ],
  cameras: [
    { dir: 2, sweep: 3, speed: 1 },
    { dir: 3, sweep: 2, speed: 0 },
    { dir: 5, sweep: 1, speed: 0 },
    { dir: 4, sweep: 2, speed: 0 },
  ],
  lasers: [
    { vertical: true, mode: 2, phase: 0 },
    { mode: 1, phase: 0 },
    { mode: 1, phase: 2 },
    { mode: 2, phase: 1 },
  ],
  channel: { X: [0], T: [0] },
  keyColor: [0],
};

PRESET_SPECS.forteresse = {
  name: 'Forteresse Helvétique',
  // Fort à quatre bastions : le sanctuaire au cœur du donjon, la poterne au sud.
  rows: [
    '#######              #######',
    '#..G..#              #...G.#',
    '#.k...#              #..2..#',
    '#.....################.....K',
    '#...e.D..#...VV..c#..R.....#',
    '#e....#..#...VV...#..#.c...#',
    '#######.L#.L......#L.#######',
    '   C.....####X#####.....C   ',
    '   #.1.G................#   ',
    '#######....g..G.g..u.#######',
    '#....S#.u..g....g...G#.....#',
    '#...G.D...###D####...D.....#',
    'C.....#####.....c#####.G...#',
    '#.T...#   #......#   #...3.#',
    '#.....#   #p....p#   #.....#',
    '#######   ###E####   #######',
  ],
  paint: [
    [1, 1, 5, 5, 4],
    [22, 1, 26, 5, 4],
    [10, 4, 17, 6, 1],
    [4, 4, 23, 11, 4],
    [1, 10, 5, 14, 3],
    [22, 10, 26, 14, 3],
    [11, 12, 16, 14, 1],
  ],
  guards: [
    { route: [[3, 3]], loop: false, speed: 0, wait: 2 },
    { route: [[25, 4], [22, 4]], loop: true, speed: 0, wait: 1 },
    { route: [[23, 8]], loop: false, speed: 2, wait: 1 },
    { route: [[14, 10]], loop: false, speed: 0, wait: 3 },
    { route: [[20, 4]], loop: false, speed: 1, wait: 1 },
    {
      route: [
        [5, 13],
        [1, 10],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [26, 10],
        [26, 14],
        [22, 14],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
  ],
  cameras: [
    { dir: 4, sweep: 2, speed: 0, channel: 1 },
    { dir: 7, sweep: 2, speed: 0 },
    { dir: 0, sweep: 2, speed: 1 },
    { dir: 4, sweep: 2, speed: 1 },
    { dir: 0, sweep: 2, speed: 0 },
    { dir: 3, sweep: 2, speed: 0 },
  ],
  lasers: [
    { mode: 1, phase: 0 },
    { mode: 2, phase: 0 },
    { mode: 1, phase: 2 },
  ],
  channel: { X: [0], K: [0], T: [1] },
  keyColor: [0],
};

// Banc d'essai, hors campagne : toutes les mécaniques avancées (shared/rules.ts) dans un seul bâtiment, pour les
// essayer d'un coup. Trois entrées (porte de service, entrée du personnel, verrière), quatre façons d'ouvrir le coffre,
// un binôme, un chef, un chien, un employé de nuit, un opérateur vidéo et un renfort qui dort.
PRESET_SPECS.valmont = {
  name: 'Hôtel des ventes Valmont',
  season: 'autumn',
  rows: [
    '   #############K###########',
    '   #e...3.#..VV..c#.b.S#.s.#',
    '  H#..O...#..VV...#.G..#.G.#',
    '   #.G...e#.......#....#...#',
    '   #e.....#L......#e...#..p#',
    '#######R######X######D###D##',
    '#.........T................#',
    '#.G.....L....P.............#',
    '#..........................#',
    '####D#####D#C####D#####D####',
    '#......e#1.........#......k#',
    '#.B.....#....G.....#..G.b..#',
    '#....b..#.G........C.......R',
    '#.F.....#...v..v...#.b.....#',
    '#e......#p........p#2.....c#',
    '#############E##############',
  ],
  paint: [
    [4, 1, 9, 4, 4],
    [11, 1, 17, 4, 1],
    [19, 1, 22, 4, 3],
    [24, 1, 26, 4, 2],
    [1, 6, 26, 8, 3],
    [1, 10, 7, 14, 4],
    [9, 10, 18, 14, 0],
    [20, 10, 26, 14, 2],
  ],
  guards: [
    // L'opérateur vidéo, à son bureau, le dos à la porte du poste de sécurité.
    { role: 'monitor', dir: 6, route: [] },
    // Le renfort dort dans la salle de pause : à l'alerte, il file vers le coffre.
    { reserve: true, dir: 2, route: [[25, 4], [25, 7], [15, 7], [15, 6]], loop: false, speed: 1, wait: 1 },
    // Le chien fait la navette entre la réserve (sous la verrière) et le bout ouest du couloir.
    { role: 'dog', speed: 2, wait: 1, route: [[8, 3], [8, 4], [7, 4], [7, 7], [3, 7]], loop: false },
    // Le chef fait les cent pas dans le couloir (il passe sur la plaque de la grille du coffre).
    { role: 'chief', speed: 0, wait: 2, route: [[25, 7]], loop: false },
    // Binôme de la salle des ventes : l'un face à l'entrée, l'autre qui fait le tour.
    { pair: 1, dir: 2, route: [] },
    // L'employé de nuit, entre les bureaux et le couloir : il a le badge vert de l'entrée du personnel.
    { role: 'staff', card: 1, speed: 0, wait: 2, route: [[25, 13], [23, 10], [23, 7], [19, 7]], loop: true },
    { pair: 1, speed: 1, wait: 1, route: [[17, 12], [17, 14], [10, 14]], loop: true },
  ],
  cameras: [
    { dir: 3, sweep: 2, speed: 0 },
    { dir: 6, sweep: 2, speed: 0 },
    { dir: 4, sweep: 2, speed: 1 },
    { dir: 5, sweep: 2, speed: 0 },
  ],
  lasers: [
    { mode: 1, phase: 0, channel: 2 },
    { vertical: true, mode: 2, phase: 1 },
  ],
  channel: { X: [0], P: [0], K: [0], T: [2] },
  keyColor: [0, 1],
  rules: { tiers: true, stages: ['service'], vaultWays: true, feats: ['ghost', 'pacifist', 'roof', 'key', 'boom', 'fast', 'sweep'] },
  hints: [
    // Dehors
    [0, 16, 27, 17, '👁 Salle des ventes : deux gardes en binôme s’appellent à la radio toutes les 15 s (📻). Si l’un ne répond plus, l’autre donne l’alerte : prenez-les entre deux appels. Le chef ⭐ du couloir voit à travers votre déguisement.', 'guard'],
    [0, 16, 27, 17, '📡 L’opérateur vidéo 📺 regarde les caméras depuis le poste de sécurité (en haut à droite). Tant qu’il est à son bureau, une caméra qui vous filme donne l’alerte ; assommé, endormi ou attiré ailleurs, les caméras ne servent plus à rien.', 'hacker'],
    [0, 16, 27, 17, '🔧 Au coffre, quatre façons : le cadran ou la clé du chef (sans bruit), la perceuse ou la charge explosive de l’atelier (bruyantes). Le laser du couloir garde l’atelier et la réserve.', 'tech'],
    // Réserve
    [4, 1, 9, 4, '🐕 Le chien vous sent tout autour de lui, même déguisé ou dans la fumée, et il remonte votre piste. On ne l’assomme pas : sifflez pour l’attirer ailleurs, ou endormez-le. Pour remonter sur le toit : E sous la verrière, les mains vides.'],
    // Poste de sécurité
    [19, 1, 22, 4, '📺 L’opérateur vidéo vous tourne le dos. Assommé, il ne regarde plus les écrans : les caméras ne servent plus à rien… jusqu’à son réveil.'],
    // Salle de pause
    [24, 1, 26, 4, '💤 Un renfort dort ici : il se lève à l’alerte. Assommé dans son sommeil, il ne viendra pas.'],
    // Coffre
    [11, 1, 17, 4, '🔐 Le levier du mur nord garde la grille ouverte pour ressortir. Le laser s’éteint quand le Hacker pirate le terminal du couloir.'],
    // Atelier
    [1, 10, 7, 14, '🧨 La perceuse et la charge explosive se portent jusqu’au coffre (E). La perceuse attire les gardes à chaque bruit ; la charge saute 5 s après : éloignez-vous !'],
    // Bureaux
    [20, 10, 26, 14, '🧹 L’employé de nuit n’arrête personne, mais s’il vous voit, c’est l’alerte. Le badge rouge de la réserve est sur le bureau du fond.'],
    // Salle des ventes
    [9, 10, 18, 14, '📻 Binôme : prenez les deux gardes entre deux appels radio, ou passez sans les toucher. Le garde de face surveille l’entrée.'],
    // Couloir
    [1, 6, 26, 8, '⭐ Le chef de la sécurité a la clé du coffre. Pour le maîtriser, il faut être deux dans son dos : le Guetteur, et un coéquipier tout près.'],
  ],
};

/** Plan d'entraînement du Coureur : dernier rôle de l'entraînement (lancé depuis l'accueil, joué seul, hors campagne). */
export const TUTORIAL = 'entrainement';
/** Dernier rôle de l'entraînement : seul au van, on change de poste (voir server/scene.ts). */
export const DUO = 'tuto_duo';

/** Plans de l'entraînement (un par rôle, voir TUTO_STAGES dans shared/tutorial.ts). */
export const TUTO_LEVELS = ['tuto_technicien', 'tuto_guetteur', 'tuto_hacker', TUTORIAL, DUO];

/** Grand tuto à quatre : proposé en fin de liste, hors campagne. */
export const INITIATION = 'initiation';
/** Banc d'essai des mécaniques avancées : proposé en fin de liste, hors campagne, sans exigence. */
export const TESTBED = 'valmont';

/**
 * La campagne traverse l'année : cinq bâtiments par saison, du printemps à l'hiver (les derniers casses se font sous la
 * neige). Un bâtiment de la campagne prend la saison de son rang, sauf s'il en fixe une lui-même.
 */
export const CAMPAIGN_SEASONS: SeasonId[] = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_SPAN = 5;

/** Saison d'un bâtiment de la campagne d'après son rang (0 = premier). */
export function campaignSeason(rank: number): SeasonId {
  return CAMPAIGN_SEASONS[Math.min(CAMPAIGN_SEASONS.length - 1, Math.floor(rank / SEASON_SPAN))];
}

/** Ordre de la campagne : difficulté croissante (voir REQUIREMENTS pour les spécialistes exigés). */
export const CAMPAIGN = ['boutique', 'pharmacie', 'poste', 'bijouterie', 'horlogerie', 'galerie', 'musee', 'labo', 'banque', 'casino', 'ambassade', 'reserve', 'forteresse'];

/** Spécialistes exigés dans l'équipe pour chaque bâtiment de la campagne. */
export const REQUIREMENTS: Record<string, Requirement> = {
  galerie: { runner: 1 },
  musee: { hacker: 1 },
  labo: { runner: 2, tech: 1 },
  banque: { guard: 2, hacker: 2 },
  casino: { hacker: 3, guard: 2 },
  ambassade: { runner: 3, hacker: 3 },
  reserve: { tech: 4, guard: 3 },
  forteresse: { hacker: 5, guard: 5 },
};

/**
 * Mécaniques d'équipe d'un niveau (« preset:<clé> » ou « plan:<id> ») : toutes, sur toute la campagne, le casse
 * d'initiation, l'entraînement des opérateurs et dans l'Atelier (casse en chaîne compris) ; le local technique n'existe que si le plan a une
 * console. L'entraînement du Coureur, joué seul, n'a que le coffre à cadran.
 */
export function levelFeatures(key: string, level: Level): Features {
  const console = level.objects.some((o) => o.kind === 'console');
  const k = key.replace(/^preset:/, '');
  if (k === TUTORIAL || k === DUO) return { ...NO_FEATURES, dial: true };
  if (key.startsWith('plan:') || CAMPAIGN.includes(k) || k === INITIATION || k === TESTBED || TUTO_LEVELS.includes(k))
    return { dial: true, field: true, console, chain: true };
  return { ...NO_FEATURES };
}

export const PRESETS: { key: string; name: string }[] = [
  { key: 'vide', name: 'Terrain vierge' },
  ...CAMPAIGN.map((key) => ({ key, name: PRESET_SPECS[key].name })),
];

/** Consignes d'un plan tout prêt, en coordonnées de la grille. */
export function presetHints(key: string): [number, number, number, number, string, Post?][] | undefined {
  return PRESET_SPECS[key]?.hints?.map(([x0, y0, x1, y1, msg, post]) => [BX0 + x0, BY0 + y0, BX0 + x1, BY0 + y1, msg, post]);
}

/** Saison d'un plan tout prêt : celle qu'il fixe, sinon celle de son rang dans la campagne (hors campagne : l'été). */
export function presetSeason(key: string): SeasonId | undefined {
  const spec = PRESET_SPECS[key];
  if (spec?.season) return spec.season;
  const rank = CAMPAIGN.indexOf(key);
  return rank >= 0 ? campaignSeason(rank) : undefined;
}

export function presetLevel(key: string): Level {
  const spec = PRESET_SPECS[key];
  if (!spec) return createBaseLevel();
  const season = presetSeason(key);
  return { ...buildPreset(spec), theme: key, ...(spec.rules ? { rules: spec.rules } : {}), ...(spec.weather ? { weather: spec.weather } : {}), ...(season ? { season } : {}), ...(spec.evening ? { evening: spec.evening } : {}), ...(spec.loot ? { loot: [...spec.loot] } : {}) };
}
