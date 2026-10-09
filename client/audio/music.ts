// Musique procédurale « jazz de cambriole » (Web Audio) : instruments synthétisés,
// thèmes écrits, accompagnement généré (walking bass, comping, batterie) et réverb.
// Aucun fichier audio : tout est calculé à la volée.
// Pour ne pas tourner en boucle comme une musique d'ascenseur, chaque morceau a une forme : d'un tour (`pass`) à
// l'autre, l'arrangement change (section rythmique seule, thème, solo, fin de nuit), le thème ne revient qu'un tour
// sur trois ou quatre, et l'accompagnement laisse des silences (comping clairsemé, phrases espacées).

export type Track = 'lobby' | 'design' | 'heist' | 'results';

const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

type Rnd = () => number;

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
function prng(seed: number): Rnd {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: Rnd, a: readonly T[]): T => a[Math.floor(r() * a.length)];

// ── Harmonie ────────────────────────────────────────────
// v : voicing du piano (intervalles au-dessus de la fondamentale), ct : notes de l'accord,
// sc : gamme utilisée pour la basse et les improvisations.
const DOR = [0, 2, 3, 5, 7, 9, 10];
const AEO = [0, 2, 3, 5, 7, 8, 10];
const MEL = [0, 2, 3, 5, 7, 9, 11];
const ION = [0, 2, 4, 5, 7, 9, 11];
const LYD = [0, 2, 4, 6, 7, 9, 11];
const MXL = [0, 2, 4, 5, 7, 9, 10];
const HW = [0, 1, 3, 4, 6, 7, 9, 10];
const ALT = [0, 1, 3, 4, 6, 8, 10];
const LOC = [0, 1, 3, 5, 6, 8, 10];
const WH = [0, 2, 3, 5, 6, 8, 9, 11];

const QUAL: Record<string, { v: number[]; ct: number[]; sc: number[] }> = {
  m: { v: [3, 7, 12, 14], ct: [0, 3, 7], sc: AEO },
  m7: { v: [3, 7, 10, 14], ct: [0, 3, 7, 10], sc: DOR },
  m9: { v: [3, 7, 10, 14], ct: [0, 3, 7, 10], sc: DOR },
  m6: { v: [3, 7, 9, 14], ct: [0, 3, 7, 9], sc: DOR },
  mM7: { v: [3, 7, 11, 14], ct: [0, 3, 7, 11], sc: MEL },
  maj7: { v: [4, 7, 11, 14], ct: [0, 4, 7, 11], sc: ION },
  maj9: { v: [4, 7, 11, 14], ct: [0, 4, 7, 11], sc: ION },
  'maj7#11': { v: [4, 11, 14, 18], ct: [0, 4, 7, 11], sc: LYD },
  '7': { v: [4, 10, 14, 21], ct: [0, 4, 7, 10], sc: MXL },
  '13': { v: [4, 10, 14, 21], ct: [0, 4, 7, 10], sc: MXL },
  '7b9': { v: [4, 10, 13, 19], ct: [0, 4, 7, 10], sc: HW },
  '7alt': { v: [4, 10, 15, 20], ct: [0, 4, 10], sc: ALT },
  m7b5: { v: [3, 6, 10, 12], ct: [0, 3, 6, 10], sc: LOC },
  o7: { v: [3, 6, 9, 12], ct: [0, 3, 6, 9], sc: WH },
};

const PC: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

interface Chord {
  r: number; // classe de hauteur de la fondamentale
  q: (typeof QUAL)[string];
}
interface Span {
  t: number; // en temps (noires)
  d: number;
  c: Chord;
}

function chord(s: string): Chord {
  const m = /^([A-G][#b]?)(.*)$/.exec(s);
  const q = m && QUAL[m[2]];
  if (!q) throw new Error(`Accord inconnu : ${s}`);
  return { r: PC[m[1]], q };
}

/** Grille « Dm9 | Gm9 C7 | … » : une mesure de 4 temps par barre, partagée entre ses accords. */
function prog(s: string, t0 = 0): Span[] {
  const out: Span[] = [];
  s.split('|').forEach((bar, b) => {
    const cs = bar.trim().split(/\s+/);
    cs.forEach((c, k) => out.push({ t: t0 + b * 4 + (k * 4) / cs.length, d: 4 / cs.length, c: chord(c) }));
  });
  return out;
}

const spanAt = (spans: Span[], t: number) => spans.find((s) => t >= s.t && t < s.t + s.d) ?? spans[spans.length - 1];
const pcs = (c: Chord, set: number[]) => set.map((i) => (c.r + i) % 12);
/** Note de classe pc la plus proche de ref. */
const near = (pc: number, ref: number) => ref + ((((pc - ref) % 12) + 18) % 12) - 6;

/**
 * Voicing du piano, placé au plus près du précédent (conduite des voix), dans la plage [lo, hi] ; si aucune octave n'y
 * tient (plage étroite), la plus proche de la plage, jamais un accord vide.
 */
function voicing(c: Chord, prev: number[] | null, lo = 50, hi = 76): number[] {
  const target = prev ? prev.reduce((a, b) => a + b, 0) / prev.length : (lo + hi) / 2;
  let best: number[] = [];
  let bestD = Infinity;
  for (let base = 24 + c.r; base < 84; base += 12) {
    const v = c.q.v.map((i) => base + i);
    // Hors plage : pénalisé du dépassement, pour n'être retenu qu'à défaut.
    const over = Math.max(0, lo - v[0]) + Math.max(0, v[v.length - 1] - hi);
    const d = Math.abs(v.reduce((a, b) => a + b, 0) / v.length - target) + over * 100;
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

// ── Événements ──────────────────────────────────────────
type Inst = 'bass' | 'rhodes' | 'vibes' | 'horn' | 'tpt' | 'brass' | 'pad' | 'ride' | 'hat' | 'chick' | 'kick' | 'snare' | 'rim' | 'brush';

interface Ev {
  t: number; // en temps depuis le début de la boucle
  i: Inst;
  n: number[];
  d: number;
  v: number;
  l: number; // couche (0 : toujours, 1 : tension, 2 : poursuite)
}
const ev = (t: number, i: Inst, n: number[], d: number, v: number, l = 0): Ev => ({ t, i, n, d, v, l });

/** Mélodie écrite « A4:.5 D5:1 r:2 | … » (note:durée en temps, r = silence), une barre par mesure. */
function melody(src: string, i: Inst, t0: number, v: number, l = 0, tr = 0): Ev[] {
  const out: Ev[] = [];
  src.split('|').forEach((bar, b) => {
    let t = t0 + b * 4;
    for (const tok of bar.trim().split(/\s+/)) {
      const [p, ds] = tok.split(':');
      const d = Number(ds);
      const m = /^([A-G][#b]?)(\d)$/.exec(p);
      if (m) out.push(ev(t, i, [PC[m[1]] + 12 * (Number(m[2]) + 1) + tr], d, v * (t % 1 === 0 ? 1 : 0.86) * (d >= 1 ? 1.05 : 1), l));
      t += d;
    }
    if (Math.abs(t - (t0 + b * 4 + 4)) > 1e-6) console.warn(`[musique] mesure ${b + 1} de longueur ${t - t0 - b * 4}`);
  });
  return out;
}

/** Walking bass : fondamentale sur le premier temps, notes de passage, approche chromatique. */
function walking(spans: Span[], r: Rnd, v = 0.85): Ev[] {
  const out: Ev[] = [];
  let n = 38;
  const clamp = (x: number) => (x < 31 ? x + 12 : x > 50 ? x - 12 : x);
  spans.forEach((s, k) => {
    const next = spans[(k + 1) % spans.length];
    for (let b = 0; b < s.d; b++) {
      if (b === 0) n = clamp(near(s.c.r, n));
      else if (b === s.d - 1) {
        const target = clamp(near(next.c.r, n));
        n = r() < 0.25 ? clamp(target + 7) : target + (target > n ? -1 : 1);
      } else {
        const pool = pcs(s.c, b === 2 ? s.c.q.ct : s.c.q.sc);
        const cands: number[] = [];
        for (let m = n - 5; m <= n + 5; m++) if (m !== n && m >= 31 && m <= 50 && pool.includes(((m % 12) + 12) % 12)) cands.push(m);
        n = cands.length ? pick(r, cands) : n;
      }
      out.push(ev(s.t + b, 'bass', [n], 1, v * (b % 2 === 0 ? 1 : 0.88)));
      // Petite « ghost note » de temps en temps, comme un vrai contrebassiste.
      if (b === 1 && s.d === 4 && r() < 0.12) out.push(ev(s.t + b + 0.5, 'bass', [n], 0.5, v * 0.55));
    }
  });
  return out;
}

/** Basse en blanches (ballade) avec levées vers l'accord suivant. */
function twoFeel(spans: Span[], r: Rnd, v = 0.8): Ev[] {
  const out: Ev[] = [];
  let n = 41;
  const clamp = (x: number) => (x < 31 ? x + 12 : x > 50 ? x - 12 : x);
  spans.forEach((s, k) => {
    const next = spans[(k + 1) % spans.length];
    n = clamp(near(s.c.r, n));
    out.push(ev(s.t, 'bass', [n], Math.min(2, s.d), v));
    if (s.d === 4) out.push(ev(s.t + 2, 'bass', [clamp(near(pcs(s.c, s.c.q.ct)[r() < 0.7 ? 2 : 1], n))], 1.5, v * 0.85));
    if (r() < 0.35) {
      const target = clamp(near(next.c.r, n));
      out.push(ev(s.t + s.d - 0.5, 'bass', [target + (r() < 0.5 ? -1 : 1)], 0.5, v * 0.7));
    }
  });
  return out;
}

const COMP4 = [
  [[0, 1.4], [2.5, 1]],
  [[1.5, 1.8]],
  [[0, 0.6], [1.5, 0.45], [3, 0.8]],
  [[0.5, 1], [2.5, 1.2]],
  [[0, 3.5]],
  [[1, 0.8], [2.5, 1.3]],
];
const COMP2 = [[[0, 1.4]], [[0.5, 1.2]], [[0, 0.5], [1.5, 0.45]], [[1, 0.9]]];

/** Comping (accompagnement du piano) avec des rythmes variés et une conduite des voix ; `p` : part des accords joués (le reste : silence). */
function comp(spans: Span[], r: Rnd, i: Inst, v: number, l = 0, lo = 50, hi = 76, p = 1): Ev[] {
  const out: Ev[] = [];
  let prev: number[] | null = null;
  for (const s of spans) {
    const vc = voicing(s.c, prev, lo, hi);
    prev = vc;
    if (r() > p) continue;
    for (const [t, d] of pick(r, s.d === 4 ? COMP4 : COMP2)) out.push(ev(s.t + t, i, vc, d, v * (0.85 + 0.25 * r()), l));
  }
  return out;
}

/** Plus proche note du réservoir dans la direction donnée (step = rang). */
function stepTo(n: number, pool: number[], dir: number, step: number): number {
  let m = n;
  for (let k = 0; k < step; ) {
    m += dir;
    if (pool.includes(((m % 12) + 12) % 12)) k++;
  }
  return m;
}

/** Improvisation : phrases de 2 à 5 temps, notes de l'accord sur les temps, gamme ailleurs ; `gap` : espace entre les phrases (1 : serré, 3 : aéré). */
function improv(spans: Span[], r: Rnd, i: Inst, lo: number, hi: number, dens: number, v: number, l = 0, gap = 1): Ev[] {
  const out: Ev[] = [];
  const last = spans[spans.length - 1];
  const end = last.t + last.d;
  let t = spans[0].t + pick(r, [0.5, 1, 1.5]);
  let n = Math.round((lo + hi) / 2);
  let dir = r() < 0.5 ? 1 : -1;
  while (t < end - 1.5) {
    const phraseEnd = Math.min(end - 0.5, t + 2 + Math.floor(r() * 7) * 0.5);
    while (t < phraseEnd) {
      const s = spanAt(spans, t);
      let d = r() < dens ? 0.5 : pick(r, [1, 1, 1.5]);
      const closing = t + d >= phraseEnd;
      if (closing) d = Math.max(d, 1);
      const pool = pcs(s.c, t % 1 === 0 || closing ? s.c.q.ct : s.c.q.sc);
      if (r() < 0.22) dir = -dir;
      if (n > hi - 3) dir = -1;
      if (n < lo + 3) dir = 1;
      n = stepTo(n, pool, dir, r() < 0.78 ? 1 : 2);
      // Approche chromatique par en dessous avant une note tenue.
      if (closing && d >= 1 && r() < 0.3 && t % 1 === 0.5) out.push(ev(t - 0.25, i, [n - 1], 0.25, v * 0.6, l));
      out.push(ev(t, i, [n], d, v * (t % 1 === 0 ? 1 : 0.84) * (0.88 + 0.24 * r()), l));
      t += d;
    }
    t = Math.ceil((t + gap * (0.5 + r() * 2)) * 2) / 2;
  }
  return out;
}

/** Batterie swing : ride « spang-a-lang », charleston au pied sur 2 et 4, relances de caisse claire. */
function swingDrums(bars: number, r: Rnd, o: { brush?: boolean; snare: number; v?: number }, t0 = 0): Ev[] {
  const out: Ev[] = [];
  const v = o.v ?? 1;
  for (let b = 0; b < bars; b++) {
    const t = t0 + b * 4;
    const fill = b % 8 === 7;
    if (o.brush) {
      for (let k = 0; k < 4; k++) out.push(ev(t + k, 'brush', [], 0.9, v * (k % 2 ? 0.9 : 0.6)));
      for (const k of [1, 3]) out.push(ev(t + k, 'snare', [], 0.1, v * 0.14));
    } else {
      for (const [k, a] of [[0, 0.75], [1, 1], [1.5, 0.55], [2, 0.75], [3, 1], [3.5, 0.55]] as const)
        if (!(k % 1 && r() < 0.12)) out.push(ev(t + k, 'ride', [], 0.5, v * a * (b % 8 === 0 && k === 0 ? 1.3 : 1)));
    }
    for (const k of [1, 3]) out.push(ev(t + k, 'chick', [], 0.1, v * 0.8));
    for (let k = 0; k < 4; k++) out.push(ev(t + k, 'kick', [], 0.1, v * 0.14));
    if (fill) {
      for (const [k, a] of [[2, 0.35], [2.5, 0.45], [3, 0.55], [3.5, 0.75]] as const) out.push(ev(t + k, 'snare', [], 0.1, v * a));
      out.push(ev(t + 3.5, 'kick', [], 0.1, v * 0.5));
    } else
      for (const k of [0.5, 1.5, 2.5, 3.5]) if (r() < o.snare) out.push(ev(t + k, 'snare', [], 0.1, v * (0.15 + 0.25 * r())));
    if (r() < o.snare * 0.4) out.push(ev(t + pick(r, [1.5, 2.5, 3.5]), 'kick', [], 0.1, v * 0.45));
  }
  return out;
}

// ── Morceaux ────────────────────────────────────────────
interface Song {
  bpm: number;
  swing: number; // position de la croche du temps faible (0.5 = binaire, 0.667 = ternaire)
  bars: number; // mesures par boucle
  adaptive?: boolean; // couches 1 et 2 pilotées par l'intensité du jeu
  build: (pass: number, r: Rnd) => Ev[];
}

// Salon : thème AABA en ré mineur. Forme en quatre tours : section rythmique aux balais, thème au vibraphone, solo,
// fin de nuit (piano clairsemé). Le thème ne revient qu'un tour sur quatre.
const LOBBY_A = 'Dm9 | Dm9 | Gm9 | C13 | Fmaj9 | Bbmaj7#11 | Em7b5 | A7b9';
const LOBBY_A2 = 'Dm9 | Dm9 | Gm9 | C13 | Fmaj9 | Bbmaj7#11 | Em7b5 A7b9 | Dm9';
const LOBBY_B = 'Bbmaj9 | Bbmaj9 | Am7 | D7b9 | Gm9 | C13 | Em7b5 | A7alt';
const LOBBY_MEL_A6 = 'r:1 A4:.5 D5:.5 F5:1 E5:.5 D5:.5 | C5:.5 D5:1.5 r:2 | r:.5 Bb4:.5 D5:.5 F5:.5 A5:1 G5:1 | E5:.5 F5:.5 E5:.5 D5:.5 C5:1 r:1 | r:1 A4:.5 C5:.5 E5:1 D5:.5 C5:.5 | D5:1.5 E5:.5 F5:2';
const LOBBY_MEL_A = `${LOBBY_MEL_A6} | G5:.5 F5:.5 E5:.5 D5:.5 Bb4:1 G4:1 | C#5:1 E5:.5 G5:.5 Bb5:1 A5:1`;
const LOBBY_MEL_A2 = `${LOBBY_MEL_A6} | Bb4:.5 D5:.5 G5:.5 F5:.5 E5:.5 C#5:.5 Bb4:.5 A4:.5 | D5:3 r:1`;
const LOBBY_MEL_B = 'F5:2 D5:.5 F5:.5 A5:1 | G5:1 F5:.5 D5:.5 C5:2 | r:.5 E5:.5 G5:.5 C6:.5 B5:1 A5:1 | F#5:1 Eb5:.5 D5:.5 C5:1 A4:1 | Bb4:.5 D5:.5 F5:.5 A5:.5 Bb5:2 | A5:.5 G5:.5 E5:.5 C5:.5 Bb4:2 | r:1 G4:.5 Bb4:.5 D5:1 E5:1 | F5:1 E5:.5 C#5:.5 Bb4:1 A4:1';

// Conception : ballade en fa. Forme en trois tours : nappes et balais seuls, thème à la trompette bouchée (puis
// silence de la mélodie), solo clairsemé au vibraphone ou au piano.
const DESIGN_PROG = 'Fmaj9 | Ebmaj9 | Dm9 | Dbmaj7#11 | Gm9 | C7b9 | Am7 D7b9 | Gm9 C13';
const DESIGN_MEL = 'C5:.5 E5:.5 G5:2 A5:1 | G5:2 F5:1 D5:1 | F5:.5 E5:2.5 r:1 | r:.5 F4:.5 Ab4:.5 C5:.5 G5:2 | F5:1.5 D5:.5 Bb4:1 A4:1 | G4:.5 Bb4:.5 Db5:.5 E5:.5 G5:2 | G5:1 E5:1 F#5:1 Eb5:1 | D5:2 C5:1 r:1';

// Casse : ostinato d'espion en ré mineur, ligne chromatique ré–do#–do–si au piano. Forme en trois tours : tension
// nue (sans mélodie), thème à la trompette bouchée, réponse improvisée et espacée. La base reste clairsemée (charleston
// à contretemps, deux accords par mesure au plus) : ce sont les couches de tension et de poursuite qui densifient.
const HEIST_PROG = 'Dm | DmM7 | Dm7 | Dm6 | Bbmaj7 | Bbmaj7#11 | Em7b5 | A7b9';
const HEIST_MEL = 'D5:1.5 F5:.5 E5:1 D5:.5 A4:.5 | C#5:3 r:1 | D5:1.5 F5:.5 G5:1 F5:.5 D5:.5 | B4:3 r:1 | D5:.5 F5:.5 A5:1.5 G5:.5 F5:1 | E5:2 D5:1 F5:1 | G5:1.5 F5:.5 E5:1 D5:1 | C#5:1 E5:.5 G5:.5 Bb5:1.5 A5:.5';

// Résultats : swing rapide et festif en fa, trompette et section de cuivres.
const RESULTS_PROG = 'Fmaj7 D7b9 | Gm7 C7 | Am7 D7b9 | Gm7 C13 | Fmaj7 F7 | Bbmaj7 Bo7 | Am7 D7b9 | Gm7 C7';
const RESULTS_MEL = 'C5:.5 F5:.5 A5:.5 C6:.5 A5:.5 F#5:.5 D5:1 | Bb5:1 A5:.5 G5:.5 E5:1 C5:1 | r:.5 E5:.5 G5:.5 B5:.5 C6:1 A5:.5 F#5:.5 | G5:1.5 F5:.5 E5:.5 G5:.5 Bb5:1 | A5:2 r:.5 Eb5:.5 D5:.5 C5:.5 | D5:1 F5:.5 A5:.5 Ab5:1 F5:1 | C5:.5 E5:.5 G5:1 F#5:.5 A5:.5 C6:1 | Bb5:.5 A5:.5 G5:.5 F5:.5 E5:1 C5:1';

const SONGS: Record<Track, Song> = {
  lobby: {
    bpm: 112,
    swing: 0.64,
    bars: 32,
    build: (pass, r) => {
      const spans = [...prog(LOBBY_A, 0), ...prog(LOBBY_A2, 32), ...prog(LOBBY_B, 64), ...prog(LOBBY_A, 96)];
      const sec = pass % 4; // 0 : section rythmique seule, 1 : thème, 2 : solo, 3 : fin de nuit
      const lead =
        sec === 1
          ? [...melody(LOBBY_MEL_A, 'vibes', 0, 0.7), ...melody(LOBBY_MEL_A2, 'vibes', 32, 0.7), ...melody(LOBBY_MEL_B, 'vibes', 64, 0.7), ...melody(LOBBY_MEL_A, 'vibes', 96, 0.7)]
          : sec === 2
            ? improv(spans, r, pass % 8 === 2 ? 'vibes' : 'rhodes', 62, 84, 0.5, 0.6, 0, 2)
            : sec === 3
              ? improv(spans, r, 'vibes', 60, 80, 0.3, 0.45, 0, 3.5)
              : [];
      const brush = sec === 0 || sec === 3;
      return [
        ...lead,
        ...walking(spans, r, brush ? 0.75 : 0.85),
        ...comp(spans, r, 'rhodes', sec === 1 ? 0.5 : 0.4, 0, 50, 76, sec === 0 ? 0.55 : 0.75),
        ...swingDrums(32, r, { brush, snare: sec === 2 ? 0.2 : 0.08, v: brush ? 0.85 : 1 }),
      ];
    },
  },
  design: {
    bpm: 72,
    swing: 0.6,
    bars: 16,
    build: (pass, r) => {
      const a = prog(DESIGN_PROG, 0);
      const b = prog(DESIGN_PROG, 32);
      const spans = [...a, ...b];
      const sec = pass % 3; // 0 : nappes seules, 1 : thème, 2 : solo
      const lead = sec === 1 ? melody(DESIGN_MEL, 'horn', 0, 0.8) : sec === 2 ? improv(spans, r, pass % 6 === 2 ? 'vibes' : 'rhodes', 60, 82, 0.4, 0.55, 0, 2.5) : [];
      const pads = spans.map((s) => ev(s.t, 'pad', voicing(s.c, null, 48, 70), s.d, 0.6));
      return [...lead, ...twoFeel(spans, r), ...comp(spans, r, 'rhodes', 0.42, 0, 50, 76, sec === 0 ? 0.5 : 0.8), ...pads, ...swingDrums(16, r, { brush: true, snare: 0.08, v: 0.85 })];
    },
  },
  heist: {
    bpm: 126,
    swing: 0.5,
    bars: 16,
    adaptive: true,
    build: (pass, r) => {
      const a = prog(HEIST_PROG, 0);
      const b = prog(HEIST_PROG, 32);
      const spans = [...a, ...b];
      const out: Ev[] = [];
      // Mélodie : rien au premier tour (la tension s'installe), le thème au deuxième, une réponse improvisée au troisième.
      const sec = pass % 3;
      if (sec === 1) out.push(...melody(HEIST_MEL, 'horn', 0, 0.75));
      if (sec === 2) out.push(...improv(b, r, 'horn', 60, 81, 0.45, 0.62, 0, 2.5));
      let prev: number[] | null = null;
      spans.forEach((s, k) => {
        const t = s.t;
        const last = k % 8 === 7;
        // Ostinato de basse clairsemé (quatre notes par mesure), montée chromatique vers le ré en fin de phrase.
        const root = (s.c.r >= 7 ? 24 : 36) + s.c.r;
        const [, , fifth] = pcs(s.c, s.c.q.ct).map((pc) => near(pc, root + 5));
        const pat = last ? [0, null, 0, 12, 0, 1, 2, 4] : [0, null, null, 12, null, 0, null, fifth - root];
        pat.forEach((iv, e) => iv !== null && out.push(ev(t + e / 2, 'bass', [root + iv], 0.45, e % 2 ? 0.7 : 0.85)));
        // Piano : un accord sur le temps, parfois un second syncopé ; ligne chromatique intérieure.
        const vc = voicing(s.c, prev, 52, 74);
        prev = vc;
        out.push(ev(t, 'rhodes', vc, 0.75, 0.5));
        if (r() < 0.45) out.push(ev(t + 2.5, 'rhodes', vc, 1.2, 0.42));
        // Nappe sourde, pour que la base ne soit pas qu'une mécanique.
        out.push(ev(t, 'pad', voicing(s.c, null, 44, 66), 4, 0.45));
        // Batterie de base : charleston à contretemps, cross-stick sur le 4.
        for (const e of [1, 3, 5, 7]) out.push(ev(t + e / 2, 'hat', [], 0.1, 0.3));
        out.push(ev(t + 3, 'rim', [], 0.1, 0.55));
        out.push(ev(t, 'kick', [], 0.1, 0.4));
        // Tension : cordes, grosse caisse régulière, cross-stick sur le 2, double-croches feutrées.
        out.push(ev(t, 'pad', voicing(s.c, null, 48, 69), 4, 0.9, 1));
        for (const o of [1, 2, 3]) out.push(ev(t + o, 'kick', [], 0.1, 0.55, 1));
        out.push(ev(t + 1, 'rim', [], 0.1, 0.55, 1));
        for (let e = 0; e < 16; e++) if (e % 4 !== 0) out.push(ev(t + e / 4, 'hat', [], 0.05, e % 2 ? 0.2 : 0.3, 1));
        // Poursuite : caisse claire sur 2 et 4, cuivres anticipés, basse doublée à l'octave.
        for (const o of [1, 3]) out.push(ev(t + o, 'snare', [], 0.1, 0.6, 2));
        if (last) for (const o of [2.5, 3, 3.25, 3.5, 3.75]) out.push(ev(t + o, 'snare', [], 0.1, 0.5 + o / 8, 2));
        const nx = spans[(k + 1) % spans.length];
        out.push(ev(t + 3.5, 'brass', voicing(nx.c, null, 57, 79), 0.45, 0.7, 2));
        if (k % 2 === 0) out.push(ev(t + 1.5, 'brass', voicing(s.c, null, 57, 79), 0.3, 0.6, 2));
        for (const o of [0, 1.5, 2, 3]) out.push(ev(t + o, 'bass', [root + 12], 0.4, 0.5, 2));
      });
      return out;
    },
  },
  results: {
    bpm: 150,
    swing: 0.62,
    bars: 16,
    build: (pass, r) => {
      const a = prog(RESULTS_PROG, 0);
      const b = prog(RESULTS_PROG, 32);
      const spans = [...a, ...b];
      const out: Ev[] = [...walking(spans, r, 0.9), ...comp(spans, r, 'rhodes', 0.5), ...swingDrums(16, r, { snare: 0.3 })];
      // Thème une fois, puis la trompette improvise en laissant de l'air.
      if (pass % 2 === 0) out.push(...melody(RESULTS_MEL, 'tpt', 0, 0.85), ...improv(b, r, 'tpt', 62, 84, 0.55, 0.7, 0, 2));
      else out.push(...improv(spans, r, 'tpt', 62, 84, 0.6, 0.75, 0, 1.5));
      // Section de cuivres : poussées sur le « et » du 4 et réponses au thème.
      spans.forEach((s) => {
        const bar = Math.floor(s.t / 4);
        if (s.t % 4 !== 0) return;
        const nx = spans.find((x) => x.t === s.t + 4) ?? spans[0];
        if (bar % 4 === 3) out.push(ev(s.t + 3.5, 'brass', voicing(nx.c, null, 57, 79), 0.6, 0.9));
        if (pass % 2 === 1 && bar % 2 === 0) out.push(ev(s.t + 1.5, 'brass', voicing(s.c, null, 57, 79), 0.35, 0.65), ev(s.t + 2.5, 'brass', voicing(s.c, null, 57, 79), 0.9, 0.7));
      });
      return out;
    },
  },
};

// ── Moteur audio ────────────────────────────────────────
// pan : position stéréo, rev : départ réverb, g : niveau.
const MIX: Record<Inst, { pan: number; rev: number; g: number }> = {
  bass: { pan: 0, rev: 0.06, g: 1 },
  rhodes: { pan: -0.22, rev: 0.16, g: 0.85 },
  vibes: { pan: 0.3, rev: 0.22, g: 0.95 },
  horn: { pan: 0.12, rev: 0.22, g: 1 },
  tpt: { pan: 0.12, rev: 0.2, g: 0.9 },
  brass: { pan: -0.08, rev: 0.2, g: 0.8 },
  pad: { pan: 0, rev: 0.3, g: 0.7 },
  ride: { pan: 0.35, rev: 0.15, g: 0.8 },
  hat: { pan: -0.3, rev: 0.08, g: 0.7 },
  chick: { pan: -0.3, rev: 0.08, g: 0.8 },
  kick: { pan: 0, rev: 0.05, g: 1 },
  snare: { pan: -0.05, rev: 0.2, g: 0.8 },
  rim: { pan: -0.1, rev: 0.18, g: 0.7 },
  brush: { pan: -0.05, rev: 0.12, g: 0.8 },
};

/** Ressources partagées : bruit, cymbale métallique, réverb à convolution. */
class Kit {
  readonly dry: GainNode;
  readonly wet: ConvolverNode;
  readonly noise: AudioBuffer;
  readonly metal: AudioBuffer;

  constructor(ctx: BaseAudioContext, dest: AudioNode) {
    const sr = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, sr * 2, sr);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    // Cymbale : ondes carrées à fréquences inharmoniques (principe de la TR-808) + un peu de souffle.
    this.metal = ctx.createBuffer(1, sr * 2, sr);
    const md = this.metal.getChannelData(0);
    const fs = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 1.6);
    for (let i = 0; i < md.length; i++) {
      let s = 0;
      for (const f of fs) s += ((i * f) / sr) % 1 < 0.5 ? 1 : -1;
      md[i] = (s / fs.length) * 0.75 + nd[i] * 0.25;
    }
    // Réverb : bruit stéréo à décroissance exponentielle, de plus en plus sombre (salle de club).
    const ir = ctx.createBuffer(2, Math.floor(sr * 2.6), sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        lp += (0.08 + 0.6 * Math.exp(-t / 0.5)) * (Math.random() * 2 - 1 - lp);
        d[i] = t < 0.014 ? 0 : lp * Math.exp(-t / 0.42);
      }
    }
    this.wet = ctx.createConvolver();
    this.wet.buffer = ir;
    this.dry = ctx.createGain();
    // Léger adoucissement des aigus, comme un enregistrement à bande.
    const tone = ctx.createBiquadFilter();
    tone.type = 'highshelf';
    tone.frequency.value = 9000;
    tone.gain.value = -2;
    this.dry.connect(tone);
    this.wet.connect(tone);
    tone.connect(dest);
  }
}

/** Joue un morceau : planifie ses événements en avance et gère ses couches. */
class Player {
  private readonly out: GainNode;
  private readonly wout: GainNode;
  private readonly dry: GainNode[] = [];
  private readonly wet: GainNode[] = [];
  private readonly buses = new Map<string, AudioNode>();
  private readonly seed = Math.floor(Math.random() * 1e9);
  private evs: Ev[] = [];
  private idx = 0;
  private pass = -1;
  private t0: number;
  private lvl = [1, 1, 1];

  constructor(
    private ctx: BaseAudioContext,
    private kit: Kit,
    private song: Song,
    at: number,
  ) {
    this.out = ctx.createGain();
    this.wout = ctx.createGain();
    for (const g of [this.out, this.wout]) {
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(1, at + 0.6);
    }
    this.out.connect(kit.dry);
    this.wout.connect(kit.wet);
    for (let l = 0; l < 3; l++) {
      const d = ctx.createGain();
      const w = ctx.createGain();
      if (song.adaptive && l > 0) {
        d.gain.value = w.gain.value = 0;
        this.lvl[l] = 0;
      }
      d.connect(this.out);
      w.connect(this.wout);
      this.dry.push(d);
      this.wet.push(w);
    }
    this.t0 = at + 0.1 - (song.bars * 4 * 60) / song.bpm;
  }

  stop(at: number) {
    for (const g of [this.out, this.wout]) g.gain.setTargetAtTime(0, at, 0.4);
    setTimeout(() => {
      this.out.disconnect();
      this.wout.disconnect();
    }, 4000);
  }

  /** Intensité du jeu (0 à 1) : ouvre la couche de tension puis celle de poursuite. */
  setIntensity(x: number, now: number) {
    if (!this.song.adaptive) return;
    const want = [1, Math.min(1, Math.max(0, (x - 0.12) / 0.35)), x >= 0.95 ? 1 : 0];
    for (let l = 1; l < 3; l++) {
      if (Math.abs(want[l] - this.lvl[l]) < 0.02) continue;
      this.lvl[l] = want[l];
      for (const g of [this.dry[l], this.wet[l]]) g.gain.setTargetAtTime(want[l], now, l === 2 ? 0.25 : 0.9);
    }
  }

  pump(until: number) {
    const spb = 60 / this.song.bpm;
    const sw = this.song.swing;
    const map = (b: number) => {
      const k = Math.floor(b);
      const f = b - k;
      return k + (f <= 0.5 ? f * 2 * sw : sw + (f - 0.5) * 2 * (1 - sw));
    };
    for (;;) {
      if (this.idx >= this.evs.length) {
        this.t0 += this.song.bars * 4 * spb;
        this.pass++;
        this.evs = this.song.build(this.pass, prng(this.seed + this.pass * 7919)).sort((a, b) => a.t - b.t);
        this.idx = 0;
      }
      const e = this.evs[this.idx];
      const at = this.t0 + map(e.t) * spb;
      if (at > until) return;
      this.idx++;
      // Après un gel de l'onglet, on saute les notes en retard plutôt que de les jouer en rafale.
      if (at < this.ctx.currentTime - 0.05) continue;
      // Couche coupée : inutile de faire calculer des notes inaudibles.
      if (this.lvl[e.l] === 0) continue;
      const human = e.i === 'kick' || e.i === 'bass' ? 0.003 : 0.008;
      const t = Math.max(this.ctx.currentTime, at + (Math.random() - 0.5) * human);
      this.voice(e, t, Math.max(0.05, (map(e.t + e.d) - map(e.t)) * spb), e.v * (0.92 + Math.random() * 0.16));
    }
  }

  private bus(e: Ev): AudioNode {
    const key = `${e.l}${e.i}`;
    let b = this.buses.get(key);
    if (!b) {
      const m = MIX[e.i];
      const g = this.ctx.createGain();
      g.gain.value = m.g;
      const p = this.ctx.createStereoPanner();
      p.pan.value = m.pan;
      const s = this.ctx.createGain();
      s.gain.value = m.rev;
      g.connect(p);
      p.connect(this.dry[e.l]);
      p.connect(s);
      s.connect(this.wet[e.l]);
      this.buses.set(key, g);
      b = g;
    }
    return b;
  }

  /** Enveloppe : attaque linéaire, décroissance vers sus, relâchement à end. */
  private env(t: number, peak: number, att: number, sus: number, dec: number, end: number, rel: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + att);
    g.gain.setTargetAtTime(sus, t + att, dec);
    g.gain.setTargetAtTime(0, Math.max(end, t + att + 0.001), rel);
    return g;
  }

  private osc(type: OscillatorType, f: number, t: number, stop: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.start(t);
    o.stop(stop);
    return o;
  }

  private filter(type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  private voice(e: Ev, t: number, d: number, v: number) {
    const out = this.bus(e);
    const c = this.ctx;
    const end = t + d;
    switch (e.i) {
      case 'bass': {
        // Contrebasse pizzicato : attaque légèrement haute, harmoniques du pincement qui s'éteignent vite.
        // (Gains automatisés plutôt qu'un filtre automatisé : bien moins coûteux.)
        const f = mtof(e.n[0]);
        const stop = end + 0.4;
        const tri = this.osc('triangle', f, t, stop);
        const saw = this.osc('sawtooth', f, t, t + 0.5);
        for (const o of [tri, saw]) {
          o.frequency.setValueAtTime(f * 1.012, t);
          o.frequency.setTargetAtTime(f, t, 0.03);
        }
        const sg = c.createGain();
        sg.gain.setValueAtTime(0.5, t);
        sg.gain.setTargetAtTime(0, t, 0.06);
        const lp = this.filter('lowpass', 500 + 1100 * v, 0.9);
        const g = this.env(t, 0.5 * v, 0.006, 0.17 * v, 0.28, end, 0.07);
        saw.connect(sg).connect(lp).connect(g);
        tri.connect(g).connect(out);
        break;
      }
      case 'rhodes': {
        // Piano électrique : synthèse FM (rapport 1:1) + « tine » métallique à l'attaque.
        for (const n of e.n) {
          const f = mtof(n);
          const dec = 1.7 * Math.pow(2, -(n - 60) / 24);
          const stop = end + 0.8;
          const car = this.osc('sine', f, t, stop);
          const mod = this.osc('sine', f, t, stop);
          const mg = c.createGain();
          mg.gain.setValueAtTime(f * (0.5 + 1.6 * v), t);
          mg.gain.setTargetAtTime(f * 0.12, t, 0.3);
          const tine = this.osc('sine', f * 14, t, t + 0.2);
          const tg = c.createGain();
          tg.gain.setValueAtTime(f * 0.7 * v, t);
          tg.gain.setTargetAtTime(0, t, 0.012);
          mod.connect(mg).connect(car.frequency);
          tine.connect(tg).connect(car.frequency);
          const g = this.env(t, (0.13 * v) / Math.sqrt(e.n.length / 2), 0.004, 0, dec, end, 0.13);
          car.connect(g).connect(out);
        }
        break;
      }
      case 'vibes': {
        // Vibraphone : fondamentale + partiels à 4× et 10×, trémolo du moteur.
        const f = mtof(e.n[0]);
        const stop = end + 2;
        const g = this.env(t, 0.2 * v, 0.002, 0, 1.3, end + 0.3, 0.3);
        this.osc('sine', f, t, stop).connect(g);
        for (const [k, a, tau] of [[3.98, 0.3, 0.1], [9.9, 0.12, 0.025]]) {
          const pg = c.createGain();
          pg.gain.setValueAtTime(a, t);
          pg.gain.setTargetAtTime(0, t, tau);
          this.osc('sine', f * k, t, t + tau * 8).connect(pg).connect(g);
        }
        // Trémolo du moteur discret et lent : à fond, il fait « hall d'hôtel ».
        const trem = c.createGain();
        trem.gain.value = 0.88;
        const lfo = this.osc('sine', 4.1, t, stop);
        const lg = c.createGain();
        lg.gain.value = 0.12;
        lfo.connect(lg).connect(trem.gain);
        g.connect(trem).connect(out);
        break;
      }
      case 'horn':
      case 'tpt': {
        // Trompette (bouchée « harmon » ou ouverte) : scoop à l'attaque, vibrato retardé, souffle.
        const bright = e.i === 'tpt';
        const f = mtof(e.n[0]);
        const stop = end + 0.4;
        const o = this.osc('sawtooth', f, t, stop);
        o.detune.setValueAtTime(-70, t);
        o.detune.setTargetAtTime(0, t, 0.03);
        if (d > 0.35) {
          const lfo = this.osc('sine', 5.3, t, stop);
          const lg = c.createGain();
          lg.gain.setValueAtTime(0, t);
          lg.gain.linearRampToValueAtTime(0, t + 0.22);
          lg.gain.linearRampToValueAtTime(16, end);
          lfo.connect(lg).connect(o.detune);
        }
        const hp = this.filter('highpass', bright ? 250 : 420);
        const pk = this.filter('peaking', bright ? 2200 : 1500, 1.3);
        pk.gain.value = bright ? 3 : 8;
        const lp = this.filter('lowpass', 600);
        lp.frequency.setTargetAtTime((bright ? 3600 : 2200) * (0.6 + 0.4 * v), t, 0.03);
        const g = this.env(t, (bright ? 0.13 : 0.15) * v, 0.03, (bright ? 0.1 : 0.11) * v, 0.25, end - 0.02, 0.05);
        o.connect(hp).connect(pk).connect(lp).connect(g).connect(out);
        const src = c.createBufferSource();
        src.buffer = this.kit.noise;
        src.loop = true;
        const bp = this.filter('bandpass', bright ? 2600 : 1800, 1);
        const ng = this.env(t, 0.03 * v, 0.02, 0.004 * v, 0.06, end, 0.05);
        src.connect(bp).connect(ng).connect(out);
        src.start(t, Math.random());
        src.stop(stop);
        break;
      }
      case 'brass': {
        // Section de cuivres : deux dents-de-scie désaccordées par note, filtre qui s'ouvre.
        const lp = this.filter('lowpass', 500, 1);
        lp.frequency.setTargetAtTime(1300 + 2400 * v, t, 0.02);
        lp.frequency.setTargetAtTime(1100, t + 0.08, 0.15);
        const g = this.env(t, 0.1 * v, 0.014, 0.07 * v, 0.2, end, 0.07);
        e.n.forEach((n, k) => {
          const o = this.osc('sawtooth', mtof(n), t, end + 0.5);
          o.detune.value = k % 2 ? 9 : -9;
          o.connect(lp);
        });
        const k = c.createGain();
        k.gain.value = 1 / e.n.length;
        lp.connect(k).connect(g).connect(out);
        break;
      }
      case 'pad': {
        // Nappe de cordes : dents-de-scie désaccordées, attaque lente.
        const lp = this.filter('lowpass', 850, 0.5);
        const g = this.env(t, 0.06 * v, 1.1, 0.06 * v, 1, end, 0.5);
        e.n.forEach((n, k) => {
          const o = this.osc('sawtooth', mtof(n), t, end + 3);
          o.detune.value = k % 2 ? 7 : -7;
          o.connect(lp);
        });
        const k = c.createGain();
        k.gain.value = 1 / e.n.length;
        lp.connect(k).connect(g).connect(out);
        break;
      }
      case 'ride':
        this.hit(this.kit.metal, t, 0.14 * v, 0.001, 0.38, this.filter('highpass', 3200), out);
        break;
      case 'hat':
        this.hit(this.kit.metal, t, 0.09 * v, 0.001, 0.028, this.filter('highpass', 7800), out);
        break;
      case 'chick':
        this.hit(this.kit.metal, t, 0.07 * v, 0.004, 0.04, this.filter('bandpass', 6200, 1.2), out);
        break;
      case 'brush':
        this.hit(this.kit.noise, t, 0.05 * v, 0.07, 0.14, this.filter('bandpass', 3200, 0.6), out);
        break;
      case 'snare': {
        this.hit(this.kit.noise, t, 0.3 * v, 0.001, 0.07, this.filter('bandpass', 1900, 0.9), out);
        const o = this.osc('triangle', 190, t, t + 0.3);
        o.frequency.setTargetAtTime(160, t, 0.03);
        o.connect(this.env(t, 0.22 * v, 0.001, 0, 0.04, t + 0.2, 0.02)).connect(out);
        break;
      }
      case 'rim':
        this.hit(this.kit.noise, t, 0.4 * v, 0.001, 0.012, this.filter('bandpass', 1800, 5), out);
        this.osc('sine', 1050, t, t + 0.1).connect(this.env(t, 0.15 * v, 0.001, 0, 0.01, t + 0.05, 0.01)).connect(out);
        break;
      case 'kick': {
        const o = this.osc('sine', 110, t, t + 0.6);
        o.frequency.setTargetAtTime(47, t, 0.035);
        o.connect(this.env(t, 0.8 * v, 0.002, 0, 0.13, t + 0.4, 0.05)).connect(out);
        break;
      }
    }
  }

  /** Coup de percussion joué depuis un tampon filtré. */
  private hit(buf: AudioBuffer, t: number, peak: number, att: number, tau: number, f: BiquadFilterNode, out: AudioNode) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(f).connect(this.env(t, peak, att, 0, tau, t + tau * 8, tau)).connect(out);
    src.start(t, Math.random() * 0.4);
    src.stop(t + tau * 9 + att);
  }
}

/** Orchestre : un morceau à la fois, avec fondu enchaîné entre les morceaux. */
export class Music {
  private kit: Kit;
  private player: Player | null = null;

  constructor(
    private ctx: BaseAudioContext,
    dest: AudioNode,
  ) {
    this.kit = new Kit(ctx, dest);
  }

  play(track: Track | null, at = this.ctx.currentTime) {
    this.player?.stop(at);
    this.player = track ? new Player(this.ctx, this.kit, SONGS[track], at) : null;
  }

  /** Planifie les notes jusqu'à until (secondes, horloge audio). */
  pump(until: number, intensity: number) {
    this.player?.setIntensity(intensity, this.ctx.currentTime);
    this.player?.pump(until);
  }
}
