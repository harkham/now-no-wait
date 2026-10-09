// Salle : soit une partie (salon → casse → résultats, toute l'équipe contre un niveau tout prêt),
// soit un Atelier (édition collaborative d'un plan, tests, sauvegarde sur le serveur).
import type { WebSocket } from 'ws';
import { COUNT_COOLDOWN, COUNT_TIME, CREW_NAME_MAX, DEFAULT_SETTINGS, HEIST_PACE, MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS, SETTING_CHOICES, SHOWER_HORIZON, VAN_ARRIVAL } from '../shared/constants';
import { applyEdit, type EditOp } from '../shared/edit';
import { cloneLevel, createBaseLevel } from '../shared/level';
import { CAMPAIGN, INITIATION, levelFeatures, presetHints, presetLevel, PRESET_SPECS, presetSeason, REQUIREMENTS, TESTBED } from '../shared/presets';
import { levelFeats } from '../shared/rules';
import { afterHeist, campaignLocked, looksUnlocked, type Progress } from '../shared/progress';
import { PING_KINDS, type C2S, type CatalogEntry, type HeistResult, type Phase, type PingKind, type RoomKind, type RoomState, type RoundResult, type S2C, type Settings, type XpGain } from '../shared/protocol';
import { postLayers, POSTS, RUNNER, type Post } from '../shared/roles';
import { TALENTS, type TalentId, canCarry, crewXp, defaultGadget, levelOf, levels, missing, reqText } from '../shared/talents';
import { fmtMoney, scoreHeist, STAKES } from '../shared/scoring';
import { TUTO_STAGES } from '../shared/tutorial';
import { eveningLevel, EVENINGS, isEveningPick, type EveningId, type EveningPick } from '../shared/evenings';
import { DEFAULT_WEATHER, isWeather, levelWeather, torchAllowed, type WeatherId } from '../shared/weather';
import { isSeason, levelSeason, showerWindows, type SeasonId } from '../shared/season';
import { DEFAULT_PAINT, DEFAULT_VEHICLE, ownedPaints, ownedVehicles, PAINTS_VAN, type PaintId, type VehicleId } from '../shared/cosmetics';
import { packFor, unpack, type GearId } from '../shared/gear';
import type { Level } from '../shared/types';
import { HeistInstance } from './heist';
import { deletePlan, getPlan, listPlans, savePlan, type SavedPlan } from './plans';
import { getProgress, setProgress } from './progress';
import { recordHeist } from './stats';

export interface SPlayer {
  id: string;
  /** un onglet : retrouve sa place en se reconnectant */
  session: string;
  /** le navigateur : porte la progression, partagée par tous ses onglets */
  profile: string;
  name: string;
  look: number;
  /** indice dans PLAYER_COLORS, unique dans la salle */
  color: number;
  ws: WebSocket | null;
  ready: boolean;
  lastSeen: number;
  dev: boolean;
  progress: Progress;
  /** poste choisi au salon, gardé toute la partie */
  post: Post;
  /** gadget choisi pour le prochain casse (un gadget du poste, à son niveau) ; absent : le plus haut débloqué */
  gadget?: TalentId;
}

interface PlanState {
  level: Level;
  version: number;
  validated: number;
  name: string;
}

const DEBUG = process.env.CT_DEBUG === '1';
/** Lancement d'un casse : juste le temps de l'arrivée du van (plus une marge pour le réseau). */
const START_DELAY_MS = VAN_ARRIVAL * 1000 + 500;
const TEST_COUNTDOWN_MS = 2500;
/** Délai avant les résultats : le temps de voir le van s'enfuir, la police aux trousses. */
const ROUND_END_DELAY = 6500;
const DEFAULT_LEVEL = `preset:${CAMPAIGN[0]}`;

function freshPlan(): PlanState {
  return { level: createBaseLevel(), version: 1, validated: -1, name: '' };
}

/** Catalogue des niveaux jouables : la campagne dans l'ordre, les plans de l'Atelier, puis le casse d'initiation. */
export function catalog(): CatalogEntry[] {
  return [
    ...CAMPAIGN.map((key, i) => ({ key: `preset:${key}`, name: PRESET_SPECS[key].name, n: i + 1, req: REQUIREMENTS[key], stake: STAKES[key], intro: PRESET_SPECS[key].intro, weather: PRESET_SPECS[key].weather, season: presetSeason(key), evening: PRESET_SPECS[key].evening, feats: levelFeats(presetLevel(key)) })),
    ...listPlans().map((p) => ({ key: `plan:${p.id}`, name: p.name, author: p.author, weather: p.level.weather, season: p.level.season, evening: p.level.evening })),
    { key: `preset:${TESTBED}`, name: PRESET_SPECS[TESTBED].name, note: 'Banc d’essai · toutes les mécaniques', feats: levelFeats(presetLevel(TESTBED)) },
    { key: `preset:${INITIATION}`, name: PRESET_SPECS[INITIATION].name, note: 'Hors campagne · tuto à 4' },
  ];
}

/** Supprimer un plan de l'Atelier : son auteur, ou le mode développeur. */
function canDelete(p: SPlayer, plan: SavedPlan): boolean {
  return p.dev || (!!plan.owner && plan.owner === p.profile);
}

function resolveLevel(key: string): { level: Level; name: string } | null {
  if (key.startsWith('preset:')) {
    const k = key.slice(7);
    return PRESET_SPECS[k] ? { level: presetLevel(k), name: PRESET_SPECS[k].name } : null;
  }
  if (key.startsWith('plan:')) {
    const p = getPlan(key.slice(5));
    return p ? { level: cloneLevel(p.level), name: p.name } : null;
  }
  return null;
}

export class Room {
  code: string;
  kind: RoomKind;
  players = new Map<string, SPlayer>();
  hostId = '';
  phase: Phase = 'lobby';
  round = 0;
  settings: Settings = { ...DEFAULT_SETTINGS };
  phaseEndsAt = 0;
  /** Atelier : plan en cours d'édition. */
  plan: PlanState = freshPlan();
  test: HeistInstance | null = null;
  /** Partie : niveau choisi, casse en cours, historique et butin cumulé. */
  levelKey = DEFAULT_LEVEL;
  heist: HeistInstance | null = null;
  history: RoundResult[] = [];
  score = 0;
  /** nom de l'équipe (l'hôte) */
  crewName = '';
  /** peinture du van (l'hôte, parmi les siennes) */
  vanPaint: PaintId = DEFAULT_PAINT;
  /** véhicule de l'équipe (l'hôte, parmi les siens) */
  vehicle: VehicleId = DEFAULT_VEHICLE;
  /** mode développeur : météo, saison et soirée forcées par l'hôte pour essayer un bâtiment autrement */
  override: { weather?: WeatherId; season?: SeasonId; evening?: EveningPick } = {};
  emptySince = 0;
  /** Entraînement lancé depuis l'accueil : un seul joueur, un rôle après l'autre. */
  tutorial: boolean;
  /** Entraînement : rôle en cours (indice dans TUTO_STAGES). */
  tutoStage = 0;
  /** Partie dissoute (l'hôte est parti) : plus aucun message n'est traité. */
  closed = false;
  private hid = 0;
  /** prochain compte à rebours permis (ms) */
  private countUntil = 0;
  private roundEndAt = 0;
  private pid = 0;

  constructor(code: string, kind: RoomKind = 'game', tutorial = false) {
    this.code = code;
    this.kind = kind;
    this.tutorial = tutorial;
    if (kind === 'atelier') this.phase = 'design';
    if (tutorial) {
      this.levelKey = `preset:${TUTO_STAGES[0].level}`;
    }
  }

  // ── Connexions ────────────────────────────────────────────
  join(session: string, name: string, look: number, ws: WebSocket, dev = false, profile = session, color = 0): SPlayer | string {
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
      p.dev = dev;
    } else {
      if (this.tutorial && this.players.size) return 'L’entraînement se joue seul';
      if (this.kind === 'atelier' && this.players.size) return 'L’Atelier se joue seul';
      if (this.kind === 'game' && this.phase !== 'lobby') return 'La partie a déjà commencé';
      if (this.players.size >= MAX_PLAYERS) return 'La salle est pleine';
      p = {
        id: 'P' + ++this.pid + Math.random().toString(36).slice(2, 6),
        session,
        profile,
        name,
        look,
        color: this.colorFree(color) ? color : PLAYER_COLORS.findIndex((_, i) => this.colorFree(i)),
        ws,
        ready: false,
        lastSeen: Date.now(),
        dev,
        progress: getProgress(profile),
        post: this.freePost(),
      };
      if (look >= looksUnlocked(p.progress, dev)) p.look = 0;
      this.players.set(p.id, p);
    }
    if (!this.hostId || !this.players.get(this.hostId)?.ws) this.setHost(p.id);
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
      this.send(p.id, { t: 'level', level: this.plan.level, version: this.plan.version });
      const test = this.test;
      if (test) this.send(p.id, { t: 'heist', info: test.info(test.players.has(p.id) ? 'robber' : 'spectator') });
    }
    if (this.phase === 'heist' && this.heist) {
      const h = this.heist;
      this.send(p.id, { t: 'heist', info: h.info(h.players.has(p.id) ? 'robber' : h.operators.has(p.id) ? 'operator' : 'spectator') });
      if (h.done) this.send(p.id, { t: 'hend', h: h.id, result: h.result(), mode: 'real', validated: true });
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
      if (this.test?.players.has(p.id)) this.leaveTest(p);
      this.instanceOf(p.id)?.playerOffline(p.id);
    }
    if (this.hostId === p.id) {
      const next = [...this.players.values()].find((q) => q.ws);
      this.setHost(next?.id ?? '');
    }
    if (![...this.players.values()].some((q) => q.ws)) this.emptySince = Date.now();
    this.broadcastRoom();
  }

  /** Nouvel hôte : ce sont ses bâtiments qui comptent, un bâtiment de la campagne qu'il n'a pas atteint est abandonné. */
  private setHost(id: string) {
    this.hostId = id;
    if ((this.phase === 'lobby' || this.phase === 'results') && this.closedFor(this.levelKey)) this.levelKey = DEFAULT_LEVEL;
  }

  /** Départ volontaire. L'hôte d'une partie qui s'en va la dissout (renvoie true). */
  leave(p: SPlayer, ws: WebSocket): boolean {
    if (this.kind === 'game' && p.id === this.hostId) {
      this.closed = true;
      this.heist = null;
      this.broadcast({ t: 'error', msg: 'L’hôte a quitté la partie', fatal: true }, p.id);
      this.players.clear();
      return true;
    }
    this.disconnect(p, ws);
    this.players.delete(p.id);
    this.broadcastRoom();
    return false;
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

  broadcast(msg: S2C, except?: string) {
    this.sendMany(
      [...this.players.keys()].filter((id) => id !== except),
      msg,
    );
  }

  state(): RoomState {
    return {
      code: this.code,
      kind: this.kind,
      tutorial: this.tutorial,
      phase: this.phase,
      round: this.round,
      settings: this.settings,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        look: p.look,
        color: p.color,
        host: p.id === this.hostId,
        online: !!p.ws,
        ready: p.ready,
        looks: looksUnlocked(p.progress, p.dev),
        dev: p.dev,
        post: p.post,
        talents: levels(p.progress.xp),
        gadget: p.gadget,
      })),
      phaseEndsAt: this.phaseEndsAt,
      levelKey: this.levelKey,
      levelName: resolveName(this.levelKey),
      score: this.score,
      crew: this.crewName,
      van: this.vanPaint,
      vehicle: this.vehicle,
      override: Object.keys(this.override).length ? this.override : undefined,
      plan: { name: this.plan.name, validated: this.plan.validated, version: this.plan.version, testers: this.test ? [...this.test.players.keys()] : [] },
      catalog: catalog().map((c) => {
        let out = this.locked(c.key) ? { ...c, locked: true } : c;
        if (this.closedFor(c.key)) out = { ...out, closed: true };
        // Atelier (un seul joueur) : ses plans, qu'il peut supprimer.
        const me = this.kind === 'atelier' ? [...this.players.values()][0] : undefined;
        const plan = me && c.key.startsWith('plan:') ? getPlan(c.key.slice(5)) : undefined;
        return plan && canDelete(me!, plan) ? { ...out, mine: true } : out;
      }),
      history: this.history.map((r) => ({ ...r, level: null, heist: { ...r.heist, replay: { dt: 0, ids: [], frames: [], events: [] } } })),
    };
  }

  broadcastRoom() {
    this.broadcast({ t: 'room', room: this.state() });
  }

  // ── Messages ──────────────────────────────────────────────
  handle(p: SPlayer, m: C2S) {
    p.lastSeen = Date.now();
    switch (m.t) {
      case 'ping':
        this.send(p.id, { t: 'pong', c: m.c, s: Date.now() });
        return;
      case 'name':
        p.name = cleanName(m.name) || p.name;
        this.broadcastRoom();
        return;
      case 'look':
        if ((m.look | 0) >= looksUnlocked(p.progress, p.dev)) return;
        p.look = Math.max(0, Math.min(7, m.look | 0));
        this.broadcastRoom();
        return;
      case 'color':
        if (!this.colorFree(m.color | 0, p)) return;
        p.color = m.color | 0;
        this.broadcastRoom();
        return;
      case 'post': {
        // En plein casse : changement de poste au van (moins de 4 joueurs).
        if (this.phase === 'heist' && POSTS.includes(m.post)) return this.heist?.onPost(p.id, m.post, this.tutorial ? 0 : levelOf(p.progress.xp[m.post]));
        if (this.kind !== 'game' || this.phase !== 'lobby' || !POSTS.includes(m.post)) return;
        // Un seul Coureur : prendre sa place échange les postes.
        const runner = [...this.players.values()].find((q) => q.post === 'runner');
        if (m.post === 'runner' && runner && runner !== p) {
          runner.post = p.post;
          runner.gadget = undefined;
        }
        p.post = m.post;
        p.gadget = undefined;
        this.broadcastRoom();
        return;
      }
      case 'gadget': {
        // Le gadget emporté au prochain casse : un gadget de son poste, à son niveau (null : le plus haut débloqué).
        if (this.kind !== 'game' || this.phase !== 'lobby') return;
        if (m.id === null) p.gadget = undefined;
        else if (typeof m.id === 'string' && m.id in TALENTS && canCarry(m.id, p.post, levelOf(p.progress.xp[p.post]))) p.gadget = m.id;
        else return;
        this.broadcastRoom();
        return;
      }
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
      case 'pick':
        if (this.kind !== 'game' || this.tutorial || p.id !== this.hostId || (this.phase !== 'lobby' && this.phase !== 'results')) return;
        // Un bâtiment de la campagne pas encore débloqué ne se choisit pas (un bâtiment aux exigences non remplies, si).
        if (!resolveLevel(String(m.key ?? '')) || this.closedFor(String(m.key))) return;
        this.levelKey = String(m.key);
        this.broadcastRoom();
        return;
      case 'start':
        if (this.kind !== 'game' || p.id !== this.hostId || this.phase !== 'lobby') return;
        {
          const why = this.blocker();
          if (why) return this.send(p.id, { t: 'toast', msg: why, kind: 'warn' });
        }
        this.startGame();
        return;
      case 'edit':
        // Le chargement d'un plan complet est réservé aux modèles (côté serveur).
        if (!m.op || typeof m.op !== 'object' || m.op.t === 'load') return;
        this.onEdit(p, m.op, Number(m.opId) || 0);
        return;
      case 'preset': {
        if (this.phase !== 'design') return;
        const key = String(m.key ?? '');
        const saved = key.startsWith('plan:') ? getPlan(key.slice(5)) : undefined;
        const level = key === 'vide' ? createBaseLevel() : saved ? cloneLevel(saved.level) : PRESET_SPECS[key] ? presetLevel(key) : null;
        if (!level) return;
        const name = key === 'vide' ? 'Terrain vierge' : (saved?.name ?? PRESET_SPECS[key].name);
        this.onEdit(p, { t: 'load', level }, -1);
        this.plan.name = saved?.name ?? '';
        this.broadcastRoom();
        this.broadcast({ t: 'toast', msg: `${p.name} a chargé « ${name} »`, kind: 'info' });
        return;
      }
      case 'save':
        if (this.phase !== 'design') return;
        this.onSave(p, cleanPlanName(m.name));
        return;
      case 'delplan': {
        if (this.kind !== 'atelier' || this.phase !== 'design') return;
        const key = String(m.key ?? '');
        const plan = key.startsWith('plan:') ? getPlan(key.slice(5)) : undefined;
        if (!plan) return;
        if (!canDelete(p, plan)) return this.send(p.id, { t: 'toast', msg: 'Seul l’auteur du plan peut le supprimer', kind: 'warn' });
        try {
          deletePlan(plan.id);
        } catch (e) {
          console.error('Suppression impossible', e);
          return this.send(p.id, { t: 'toast', msg: 'Suppression impossible sur le serveur', kind: 'bad' });
        }
        this.broadcastRoom();
        this.broadcast({ t: 'toast', msg: `« ${plan.name} » supprimé`, kind: 'info' });
        return;
      }
      case 'cursor':
        if (this.phase !== 'design') return;
        this.broadcast({ t: 'cursor', id: p.id, x: +m.x || 0, y: +m.y || 0, tool: String(m.tool ?? '').slice(0, 16) }, p.id);
        return;
      case 'override': {
        // Mode développeur seulement : l'hôte force la météo, la saison ou la soirée du prochain casse (null : celle du plan).
        if (p.id !== this.hostId || !p.dev || this.phase !== 'lobby') return;
        if (m.weather !== undefined) this.override.weather = isWeather(m.weather) ? m.weather : undefined;
        if (m.season !== undefined) this.override.season = isSeason(m.season) ? m.season : undefined;
        if (m.evening !== undefined) this.override.evening = isEveningPick(m.evening) ? m.evening : undefined;
        this.broadcastRoom();
        return;
      }
      case 'crew':
        if (p.id !== this.hostId) return;
        this.crewName = String(m.name ?? '').replace(/\s+/g, ' ').trim().slice(0, CREW_NAME_MAX);
        this.broadcastRoom();
        return;
      case 'van': {
        const id = String(m.id ?? '') as PaintId;
        if (p.id !== this.hostId || !ownedPaints(p.progress).includes(id)) return;
        this.vanPaint = id;
        this.broadcastRoom();
        return;
      }
      case 'vehicle': {
        const id = String(m.id ?? '') as VehicleId;
        if (p.id !== this.hostId || !ownedVehicles(p.progress).includes(id)) return;
        this.vehicle = id;
        this.broadcastRoom();
        return;
      }
      case 'count':
        // Compte à rebours partagé, pendant le casse ; pas plus d'un toutes les COUNT_COOLDOWN s.
        if (this.phase !== 'heist' || Date.now() < this.countUntil) return;
        this.countUntil = Date.now() + COUNT_COOLDOWN * 1000;
        this.broadcast({ t: 'count', id: p.id, at: Date.now() + COUNT_TIME * 1000 });
        return;
      case 'mark':
        this.broadcast({ t: 'mark', id: p.id, x: +m.x || 0, y: +m.y || 0, k: PING_KINDS.includes(m.k as PingKind) ? m.k : undefined });
        return;
      case 'draw':
        this.heist?.onDraw(p.id, m.op);
        return;
      case 'ready':
        if (this.phase !== 'results') return;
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
        this.instanceOf(p.id)?.onPos(p.id, +m.x, +m.y, +m.a, m.m, +m.s, m.d === undefined ? undefined : +m.d);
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
      case 'whistle':
        this.instanceOf(p.id)?.onWhistle(p.id);
        return;
      case 'skill':
        this.heist?.onSkill(p.id, m.skill);
        return;
      case 'power':
        this.heist?.onPower(p.id, String(m.target ?? ''));
        return;
      case 'switch':
        this.heist?.onSwitch(p.id);
        return;
      case 'dial':
        this.heist?.onDial(p.id, Number(m.v));
        return;
      case 'crack':
        this.heist?.onCrack(p.id);
        return;
      case 'console':
        this.heist?.onConsole(p.id, String(m.k ?? ''));
        return;
      case 'destroy':
        this.heist?.onDestroy(p.id, String(m.target ?? ''));
        return;
      case 'short':
        this.heist?.onShort(p.id, String(m.target ?? ''));
        return;
      case 'dispatch':
        this.heist?.onDispatch(p.id, +m.x, +m.y);
        return;
      case 'tap':
        this.heist?.onTap(p.id, String(m.target ?? ''));
        return;
      case 'junction':
        this.heist?.onJunction(p.id, String(m.target ?? ''));
        return;
      case 'clone':
        this.heist?.onClone(p.id, String(m.target ?? ''));
        return;
      case 'sleep':
        this.heist?.onSleep(p.id, String(m.target ?? ''));
        return;
      case 'gear':
        this.heist?.onGear(p.id, m.id);
        return;
      case 'caught':
        this.instanceOf(p.id)?.onCaught(p.id, String(m.by ?? ''));
        return;
      case 'spot':
        this.instanceOf(p.id)?.onSpot(p.id, String(m.by ?? ''));
        return;
      case 'next':
        if (p.id !== this.hostId) return;
        if (this.phase === 'results') this.nextRound();
        else if (this.tutorial && this.phase === 'heist' && this.heist?.done === 1 && !this.roundEndAt) this.nextTutoStage();
        return;
      case 'finish':
        // L'hôte arrête la partie après une mission : place au bilan.
        if (p.id !== this.hostId || this.phase !== 'results') return;
        this.finish();
        return;
      case 'tpause':
        if (this.tutorial) this.heist?.setPause(m.on === true);
        return;
      case 'call':
        if (this.tutorial) this.heist?.onCall(p.id, m.k);
        return;
      case 'tstage': {
        // Mode développeur : aller directement à un rôle de l'entraînement (pour tester).
        const stage = Number(m.stage);
        if (!this.tutorial || !p.dev || this.phase !== 'heist' || !Number.isInteger(stage) || !TUTO_STAGES[stage]) return;
        this.tutoStage = stage;
        this.roundEndAt = 0;
        this.startHeist();
        return;
      }
      case 'restart':
        // Menu pause : l'hôte recommence la mission en cours (même manche, rien n'est compté).
        if (p.id !== this.hostId || this.phase !== 'heist' || !this.heist) return;
        this.broadcast({ t: 'toast', msg: `${p.name} recommence la mission`, kind: 'info' });
        this.startHeist();
        return;
      case 'lobby':
        if (p.id !== this.hostId || (this.phase !== 'final' && this.phase !== 'results')) return;
        this.resetToLobby();
        // Entraînement : « Rejouer » relance directement le premier rôle.
        if (this.tutorial) {
          this.tutoStage = 0;
          this.startGame();
        }
        return;
    }
  }

  /** Mise du bâtiment choisi (gros coup), 0 sinon. */
  private stake(): number {
    return this.levelKey.startsWith('preset:') ? (STAKES[this.levelKey.slice(7)] ?? 0) : 0;
  }

  /** Exigences du bâtiment que l'équipe ne remplit pas (l'hôte en mode développeur passe outre). */
  private missingFor(key: string) {
    if (this.players.get(this.hostId)?.dev) return [];
    const req = key.startsWith('preset:') ? REQUIREMENTS[key.slice(7)] : undefined;
    return missing(req, [...this.players.values()].map((p) => ({ post: p.post, talents: levels(p.progress.xp) })));
  }

  private locked(key: string): boolean {
    return this.missingFor(key).length > 0;
  }

  /** Bâtiment de la campagne pas encore débloqué : ce sont les bâtiments de l'hôte qui comptent (en mode développeur, tout est ouvert). */
  private closedFor(key: string): boolean {
    const host = this.players.get(this.hostId);
    return !!host && campaignLocked(key, host.progress, host.dev);
  }

  /** Raison qui empêche de lancer le casse choisi, ou null. */
  private blocker(): string | null {
    // L'entraînement se joue seul ; une partie, jamais (même en mode développeur : deux onglets font deux joueurs).
    if (!this.tutorial && this.players.size < MIN_PLAYERS) return `Il faut au moins ${MIN_PLAYERS} joueurs`;
    // À moins de quatre, les postes se changent pendant le casse : sans Coureur, l'hôte partira Coureur (voir startGame).
    if (this.players.size >= MAX_PLAYERS && ![...this.players.values()].some((p) => p.post === 'runner')) return 'Il faut un Coureur : qu’un joueur prenne ce poste';
    if (this.closedFor(this.levelKey)) return 'Ce bâtiment n’est pas encore débloqué : réussissez le précédent';
    const miss = this.missingFor(this.levelKey);
    if (miss.length) return `Il manque : ${reqText(miss)}`;
    // Gros coup : chacun doit pouvoir payer sa mise (le mode développeur passe outre).
    const stake = this.stake();
    const broke = [...this.players.values()].filter((p) => p.progress.money < stake);
    if (stake && broke.length && !this.players.get(this.hostId)?.dev) return `Mise de ${fmtMoney(stake)} : il manque de l’argent à ${broke.map((p) => p.name).join(', ')}`;
    return null;
  }

  /** Poste d'un nouveau venu : le premier libre, sinon le poste d'opérateur le moins tenu. */
  private freePost(): Post {
    const held = (post: Post) => [...this.players.values()].filter((p) => p.post === post).length;
    const free = POSTS.find((post) => !held(post));
    if (free) return free;
    return (['guard', 'hacker', 'tech'] as Post[]).reduce((a, b) => (held(b) < held(a) ? b : a));
  }

  /** Couleur existante et prise par personne d'autre que `by`. */
  private colorFree(color: number, by?: SPlayer): boolean {
    return color >= 0 && color < PLAYER_COLORS.length && ![...this.players.values()].some((q) => q !== by && q.color === color);
  }

  /** Mise à jour de la progression d'un profil (achat de talent hors de la salle). */
  refreshProgress(profile: string, progress: Progress) {
    let changed = false;
    for (const p of this.players.values())
      if (p.profile === profile) {
        p.progress = progress;
        changed = true;
      }
    if (changed) this.broadcastRoom();
  }

  private instanceOf(id: string): HeistInstance | undefined {
    if (this.heist?.players.has(id)) return this.heist;
    if (this.test?.players.has(id)) return this.test;
    return undefined;
  }

  private onEdit(p: SPlayer, op: EditOp, opId: number) {
    if (this.phase !== 'design' || !op || typeof op !== 'object') return;
    const plan = this.plan;
    let res;
    try {
      res = applyEdit(plan.level, op, this.settings.budget);
    } catch (e) {
      console.error('edit error', e);
      res = { patch: null, error: 'Opération invalide' };
    }
    if (res.patch) {
      plan.version++;
      this.broadcast({ t: 'patch', patch: res.patch, version: plan.version, by: p.id, opId });
      if (res.error) this.send(p.id, { t: 'toast', msg: res.error, kind: 'warn' });
      // La validation dépend de la version : on prévient si elle devient caduque.
      if (plan.validated === plan.version - 1) this.broadcastRoom();
    } else {
      this.send(p.id, { t: 'reject', opId, msg: res.error ?? '' });
    }
  }

  /** Sauvegarde : seul un plan réussi au moins une fois (version exacte) entre au catalogue. */
  private onSave(p: SPlayer, name: string) {
    const plan = this.plan;
    if (!name) return this.send(p.id, { t: 'toast', msg: 'Donnez un nom au plan', kind: 'warn' });
    if (plan.validated !== plan.version) return this.send(p.id, { t: 'toast', msg: 'Réussissez d’abord un test de cette version du plan', kind: 'warn' });
    try {
      savePlan(name, p.name, plan.level, p.profile);
    } catch (e) {
      console.error('Sauvegarde impossible', e);
      return this.send(p.id, { t: 'toast', msg: 'Sauvegarde impossible sur le serveur', kind: 'bad' });
    }
    plan.name = name;
    this.broadcastRoom();
    this.broadcast({ t: 'toast', msg: `« ${name} » sauvegardé par ${p.name} : il est jouable dans les parties !`, kind: 'good' });
  }

  // ── Déroulement d'une partie ──────────────────────────────
  private startGame() {
    const online = [...this.players.values()].filter((p) => p.ws);
    if (!online.length) return;
    this.round = 1;
    this.score = 0;
    this.history = [];
    this.startHeist();
  }

  private startHeist() {
    const all = [...this.players.values()];
    // Entraînement : le plan et le poste du rôle en cours.
    if (this.tutorial) {
      const st = TUTO_STAGES[this.tutoStage];
      this.levelKey = `preset:${st.level}`;
      for (const p of all) p.post = st.post;
    }
    // Sans Coureur (à moins de quatre, personne n'a eu à choisir) : l'hôte part Coureur.
    const host = this.players.get(this.hostId);
    if (!this.tutorial && host && !all.some((p) => p.post === 'runner')) {
      host.post = 'runner';
      host.gadget = undefined;
    }
    const lv = resolveLevel(this.levelKey) ?? resolveLevel(DEFAULT_LEVEL)!;
    // Soirée du plan (jamais à l'entraînement) ; sans soirée, le bâtiment est joué tel qu'il a été conçu.
    // Mode développeur : l'hôte peut forcer la météo, la saison et la soirée du plan, pour l'essayer autrement.
    const dev = !this.tutorial && !!this.players.get(this.hostId)?.dev;
    let evening: EveningId | undefined = this.tutorial ? undefined : lv.level.evening;
    if (dev) {
      if (this.override.weather) lv.level.weather = this.override.weather;
      if (this.override.season) lv.level.season = this.override.season;
      if (this.override.evening) evening = this.override.evening === 'normal' ? undefined : this.override.evening;
    }
    lv.level = eveningLevel(lv.level, Math.floor(Math.random() * 1e9), evening);
    // Météo du plan (l'entraînement se joue de nuit) : de jour, la lampe torche n'a pas lieu d'être.
    const weather = this.tutorial ? DEFAULT_WEATHER : levelWeather(lv.level);
    const startAt = Date.now() + START_DELAY_MS;
    // Pas de chrono (0) ; en dev, une durée imposée termine le casse (tests de bout en bout).
    const duration = this.settings.heistTime;
    // Averses de la saison, à une heure tirée au sort (jamais à l'entraînement).
    const showers = this.tutorial ? [] : showerWindows(levelSeason(lv.level), duration > 0 ? duration : SHOWER_HORIZON, Math.floor(Math.random() * 1e9));
    // Tout le monde part du van, chacun à son poste ; le Coureur en sort quand il veut. Sans « van ou terrain »
    // (ou à l'entraînement), le Coureur entre d'office (à l'entraînement, on peut être seul au van).
    // À l'entraînement, même sans opérateur, le Coureur a sa vue du vrai casse.
    const features = levelFeatures(this.levelKey, lv.level);
    const inVan = features.field && !this.tutorial;
    const runner = inVan ? undefined : all.find((p) => p.post === 'runner');
    const operators = all.filter((p) => p !== runner);
    const layers = postLayers(operators);
    if (runner && (operators.length || this.tutorial)) layers[runner.id] = RUNNER;
    // L'entraînement apprend les règles de base : pas de talents (Sprint, Fantôme, Coup double…).
    // Chacun emporte un exemplaire de chaque objet de son sac (pas à l'entraînement).
    const info = (p: SPlayer) => {
      const lvl = this.tutorial ? 0 : levelOf(p.progress.xp[p.post]);
      return { id: p.id, name: p.name, look: p.look, color: p.color, post: p.post, lvl, gear: this.tutorial ? undefined : packFor(p.progress.bag), gadget: this.tutorial ? undefined : (p.gadget ?? defaultGadget(p.post, lvl)) };
    };
    this.roundEndAt = 0;
    const h = new HeistInstance({
      id: `h${this.round}-${++this.hid}`,
      mode: 'real',
      level: lv.level,
      levelName: lv.name,
      startAt,
      duration,
      players: runner ? [info(runner)] : [],
      operators: operators.map(info),
      version: 1,
      layers,
      hints: this.levelKey.startsWith('preset:') ? presetHints(this.levelKey.slice(7)) : undefined,
      features,
      tuto: this.tutorial ? this.tutoStage : undefined,
      // Entraînement : on change de poste seulement au rôle prévu pour ça.
      swap: this.tutorial ? !!TUTO_STAGES[this.tutoStage].swap : all.length < 4,
      expert: !this.tutorial && this.levelKey !== `preset:${INITIATION}` && this.settings.expert === 1,
      board: !this.tutorial && this.settings.board === 1,
      torch: !this.tutorial && torchAllowed(weather),
      van: PAINTS_VAN[this.vanPaint].color,
      vehicle: this.vehicle,
      evening,
      weather,
      showers,
      // Soirée « Relève de la garde » : une fois, à un moment imprévu du casse.
      rushAt: evening === 'shift' ? Math.round(HEIST_PACE * (EVENINGS.shift.v.from + Math.random() * (EVENINGS.shift.v.to - EVENINGS.shift.v.from))) : undefined,
      send: (ids, msg) => this.sendMany(ids, msg),
      onEnd: (inst) => this.onHeistEnd(inst),
    });
    this.heist = h;
    if (runner && !runner.ws) h.playerOffline(runner.id);
    this.phase = 'heist';
    if (runner) this.send(runner.id, { t: 'heist', info: h.info('robber') });
    for (const p of operators) this.send(p.id, { t: 'heist', info: h.info('operator') });
    this.phaseEndsAt = duration > 0 ? startAt + duration * 1000 : 0;
    for (const p of this.players.values()) p.ready = false;
    this.broadcastRoom();
  }

  private onHeistEnd(h: HeistInstance) {
    if (h.mode === 'test') {
      const plan = this.plan;
      const ok = h.done === 1 && h.version === plan.version;
      if (ok) plan.validated = h.version;
      this.sendMany([...h.players.keys(), ...h.spectators], { t: 'hend', h: h.id, result: h.result(), mode: 'test', validated: ok });
      if (h.done === 1) {
        const names = [...h.players.values()].map((p) => p.info.name).join(', ');
        this.broadcast({
          t: 'toast',
          msg: ok ? `Plan réussi par ${names} : vous pouvez le sauvegarder !` : 'Casse réussi, mais le plan a changé depuis : relancez un test',
          kind: ok ? 'good' : 'warn',
        });
      }
      if (this.test === h) this.test = null;
      this.broadcastRoom();
      return;
    }
    this.sendMany(h.audience(), { t: 'hend', h: h.id, result: h.result(), mode: 'real', validated: true });
    // Entraînement : rôle maîtrisé, on attend « J'ai compris » (le dernier mène aux résultats).
    this.roundEndAt = this.tutorial && h.done === 1 ? 0 : Date.now() + ROUND_END_DELAY;
  }

  /** Entraînement : rôle réussi, on passe au suivant (le dernier mène aux résultats) ; raté, on le recommence. */
  private nextTutoStage() {
    const success = this.heist!.done === 1;
    if (success && this.tutoStage === TUTO_STAGES.length - 1) return this.computeResults();
    this.roundEndAt = 0;
    if (success) this.tutoStage++;
    this.startHeist();
  }

  private computeResults() {
    const h = this.heist!;
    this.roundEndAt = 0;
    const names: RoundResult['names'] = {};
    for (const p of this.players.values()) names[p.id] = { name: p.name, look: p.look, color: p.color, post: p.post };
    const heist = h.result();
    const { lines, total } = scoreHeist(heist, true, this.tutorial ? 0 : this.stake());
    // L'entraînement ne rapporte rien : ni butin, ni XP, ni casse réussi au compteur.
    let xp: RoundResult['xp'];
    if (!this.tutorial) {
      this.score += total;
      xp = this.reward([...h.players.keys(), ...h.operators.keys()], total, heist, (id) => h.gearUsed(id));
      recordHeist(this.levelKey, h.level, heist);
    }
    const result: RoundResult = { round: this.round, levelName: h.levelName, heist, lines, total, layers: { ...h.layers }, level: cloneLevel(h.level), names, xp };
    this.history.push(result);
    this.heist = null;
    this.phase = 'results';
    this.phaseEndsAt = 0;
    for (const p of this.players.values()) p.ready = false;
    this.broadcast({ t: 'round', result });
    this.broadcastRoom();
  }

  /** Fin de manche : chaque membre de l'équipe empoche le butin, et l'XP des postes qu'il a tenus. */
  private reward(ids: string[], loot: number, heist: HeistResult, used: (id: string) => GearId[] = () => []): Record<string, XpGain[]> {
    const crew = ids.flatMap((id) => {
      const p = this.players.get(id);
      return p ? [{ id, post: p.post, posts: heist.stats[id]?.posts, p }] : [];
    });
    const key = this.levelKey.startsWith('preset:') ? this.levelKey.slice(7) : '';
    const gains = crewXp(crew, { success: heist.success, rank: CAMPAIGN.indexOf(key) + 1, expert: !!heist.expert, contracts: heist.contracts });
    const out: Record<string, XpGain[]> = {};
    // Deux onglets du même navigateur : une seule progression, qui empoche le butin une fois et l'XP de chacun.
    for (const profile of new Set(crew.map((c) => c.p.profile))) {
      const before = crew.find((c) => c.p.profile === profile)!.p.progress;
      let prog = afterHeist(before, loot, heist.success, {}, this.levelKey);
      for (const c of crew.filter((c) => c.p.profile === profile)) {
        out[c.id] = POSTS.filter((post) => gains[c.id][post]).map((post) => ({ post, xp: gains[c.id][post]!, before: prog.xp[post] }));
        prog = afterHeist(prog, 0, false, gains[c.id]);
        // Le matériel qui a servi quitte le sac.
        prog = { ...prog, bag: unpack(prog.bag, used(c.id)) };
      }
      // Défis du bâtiment réussis : ils restent acquis.
      if (heist.feats?.length) prog = { ...prog, feats: { ...prog.feats, [this.levelKey]: [...new Set([...(prog.feats[this.levelKey] ?? []), ...heist.feats])] } };
      for (const q of this.players.values()) if (q.profile === profile) q.progress = prog;
      setProgress(profile, prog);
      // Un bâtiment de la campagne de plus : le suivant est ouvert (pour tous ceux qui l'ont réussi, pas seulement l'hôte).
      const next = prog.cleared > before.cleared ? CAMPAIGN[prog.cleared] : undefined;
      if (next) for (const c of crew) if (c.p.profile === profile) this.send(c.id, { t: 'toast', msg: `Nouveau bâtiment débloqué : ${PRESET_SPECS[next].name}`, kind: 'good' });
    }
    return out;
  }

  private checkReady() {
    const online = [...this.players.values()].filter((p) => p.ws);
    if (online.length && online.every((p) => p.ready) && this.phase === 'results') this.nextRound();
  }

  /** Mission suivante sur le bâtiment choisi par l'hôte ; l'entraînement, lui, se termine au bilan. */
  private nextRound() {
    if (this.tutorial) return this.finish();
    const why = this.blocker();
    if (why) return this.send(this.hostId, { t: 'toast', msg: why, kind: 'warn' });
    this.round++;
    this.startHeist();
  }

  private finish() {
    this.phase = 'final';
    this.phaseEndsAt = 0;
    this.broadcastRoom();
  }

  private resetToLobby() {
    this.phase = 'lobby';
    this.round = 0;
    this.score = 0;
    this.history = [];
    this.heist = null;
    this.phaseEndsAt = 0;
    for (const p of [...this.players.values()]) {
      p.ready = false;
      if (!p.ws) this.players.delete(p.id);
    }
    this.broadcastRoom();
  }

  // ── Tests de plan (Atelier) ───────────────────────────────
  private joinTest(p: SPlayer) {
    let test = this.test;
    if (test?.players.has(p.id)) return;
    if (test) {
      test.spectators.delete(p.id);
      test.addPlayer({ id: p.id, name: p.name, look: p.look, color: p.color });
      this.send(p.id, { t: 'heist', info: test.info('robber') });
      this.broadcastRoom();
      return;
    }
    const plan = this.plan;
    // La soirée du plan se joue au test aussi, pour la voir à l'œuvre.
    const evening = plan.level.evening;
    test = new HeistInstance({
      id: `t-${++this.hid}`,
      mode: 'test',
      level: eveningLevel(plan.level, Math.floor(Math.random() * 1e9), evening),
      levelName: plan.name || 'Votre plan',
      startAt: Date.now() + TEST_COUNTDOWN_MS,
      duration: this.settings.heistTime,
      players: [{ id: p.id, name: p.name, look: p.look, color: p.color }],
      version: plan.version,
      evening,
      rushAt: evening === 'shift' ? Math.round(HEIST_PACE * (EVENINGS.shift.v.from + Math.random() * (EVENINGS.shift.v.to - EVENINGS.shift.v.from))) : undefined,
      send: (ids, msg) => this.sendMany(ids, msg),
      onEnd: (inst) => this.onHeistEnd(inst),
    });
    this.test = test;
    for (const q of this.players.values()) if (q.id !== p.id) test.spectators.add(q.id);
    this.send(p.id, { t: 'heist', info: test.info('robber') });
    for (const id of test.spectators) this.send(id, { t: 'heist', info: test.info('spectator') });
    this.broadcast({ t: 'toast', msg: `${p.name} teste le plan (v${plan.version})`, kind: 'info' }, p.id);
    this.broadcastRoom();
  }

  private leaveTest(p: SPlayer) {
    const test = this.test;
    if (!test || !test.players.has(p.id)) return;
    test.removePlayer(p.id);
    test.spectators.add(p.id);
    if (test.players.size === 0) {
      this.test = null;
      test.finish(false);
    }
    this.broadcastRoom();
  }

  // ── Horloge ───────────────────────────────────────────────
  tick() {
    const now = Date.now();
    this.heist?.tick();
    this.test?.tick();
    if (this.phase === 'heist' && this.heist) {
      if (!this.tutorial && this.phaseEndsAt > 0 && now >= this.phaseEndsAt + 3000 && !this.heist.done) this.heist.finish(false);
      if (this.roundEndAt && now >= this.roundEndAt) {
        if (this.tutorial) this.nextTutoStage();
        else this.computeResults();
      }
    }
  }
}

function resolveName(key: string): string {
  return catalog().find((c) => c.key === key)?.name ?? '';
}

export function cleanName(s: unknown): string {
  return String(s ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 16);
}

export function cleanPlanName(s: unknown): string {
  return String(s ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 32);
}
