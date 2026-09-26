// Sons synthétisés (Web Audio) : effets et musique procédurale « jazz de cambriole ».

type Track = 'lobby' | 'design' | 'heist' | 'results' | null;

const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function loadNum(k: string, d: number): number {
  try {
    const v = localStorage.getItem(k);
    return v === null ? d : Number(v);
  } catch {
    return d;
  }
}

class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private mus!: GainNode;
  private noiseBuf!: AudioBuffer;
  sfxVol = loadNum('ct.sfx', 0.8);
  musicVol = loadNum('ct.music', 0.45);
  private track: Track = null;
  private seqTimer = 0;
  private seqStep = 0;
  private nextT = 0;
  private drillNodes: { stop: () => void } | null = null;
  private whine: { osc: OscillatorNode; gain: GainNode } | null = null;
  private lastStep = 0;
  intensity = 0;

  /** À appeler lors d'un geste utilisateur. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.sfx = this.ctx.createGain();
    this.mus = this.ctx.createGain();
    this.sfx.gain.value = this.sfxVol;
    this.mus.gain.value = this.musicVol;
    this.sfx.connect(this.master);
    this.mus.connect(this.master);
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 1.5;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    if (this.track) {
      const t = this.track;
      this.track = null;
      this.music(t);
    }
  }

  setSfx(v: number) {
    this.sfxVol = v;
    try {
      localStorage.setItem('ct.sfx', String(v));
    } catch {}
    if (this.ctx) this.sfx.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setMusic(v: number) {
    this.musicVol = v;
    try {
      localStorage.setItem('ct.music', String(v));
    } catch {}
    if (this.ctx) this.mus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  // ── Primitives ──────────────────────────────────────────
  private tone(freq: number, dur: number, o: { type?: OscillatorType; gain?: number; attack?: number; when?: number; to?: number; dest?: AudioNode; detune?: number; lp?: number } = {}) {
    const c = this.ctx;
    if (!c) return;
    const t = (o.when ?? c.currentTime) + 0.001;
    const osc = c.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = c.createGain();
    const peak = o.gain ?? 0.2;
    const att = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = osc;
    if (o.lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lp;
      osc.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(o.dest ?? this.sfx);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(dur: number, o: { type?: BiquadFilterType; freq?: number; q?: number; gain?: number; when?: number; to?: number; attack?: number; dest?: AudioNode } = {}) {
    const c = this.ctx;
    if (!c) return;
    const t = (o.when ?? c.currentTime) + 0.001;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.freq ?? 1000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    f.Q.value = o.q ?? 1;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain ?? 0.2, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(o.dest ?? this.sfx);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  // ── Interface ───────────────────────────────────────────
  click() {
    this.tone(1046, 0.06, { type: 'triangle', gain: 0.08 });
  }
  tick() {
    this.tone(1760, 0.03, { type: 'sine', gain: 0.04 });
  }
  place() {
    this.noise(0.06, { type: 'lowpass', freq: 900, gain: 0.25 });
    this.tone(160, 0.09, { type: 'sine', gain: 0.18, to: 90 });
  }
  paint() {
    this.noise(0.04, { type: 'bandpass', freq: 2400, q: 2, gain: 0.05 });
  }
  erase() {
    this.noise(0.12, { type: 'bandpass', freq: 3000, to: 600, q: 1.5, gain: 0.14 });
  }
  error() {
    this.tone(196, 0.12, { type: 'square', gain: 0.06, lp: 900 });
    this.tone(147, 0.16, { type: 'square', gain: 0.06, lp: 900, when: (this.ctx?.currentTime ?? 0) + 0.09 });
  }
  whoosh() {
    this.noise(0.45, { type: 'bandpass', freq: 300, to: 3000, q: 0.8, gain: 0.12, attack: 0.15 });
  }
  good() {
    const t = this.ctx?.currentTime ?? 0;
    [72, 76, 79].forEach((n, i) => this.tone(mtof(n), 0.25, { type: 'triangle', gain: 0.1, when: t + i * 0.07 }));
  }

  // ── Casse ───────────────────────────────────────────────
  step(carry = false) {
    const now = performance.now();
    if (now - this.lastStep < 120) return;
    this.lastStep = now;
    this.noise(0.05, { type: 'bandpass', freq: carry ? 260 : 380 + Math.random() * 120, q: 1.2, gain: 0.045 });
  }
  pickup() {
    const t = this.ctx?.currentTime ?? 0;
    [84, 88, 91, 96].forEach((n, i) => this.tone(mtof(n), 0.18, { type: 'sine', gain: 0.1, when: t + i * 0.05 }));
  }
  key() {
    this.tone(1760, 0.3, { type: 'sine', gain: 0.12 });
    this.tone(2637, 0.25, { type: 'sine', gain: 0.06 });
  }
  lever() {
    this.noise(0.08, { type: 'lowpass', freq: 700, gain: 0.3 });
    this.tone(110, 0.12, { type: 'triangle', gain: 0.2, to: 70 });
  }
  hackTick() {
    this.tone(1200 + Math.random() * 600, 0.025, { type: 'square', gain: 0.025, lp: 4000 });
  }
  hackDone() {
    const t = this.ctx?.currentTime ?? 0;
    [76, 83, 88].forEach((n, i) => this.tone(mtof(n), 0.12, { type: 'square', gain: 0.05, when: t + i * 0.06, lp: 3000 }));
  }
  unlockDoor() {
    this.tone(880, 0.08, { type: 'square', gain: 0.05, lp: 2500 });
    this.noise(0.1, { type: 'highpass', freq: 3000, gain: 0.08, when: (this.ctx?.currentTime ?? 0) + 0.06 });
  }
  drill(on: boolean) {
    const c = this.ctx;
    if (!c) return;
    if (on && !this.drillNodes) {
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 95;
      const lfo = c.createOscillator();
      lfo.frequency.value = 22;
      const lfoG = c.createGain();
      lfoG.gain.value = 0.04;
      const g = c.createGain();
      g.gain.value = 0.0001;
      g.gain.setTargetAtTime(0.06, c.currentTime, 0.05);
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1200;
      lfo.connect(lfoG);
      lfoG.connect(g.gain);
      osc.connect(f);
      f.connect(g);
      g.connect(this.sfx);
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const nf = c.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = 3200;
      nf.Q.value = 3;
      const ng = c.createGain();
      ng.gain.value = 0.035;
      src.connect(nf);
      nf.connect(ng);
      ng.connect(g);
      osc.start();
      lfo.start();
      src.start();
      this.drillNodes = {
        stop: () => {
          g.gain.setTargetAtTime(0.0001, c.currentTime, 0.04);
          setTimeout(() => {
            osc.stop();
            lfo.stop();
            src.stop();
          }, 200);
        },
      };
    } else if (!on && this.drillNodes) {
      this.drillNodes.stop();
      this.drillNodes = null;
    }
  }
  vaultOpen() {
    this.tone(70, 0.9, { type: 'sine', gain: 0.35, to: 40 });
    this.noise(0.5, { type: 'lowpass', freq: 400, gain: 0.3 });
    const t = this.ctx?.currentTime ?? 0;
    this.tone(220, 0.6, { type: 'sawtooth', gain: 0.04, to: 90, lp: 800, when: t + 0.1 });
    [79, 83, 86, 91].forEach((n, i) => this.tone(mtof(n), 0.6, { type: 'sine', gain: 0.08, when: t + 0.45 + i * 0.08 }));
  }
  alarm() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    for (let i = 0; i < 8; i++) this.tone(i % 2 ? 660 : 880, 0.26, { type: 'sawtooth', gain: 0.05, lp: 2200, when: t + i * 0.25, attack: 0.02 });
  }
  caught() {
    const t = this.ctx?.currentTime ?? 0;
    this.noise(0.25, { type: 'bandpass', freq: 1800, q: 0.8, gain: 0.2 });
    this.tone(330, 0.3, { type: 'sawtooth', gain: 0.08, to: 250, lp: 1400, when: t + 0.05 });
    this.tone(250, 0.55, { type: 'sawtooth', gain: 0.08, to: 150, lp: 1200, when: t + 0.35 });
  }
  freed() {
    const t = this.ctx?.currentTime ?? 0;
    [67, 71, 74, 79].forEach((n, i) => this.tone(mtof(n), 0.2, { type: 'triangle', gain: 0.09, when: t + i * 0.06 }));
  }
  emp() {
    this.tone(1400, 0.5, { type: 'sawtooth', gain: 0.08, to: 50, lp: 3000 });
    this.noise(0.5, { type: 'highpass', freq: 1500, gain: 0.12 });
    this.tone(55, 1.2, { type: 'sine', gain: 0.2 });
  }
  secure() {
    const t = this.ctx?.currentTime ?? 0;
    this.noise(0.05, { type: 'highpass', freq: 4000, gain: 0.2 });
    this.tone(2093, 0.5, { type: 'sine', gain: 0.12, when: t + 0.05 });
    this.tone(2637, 0.7, { type: 'sine', gain: 0.1, when: t + 0.12 });
  }
  success() {
    const t = this.ctx?.currentTime ?? 0;
    const seq = [60, 64, 67, 72, 76, 79, 84];
    seq.forEach((n, i) => this.tone(mtof(n), 0.35, { type: 'sawtooth', gain: 0.05, lp: 2400, when: t + i * 0.07 }));
    [60, 64, 67, 72].forEach((n) => this.tone(mtof(n), 1.4, { type: 'triangle', gain: 0.07, when: t + 0.55 }));
  }
  fail() {
    const t = this.ctx?.currentTime ?? 0;
    [67, 63, 60, 55].forEach((n, i) => this.tone(mtof(n), 0.4, { type: 'triangle', gain: 0.09, when: t + i * 0.18 }));
  }
  beep(high = false) {
    this.tone(high ? 988 : 659, high ? 0.5 : 0.18, { type: 'square', gain: 0.06, lp: 2500 });
  }
  /** Sifflement de suspicion continu (0 = silence). */
  suspicion(level: number) {
    const c = this.ctx;
    if (!c) return;
    if (!this.whine) {
      const osc = c.createOscillator();
      osc.type = 'sine';
      const g = c.createGain();
      g.gain.value = 0;
      osc.connect(g);
      g.connect(this.sfx);
      osc.start();
      this.whine = { osc, gain: g };
    }
    const now = c.currentTime;
    this.whine.osc.frequency.setTargetAtTime(420 + level * 700, now, 0.05);
    this.whine.gain.gain.setTargetAtTime(level > 0.02 ? 0.02 + level * 0.06 : 0, now, 0.06);
  }

  // ── Musique ─────────────────────────────────────────────
  music(track: Track) {
    if (track === this.track) return;
    this.track = track;
    this.seqStep = 0;
    clearInterval(this.seqTimer);
    if (!this.ctx || !track) return;
    this.nextT = this.ctx.currentTime + 0.1;
    this.seqTimer = window.setInterval(() => this.schedule(), 25);
  }

  private schedule() {
    const c = this.ctx;
    if (!c || !this.track) return;
    const song = SONGS[this.track];
    const spb = 60 / song.bpm / 4; // durée d'une double-croche
    while (this.nextT < c.currentTime + 0.15) {
      const s = this.seqStep;
      const swing = song.swing && s % 2 === 1 ? spb * 0.33 : 0;
      this.playStep(song, s, this.nextT + swing, spb);
      this.nextT += spb;
      this.seqStep++;
    }
  }

  private playStep(song: Song, s: number, t: number, spb: number) {
    const bar = Math.floor(s / 16) % song.chords.length;
    const pos = s % 16;
    const chord = song.chords[bar];
    const d = this.mus;
    // Basse
    const bn = song.bass(bar, pos, chord);
    if (bn !== null) this.tone(mtof(bn), spb * (song.bassLen ?? 3.5), { type: 'triangle', gain: 0.22, lp: 700, dest: d, attack: 0.01 });
    // Accords
    if (song.stabs.includes(pos))
      for (const n of chord.slice(1)) this.tone(mtof(n), spb * (song.stabLen ?? 3), { type: 'sine', gain: 0.045, dest: d, attack: 0.01, detune: (Math.random() - 0.5) * 8 });
    if (song.pad && pos === 0)
      for (const n of chord.slice(1)) this.tone(mtof(n - 12), spb * 16, { type: 'sawtooth', gain: 0.012, lp: 600, dest: d, attack: 0.6 });
    // Charleston / balais
    if (song.hats.includes(pos)) this.noise(0.035, { type: 'highpass', freq: 7000, gain: pos % 4 === 0 ? 0.05 : 0.03, when: t, dest: d });
    if (song.snare.includes(pos)) this.noise(0.12, { type: 'bandpass', freq: 1800, q: 0.7, gain: 0.07, when: t, dest: d });
    if (song.kick.includes(pos)) this.tone(110, 0.18, { type: 'sine', gain: 0.35, to: 40, when: t, dest: d });
    // Mélodie
    if (song.melody) {
      const mn = song.melody(bar, pos, chord, s);
      if (mn !== null) this.tone(mtof(mn), spb * 2.5, { type: 'triangle', gain: 0.05, dest: d, attack: 0.01, lp: 3000, when: t });
    }
  }
}

interface Song {
  bpm: number;
  swing: boolean;
  chords: number[][];
  bass: (bar: number, pos: number, chord: number[]) => number | null;
  bassLen?: number;
  stabs: number[];
  stabLen?: number;
  hats: number[];
  snare: number[];
  kick: number[];
  pad?: boolean;
  melody?: (bar: number, pos: number, chord: number[], s: number) => number | null;
}

// Accords : [basse, notes…] (MIDI)
const Dm9 = [38, 65, 69, 72, 76];
const Bbmaj7 = [34, 62, 65, 69, 74];
const Gm9 = [43, 65, 70, 74, 77];
const A7b9 = [45, 61, 67, 70, 73];

const walking = (bar: number, pos: number, chord: number[]) => {
  if (pos % 4 !== 0) return null;
  const r = chord[0];
  const steps = [0, 3, 7, 10];
  const k = pos / 4;
  return r + (bar % 2 ? [0, 7, 5, 4][k] : steps[k]);
};

const SONGS: Record<Exclude<Track, null>, Song> = {
  lobby: {
    bpm: 96,
    swing: true,
    chords: [Dm9, Bbmaj7, Gm9, A7b9],
    bass: walking,
    stabs: [6, 14],
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    snare: [4, 12],
    kick: [],
    melody: (bar, pos, chord, s) => {
      const pat = [null, null, 2, null, null, 3, null, 1, null, null, null, 2, null, 4, null, null];
      const k = pat[pos];
      if (k === null || (Math.floor(s / 64) % 2 === 0 && bar < 2)) return null;
      return chord[k] + 12;
    },
  },
  design: {
    bpm: 84,
    swing: true,
    chords: [Dm9, Gm9, Bbmaj7, A7b9],
    bass: (bar, pos, chord) => (pos === 0 ? chord[0] : pos === 10 ? chord[0] + 7 : null),
    bassLen: 6,
    stabs: [0, 7],
    stabLen: 5,
    hats: [2, 6, 10, 14],
    snare: [],
    kick: [],
    pad: true,
    melody: (bar, pos, chord, s) => {
      if (Math.floor(s / 64) % 2 === 0) return null;
      const pat = [4, null, null, 3, null, null, 2, null, null, null, 3, null, 1, null, null, null];
      const k = pat[pos];
      return k === null ? null : chord[k] + 12;
    },
  },
  heist: {
    bpm: 116,
    swing: false,
    chords: [Dm9, Dm9, Bbmaj7, A7b9],
    bass: (bar, pos, chord) => {
      const r = chord[0] === 34 ? 34 : chord[0] === 45 ? 33 : 38;
      const pat = [0, null, 0, 12, null, 0, 3, null, 0, null, 0, 12, 10, null, 7, null];
      const v = pat[pos];
      return v === null ? null : r + v;
    },
    bassLen: 1.6,
    stabs: [3, 11],
    stabLen: 1.2,
    hats: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    snare: [4, 12],
    kick: [0, 8, 10],
    pad: true,
  },
  results: {
    bpm: 104,
    swing: true,
    chords: [
      [41, 64, 69, 72, 76],
      [38, 65, 69, 72, 77],
      [43, 65, 70, 74, 77],
      [36, 64, 67, 70, 74],
    ],
    bass: walking,
    stabs: [2, 6, 10, 14],
    stabLen: 1.5,
    hats: [0, 2, 4, 6, 8, 10, 12, 14],
    snare: [4, 12],
    kick: [0, 8],
    melody: (bar, pos, chord) => {
      const pat = [null, 1, null, 2, null, 3, null, null, 4, null, 3, null, 2, null, null, null];
      const k = pat[pos];
      return k === null || bar % 2 === 1 ? null : chord[k] + 12;
    },
  },
};

export const sound = new Sound();
