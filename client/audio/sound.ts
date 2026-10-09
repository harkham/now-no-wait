// Sons synthétisés (Web Audio) : effets et musique procédurale « jazz de cambriole ».

import type { Horn, VehicleId } from '../../shared/cosmetics';
import { VEHICLES } from '../../shared/cosmetics';
import { Music, type Track } from './music';

const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Sol sous les pas (sons différents). */
export type Floor = 'wood' | 'marble' | 'carpet' | 'tile' | 'concrete' | 'street' | 'puddle';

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
  musicVol = loadNum('ct.music', 0.38);
  private band!: Music;
  private track: Track | null = null;
  private seqTimer = 0;
  private drillNodes: { stop: () => void } | null = null;
  private whine: { osc: OscillatorNode; gain: GainNode } | null = null;
  private lastStep = 0;
  intensity = 0;
  /** ambiance du casse : boucles de bruit et de bourdonnement, et l'endroit qu'elles décrivent */
  private amb: { street: GainNode; streetLp: BiquadFilterNode; rain: GainNode; rainLp: BiquadFilterNode; hum: GainNode } | null = null;
  private ambKey = '';
  private nextBeat = 0;
  private nextZap = 0;
  private nextChirp = 0;
  private nextHoot = 0;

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
    this.band = new Music(this.ctx, this.mus);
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
  /** Un pas, selon le sol : bois, marbre, moquette, carrelage, béton, trottoir (flaque s'il pleut). */
  step(carry = false, floor: Floor = 'street') {
    const now = performance.now();
    if (now - this.lastStep < 120) return;
    this.lastStep = now;
    const g = carry ? 0.8 : 1;
    switch (floor) {
      case 'wood':
        this.noise(0.05, { type: 'bandpass', freq: 520 + Math.random() * 80, q: 2, gain: 0.05 * g });
        this.tone(170, 0.05, { type: 'triangle', gain: 0.05 * g });
        break;
      case 'marble':
        this.noise(0.03, { type: 'highpass', freq: 2600, gain: 0.05 * g });
        this.tone(1250 + Math.random() * 150, 0.025, { type: 'sine', gain: 0.02 * g });
        break;
      case 'carpet':
        this.noise(0.07, { type: 'lowpass', freq: 320, gain: 0.035 * g });
        break;
      case 'tile':
        this.noise(0.035, { type: 'bandpass', freq: 950 + Math.random() * 150, q: 2.5, gain: 0.05 * g });
        break;
      case 'concrete':
        this.noise(0.05, { type: 'bandpass', freq: 420, q: 1, gain: 0.05 * g });
        break;
      case 'puddle':
        this.noise(0.09, { type: 'bandpass', freq: 1500 + Math.random() * 400, q: 0.8, gain: 0.045 * g });
        this.noise(0.04, { type: 'highpass', freq: 4500, gain: 0.03 * g, when: (this.ctx?.currentTime ?? 0) + 0.03 });
        break;
      default:
        this.noise(0.05, { type: 'bandpass', freq: carry ? 260 : 380 + Math.random() * 120, q: 1.2, gain: 0.045 });
    }
  }

  /**
   * Ambiance du casse, en fondu : la rue dehors (circulation lointaine, pluie), étouffée dans le bâtiment et au van ;
   * dans le bâtiment, le bourdonnement des néons (sauf panne de courant). `null` : silence.
   */
  ambience(where: 'street' | 'inside' | 'van' | null, o: { rain?: boolean; dark?: boolean; day?: boolean } = {}) {
    // (la nuit : une chouette, de loin en loin, dehors)
    const c = this.ctx;
    if (!c) return;
    const key = `${where}|${o.rain}|${o.dark}|${o.day}`;
    if (!this.amb) {
      const loop = (filter: BiquadFilterType, freq: number) => {
        const src = c.createBufferSource();
        src.buffer = this.noiseBuf;
        src.loop = true;
        const f = c.createBiquadFilter();
        f.type = filter;
        f.frequency.value = freq;
        const g = c.createGain();
        g.gain.value = 0;
        src.connect(f);
        f.connect(g);
        g.connect(this.sfx);
        src.start();
        return { f, g };
      };
      const street = loop('lowpass', 260);
      // Pluie : un souffle doux (passe-bande grave), pas un sifflement ; une houle lente pour qu'il vive
      const rain = loop('lowpass', 1800);
      const rainHp = c.createBiquadFilter();
      rainHp.type = 'highpass';
      rainHp.frequency.value = 350;
      rain.f.disconnect();
      rain.f.connect(rainHp);
      const swell = c.createGain();
      rainHp.connect(swell);
      swell.connect(rain.g);
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.09;
      const depth = c.createGain();
      depth.gain.value = 0.3;
      lfo.connect(depth);
      depth.connect(swell.gain);
      lfo.start();
      // Néons : 100 Hz et son harmonique, à peine audibles
      const hum = c.createGain();
      hum.gain.value = 0;
      for (const [f, gv] of [
        [100, 1],
        [200, 0.5],
        [300, 0.2],
      ]) {
        const osc = c.createOscillator();
        osc.frequency.value = f;
        const g = c.createGain();
        g.gain.value = gv;
        osc.connect(g);
        g.connect(hum);
        osc.start();
      }
      hum.connect(this.sfx);
      this.amb = { street: street.g, streetLp: street.f, rain: rain.g, rainLp: rain.f, hum };
    }
    // Des étincelles de néon fatigué, de temps en temps ; de jour, des oiseaux dans la rue
    const now = c.currentTime;
    if (o.day && where === 'street' && !o.rain && now > this.nextChirp) {
      this.nextChirp = now + 2.5 + Math.random() * 6;
      const base = 2600 + Math.random() * 1400;
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) this.tone(base * (1 + (Math.random() - 0.5) * 0.2), 0.07 + Math.random() * 0.05, { type: 'sine', gain: 0.018, to: base * 1.35, when: now + i * 0.11 });
    }
    if (!o.day && where === 'street' && !o.rain && now > this.nextHoot) {
      // Hou-hou lointain, étouffé : deux notes douces, rarement
      this.nextHoot = now + 28 + Math.random() * 45;
      const f = 300 + Math.random() * 60;
      this.tone(f, 0.32, { type: 'sine', gain: 0.012, attack: 0.08, lp: 700, to: f * 0.94 });
      this.tone(f * 0.9, 0.42, { type: 'sine', gain: 0.011, attack: 0.1, lp: 700, to: f * 0.84, when: now + 0.5 });
    }
    if (where === 'inside' && !o.dark && now > this.nextZap) {
      this.nextZap = now + 4 + Math.random() * 7;
      this.noise(0.05, { type: 'highpass', freq: 5000, gain: 0.015 });
      this.noise(0.03, { type: 'highpass', freq: 6000, gain: 0.012, when: now + 0.07 });
    }
    if (key === this.ambKey) return;
    this.ambKey = key;
    const a = this.amb;
    const out = where === 'street';
    const set = (p: AudioParam, v: number) => p.setTargetAtTime(v, now, 0.4);
    set(a.street.gain, where === null ? 0 : out ? (o.day ? 0.06 : 0.05) : 0.018);
    set(a.streetLp.frequency, out ? (o.day ? 900 : 420) : 180);
    set(a.rain.gain, where === null || !o.rain ? 0 : out ? 0.022 : 0.007);
    set(a.rainLp.frequency, out ? 1800 : 600);
    set(a.hum.gain, where === 'inside' && !o.dark ? 0.0035 : where === 'van' ? 0.002 : 0);
  }

  /** Battement de cœur : il s'entend et s'accélère avec le soupçon (0 : rien). À appeler à chaque image. */
  heartbeat(level: number) {
    const c = this.ctx;
    if (!c || level < 0.15) return;
    const now = c.currentTime;
    if (now < this.nextBeat) return;
    this.nextBeat = now + 60 / (70 + level * 90);
    const g = 0.12 + level * 0.18;
    this.tone(62, 0.12, { type: 'sine', gain: g, to: 40 });
    this.tone(58, 0.1, { type: 'sine', gain: g * 0.7, to: 38, when: now + 0.18 });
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
  /** Sirène de l'alarme ; `pan` (-1 à 1) : elle vient de ce côté (là où sonne le gyrophare). */
  alarm(pan = 0) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.sfx);
    for (let i = 0; i < 8; i++) this.tone(i % 2 ? 660 : 880, 0.26, { type: 'sawtooth', gain: 0.05, lp: 2200, when: t + i * 0.25, attack: 0.02, dest: p });
  }
  caught() {
    const t = this.ctx?.currentTime ?? 0;
    this.noise(0.25, { type: 'bandpass', freq: 1800, q: 0.8, gain: 0.2 });
    this.tone(330, 0.3, { type: 'sawtooth', gain: 0.08, to: 250, lp: 1400, when: t + 0.05 });
    this.tone(250, 0.55, { type: 'sawtooth', gain: 0.08, to: 150, lp: 1200, when: t + 0.35 });
  }
  /** Coup de couteau : la lame fend l'air, frotte le métal, puis s'enfonce (impact sourd et mat). */
  stab() {
    const t = this.ctx?.currentTime ?? 0;
    this.noise(0.12, { type: 'highpass', freq: 2500, to: 6000, gain: 0.1, attack: 0.06 });
    this.tone(3400, 0.08, { type: 'sine', gain: 0.03, to: 2600, when: t + 0.04 });
    this.noise(0.1, { type: 'lowpass', freq: 700, to: 250, gain: 0.35, when: t + 0.12 });
    this.tone(120, 0.16, { type: 'sine', gain: 0.25, to: 55, when: t + 0.12 });
  }
  freed() {
    const t = this.ctx?.currentTime ?? 0;
    [67, 71, 74, 79].forEach((n, i) => this.tone(mtof(n), 0.2, { type: 'triangle', gain: 0.09, when: t + i * 0.06 }));
  }
  whistle() {
    const t = this.ctx?.currentTime ?? 0;
    this.tone(2100, 0.16, { type: 'sine', gain: 0.1, to: 2800 });
    this.tone(2800, 0.32, { type: 'sine', gain: 0.1, to: 2000, when: t + 0.17 });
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
  /** Le van démarre en trombe (moteur, pneus, un coup de klaxon selon le véhicule) ; deux secondes plus tard, la sirène de police passe. */
  getaway(vehicle: VehicleId = 'van') {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const horn = VEHICLES[vehicle]?.horn ?? 'none';
    if (horn !== 'reverse') this.horn(horn, t + 0.4);
    this.tone(45, 0.4, { type: 'sawtooth', gain: 0.1, lp: 300, to: 60 });
    this.tone(60, 2.2, { type: 'sawtooth', gain: 0.14, lp: 700, to: 190, when: t + 0.3, attack: 0.08 });
    this.tone(90, 2.2, { type: 'square', gain: 0.04, lp: 500, to: 260, when: t + 0.3, attack: 0.08 });
    this.noise(0.6, { type: 'bandpass', freq: 2600, q: 6, gain: 0.12, when: t + 0.3, to: 1800 });
    // La voiture entre à gauche 2,6 s après le départ et passe au centre de l'écran vers 3,7 s.
    this.siren(t + 2.2, t + 3.7, t + 5.6);
  }

  /** Le van arrive : moteur qui approche et rétrograde, coup de frein, moteur coupé, portières. Et le klaxon du véhicule. */
  arrival(vehicle: VehicleId = 'van') {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const horn = VEHICLES[vehicle]?.horn ?? 'none';
    // Le carillon joue pendant toute l'approche, le bip de recul pendant la manœuvre, les autres une fois à l'arrêt.
    this.horn(horn, horn === 'chime' ? t + 0.1 : horn === 'reverse' ? t + 0.8 : t + 2.3);
    this.tone(170, 2.3, { type: 'sawtooth', gain: 0.13, lp: 650, to: 55, attack: 1.1 });
    this.tone(260, 2.3, { type: 'square', gain: 0.035, lp: 480, to: 80, attack: 1.1 });
    this.noise(0.55, { type: 'bandpass', freq: 3300, q: 7, gain: 0.09, when: t + 1.55, to: 2500, attack: 0.05 });
    this.tone(42, 0.5, { type: 'sawtooth', gain: 0.08, lp: 200, when: t + 2.1, to: 30 });
    // Portière coulissante puis claquement.
    this.noise(0.35, { type: 'lowpass', freq: 900, gain: 0.08, when: t + 2.45, attack: 0.03 });
    this.noise(0.08, { type: 'lowpass', freq: 500, gain: 0.3, when: t + 2.85 });
    this.tone(90, 0.18, { type: 'sine', gain: 0.18, when: t + 2.85, to: 50 });
  }

  /** Le klaxon du véhicule de l'équipe (shared/cosmetics.ts), à l'instant `t`. */
  private horn(kind: Horn, t: number) {
    switch (kind) {
      case 'horn':
        // Deux coups de klaxon ordinaire, un accord de deux notes
        for (const at of [t, t + 0.3]) for (const f of [392, 494]) this.tone(f, 0.2, { type: 'sawtooth', gain: 0.06, lp: 1400, when: at, attack: 0.01 });
        return;
      case 'dixie': {
        // Klaxon musical à cinq trompes : les premières notes de « Dixie »
        const seq = [79, 76, 72, 72, 72, 74, 76, 77, 79, 79, 79, 76];
        seq.forEach((n, i) => this.tone(mtof(n), 0.16, { type: 'sawtooth', gain: 0.07, lp: 1800, when: t + i * 0.13, attack: 0.01 }));
        return;
      }
      case 'chime': {
        // Carillon de camion de glaces : « Frère Jacques », boîte à musique
        const seq = [72, 74, 76, 72, 72, 74, 76, 72, 76, 77, 79, 0, 76, 77, 79];
        seq.forEach((n, i) => {
          if (!n) return;
          this.tone(mtof(n + 12), 0.9, { type: 'triangle', gain: 0.05, when: t + i * 0.22, attack: 0.004 });
          this.tone(mtof(n + 24), 0.5, { type: 'sine', gain: 0.02, when: t + i * 0.22, attack: 0.004 });
        });
        return;
      }
      case 'bell':
        // Cloche de comptoir, deux coups
        for (const at of [t, t + 0.35]) {
          this.tone(2200, 1.1, { type: 'sine', gain: 0.07, when: at, attack: 0.003 });
          this.tone(3300, 0.5, { type: 'sine', gain: 0.03, when: at, attack: 0.003 });
        }
        return;
      case 'reverse':
        // Bip de recul, trois fois
        for (let i = 0; i < 3; i++) this.tone(1000, 0.22, { type: 'square', gain: 0.035, lp: 2500, when: t + i * 0.55, attack: 0.01 });
        return;
      case 'airhorn':
        // Trompe à air, deux notes graves qui se frottent
        this.tone(110, 0.9, { type: 'sawtooth', gain: 0.11, lp: 900, when: t, attack: 0.03 });
        this.tone(165, 0.9, { type: 'sawtooth', gain: 0.07, lp: 900, when: t, attack: 0.03 });
        this.tone(220, 0.9, { type: 'square', gain: 0.025, lp: 700, when: t, attack: 0.03 });
        return;
      case 'toll':
        // Un seul coup de glas, long
        this.tone(196, 2.6, { type: 'sine', gain: 0.12, when: t, attack: 0.004 });
        this.tone(392 * 1.01, 2.0, { type: 'sine', gain: 0.05, when: t, attack: 0.004 });
        this.tone(523, 1.2, { type: 'triangle', gain: 0.03, when: t, attack: 0.004 });
        this.tone(1175, 0.4, { type: 'sine', gain: 0.03, when: t, attack: 0.002 });
        return;
      case 'jazz':
        // Un accord de neuvième majeure, feutré
        [60, 64, 67, 71, 74].forEach((n, i) => this.tone(mtof(n), 0.9, { type: 'triangle', gain: 0.05, lp: 1800, when: t + i * 0.03, attack: 0.02 }));
        this.tone(mtof(48), 0.9, { type: 'sine', gain: 0.07, when: t, attack: 0.02 });
        return;
      default:
        return;
    }
  }

  /**
   * Sirène « deux-tons » de la police française (la 435 Hz / ré 580 Hz), timbre de trompe,
   * qui passe de gauche à droite : plus forte et plus aiguë en approchant (effet Doppler), plus grave en s'éloignant.
   */
  private siren(t0: number, mid: number, t1: number) {
    const c = this.ctx!;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.09, mid);
    g.gain.exponentialRampToValueAtTime(0.0001, t1);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2000;
    f.Q.value = 0.8;
    const pan = c.createStereoPanner();
    pan.pan.setValueAtTime(-0.9, t0);
    pan.pan.linearRampToValueAtTime(0.9, t1);
    f.connect(g);
    g.connect(pan);
    pan.connect(this.sfx);
    for (const [type, detune] of [
      ['square', 0],
      ['sawtooth', 7],
    ] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.detune.value = detune;
      for (let k = 0, s = t0; s < t1; k++, s += 0.42) {
        const doppler = s < mid - 0.15 ? 1.04 : s > mid + 0.15 ? 0.95 : 1;
        o.frequency.setValueAtTime((k % 2 ? 580 : 435) * doppler, s);
      }
      o.connect(f);
      o.start(t0);
      o.stop(t1 + 0.05);
    }
  }
  /** Entrée dans le jeu depuis l'écran-titre : coup sourd, souffle qui monte, accord en or. */
  intro() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    this.tone(62, 1.6, { type: 'sine', gain: 0.4, to: 32 });
    this.noise(0.9, { type: 'bandpass', freq: 400, q: 0.7, gain: 0.08, to: 5200, attack: 0.5 });
    this.noise(0.08, { type: 'highpass', freq: 3000, gain: 0.12, when: t + 0.02 });
    [50, 57, 62, 65, 69, 74].forEach((n, i) => this.tone(mtof(n), 2.2, { type: i < 2 ? 'triangle' : 'sine', gain: i < 2 ? 0.09 : 0.05, when: t + 0.12 + i * 0.05, attack: 0.04 }));
  }
  fail() {
    const t = this.ctx?.currentTime ?? 0;
    [67, 63, 60, 55].forEach((n, i) => this.tone(mtof(n), 0.4, { type: 'triangle', gain: 0.09, when: t + i * 0.18 }));
  }
  /** Scanner du van : un « ping » discret à chaque tour du faisceau. */
  sonar() {
    this.tone(1480, 0.45, { type: 'sine', gain: 0.03, to: 1240 });
  }
  /** Voix d'un complice (entraînement) : une suite de petites syllabes, selon la réplique ; à la radio, grésillée. */
  voice(text: string, radio = false) {
    const c = this.ctx;
    if (!c) return;
    const t0 = c.currentTime;
    const letters = text.replace(/[^a-zà-ÿ]/gi, '');
    const n = Math.min(14, Math.max(3, Math.round(letters.length / 4)));
    const start = radio ? t0 + 0.08 : t0;
    if (radio) this.noise(0.09, { type: 'bandpass', freq: 2200, q: 1.2, gain: 0.05, when: t0 });
    for (let i = 0; i < n; i++) {
      const code = letters.charCodeAt((i * 4) % Math.max(1, letters.length)) || 97;
      const f = 440 + (code % 7) * 38;
      this.tone(f, 0.06, { type: radio ? 'square' : 'triangle', gain: radio ? 0.025 : 0.05, when: start + i * 0.07, to: f * 0.92, lp: radio ? 1600 : undefined });
    }
    if (radio) this.noise(0.07, { type: 'bandpass', freq: 1800, q: 1.2, gain: 0.04, when: start + n * 0.07 });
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
  /** Change de morceau (fondu enchaîné). L'intensité (0 à 1) est remise à zéro. */
  music(track: Track | null) {
    if (track === this.track) return;
    this.track = track;
    this.intensity = 0;
    clearInterval(this.seqTimer);
    const c = this.ctx;
    if (!c) return;
    this.band.play(track);
    if (track) this.seqTimer = window.setInterval(() => this.band.pump(c.currentTime + 0.3, this.intensity), 50);
  }
}

export const sound = new Sound();
