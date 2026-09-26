// Plans prédéfinis (modèles de départ, adversaire en mode solo, décor de l'écran d'accueil).
import { BX0, BY0, ESCAPE_TIME, TILE } from './constants';
import { createBaseLevel, idx, newId } from './level';
import type { Requirement } from './talents';
import type { CameraObj, GuardObj, LaserObj, Level, LObj } from './types';

/*
 Légende :
  #  mur            g  vitre          D  porte          E  entrée (sur l'enceinte)
  V  coffre (2x2)   1 2 3  objets de valeur (tableau, lingots, vase)
  G  garde          C  caméra murale  c  caméra au plafond   L  laser
  X  grille         P  plaque         K  levier (mural)       T  terminal
  R  porte à badge  k  badge
  p plante  b bureau  s canapé  u statue  v vitrine  e étagère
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
  /** consignes affichées quand le Coureur entre dans une zone [x0, y0, x1, y1, texte] (entraînement) */
  hints?: [number, number, number, number, string][];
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
  for (let y = 0; y < spec.rows.length; y++) {
    const row = spec.rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const X = BX0 + x,
        Y = BY0 + y;
      const i = idx(X, Y);
      let tile: number = TILE.FLOOR;
      if (ch === '#' || ch === 'C' || ch === 'K') tile = TILE.WALL;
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
        default:
          if (ch in DECOR) add({ kind: 'decor', x: X, y: Y, type: DECOR[ch], rot: 0 });
      }
    }
  }
  for (const [x0, y0, x1, y1, p] of spec.paint ?? [])
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) level.paint[idx(BX0 + x, BY0 + y)] = p;
  return level;
}

export const PRESET_SPECS: Record<string, PresetSpec> = {
  banque: {
    name: 'Banque Centrale',
    rows: [
      '############################',
      '#1.......#e......e#.......2#',
      '#........#...VV...#........#',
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
      '#..p...#............#...v..#',
      '#......#....p..p....#......#',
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
    ],
    cameras: [
      { dir: 2, sweep: 2, speed: 0 },
      { dir: 2, sweep: 2, speed: 0 },
    ],
    lasers: [
      { mode: 1, phase: 0 },
      { mode: 1, phase: 2 },
    ],
    channel: { X: [0], T: [0] },
    keyColor: [0, 0],
  },
  musee: {
    name: 'Musée des Beaux-Arts',
    rows: [
      '############################',
      '#u...v...u#......#u...v...u#',
      '#.........#..VV..#.........#',
      '#...2.....#..VV..#.....1...#',
      '#.........#......#.........#',
      '#u.......u#..c...#u.......u#',
      '###D#######ggXgg##C#####D###',
      '#..........................#',
      '#.p..........L...........p.#',
      '#.........s......s.........#',
      '#..G.......................#',
      '##D######..........#####D###',
      '#e...3..#....uu....#......e#',
      '#.......#..........#...T...#',
      '#e..v...#..p....p..#......e#',
      '##############E#############',
    ],
    paint: [
      [1, 1, 9, 5, 1],
      [18, 1, 26, 5, 1],
      [11, 1, 16, 5, 3],
      [1, 7, 26, 10, 0],
      [9, 11, 18, 14, 1],
      [1, 12, 7, 14, 2],
      [20, 12, 26, 14, 2],
    ],
    guards: [
      {
        route: [
          [24, 10],
          [24, 7],
          [3, 7],
        ],
        loop: true,
        speed: 1,
        wait: 1,
      },
    ],
    cameras: [
      { dir: 2, sweep: 2, speed: 0 },
      { dir: 2, sweep: 2, speed: 0 },
    ],
    lasers: [{ mode: 1, phase: 0 }],
    channel: { X: [0], T: [0] },
    keyColor: [],
  },
};

PRESET_SPECS.labo = {
  name: 'Laboratoire Zéro',
  rows: [
    '############################',
    '#....#......#......#.......#',
    '#.p..#..k...#......X..VV.2.#',
    '#....#......#..L...#..VV...#',
    '#....#.1..c.#......#.......#',
    '#....#......#..L...#.....e.#',
    '#....###D#######D###########',
    '#..........................#',
    '#.G........................#',
    '#..........................#',
    '#....#######D#########R#####',
    '#....#.............#.......#',
    '#....#..T.....b....#....3..#',
    '#....#.............#.......#',
    '#...s#....p....p...K.......#',
    '##E#########################',
  ],
  paint: [
    [1, 1, 4, 14, 3],
    [6, 1, 11, 5, 3],
    [13, 1, 18, 5, 4],
    [20, 1, 26, 5, 1],
    [5, 7, 26, 9, 4],
    [6, 11, 18, 14, 3],
    [20, 11, 26, 14, 2],
  ],
  guards: [{ route: [[24, 8]], loop: false, speed: 1, wait: 1 }],
  cameras: [{ dir: 4, sweep: 2, speed: 0, channel: 1 }],
  lasers: [
    { mode: 1, phase: 0 },
    { mode: 1, phase: 2 },
  ],
  channel: { X: [0], K: [0], T: [1] },
  keyColor: [0],
};

// ── Campagne : bâtiments supplémentaires, du plus simple au plus gardé ──
/** Couloir d'entraînement : un piège de chaque, avec une consigne par section. */
PRESET_SPECS.entrainement = {
  name: 'Entraînement',
  rows: [
    '#######################K####',
    '#.........P......#..VV.....#',
    '#......c....P....D..VV.....#',
    '#.........P......#.........#',
    '#.########################X#',
    '#.......X...T....R.......#.#',
    '#.......#........#...k...#.#',
    '########################.#.#',
    '#.....L......G...........#.#',
    '#.............#######....#.#',
    '#........................#.#',
    '#.###C####################.#',
    '#..........................#',
    '#..........................#',
    '#..........................#',
    '#############E##############',
  ],
  paint: [
    [1, 12, 26, 14, 3],
    [1, 8, 24, 10, 0],
    [1, 5, 24, 6, 2],
    [1, 1, 16, 3, 0],
    [18, 1, 26, 3, 1],
    [26, 4, 26, 11, 4],
  ],
  guards: [
    {
      route: [
        [21, 8],
        [21, 10],
        [13, 10],
      ],
      loop: true,
      speed: 0,
      wait: 1,
    },
  ],
  cameras: [
    { dir: 0, sweep: 0, speed: 0, channel: 2, invert: true },
    { dir: 2, sweep: 2, speed: 0 },
  ],
  lasers: [{ vertical: true, mode: 1, phase: 0 }],
  channel: { X: [0, 1], T: [1], K: [0], P: [2, 2, 2] },
  keyColor: [0],
  hints: [
    [12, 12, 25, 14, 'Entraînement : suivez le couloir vers la gauche. Chaque piège a sa consigne. Le but : percer le coffre et ramener le diamant au van.'],
    [1, 12, 11, 14, '📹 Caméra : son cône balaie le couloir. Passez quand il regarde ailleurs. Repéré, la jauge « ? » se remplit : pleine, vous êtes arrêté.'],
    [1, 8, 9, 10, '🔴 Laser : il clignote. Traversez quand il est éteint ; il scintille juste avant de se rallumer. Le toucher déclenche l’alarme.'],
    [10, 8, 24, 10, '👮 Garde : il voit devant lui (lampe torche) et vous sent si vous le frôlez. Suivez-le de dos : le mur central vous cache.'],
    [18, 5, 24, 6, '💳 Badge : passez dessus pour le ramasser. Il ouvre la porte de sa couleur.'],
    [9, 5, 16, 6, '💻 Terminal : maintenez E pour le pirater. La grille reste ouverte 12 secondes : filez !'],
    [1, 5, 7, 6, '⬆️ Montez à gauche : le coffre est au bout du couloir du haut.'],
    [1, 1, 16, 3, '⚠️ Plaques piégées : marcher dessus allume la caméra. Contournez-les.'],
    [18, 1, 26, 3, `🔐 Coffre : maintenez E pour le percer. Dès qu’il s’ouvre, l’alarme sonne : ${ESCAPE_TIME} s avant la police ! Prenez le diamant, tirez le levier (E contre le mur du haut) : la grille ouvre un raccourci vers le van.`],
    [26, 4, 26, 14, '🚐 Raccourci : descendez, puis ramenez le diamant au van pour réussir le casse.'],
  ],
};

PRESET_SPECS.bijouterie = {
  name: 'Bijouterie Lumière',
  rows: [
    '############################',
    '#v...v...v#......#v...v...v#',
    '#.......c.#..VV..#.........#',
    '#...1.....#..VV..#.....L.2.#',
    '#.........#......#.........#',
    '#.........#..L...#.........#',
    '#####D######C#D#######D#####',
    '#..........................#',
    '#..v....v....v....v....v...#',
    '#..........................#',
    '#..........................#',
    '#########..........#########',
    '#.......D..........D.......#',
    '#..3....#..........#....b..#',
    '#e.....e#...p..p...#e.....e#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 9, 5, 2],
    [11, 1, 16, 5, 1],
    [18, 1, 26, 5, 2],
    [1, 7, 26, 10, 1],
    [9, 11, 18, 14, 1],
    [1, 12, 7, 14, 3],
    [20, 12, 26, 14, 2],
  ],
  cameras: [
    { dir: 4, sweep: 2, speed: 0 },
    { dir: 2, sweep: 2, speed: 0 },
  ],
  lasers: [
    { vertical: true, mode: 1, phase: 0 },
    { mode: 1, phase: 2 },
  ],
};

PRESET_SPECS.horlogerie = {
  name: 'Horlogerie Kessler',
  rows: [
    '############################',
    '#e.....e#..........#e.....e#',
    '#.......#....VV....#.......#',
    '#...1...#....VV....#...2...#',
    '#.......#..........#.......#',
    '#.......#....L.....#.......#',
    '####D#######D#######D#######',
    '#..........................#',
    '#.s......................s.#',
    '#............G.............#',
    '#..........................#',
    '######C#####......#####D####',
    '#..........D......#...3....#',
    '#..b..p....#......#........#',
    '#..........#p.....#e......e#',
    '##############E#############',
  ],
  paint: [
    [1, 1, 7, 5, 2],
    [9, 1, 18, 5, 1],
    [20, 1, 26, 5, 2],
    [1, 7, 26, 10, 0],
    [12, 11, 17, 14, 1],
    [1, 12, 10, 14, 3],
    [19, 12, 26, 14, 2],
  ],
  guards: [{ dir: 0, route: [] }],
  cameras: [{ dir: 6, sweep: 2, speed: 0 }],
  lasers: [{ mode: 1, phase: 0 }],
};

PRESET_SPECS.galerie = {
  name: 'Galerie Vermeer',
  rows: [
    '############################',
    '#v......v#.........#.......#',
    '#...1....#....2....#..VV...#',
    '#........#.........#..VV...#',
    '#v......v#u.......u#.......#',
    '#........#.........#...L...#',
    '####D#####C###D#####C###D###',
    '#..........................#',
    '#...u.....s......s.....u...#',
    '#..........................#',
    '#.G........................#',
    '####D#####....########D#####',
    '#........#....#............#',
    '#..3.....#....#....b.....p.#',
    '#e.....p.#....#e..........e#',
    '###########E################',
  ],
  paint: [
    [1, 1, 8, 5, 0],
    [10, 1, 18, 5, 1],
    [20, 1, 26, 5, 3],
    [1, 7, 26, 10, 1],
    [1, 12, 8, 14, 2],
    [10, 11, 13, 14, 1],
    [15, 12, 26, 14, 2],
  ],
  guards: [
    {
      route: [
        [25, 10],
        [25, 7],
        [2, 7],
      ],
      loop: true,
      speed: 0,
      wait: 1,
    },
  ],
  cameras: [
    { dir: 2, sweep: 2, speed: 0 },
    { dir: 2, sweep: 2, speed: 0 },
  ],
  lasers: [{ mode: 1, phase: 0 }],
};

PRESET_SPECS.casino = {
  name: 'Casino Royal Azur',
  rows: [
    '############################',
    '#.....e#............#e...G.#',
    '#......#.....VV.....#...2..#',
    '#......#.....VV.....#......#',
    '#..1...#............#......#',
    '#......#.....L......#.b....#',
    '###D#####C###X##########D###',
    '#..........................#',
    '#..b..b..s.......s..b..b...#',
    '#............L.............#',
    '#..G.......................#',
    '#####D##C##....#####D#######',
    '#.........#....#...........#',
    '#....c....#.L..#....3......#',
    '#e.T.b...e#....#e...G.....e#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 6, 5, 2],
    [8, 1, 19, 5, 1],
    [21, 1, 26, 5, 2],
    [1, 7, 26, 10, 2],
    [1, 12, 9, 14, 4],
    [11, 11, 14, 14, 1],
    [16, 12, 26, 14, 3],
  ],
  guards: [
    {
      route: [
        [25, 5],
        [21, 5],
      ],
      loop: false,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [24, 10],
        [24, 7],
        [3, 7],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [25, 12],
        [17, 12],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
  ],
  cameras: [
    { dir: 2, sweep: 2, speed: 0 },
    { dir: 6, sweep: 2, speed: 0 },
    { dir: 2, sweep: 3, speed: 0 },
  ],
  lasers: [
    { mode: 1, phase: 0 },
    { mode: 1, phase: 2 },
    { mode: 2, phase: 0 },
  ],
  channel: { X: [0], T: [0] },
};

PRESET_SPECS.ambassade = {
  name: 'Ambassade de Norvaland',
  rows: [
    '############################',
    '#.......#........#.........#',
    '#..VV...#...1....#....2....#',
    '#..VV...#...c....#.........#',
    '#.......#...u....#....e....#',
    '#...L...#........#.........#',
    '####R##C####D#######C#R#####',
    '#..........................#',
    '#.p....s....u..u....s....p.#',
    '#..........................#',
    '#G...................G.....#',
    '#####D####C.....#####D######',
    '#.........#.....#..........#',
    '#...k..3..#..L..#....G...k.#',
    '#e...b...e#p....#e........e#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 7, 5, 1],
    [9, 1, 16, 5, 2],
    [18, 1, 26, 5, 0],
    [1, 7, 26, 10, 1],
    [1, 12, 9, 14, 2],
    [11, 11, 15, 14, 1],
    [17, 12, 26, 14, 0],
  ],
  guards: [
    {
      route: [
        [1, 7],
        [26, 7],
        [26, 10],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    { route: [[6, 10]], loop: false, speed: 2, wait: 1 },
    {
      route: [
        [18, 12],
        [25, 12],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
  ],
  cameras: [
    { dir: 2, sweep: 3, speed: 1 },
    { dir: 2, sweep: 2, speed: 0 },
    { dir: 2, sweep: 2, speed: 1 },
    { dir: 6, sweep: 2, speed: 0 },
  ],
  lasers: [
    { mode: 2, phase: 0 },
    { mode: 1, phase: 1 },
  ],
  keyColor: [0, 1],
};

PRESET_SPECS.reserve = {
  name: 'Réserve Fédérale',
  rows: [
    '############################',
    '#.........#......#.........#',
    '#..1......#..VV..#......T..#',
    '#.........#..VV..#.........#',
    '#.......c.#......#....2....#',
    '#.........#...L..#.........#',
    '###D####C####X####C###R#####',
    '#..........................#',
    '#......L..........L........#',
    '#...s..................s...#',
    '#G........................G#',
    '#####D#####.....#######D####',
    '#.........#..L..#..........#',
    '#...k.....#.....#.....3....#',
    '#e...G...e#..c..#e...G....e#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 9, 5, 4],
    [11, 1, 16, 5, 1],
    [18, 1, 26, 5, 4],
    [1, 7, 26, 10, 1],
    [1, 12, 9, 14, 3],
    [11, 11, 15, 14, 1],
    [17, 12, 26, 14, 3],
  ],
  guards: [
    {
      route: [
        [12, 10],
        [12, 7],
        [1, 7],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [14, 10],
        [14, 7],
        [26, 7],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [8, 12],
        [1, 12],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [25, 12],
        [18, 12],
      ],
      loop: true,
      speed: 2,
      wait: 1,
    },
  ],
  cameras: [
    { dir: 4, sweep: 2, speed: 0 },
    { dir: 2, sweep: 2, speed: 1 },
    { dir: 2, sweep: 2, speed: 1 },
    { dir: 6, sweep: 3, speed: 0 },
  ],
  lasers: [
    { mode: 2, phase: 0 },
    { vertical: true, mode: 1, phase: 0 },
    { vertical: true, mode: 1, phase: 2 },
    { mode: 2, phase: 1 },
  ],
  channel: { X: [0], T: [0] },
  keyColor: [0],
};

PRESET_SPECS.forteresse = {
  name: 'Forteresse Helvétique',
  rows: [
    '############################',
    '#.........#......#.........#',
    '#..1......#..VV..#......2..#',
    '#......k..#..VV..#.........K',
    '#.........#......#.........#',
    '#.........#..c...#.........#',
    '####D###C####X#####C##R#####',
    '#..........................#',
    '#.....L.............L......#',
    '#...u.......u..u.......u...#',
    '#G...........G............G#',
    '#####D#####.....#####D######',
    '#.......c.#.....#........c.#',
    '#.........#.....#..3...T...#',
    '#e..G....e#..L..#e...G....e#',
    '#############E##############',
  ],
  paint: [
    [1, 1, 9, 5, 4],
    [11, 1, 16, 5, 1],
    [18, 1, 26, 5, 4],
    [1, 7, 26, 10, 4],
    [1, 12, 9, 14, 3],
    [11, 11, 15, 14, 1],
    [17, 12, 26, 14, 3],
  ],
  guards: [
    {
      route: [
        [12, 10],
        [12, 7],
        [1, 7],
      ],
      loop: true,
      speed: 2,
      wait: 1,
    },
    { route: [[13, 7]], loop: false, speed: 1, wait: 2 },
    {
      route: [
        [15, 10],
        [15, 7],
        [26, 7],
      ],
      loop: true,
      speed: 2,
      wait: 1,
    },
    {
      route: [
        [8, 12],
        [1, 12],
      ],
      loop: true,
      speed: 1,
      wait: 1,
    },
    {
      route: [
        [25, 12],
        [18, 12],
      ],
      loop: true,
      speed: 2,
      wait: 1,
    },
  ],
  cameras: [
    { dir: 6, sweep: 1, speed: 1, channel: 1 },
    { dir: 2, sweep: 2, speed: 1 },
    { dir: 2, sweep: 2, speed: 1 },
    { dir: 4, sweep: 2, speed: 1 },
    { dir: 4, sweep: 2, speed: 1 },
  ],
  lasers: [
    { vertical: true, mode: 2, phase: 0 },
    { vertical: true, mode: 2, phase: 2 },
    { mode: 2, phase: 1 },
  ],
  channel: { X: [0], K: [0], T: [1] },
  keyColor: [0],
};

/** Plan d'entraînement : lancé depuis l'accueil, joué seul, hors campagne. */
export const TUTORIAL = 'entrainement';

/** Ordre de la campagne : difficulté croissante (voir REQUIREMENTS pour les spécialistes exigés). */
export const CAMPAIGN = ['bijouterie', 'horlogerie', 'galerie', 'musee', 'labo', 'banque', 'casino', 'ambassade', 'reserve', 'forteresse'];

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

export const PRESETS: { key: string; name: string }[] = [
  { key: 'vide', name: 'Terrain vierge' },
  ...CAMPAIGN.map((key) => ({ key, name: PRESET_SPECS[key].name })),
];

/** Consignes d'un plan tout prêt, en coordonnées de la grille. */
export function presetHints(key: string): [number, number, number, number, string][] | undefined {
  return PRESET_SPECS[key]?.hints?.map(([x0, y0, x1, y1, msg]) => [BX0 + x0, BY0 + y0, BX0 + x1, BY0 + y1, msg]);
}

export function presetLevel(key: string): Level {
  const spec = PRESET_SPECS[key];
  if (!spec) return createBaseLevel();
  return buildPreset(spec);
}
