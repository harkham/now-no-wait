// Instance de casse côté serveur : arbitre l'état dynamique (objets, mécanismes, arrestations)
// d'un groupe de cambrioleurs dans un bâtiment. Les dispositifs de sécurité sont déterministes
// (fonctions du temps) et la détection est calculée par chaque client pour lui-même.
import {
  ALARM_DURATION,
  EMP_CHARGES,
  ESCAPE_TIME,
  EMP_DURATION,
  FREE_TIME,
  IMMUNITY_TIME,
  INTERACT_RANGE,
  RESPAWN_TIME,
  TERMINAL_ACTIVE,
  TERMINAL_HACK,
  VAULT_TIME,
} from '../shared/constants';
import { cloneLevel } from '../shared/level';
import { ALL_LAYERS, deviceLayer, empCharges, POWER_COOLDOWN, POWER_TIME } from '../shared/roles';
import type { HeistEvent, HeistInfo, HeistPlayerInfo, HeistResult, HeistSnap, PlayerStats, S2C } from '../shared/protocol';
import { AGILE_MULT, GHOST_TIME, LOCKPICK_TIME, RUNNER_TALENT, SPRINT_TIME, type Skill } from '../shared/talents';
import { emptyDyn, type Dyn, type Level } from '../shared/types';
import { World } from '../shared/world';

interface HP {
  info: HeistPlayerInfo;
  x: number;
  y: number;
  a: number;
  m: number;
  s: number;
  st: number;
  arrestedAt: number;
  rt: number;
  carry: string | null;
  emp: number;
  act: { target: string; p: number } | null;
  immuneUntil: number;
  /** fin du Sprint et du Fantôme (0 : pas encore utilisé) */
  sk: [number, number];
  stats: PlayerStats;
}

interface Item {
  id: string;
  k: 'diamond' | 'valuable';
  type: number;
  x: number;
  y: number;
  c: string | null;
  sec: boolean;
}

export interface HeistOpts {
  id: string;
  mode: 'real' | 'test';
  level: Level;
  levelName: string;
  team: number;
  startAt: number;
  duration: number;
  players: HeistPlayerInfo[];
  /** opérateurs restés au van (ils guident et utilisent leurs pouvoirs) */
  operators?: HeistPlayerInfo[];
  version: number;
  /** couches de sécurité visibles par joueur (rôles) ; par défaut, tout est visible */
  layers?: Record<string, number>;
  hints?: HeistInfo['hints'];
  send: (ids: string[], msg: S2C) => void;
  onEnd: (h: HeistInstance) => void;
}

const REPLAY_DT = 0.25;

export class HeistInstance {
  id: string;
  mode: 'real' | 'test';
  level: Level;
  world: World;
  levelName: string;
  team: number;
  startAt: number;
  duration: number;
  version: number;
  players = new Map<string, HP>();
  spectators = new Set<string>();
  items: Item[] = [];
  dyn: Dyn = emptyDyn();
  levers: Record<string, boolean> = {};
  terms: Record<string, number> = {};
  vaultProgress = 0;
  keys = new Set<number>();
  pickedCards = new Set<string>();
  done = 0;
  endT = 0;
  vaultOpened = false;
  /** arrivée de la police après le perçage du coffre (0 avant) */
  escapeUntil = 0;
  police = false;
  diamondTouched = false;
  /** couches de sécurité visibles par joueur (rôles, vrais casses uniquement) */
  layers: Record<string, number> = {};
  operators = new Map<string, { info: HeistPlayerInfo; cd: number; stats: PlayerStats }>();
  /** pouvoirs actifs : dispositif → fin de l'effet */
  powers: Record<string, number> = {};
  hints: HeistInfo['hints'];
  private send: HeistOpts['send'];
  private onEnd: HeistOpts['onEnd'];
  private lastT = 0;
  private replayFrames: number[][] = [];
  private replayIds: string[] = [];
  private replayEvents: [number, HeistEvent][] = [];
  private nextFrameT = 0;
  private spawnIdx = 0;
  private ended = false;

  constructor(o: HeistOpts) {
    this.id = o.id;
    this.mode = o.mode;
    this.level = cloneLevel(o.level);
    this.world = new World(this.level);
    this.levelName = o.levelName;
    this.team = o.team;
    this.startAt = o.startAt;
    this.duration = o.duration;
    this.version = o.version;
    this.send = o.send;
    this.onEnd = o.onEnd;
    const v = this.world.vault;
    this.items.push({ id: 'diamond', k: 'diamond', type: 0, x: v.x + 1, y: v.y + 1, c: null, sec: false });
    for (const o of this.world.valuables) this.items.push({ id: o.id, k: 'valuable', type: o.type, x: o.x + 0.5, y: o.y + 0.5, c: null, sec: false });
    // Portes à badge sans badge correspondant : ouvertes d'office.
    const colors = new Set(this.world.keycards.map((k) => k.color));
    for (const d of this.world.lockdoors) if (!colors.has(d.color)) this.dyn.unlocked[d.id] = true;
    for (const l of this.world.levers) this.levers[l.o.id] = false;
    this.layers = { ...o.layers };
    this.hints = o.hints;
    for (const op of o.operators ?? []) this.operators.set(op.id, { info: op, cd: 0, stats: newStats() });
    for (const p of o.players) this.addPlayer(p);
  }

  get t(): number {
    return (Date.now() - this.startAt) / 1000;
  }

  /** Joueurs partis (test) : on garde leur état pour qu'un retour ne remette rien à zéro. */
  private departed = new Map<string, HP>();

  addPlayer(info: HeistPlayerInfo) {
    if (this.players.has(info.id)) return;
    const back = this.departed.get(info.id);
    if (back) {
      this.departed.delete(info.id);
      this.players.set(info.id, back);
      return;
    }
    const [x, y] = this.world.entry.spawns[this.spawnIdx++ % this.world.entry.spawns.length];
    this.layers[info.id] ??= ALL_LAYERS;
    this.players.set(info.id, {
      info,
      x,
      y,
      a: -Math.PI / 2,
      m: 0,
      s: 0,
      st: 0,
      arrestedAt: 0,
      rt: 0,
      carry: null,
      emp: empCharges(this.layers[info.id], EMP_CHARGES),
      act: null,
      immuneUntil: 0,
      sk: [0, 0],
      stats: newStats(),
    });
    if (!this.replayIds.includes(info.id)) this.replayIds.push(info.id);
  }

  private offline = new Set<string>();

  playerOffline(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.offline.add(id);
    p.act = null;
    p.m = 0;
    this.dropCarry(p);
  }

  playerOnline(id: string) {
    this.offline.delete(id);
  }

  removePlayer(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.dropCarry(p);
    p.act = null;
    this.players.delete(id);
    this.departed.set(id, p);
  }

  info(role: 'robber' | 'operator' | 'spectator'): HeistInfo {
    return {
      id: this.id,
      mode: this.mode,
      level: this.level,
      team: this.team,
      levelName: this.levelName,
      startAt: this.startAt,
      duration: this.duration,
      players: [...this.players.values()].map((p) => p.info),
      operators: [...this.operators.values()].map((o) => o.info),
      role,
      version: this.version,
      layers: this.layers,
      hints: this.hints,
    };
  }

  audience(): string[] {
    return [...this.players.keys(), ...this.operators.keys(), ...this.spectators];
  }

  private emit(ev: HeistEvent) {
    const t = Math.max(0, this.t);
    this.replayEvents.push([Math.round(t * 100) / 100, ev]);
    this.send(this.audience(), { t: 'hev', h: this.id, ev });
  }

  private deny(p: HP, msg: string) {
    this.send([p.info.id], { t: 'hev', h: this.id, ev: { k: 'deny', id: p.info.id, msg } });
  }

  private running(): boolean {
    return !this.done && this.t >= 0;
  }

  // ── Messages des joueurs ───────────────────────────────────
  onPos(id: string, x: number, y: number, a: number, m: number, s: number) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0) return;
    if (![x, y, a, s].every(Number.isFinite)) return;
    const d = Math.hypot(x - p.x, y - p.y);
    if (d > 4) return; // téléportation suspecte : ignorée
    p.stats.dist += d;
    p.x = x;
    p.y = y;
    p.a = a;
    p.m = m ? 1 : 0;
    p.s = Math.max(0, Math.min(1, s));
    this.checkExtraction(p);
  }

  onAct(id: string, target: string | null) {
    const p = this.players.get(id);
    if (!p) return;
    if (!target) {
      p.act = null;
      return;
    }
    if (!this.running() || p.st !== 0) return;
    const pt = this.targetPoint(target);
    if (!pt) return;
    if (Math.hypot(pt.x - p.x, pt.y - p.y) > pt.r + 0.45) return;
    const t = this.t;
    // Actions instantanées
    const kc = this.world.keycards.find((k) => k.id === target);
    if (kc) {
      if (this.pickedCards.has(kc.id)) return;
      this.keys.add(kc.color);
      this.pickedCards.add(kc.id);
      this.emit({ k: 'key', id, color: kc.color });
      return;
    }
    const item = this.items.find((i) => i.id === target);
    if (item) {
      if (item.sec || item.c) return;
      if (item.k === 'diamond' && !this.dyn.vaultOpen) return;
      if (p.carry) return this.deny(p, 'Mains pleines — lâchez d’abord ce que vous portez (G)');
      item.c = id;
      p.carry = item.id;
      if (item.k === 'diamond') this.diamondTouched = true;
      this.emit({ k: 'pick', id, item: item.id, kind: item.k });
      return;
    }
    const lever = this.world.levers.find((l) => l.o.id === target);
    if (lever) {
      this.levers[target] = !this.levers[target];
      this.emit({ k: 'lever', id, lever: target, on: this.levers[target] });
      this.updateChannels(t);
      return;
    }
    const door = this.world.lockdoors.find((d) => d.id === target);
    if (door) {
      if (this.dyn.unlocked[door.id]) return;
      if (!this.keys.has(door.color)) {
        // Crochetage : sans badge, la porte s'ouvre lentement.
        if (lvl(p) >= RUNNER_TALENT.lockpick) p.act = { target, p: 0 };
        else this.deny(p, 'Il vous faut le badge de cette couleur');
        return;
      }
      this.dyn.unlocked[door.id] = true;
      this.emit({ k: 'unlock', id, door: door.id });
      return;
    }
    // Actions maintenues
    if (target === 'vault') {
      if (this.dyn.vaultOpen) return;
      p.act = { target, p: this.vaultProgress };
      return;
    }
    const term = this.world.terminals.find((tt) => tt.id === target);
    if (term) {
      if ((this.terms[term.id] ?? -1) > t) return;
      p.act = { target, p: 0 };
      return;
    }
    const mate = this.players.get(target);
    if (mate && mate.st === 1 && mate !== p) {
      p.act = { target, p: 0 };
      return;
    }
  }

  onDrop(id: string) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0) return;
    this.dropCarry(p);
  }

  /** Talent du Coureur à usage unique : Sprint ou Fantôme. */
  onSkill(id: string, skill: Skill) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0 || (skill !== 'sprint' && skill !== 'ghost')) return;
    const i = skill === 'sprint' ? 0 : 1;
    if (p.sk[i] || lvl(p) < RUNNER_TALENT[skill]) return;
    p.sk[i] = this.t + (skill === 'sprint' ? SPRINT_TIME : GHOST_TIME);
    this.emit({ k: 'skill', id, skill, until: p.sk[i] });
  }

  onEmp(id: string) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0 || p.emp <= 0) return;
    p.emp--;
    p.stats.emps++;
    const t = this.t;
    this.dyn.emps.push({ x: p.x, y: p.y, t0: t, t1: t + EMP_DURATION });
    this.emit({ k: 'emp', id, x: p.x, y: p.y });
  }

  /** Pouvoir d'opérateur sur un dispositif de sa couche (caméra, laser, grille, garde). */
  onPower(id: string, target: string) {
    const op = this.operators.get(id);
    if (!op || !this.running()) return;
    const t = this.t;
    if (t < op.cd) return;
    const o = this.level.objects.find((x) => x.id === target);
    const layer = deviceLayer(o?.kind);
    if (!o || !layer || !(this.layers[id] & layer)) return;
    this.powers[o.id] = t + POWER_TIME[o.kind];
    op.cd = t + POWER_COOLDOWN;
    op.stats.powers++;
    this.updatePowers(t);
    this.emit({ k: 'power', id, target: o.id, kind: o.kind, until: this.powers[o.id] });
  }

  private updatePowers(t: number) {
    const ovr: Record<string, true> = {};
    for (const [k, until] of Object.entries(this.powers)) {
      if (until > t) ovr[k] = true;
      else delete this.powers[k];
    }
    this.dyn.ovr = ovr;
  }

  onCaught(id: string, by: string) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0) return;
    const t = this.t;
    if (t < p.immuneUntil) return;
    p.st = 1;
    p.arrestedAt = t;
    p.rt = t + RESPAWN_TIME;
    p.act = null;
    p.m = 0;
    p.s = 1;
    p.stats.arrests++;
    const layer = deviceLayer(this.level.objects.find((o) => o.id === by)?.kind);
    if (layer && !(this.layers[id] & layer)) p.stats.blind++;
    this.dropCarry(p);
    this.addAlarm(t);
    this.emit({ k: 'arrest', id, by: String(by).slice(0, 40), x: p.x, y: p.y });
    // Plus personne de libre : tout le monde repart vite du van.
    if ([...this.players.values()].every((q) => q.st === 1)) for (const q of this.players.values()) q.rt = Math.min(q.rt, t + 2.5);
  }

  // ── Mécanique ─────────────────────────────────────────────
  private addAlarm(t: number, duration = ALARM_DURATION) {
    const last = this.dyn.alarms[this.dyn.alarms.length - 1];
    if (last && t <= last[1]) last[1] = Math.max(last[1], t + duration);
    else this.dyn.alarms.push([t, t + duration]);
  }

  private dropCarry(p: HP) {
    if (!p.carry) return;
    const item = this.items.find((i) => i.id === p.carry);
    p.carry = null;
    if (!item) return;
    item.c = null;
    item.x = p.x;
    item.y = p.y;
    this.emit({ k: 'dropped', id: p.info.id, item: item.id });
  }

  private checkExtraction(p: HP) {
    if (!p.carry || !this.world.isOutside(p.x, p.y)) return;
    const item = this.items.find((i) => i.id === p.carry);
    p.carry = null;
    if (!item) return;
    item.c = null;
    item.sec = true;
    item.x = this.world.entry.van.x;
    item.y = this.world.entry.van.y;
    p.stats.secured++;
    this.emit({ k: 'secure', id: p.info.id, item: item.id, kind: item.k });
    if (item.k === 'diamond') this.finish(true);
  }

  targetPoint(target: string): { x: number; y: number; r: number } | null {
    const w = this.world;
    if (target === 'vault') return { x: w.vault.x + 1, y: w.vault.y + 1, r: INTERACT_RANGE + 0.75 };
    const item = this.items.find((i) => i.id === target);
    if (item) {
      if (item.k === 'diamond' && !item.c && item.x === w.vault.x + 1 && item.y === w.vault.y + 1)
        return { x: item.x, y: item.y, r: INTERACT_RANGE + 0.75 };
      return { x: item.x, y: item.y, r: INTERACT_RANGE };
    }
    const kc = w.keycards.find((k) => k.id === target);
    if (kc) return { x: kc.x + 0.5, y: kc.y + 0.5, r: INTERACT_RANGE };
    const lv = w.levers.find((l) => l.o.id === target);
    if (lv) return { x: lv.ix, y: lv.iy, r: INTERACT_RANGE };
    const tm = w.terminals.find((l) => l.id === target);
    if (tm) return { x: tm.x + 0.5, y: tm.y + 0.5, r: INTERACT_RANGE + 0.2 };
    const ld = w.lockdoors.find((l) => l.id === target);
    if (ld) return { x: ld.x + 0.5, y: ld.y + 0.5, r: INTERACT_RANGE + 0.3 };
    const mate = this.players.get(target);
    if (mate) return { x: mate.x, y: mate.y, r: INTERACT_RANGE };
    return null;
  }

  private updateChannels(t: number) {
    const ch = [false, false, false];
    const guardPoses = this.world.guards.map((g) => this.world.guardPose(g, t, this.dyn));
    for (const pl of this.world.plates) {
      const cx = pl.x + 0.5,
        cy = pl.y + 0.5;
      let pressed = false;
      for (const p of this.players.values())
        if (!this.offline.has(p.info.id) && Math.abs(p.x - cx) < 0.5 && Math.abs(p.y - cy) < 0.5) pressed = true;
      for (const g of guardPoses) if (Math.abs(g.x - cx) < 0.5 && Math.abs(g.y - cy) < 0.5) pressed = true;
      if (pressed) ch[pl.channel] = true;
    }
    for (const l of this.world.levers) if (this.levers[l.o.id]) ch[l.o.channel] = true;
    for (const tm of this.world.terminals) if ((this.terms[tm.id] ?? -1) > t) ch[tm.channel] = true;
    this.dyn.ch = ch;
  }

  tick() {
    const t = this.t;
    const dt = Math.max(0, Math.min(0.2, t - this.lastT));
    this.lastT = t;
    if (this.running()) {
      this.updateChannels(t);
      this.updatePowers(t);
      // Coffre : progression partagée.
      let drillers = 0,
        agile = false;
      for (const p of this.players.values()) {
        if (p.st !== 0 || !p.act) continue;
        const pt = this.targetPoint(p.act.target);
        if (!pt || Math.hypot(pt.x - p.x, pt.y - p.y) > pt.r + 0.5) {
          p.act = null;
          continue;
        }
        if (p.act.target === 'vault') {
          drillers++;
          if (lvl(p) >= RUNNER_TALENT.agile) agile = true;
        }
      }
      if (drillers > 0 && !this.dyn.vaultOpen) {
        this.vaultProgress = Math.min(1, this.vaultProgress + (dt / VAULT_TIME) * (drillers >= 2 ? 1.8 : 1) * (agile ? AGILE_MULT : 1));
        if (this.vaultProgress >= 1) {
          this.dyn.vaultOpen = true;
          this.vaultOpened = true;
          // Alarme jusqu'à l'arrivée de la police : les gardes sont en alerte.
          this.escapeUntil = t + ESCAPE_TIME;
          this.addAlarm(t, ESCAPE_TIME);
          const by = [...this.players.values()].find((p) => p.act?.target === 'vault');
          for (const p of this.players.values()) if (p.act?.target === 'vault') p.act = null;
          this.emit({ k: 'vault', by: by?.info.id ?? '' });
        }
      }
      for (const p of this.players.values()) {
        if (!p.act) continue;
        if (p.act.target === 'vault') {
          p.act.p = this.vaultProgress;
          continue;
        }
        const term = this.world.terminals.find((tm) => tm.id === p.act!.target);
        if (term) {
          p.act.p += dt / TERMINAL_HACK;
          if (p.act.p >= 1) {
            this.terms[term.id] = t + TERMINAL_ACTIVE;
            p.act = null;
            p.stats.hacks++;
            this.emit({ k: 'hack', id: p.info.id, terminal: term.id });
            this.updateChannels(t);
          }
          continue;
        }
        const door = this.world.lockdoors.find((d) => d.id === p.act!.target);
        if (door) {
          if (this.dyn.unlocked[door.id]) {
            p.act = null;
            continue;
          }
          p.act.p += dt / LOCKPICK_TIME;
          if (p.act.p >= 1) {
            this.dyn.unlocked[door.id] = true;
            p.act = null;
            this.emit({ k: 'unlock', id: p.info.id, door: door.id });
          }
          continue;
        }
        const mate = this.players.get(p.act.target);
        if (mate) {
          if (mate.st !== 1) {
            p.act = null;
            continue;
          }
          p.act.p += dt / FREE_TIME;
          if (p.act.p >= 1) {
            mate.st = 0;
            mate.s = 0;
            mate.immuneUntil = t + IMMUNITY_TIME;
            p.act = null;
            p.stats.frees++;
            this.emit({ k: 'free', id: mate.info.id, by: p.info.id });
          }
        }
      }
      // Retour au van des arrêtés.
      for (const p of this.players.values()) {
        if (p.st === 1 && t >= p.rt) {
          const [x, y] = this.world.entry.spawns[this.spawnIdx++ % this.world.entry.spawns.length];
          p.st = 0;
          p.s = 0;
          p.x = x;
          p.y = y;
          p.immuneUntil = t + IMMUNITY_TIME;
          this.emit({ k: 'respawn', id: p.info.id, x, y });
        }
      }
      if (this.escapeUntil && t >= this.escapeUntil) {
        this.police = true;
        this.finish(false);
      }
      if (t >= this.duration) this.finish(false);
    }
    // Enregistrement de la rediffusion.
    if (t >= 0 && !this.ended && t >= this.nextFrameT) {
      this.nextFrameT = t + REPLAY_DT;
      const f: number[] = [];
      for (const id of this.replayIds) {
        const p = this.players.get(id);
        if (!p) {
          f.push(-1, -1, 0, 0);
          continue;
        }
        const it = p.carry ? this.items.find((i) => i.id === p.carry) : null;
        f.push(Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, p.st, it ? (it.k === 'diamond' ? 1 : 2) : 0);
      }
      this.replayFrames.push(f);
    }
    const aud = this.audience();
    if (aud.length) this.send(aud, { t: 'snap', h: this.id, s: this.snapshot() });
  }

  finish(success: boolean) {
    if (this.done) return;
    this.done = success ? 1 : 2;
    this.endT = Math.min(this.duration, Math.max(0, this.t));
    for (const p of this.players.values()) p.act = null;
    this.emit({ k: 'end', success });
    this.ended = true;
    this.onEnd(this);
  }

  snapshot(): HeistSnap {
    const t = this.t;
    const unl = Object.keys(this.dyn.unlocked);
    // Élagage des IEM terminées depuis longtemps.
    this.dyn.emps = this.dyn.emps.filter((e) => e.t1 > t - 2);
    return {
      t,
      p: [...this.players.values()].map((p) => ({
        id: p.info.id,
        x: Math.round(p.x * 1000) / 1000,
        y: Math.round(p.y * 1000) / 1000,
        a: Math.round(p.a * 100) / 100,
        m: p.m,
        s: Math.round(p.s * 100) / 100,
        st: p.st,
        c: p.carry,
        e: p.emp,
        act: p.act ? { target: p.act.target, p: Math.round(p.act.p * 1000) / 1000 } : null,
        rt: p.rt,
        on: !this.offline.has(p.info.id),
        sk: p.sk,
      })),
      items: this.items.map((i) => ({ id: i.id, k: i.k, type: i.type, x: i.x, y: i.y, c: i.c, sec: i.sec })),
      ch: this.dyn.ch,
      lev: this.levers,
      term: this.terms,
      vault: this.vaultProgress,
      vo: this.dyn.vaultOpen,
      keys: [...this.keys],
      kc: [...this.pickedCards],
      unl,
      emps: this.dyn.emps,
      alarms: this.dyn.alarms,
      loot: { d: this.items.some((i) => i.k === 'diamond' && i.sec), v: this.items.filter((i) => i.k === 'valuable' && i.sec).length },
      done: this.done,
      esc: this.escapeUntil,
      pw: this.powers,
      cd: Object.fromEntries([...this.operators.entries()].map(([id, o]) => [id, o.cd])),
    };
  }

  result(): HeistResult {
    const stats: Record<string, PlayerStats> = {};
    for (const p of this.players.values()) stats[p.info.id] = p.stats;
    for (const [id, o] of this.operators) stats[id] = o.stats;
    return {
      success: this.done === 1,
      time: this.done ? this.endT : this.duration,
      diamond: this.items.some((i) => i.k === 'diamond' && i.sec),
      valuables: this.items.filter((i) => i.k === 'valuable' && i.sec).length,
      vaultOpened: this.vaultOpened,
      diamondTouched: this.diamondTouched,
      police: this.police,
      arrests: [...this.players.values()].reduce((a, p) => a + p.stats.arrests, 0),
      stats,
      replay: { dt: REPLAY_DT, ids: this.replayIds, frames: this.replayFrames, events: this.replayEvents },
    };
  }
}

/** Niveau du joueur à son poste (0 hors partie, par exemple en test de plan). */
function lvl(p: HP): number {
  return p.info.lvl ?? 0;
}

function newStats(): PlayerStats {
  return { arrests: 0, frees: 0, secured: 0, emps: 0, dist: 0, hacks: 0, blind: 0, powers: 0 };
}
