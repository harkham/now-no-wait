// Plans prédéfinis (modèles de départ, adversaire en mode solo, décor de l'écran d'accueil).
import { BX0, BY0, TILE } from './constants';
import { createBaseLevel, idx, newId } from './level';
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

export const PRESETS: { key: string; name: string }[] = [
  { key: 'vide', name: 'Terrain vierge' },
  ...Object.entries(PRESET_SPECS).map(([key, s]) => ({ key, name: s.name })),
];

export function presetLevel(key: string): Level {
  const spec = PRESET_SPECS[key];
  if (!spec) return createBaseLevel();
  return buildPreset(spec);
}
