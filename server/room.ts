// Salle de jeu : lobby, phases (conception → casse → résultats), édition collaborative, tests.
import type { WebSocket } from 'ws';
import { DEFAULT_SETTINGS, SETTING_CHOICES, TEAMS } from '../shared/constants';
import { applyEdit, type EditOp } from '../shared/edit';
import { cloneLevel, createBaseLevel } from '../shared/level';
import { presetLevel, PRESET_SPECS } from '../shared/presets';
import type { C2S, Phase, RoomState, RoundResult, S2C, Settings, TeamRoundResult } from '../shared/protocol';
import { scoreHeist } from '../shared/scoring';
import type { Level } from '../shared/types';
import { HeistInstance } from './heist';

export interface SPlayer {
  id: string;
  session: string;
  name: string;
  look: number;
  team: number;
  ws: WebSocket | null;
  ready: boolean;
  lastSeen: number;
}

interface TeamState {
  level: Level;
  version: number;
  validated: number;
  levelName: string;
  preset?: string;
}

const DEBUG = process.env.CT_DEBUG === '1';
const BRIEFING_MS = DEBUG ? 3000 : 7000;
const TEST_COUNTDOWN_MS = 2500;
const ROUND_END_DELAY = 4500;

function freshTeam(i: number): TeamState {
  return { level: createBaseLevel(), version: 1, validated: -1, levelName: `QG des ${TEAMS[i].short}` };
}

export class Room {
  code: string;
  players = new Map<string, SPlayer>();
  hostId = '';
  phase: Phase = 'lobby';
  round = 0;
  settings: Settings = { ...DEFAULT_SETTINGS };
  phaseEndsAt = 0;
  teams: TeamState[] = [freshTeam(0), freshTeam(1)];
  heists: HeistInstance[] = [];
  tests: (HeistInstance | null)[] = [null, null];
  history: RoundResult[] = [];
  scores = [0, 0];
  solo = false;
  emptySince = 0;
  private hid = 0;
  private roundEndAt = 0;
  private pid = 0;

  constructor(code: string) {
    this.code = code;
  }

  // ── Connexions ────────────────────────────────────────────
  join(session: string, name: string, look: number, ws: WebSocket): SPlayer | string {
    let p = [...this.players.values()].find((q) => q.session === session);
    if (p) {
      if (p.ws && p.ws !== ws) {
        try {
          p.ws.close(4000, 'remplacé');
        } catch {}
      }
      p.ws = ws;
      p.name = name || p.name;
      p.lastSeen = Date.now();
    } else {
      if (this.phase !== 'lobby') return 'La partie a déjà commencé';
      if (this.players.size >= 12) return 'La salle est pleine';
      const counts = [0, 1].map((t) => [...this.players.values()].filter((q) => q.team === t).length);
      p = {
        id: 'P' + ++this.pid + Math.random().toString(36).slice(2, 6),
        session,
        name,
        look,
        team: counts[0] <= counts[1] ? 0 : 1,
        ws,
        ready: false,
        lastSeen: Date.now(),
      };
      this.players.set(p.id, p);
    }
    if (!this.hostId || !this.players.get(this.hostId)?.ws) this.hostId = p.id;
    this.emptySince = 0;
    this.instanceOf(p.id)?.playerOnline(p.id);
    this.send(p.id, { t: 'welcome', you: p.id, room: this.state() });
    this.resync(p);
    this.broadcastRoom();
    return p;
  }

  /** Renvoie à un joueur (re)connecté tout ce dont il a besoin pour reprendre la partie. */
  private resync(p: SPlayer) {
    if (this.phase === 'design') {
      const tm = this.teams[p.team];
      this.send(p.id, { t: 'level', team: p.team, level: tm.level, version: tm.version });
      const test = this.tests[p.team];
      if (test) this.send(p.id, { t: 'heist', info: test.info(test.players.has(p.id) ? 'robber' : 'spectator', true) });
    }
    if (this.phase === 'heist') {
      const mine = this.heists.find((h) => h.players.has(p.id));
      if (mine) {
        this.send(p.id, { t: 'heist', info: mine.info('robber', this.validated(mine.target)) });
        if (mine.done) this.send(p.id, { t: 'hend', h: mine.id, result: mine.result(), mode: 'real', validated: this.validated(mine.target) });
      }
      const watching = this.heists.find((h) => h.spectators.has(p.id));
      if (watching) this.send(p.id, { t: 'heist', info: watching.info('spectator', this.validated(watching.target)) });
    }
    if (this.phase === 'results' || this.phase === 'final') {
      const last = this.history[this.history.length - 1];
      if (last) this.send(p.id, { t: 'round', result: last });
    }
  }

  disconnect(p: SPlayer, ws: WebSocket) {
    if (p.ws !== ws) return;
    p.ws = null;
    p.lastSeen = Date.now();
    if (this.phase === 'lobby') {
      this.players.delete(p.id);
    } else {
      const test = this.tests[p.team];
      if (test?.players.has(p.id)) this.leaveTest(p);
      this.instanceOf(p.id)?.playerOffline(p.id);
    }
    if (this.hostId === p.id) {
      const next = [...this.players.values()].find((q) => q.ws);
      this.hostId = next?.id ?? '';
    }
    if (![...this.players.values()].some((q) => q.ws)) this.emptySince = Date.now();
    this.broadcastRoom();
  }

  // ── Envoi ─────────────────────────────────────────────────
  send(id: string, msg: S2C) {
    const p = this.players.get(id);
    if (p?.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
  }

  sendMany(ids: string[], msg: S2C) {
    const data = JSON.stringify(msg);
    for (const id of ids) {
      const p = this.players.get(id);
      if (p?.ws && p.ws.readyState === 1) p.ws.send(data);
    }
  }

  sendTeam(team: number, msg: S2C, except?: string) {
    this.sendMany(
      this.members(team)
        .map((p) => p.id)
        .filter((id) => id !== except),
      msg,
    );
  }

  broadcast(msg: S2C) {
    this.sendMany([...this.players.keys()], msg);
  }

  members(team: number): SPlayer[] {
    return [...this.players.values()].filter((p) => p.team === team);
  }

  state(): RoomState {
    return {
      code: this.code,
      phase: this.phase,
      round: this.round,
      settings: this.settings,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        look: p.look,
        host: p.id === this.hostId,
        online: !!p.ws,
        ready: p.ready,
      })),
      phaseEndsAt: this.phaseEndsAt,
      teams: this.teams.map((t, i) => ({
        score: this.scores[i],
        validated: t.validated,
        version: t.version,
        testers: this.tests[i] ? [...this.tests[i]!.players.keys()] : [],
        levelName: t.levelName,
      })),
      history: this.history.map((r) => ({
        ...r,
        levels: [],
        teams: r.teams.map((t) => ({ ...t, heist: t.heist ? { ...t.heist, replay: { dt: 0, ids: [], frames: [], events: [] } } : null })),
      })),
      solo: this.solo,
    };
  }

  broadcastRoom() {
    this.broadcast({ t: 'room', room: this.state() });
  }

  validated(team: number): boolean {
    const t = this.teams[team];
    return t.validated === t.version;
  }

  // ── Messages ──────────────────────────────────────────────
  handle(p: SPlayer, m: C2S) {
    p.lastSeen = Date.now();
    switch (m.t) {
      case 'ping':
        this.send(p.id, { t: 'pong', c: m.c, s: Date.now() });
        return;
      case 'team':
        if (this.phase !== 'lobby' || (m.team !== 0 && m.team !== 1)) return;
        p.team = m.team;
        p.ready = false;
        this.broadcastRoom();
        return;
      case 'name':
        p.name = cleanName(m.name) || p.name;
        this.broadcastRoom();
        return;
      case 'look':
        p.look = Math.max(0, Math.min(7, m.look | 0));
        this.broadcastRoom();
        return;
      case 'settings': {
        if (p.id !== this.hostId || this.phase !== 'lobby') return;
        const s = m.settings ?? {};
        for (const k of Object.keys(SETTING_CHOICES) as (keyof Settings)[]) {
          const v = s[k];
          if (v !== undefined && (SETTING_CHOICES[k] as number[]).includes(v)) this.settings[k] = v;
          else if (DEBUG && typeof v === 'number' && v >= 1 && v <= 3600) this.settings[k] = v;
        }
        this.broadcastRoom();
        return;
      }
      case 'start':
        if (p.id !== this.hostId || this.phase !== 'lobby') return;
        this.startGame();
        return;
      case 'edit':
        // Le chargement d'un plan complet est réservé aux modèles (côté serveur).
        if (!m.op || typeof m.op !== 'object' || m.op.t === 'load') return;
        this.onEdit(p, m.op, Number(m.opId) || 0);
        return;
      case 'preset': {
        if (this.phase !== 'design') return;
        const level = m.key === 'vide' ? createBaseLevel() : PRESET_SPECS[m.key] ? presetLevel(m.key) : null;
        if (!level) return;
        this.onEdit(p, { t: 'load', level }, -1);
        this.sendTeam(p.team, { t: 'toast', msg: `${p.name} a chargé le modèle « ${m.key === 'vide' ? 'Terrain vierge' : PRESET_SPECS[m.key].name} »`, kind: 'info' });
        return;
      }
      case 'cursor':
        if (this.phase !== 'design') return;
        this.sendTeam(p.team, { t: 'cursor', id: p.id, x: +m.x || 0, y: +m.y || 0, tool: String(m.tool ?? '').slice(0, 16) }, p.id);
        return;
      case 'mark':
        this.sendTeam(p.team, { t: 'mark', id: p.id, x: +m.x || 0, y: +m.y || 0 });
        return;
      case 'ready':
        if (this.phase !== 'design' && this.phase !== 'results') return;
        p.ready = !!m.ready;
        this.broadcastRoom();
        this.checkReady();
        return;
      case 'test':
        if (this.phase !== 'design') return;
        if (m.action === 'leave') this.leaveTest(p);
        else this.joinTest(p);
        return;
      case 'pos':
        this.instanceOf(p.id)?.onPos(p.id, +m.x, +m.y, +m.a, m.m, +m.s);
        return;
      case 'act':
        this.instanceOf(p.id)?.onAct(p.id, m.target ? String(m.target) : null);
        return;
      case 'drop':
        this.instanceOf(p.id)?.onDrop(p.id);
        return;
      case 'emp':
        this.instanceOf(p.id)?.onEmp(p.id);
        return;
      case 'caught':
        this.instanceOf(p.id)?.onCaught(p.id, String(m.by ?? ''));
        return;
      case 'next':
        if (p.id !== this.hostId) return;
        if (this.phase === 'results') this.nextRound();
        return;
      case 'lobby':
        if (p.id !== this.hostId || (this.phase !== 'final' && this.phase !== 'results')) return;
        this.resetToLobby();
        return;
    }
  }

  private instanceOf(id: string): HeistInstance | undefined {
    for (const h of this.heists) if (h.players.has(id)) return h;
    for (const h of this.tests) if (h?.players.has(id)) return h;
    return undefined;
  }

  private onEdit(p: SPlayer, op: EditOp, opId: number) {
    if (this.phase !== 'design' || !op || typeof op !== 'object') return;
    const team = this.teams[p.team];
    let res;
    try {
      res = applyEdit(team.level, op, this.settings.budget);
    } catch (e) {
      console.error('edit error', e);
      res = { patch: null, error: 'Opération invalide' };
    }
    if (res.patch) {
      team.version++;
      this.sendTeam(p.team, { t: 'patch', team: p.team, patch: res.patch, version: team.version, by: p.id, opId });
      if (res.error) this.send(p.id, { t: 'toast', msg: res.error, kind: 'warn' });
      // La validation dépend de la version : on notifie l'équipe si elle devient caduque.
      if (team.validated === team.version - 1) this.broadcastRoom();
    } else {
      this.send(p.id, { t: 'reject', opId, msg: res.error ?? '' });
    }
  }

  // ── Déroulement ───────────────────────────────────────────
  private startGame() {
    const online = [...this.players.values()].filter((p) => p.ws);
    if (!online.length) return;
    const counts = [0, 1].map((t) => this.members(t).length);
    this.solo = counts[0] === 0 || counts[1] === 0;
    this.round = 1;
    this.scores = [0, 0];
    this.history = [];
    this.teams = [freshTeam(0), freshTeam(1)];
    if (this.solo) {
      const keys = Object.keys(PRESET_SPECS);
      this.setPresetOpponent(keys[Math.floor(Math.random() * keys.length)]);
    }
    this.startDesign();
  }

  private startDesign() {
    this.phase = 'design';
    this.phaseEndsAt = Date.now() + this.settings.designTime * 1000;
    this.heists = [];
    this.roundEndAt = 0;
    for (const p of this.players.values()) p.ready = false;
    if (this.solo && this.round > 1) {
      // Nouveau bâtiment adverse à chaque manche en solo.
      const keys = Object.keys(PRESET_SPECS);
      const empty = this.members(0).length === 0 ? 0 : 1;
      const cur = keys.indexOf(this.teams[empty].preset ?? keys[0]);
      this.setPresetOpponent(keys[(cur + 1) % keys.length]);
    }
    for (const t of [0, 1]) {
      const tm = this.teams[t];
      this.sendTeam(t, { t: 'level', team: t, level: tm.level, version: tm.version });
    }
    this.broadcastRoom();
  }

  private setPresetOpponent(key: string) {
    const empty = this.members(0).length === 0 ? 0 : 1;
    this.teams[empty] = { level: presetLevel(key), version: 1, validated: 1, levelName: PRESET_SPECS[key].name, preset: key };
  }

  private checkReady() {
    const online = [...this.players.values()].filter((p) => p.ws);
    if (!online.length || !online.every((p) => p.ready)) return;
    if (this.phase === 'design') {
      this.phaseEndsAt = Math.min(this.phaseEndsAt, Date.now() + 3000);
      this.broadcastRoom();
    } else if (this.phase === 'results') this.nextRound();
  }

  private endDesign() {
    for (const t of [0, 1]) {
      const test = this.tests[t];
      if (test) {
        this.tests[t] = null;
        test.finish(false);
      }
    }
    this.startHeist();
  }

  private startHeist() {
    const startAt = Date.now() + BRIEFING_MS;
    this.heists = [];
    for (const team of [0, 1]) {
      const robbers = this.members(team);
      if (!robbers.length) continue;
      const target = 1 - team;
      const h = this.makeHeist(team, target, robbers, startAt);
      this.heists.push(h);
      for (const p of robbers) if (!p.ws) h.playerOffline(p.id);
    }
    this.phase = 'heist';
    for (const h of this.heists) for (const id of h.players.keys()) this.send(id, { t: 'heist', info: h.info('robber', this.validated(h.target)) });
    this.phaseEndsAt = startAt + this.settings.heistTime * 1000;
    for (const p of this.players.values()) p.ready = false;
    this.broadcastRoom();
  }

  /** Crée l'instance de casse ; si le plan ciblé est inutilisable, on le remplace par un plan vierge. */
  private makeHeist(team: number, target: number, robbers: SPlayer[], startAt: number): HeistInstance {
    try {
      return this.newHeist(team, target, robbers, startAt);
    } catch (e) {
      console.error(`[salle ${this.code}] plan inutilisable, remplacé par un plan vierge`, e);
      this.teams[target] = { ...freshTeam(target), validated: -1 };
      return this.newHeist(team, target, robbers, startAt);
    }
  }

  private newHeist(team: number, target: number, robbers: SPlayer[], startAt: number): HeistInstance {
    return new HeistInstance({
      id: `h${this.round}-${team}-${++this.hid}`,
      mode: 'real',
      level: this.teams[target].level,
      team,
      target,
      startAt,
      duration: this.settings.heistTime,
      players: robbers.map((p) => ({ id: p.id, name: p.name, look: p.look, team: p.team })),
      version: this.teams[target].version,
      send: (ids, msg) => this.sendMany(ids, msg),
      onEnd: (inst) => this.onHeistEnd(inst),
      observers: () => this.members(target).map((p) => p.id),
    });
  }


  private onHeistEnd(h: HeistInstance) {
    if (h.mode === 'test') {
      const team = h.team;
      const tm = this.teams[team];
      const ok = h.done === 1 && h.version === tm.version;
      if (ok) tm.validated = h.version;
      this.sendMany([...h.players.keys(), ...h.spectators], { t: 'hend', h: h.id, result: h.result(), mode: 'test', validated: ok });
      if (h.done === 1) {
        const names = [...h.players.values()].map((p) => p.info.name).join(', ');
        this.sendTeam(team, {
          t: 'toast',
          msg: ok ? `Plan validé par ${names} !` : 'Casse réussi, mais le plan a changé depuis : relancez un test',
          kind: ok ? 'good' : 'warn',
        });
      }
      if (this.tests[team] === h) this.tests[team] = null;
      this.broadcastRoom();
      return;
    }
    this.sendMany(h.audience(), { t: 'hend', h: h.id, result: h.result(), mode: 'real', validated: this.validated(h.target) });
    // Les cambrioleurs qui ont fini regardent l'autre casse (leur propre bâtiment).
    for (const other of this.heists) {
      if (other === h || other.done) continue;
      for (const id of h.players.keys()) {
        other.spectators.add(id);
        this.send(id, { t: 'heist', info: other.info('spectator', this.validated(other.target)) });
      }
    }
    if (this.heists.every((x) => x.done)) this.roundEndAt = Date.now() + ROUND_END_DELAY;
  }

  private computeResults() {
    this.roundEndAt = 0;
    const teams: TeamRoundResult[] = [];
    const names: RoundResult['names'] = {};
    for (const p of this.players.values()) names[p.id] = { name: p.name, team: p.team, look: p.look };
    for (const team of [0, 1]) {
      const h = this.heists.find((x) => x.team === team);
      const target = 1 - team;
      const targetValidated = this.validated(target);
      const heist = h ? h.result() : null;
      const { lines, total } = scoreHeist(heist, this.settings.heistTime, targetValidated);
      teams.push({ team, target, played: !!h, heist, lines, total, targetValidated });
      this.scores[team] += total;
    }
    const result: RoundResult = {
      round: this.round,
      teams,
      levels: [cloneLevel(this.teams[0].level), cloneLevel(this.teams[1].level)],
      names,
    };
    this.history.push(result);
    this.heists = [];
    this.phase = 'results';
    this.phaseEndsAt = 0;
    for (const p of this.players.values()) p.ready = false;
    this.broadcast({ t: 'round', result });
    this.broadcastRoom();
  }

  private nextRound() {
    if (this.round < this.settings.rounds) {
      this.round++;
      // La validation reste acquise tant que le plan n'est pas modifié.
      this.startDesign();
    } else {
      this.phase = 'final';
      this.phaseEndsAt = 0;
      this.broadcastRoom();
    }
  }

  private resetToLobby() {
    this.phase = 'lobby';
    this.round = 0;
    this.scores = [0, 0];
    this.history = [];
    this.heists = [];
    this.tests = [null, null];
    this.teams = [freshTeam(0), freshTeam(1)];
    this.solo = false;
    this.phaseEndsAt = 0;
    for (const p of [...this.players.values()]) {
      p.ready = false;
      if (!p.ws) this.players.delete(p.id);
    }
    this.broadcastRoom();
  }

  // ── Tests de plan ─────────────────────────────────────────
  private maxTesters(team: number): number {
    if (this.solo) return Math.max(1, this.members(team).length);
    return Math.max(1, this.members(1 - team).length);
  }

  private joinTest(p: SPlayer) {
    const team = p.team;
    let test = this.tests[team];
    if (test?.players.has(p.id)) return;
    if (test) {
      if (test.players.size >= this.maxTesters(team)) {
        this.send(p.id, { t: 'toast', msg: `Test limité à ${this.maxTesters(team)} joueur(s) : la taille de l’équipe adverse`, kind: 'warn' });
        return;
      }
      test.spectators.delete(p.id);
      test.addPlayer({ id: p.id, name: p.name, look: p.look, team });
      this.send(p.id, { t: 'heist', info: test.info('robber', true) });
      this.broadcastRoom();
      return;
    }
    const tm = this.teams[team];
    test = new HeistInstance({
      id: `t${team}-${++this.hid}`,
      mode: 'test',
      level: tm.level,
      team,
      target: team,
      startAt: Date.now() + TEST_COUNTDOWN_MS,
      duration: this.settings.heistTime,
      players: [{ id: p.id, name: p.name, look: p.look, team }],
      version: tm.version,
      send: (ids, msg) => this.sendMany(ids, msg),
      onEnd: (inst) => this.onHeistEnd(inst),
    });
    this.tests[team] = test;
    for (const q of this.members(team)) if (q.id !== p.id) test.spectators.add(q.id);
    this.send(p.id, { t: 'heist', info: test.info('robber', true) });
    for (const id of test.spectators) this.send(id, { t: 'heist', info: test.info('spectator', true) });
    this.sendTeam(team, { t: 'toast', msg: `${p.name} teste le plan (v${tm.version})`, kind: 'info' }, p.id);
    this.broadcastRoom();
  }

  private leaveTest(p: SPlayer) {
    const test = this.tests[p.team];
    if (!test || !test.players.has(p.id)) return;
    test.removePlayer(p.id);
    test.spectators.add(p.id);
    if (test.players.size === 0) {
      this.tests[p.team] = null;
      test.finish(false);
    }
    this.broadcastRoom();
  }

  // ── Horloge ───────────────────────────────────────────────
  tick() {
    const now = Date.now();
    for (const h of this.heists) h.tick();
    for (const h of this.tests) h?.tick();
    if (this.phase === 'design' && now >= this.phaseEndsAt) this.endDesign();
    if (this.phase === 'heist') {
      if (now >= this.phaseEndsAt + 3000) for (const h of this.heists) if (!h.done) h.finish(false);
      if ((this.roundEndAt && now >= this.roundEndAt) || !this.heists.length) this.computeResults();
    }
  }
}

export function cleanName(s: unknown): string {
  return String(s ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 16);
}
