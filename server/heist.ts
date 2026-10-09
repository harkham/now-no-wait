// Instance de casse côté serveur : arbitre l'état dynamique (objets, mécanismes, arrestations)
// d'un groupe de cambrioleurs dans un bâtiment. Les dispositifs de sécurité sont déterministes
// (fonctions du temps) et la détection est calculée par chaque client pour lui-même (sauf pour les corps
// laissés sur le terrain, que le serveur surveille).
import {
  ALARM_CUT,
  ALARM_DURATION,
  BARATIN_COOLDOWN,
  BOARD_MAX,
  BOARD_POINTS,
  BOARD_TEXT,
  BARATIN_COST,
  BARATIN_MAX,
  BARATIN_RANGE,
  BARATIN_TIME,
  CAM_DESTROY,
  CONSOLE_COOLDOWN,
  CUT_TIME,
  LASER_CUTS,
  EMP_CHARGES,
  BODY_SPOT_TIME,
  FOREVER,
  DIAL_ALARM,
  NEUTRALIZE,
  NEUTRALIZE_TIME,
  STUN_TIME_ROUGH,
  SEARCH_TIME,
  NEUTRALIZE_TIME_FRESH,
  NEUTRALIZE_FRESH,
  KO_NOISE_RANGE,
  STUN_TIME,
  TAKEDOWN_RANGE,
  WEDGE_TIME,
  ESCAPE_TIME,
  EMP_DURATION,
  GUARD_TOUCH,
  PLAYER_R,
  SUSP_DECAY,
  FREE_TIME,
  GRID_H,
  GRID_W,
  IMMUNITY_TIME,
  INTERACT_RANGE,
  TILE,
  RESTRICTED_RANGE,
  JAM_TIME,
  JAMS,
  RESPAWN_TIME,
  TERMINAL_ACTIVE,
  TERMINAL_HACK,
  VAULT_TIME,
  WHISTLE,
  WHISTLE_RANGE,
  WHISTLE_WAIT,
} from '../shared/constants';
import {
  behindGuard,
  chainStages,
  crewContracts,
  crewLayers,
  dialSignal,
  DIAL_SIZE,
  DIAL_STEPS,
  keyGuardOf,
  LOCK_PINS,
  makeCombination,
  NO_FEATURES,
  PATROL_FIRST,
  PATROL_GAP,
  PATROL_PASS,
  PATROL_WARN,
  PIN_RISE,
  pinRelease,
  pinZone,
  STAGE_OWNER,
  type ContractPost,
  type Features,
  type StageKey,
} from '../shared/crew';
import { cloneLevel, idx, isInterior } from '../shared/level';
import { guardSpeed, pathLength, walkPath } from '../shared/patrol';
import { ALL_LAYERS, deviceLayer, empCharges, LAYER, POSTS, POST_INFO, POWER_COOLDOWN, POWER_TIME, type Post } from '../shared/roles';
import type { ConsoleJob, DrawOp, HeistEvent, HeistInfo, HeistPlayerInfo, HeistResult, HeistSnap, PlayerStats, S2C, SceneCall, Stroke } from '../shared/protocol';
import { defaultGadget, hasTalent, SKILLS, TALENTS, type Skill, type TalentId } from '../shared/talents';
import { EVENINGS, type EveningId } from '../shared/evenings';
import { DEFAULT_WEATHER, type WeatherId } from '../shared/weather';
import type { VehicleId } from '../shared/cosmetics';
import { GEAR, type GearId } from '../shared/gear';
import { TUTO_STAGES } from '../shared/tutorial';
import { emptyDyn, type Dyn, type Level, type LevelRules } from '../shared/types';
import { cameraSeeRate, guardSeeRate, laserTouches, World, type GuardInfo } from '../shared/world';
import { losClear } from '../shared/geometry';
import {
  ALERT_CALL,
  ALERT_POLICE,
  arrests,
  BLAST_RADIUS,
  CHARGE_DELAY,
  CHARGE_PLANT,
  DOG_SMELL,
  DOG_SMELL_RATE,
  DOG_SNIFF,
  DRILL_NOISE,
  DRILL_TIME,
  featsWon,
  nextRadio,
  RADIO_PERIOD,
  ROPE_TIME,
  SCENT_FOLLOW,
  SCENT_RANGE,
  SCENT_TIME,
  strikable,
  talkable,
  WARY_TIME,
  type AlertCause,
  type AlertLevel,
  type VaultWay,
} from '../shared/rules';
import { Scene, SCENE_RESPAWN, sceneCast } from './scene';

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
  sk: [number, number, number];
  stats: PlayerStats;
  /** Leurre : crédibilité du déguisement (0 à 1), -1 sans déguisement */
  dg: number;
  /** Uniforme volé : déguisé en garde (rien n'est louche, même près du coffre) */
  uni: boolean;
  /** console du local technique où le joueur est branché ('' sinon) */
  plug: string;
  /** recharge des pouvoirs à la console */
  cd: number;
  /** travail en cours à la console (alarme du coffre, fichiers) */
  job: { k: ConsoleJob; p: number } | null;
}

interface Item {
  id: string;
  k: 'diamond' | 'valuable' | 'body' | 'vaultkey' | 'drill' | 'charge' | 'card';
  type: number;
  x: number;
  y: number;
  c: string | null;
  sec: boolean;
  /** corps : là où le garde est tombé */
  home?: [number, number];
  /** corps déjà découvert (paliers d'alerte : il ne redonne pas l'alerte) */
  found?: boolean;
}

export interface HeistOpts {
  id: string;
  mode: 'real' | 'test';
  level: Level;
  levelName: string;
  startAt: number;
  /** durée imposée (s) ; 0 : sans chrono */
  duration: number;
  players: HeistPlayerInfo[];
  /** opérateurs restés au van (ils guident et utilisent leurs pouvoirs) */
  operators?: HeistPlayerInfo[];
  version: number;
  /** couches de sécurité visibles par joueur (rôles) ; par défaut, tout est visible */
  layers?: Record<string, number>;
  hints?: HeistInfo['hints'];
  /** mécaniques d'équipe actives (vrais casses de la campagne ou de l'Atelier) */
  features?: Features;
  /** entraînement : rôle joué (indice dans TUTO_STAGES) */
  tuto?: number;
  /** moins de 4 joueurs : chacun peut changer de poste en cours de casse */
  swap?: boolean;
  /** mode Expert : toute faute fait rater le casse */
  expert?: boolean;
  /** tableau : tracés sur le plan (réglage du salon) */
  board?: boolean;
  /** lampe torche (réglage du salon) : seulement l'affichage des joueurs */
  torch?: boolean;
  /** soirée de ce casse (shared/evenings.ts) */
  evening?: EveningId;
  /** météo de ce casse (shared/weather.ts) ; absente : la nuit */
  weather?: WeatherId;
  /** averses de ce casse (shared/season.ts) */
  showers?: [number, number][];
  /** couleur du van de l'équipe */
  van?: string;
  /** véhicule de l'équipe (shared/cosmetics.ts) */
  vehicle?: VehicleId;
  /** soirée « Relève de la garde » : elle arrive à cet instant du casse (s) */
  rushAt?: number;
  send: (ids: string[], msg: S2C) => void;
  onEnd: (h: HeistInstance) => void;
}

const REPLAY_DT = 0.25;
const DOG_DENY = 'On n’assomme pas le chien : attirez-le ailleurs (sifflet, leurre) ou endormez-le';
const CHIEF_DENY = 'Trop costaud pour vous seul : il faut un coéquipier dans son dos, tout près';

export class HeistInstance {
  id: string;
  mode: 'real' | 'test';
  level: Level;
  world: World;
  levelName: string;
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
  /** un garde a découvert un corps (casse raté) */
  bodyFound = false;
  /** mode Expert : toute faute (arrestation, Leurre démasqué) fait rater le casse */
  expert: boolean;
  /** faute qui a fait rater le casse (mode Expert) */
  cause: HeistResult['cause'];
  /** temps pendant lequel chaque garde voit un corps */
  private bodySeen: Record<string, number> = {};
  /** couches de sécurité visibles par joueur (rôles, vrais casses uniquement) */
  layers: Record<string, number> = {};
  operators = new Map<string, { info: HeistPlayerInfo; cd: number; stats: PlayerStats }>();
  /** pouvoirs actifs : dispositif → fin de l'effet */
  powers: Record<string, number> = {};
  hints: HeistInfo['hints'];
  features: Features;
  /** partie en équipe (Coureur et opérateurs) : les rôles et les mécaniques d'équipe s'appliquent */
  crew: boolean;
  /** moins de 4 joueurs : chacun peut changer de poste en cours de casse (tous les postes comptent) */
  swap = false;
  /** coffre à combinaison et symboles déjà composés */
  /** coffre à cadran : combinaison, nombres trouvés, position du cadran */
  combo: number[] | null = null;
  cracked = 0;
  dialV = 0;
  /** révision de la composition (van / terrain) */
  rev = 0;
  /** casse en chaîne : étapes restantes, porteur de la clé du coffre, brouillages de la police restants */
  todo = new Set<StageKey>();
  stages: StageKey[] = [];
  keyGuard = '';
  jams = 0;
  /** serrure de la porte de service : goupilles calées, hauteur et bas de la zone de la goupille en cours */
  lock = { n: 0, h: 0, z: pinZone() };
  /** ronde dans la rue : phase (1 : en approche, 2 : elle passe), prochain passage, fin de la phase, Technicien déjà vu à ce passage */
  patrol = { ph: 0 as 0 | 1 | 2, next: 0, until: 0, seen: false };
  /** marché noir : le matériel que chacun a encore, ce qu'il a utilisé, les leurres posés, les arrestations sans frais */
  private kit = new Map<string, Set<GearId>>();
  private gearSpent = new Map<string, GearId[]>();
  private decoys: { x: number; y: number; at: number; by: string }[] = [];
  private lawyered = 0;
  /** goupilles de la porte de service (une de moins avec le Passe-partout) */
  lockPins = LOCK_PINS;
  /** règles avancées du bâtiment (shared/rules.ts) */
  private rules: LevelRules;
  /** paliers d'alerte : palier en cours, le plus haut atteint, fin de la méfiance */
  alertLvl: AlertLevel = 0;
  maxAlert: AlertLevel = 0;
  waryUntil = 0;
  /** binômes (numéro → gardes), prochain appel radio, binômes qui ont déjà donné l'alerte */
  private pairs = new Map<number, GuardInfo[]>();
  private radioAt = RADIO_PERIOD;
  private radioLost = new Set<number>();
  /** chiens, piste laissée par les cambrioleurs dans le bâtiment, prochain relevé de la piste */
  private dogs: GuardInfo[] = [];
  private trail: { id: string; x: number; y: number; t: number }[] = [];
  private trailT = 0;
  /** opérateur vidéo (il regarde les caméras) */
  private monitor?: GuardInfo;
  /** repérés par un employé ou une caméra : pas deux alertes de suite pour le même joueur */
  private spotCd: Record<string, number> = {};
  /** clé du chef : qui l'a ramassée, et si elle est déjà tombée */
  keyHolder = '';
  private chiefKey = false;
  /** badges tombés des gardes qui les portaient */
  private cardsDropped = new Set<string>();
  /** perceuse : temps depuis le dernier bruit ; charge explosive posée */
  private drillNoise = 0;
  bomb: { x: number; y: number; at: number; by: string } | null = null;
  /** pour les défis : façon d'ouvrir le coffre, entrée par la verrière, gardes assommés ou neutralisés */
  vaultHow?: VaultWay;
  roofEntry = false;
  takedowns = 0;
  /** caméras détruites depuis la console, lasers coupés pour de bon à la pince */
  camKilled = 0;
  laserCut = 0;
  /** talents à usage unique déjà utilisés dans ce casse (Panne de secteur, Court-circuit, Somnifère) */
  once = new Set<TalentId>();
  /** Boîte de dérivation : circuit inversé (canal → heure de fin) */
  private flips: Record<number, number> = {};
  /** contrats des opérateurs : objectif par poste, gardes dépouillés, lasers coupés par le Technicien */
  contracts: Partial<Record<ContractPost, number>> = {};
  contractsDone = new Set<ContractPost>();
  pockets = new Set<string>();
  /** gardes dont les poches sont vides : fouillés, baratinés jusqu'au bout, ou assommés par le Guetteur (qui sait chercher) */
  private searched = new Set<string>();
  /** heure du dernier assommage de chaque garde (le coup à deux : neutraliser vite après) */
  private stunAt: Record<string, number> = {};
  techCuts = 0;
  /** gardes assommés (garde → réveil) et gardes neutralisés pour de bon par le Guetteur */
  private stuns: Record<string, number> = {};
  neutralized = 0;
  /** baratins lancés par le Guetteur (l'entraînement ne les compte pas) */
  baratined = 0;
  /** coups de sifflet donnés par le Coureur */
  whistled = 0;
  /** Perceuse de poche : temps depuis le dernier bruit */
  private holeNoise = 0;
  /** complices restés dans le bâtiment au départ du van */
  left = 0;
  /** tableau activé pour la partie */
  private boardOn: boolean;
  private torch: boolean;
  private evening?: EveningId;
  private weather: WeatherId;
  private showers: [number, number][];
  private van?: string;
  private vehicle?: VehicleId;
  /** tableau : tracés sur le plan */
  board: Stroke[] = [];
  private strokeN = 0;
  /** entraînement : rôle joué (-1 hors entraînement) */
  tuto = -1;
  /** entraînement : la scène du rôle, avec ses complices joués par le serveur */
  scene: Scene | null = null;
  /** entraînement : en pause depuis cette heure (ms), 0 sinon ; le temps du casse est figé */
  private pausedAt = 0;
  /** crédibilité du Leurre conservée quand il remonte dans le van */
  private cred: Record<string, number> = {};
  /** recharge du pouvoir au van, conservée pendant qu'on est sur le terrain */
  private opCd: Record<string, number> = {};
  /** baratins en cours (garde → joueur) et méfiance des gardes déjà baratinés (garde → fin) */
  private baratins: Record<string, string> = {};
  /** gardes debout en train d'être neutralisés : Guetteur qui le maîtrise, et l'arrêt de ronde posé pour l'occasion */
  private grips: Record<string, { by: string; stop: [number, number, number, number] | null }> = {};
  private baratinCd: Record<string, number> = {};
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
    this.startAt = o.startAt;
    this.duration = o.duration;
    this.version = o.version;
    this.send = o.send;
    this.onEnd = o.onEnd;
    const v = this.world.vault;
    this.items.push({ id: 'diamond', k: 'diamond', type: 0, x: v.x + 1, y: v.y + 1, c: null, sec: false });
    for (const o of this.world.valuables) this.items.push({ id: o.id, k: 'valuable', type: o.type, x: o.x + 0.5, y: o.y + 0.5, c: null, sec: false });
    this.rules = this.level.rules ?? {};
    for (const o of this.world.tools) this.items.push({ id: o.id, k: o.type === 0 ? 'drill' : 'charge', type: o.type, x: o.x + 0.5, y: o.y + 0.5, c: null, sec: false });
    // Portes à badge sans badge correspondant (au sol ou dans la poche d'un garde) : ouvertes d'office.
    const colors = new Set([...this.world.keycards.map((k) => k.color), ...this.world.guards.flatMap((g) => (g.o.card !== undefined ? [g.o.card] : []))]);
    for (const d of this.world.lockdoors) if (!colors.has(d.color)) this.dyn.unlocked[d.id] = true;
    for (const l of this.world.levers) this.levers[l.o.id] = false;
    this.layers = { ...o.layers };
    this.hints = o.hints;
    for (const op of o.operators ?? []) this.operators.set(op.id, { info: op, cd: 0, stats: newStats() });
    // Entraînement en scène : les complices joués par le serveur, au van ou dans le bâtiment (avant le calcul de l'équipe).
    const sceneStage = o.tuto !== undefined && TUTO_STAGES[o.tuto]?.scene ? TUTO_STAGES[o.tuto] : null;
    for (const { van, ...c } of sceneStage ? sceneCast(sceneStage.level) : []) {
      if (van) this.operators.set(c.id, { info: c, cd: 0, stats: newStats() });
      else this.addPlayer(c);
    }
    for (const p of o.players) this.addPlayer(p);
    this.crew = this.operators.size > 0;
    this.swap = !!o.swap && this.crew;
    this.expert = !!o.expert;
    this.boardOn = !!o.board;
    this.torch = !!o.torch;
    this.evening = o.evening;
    this.weather = o.weather ?? DEFAULT_WEATHER;
    this.showers = o.showers ?? [];
    this.van = o.van;
    this.vehicle = o.vehicle;
    // Panne de courant : les caméras sont coupées le temps que le groupe électrogène démarre.
    if (o.evening === 'blackout') for (const c of this.world.cams) this.powers[c.o.id] = EVENINGS.blackout.v.time;
    if (o.rushAt !== undefined) this.dyn.rush = [[o.rushAt, o.rushAt + EVENINGS.shift.v.time]];
    this.features = o.features ?? NO_FEATURES;
    if (o.tuto !== undefined) {
      this.tuto = o.tuto;
      if (sceneStage) this.scene = new Scene(this, sceneStage.level);
    }
    // Changement de poste, entraînement : chacun ne voit que la couche de son poste, dès le départ.
    if (this.swap || this.tuto >= 0) this.relayer();
    if (this.features.dial) this.combo = makeCombination();
    if (this.features.chain && this.crew) {
      // Changement de poste possible : chaque poste a son étape, même s'il n'est pas tenu au départ.
      const posts = this.swap ? POSTS : [...this.operators.values()].map((o) => o.info.post);
      const counts = { guards: this.world.guards.length, consoles: this.world.consoles.length, lasers: this.world.lasers.length };
      this.stages = chainStages(posts, counts).filter((st) => !this.rules.stages || this.rules.stages.includes(st));
      for (const st of this.stages) this.todo.add(st);
      this.contracts = crewContracts(posts, counts);
      this.jams = counts.consoles ? JAMS : 0;
      if (this.todo.has('key')) this.keyGuard = keyGuardOf(this.world.guards.map((g) => g.o));
      this.dyn.sealed = this.todo.has('service');
    }
    // Règles avancées : les gardes particuliers.
    for (const g of this.world.guards) {
      if (g.o.pair !== undefined) this.pairs.set(g.o.pair, [...(this.pairs.get(g.o.pair) ?? []), g]);
      if (g.o.role === 'dog') this.dogs.push(g);
      if (g.o.role === 'monitor') this.monitor = g;
      // Renfort : il dort sur place jusqu'à l'alerte.
      if (g.o.reserve) {
        const a = (g.o.dir * Math.PI) / 4;
        this.dyn.sleep[g.o.id] = FOREVER;
        (this.dyn.stops[g.o.id] ??= []).push([0, FOREVER, g.o.x + 0.5 + Math.cos(a), g.o.y + 0.5 + Math.sin(a)]);
      }
    }
    for (const [k, gs] of this.pairs) if (gs.length < 2) this.pairs.delete(k);
    // Marché noir : ce que chacun emporte, et ce qui agit dès le départ (pour toute l'équipe : un seul exemplaire sert).
    for (const info of [...o.players, ...(o.operators ?? [])]) if (info.gear?.length) this.kit.set(info.id, new Set(info.gear));
    if (this.todo.has('service') && this.spendAny('passkey')) this.lockPins = Math.max(1, LOCK_PINS - GEAR.passkey.v.pins);
    this.spendAny('intel');
    const bribed = this.world.guards.filter((g) => g.o.id !== this.keyGuard && g.o.role !== 'dog' && !g.o.reserve);
    if (bribed.length && this.spendAny('bribe')) this.dyn.bribed[bribed[Math.floor(Math.random() * bribed.length)].o.id] = GEAR.bribe.v.time;
  }

  /** Matériel emporté par ce joueur, encore disponible. */
  private hasGear(id: string, g: GearId): boolean {
    return !!this.kit.get(id)?.has(g);
  }

  /** Ce joueur utilise cet objet : il quitte son sac à la fin du casse. */
  private spend(id: string, g: GearId) {
    this.kit.get(id)?.delete(g);
    (this.gearSpent.get(id) ?? this.gearSpent.set(id, []).get(id)!).push(g);
  }

  /** Objet qui sert à toute l'équipe : celui du premier qui l'a emporté ; faux s'il n'y en a pas. */
  private spendAny(g: GearId): boolean {
    for (const [id, k] of this.kit)
      if (k.has(g)) {
        this.spend(id, g);
        return true;
      }
    return false;
  }

  /** Matériel que ce joueur a utilisé pendant le casse. */
  gearUsed(id: string): GearId[] {
    return this.gearSpent.get(id) ?? [];
  }

  /** Ce point est-il dans un fumigène ? */
  private inSmoke(x: number, y: number, t = this.t): boolean {
    return this.dyn.smokes.some((s) => t >= s.t0 && t < s.t1 && Math.hypot(s.x - x, s.y - y) < s.r);
  }

  /** Fumigène ou leurre sonore, déclenché par un joueur dans le bâtiment ou sur le trottoir. */
  onGear(id: string, g: GearId) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0 || (g !== 'smoke' && g !== 'decoy') || !this.hasGear(id, g)) return;
    const t = this.t;
    this.spend(id, g);
    if (g === 'smoke') this.dyn.smokes.push({ x: p.x, y: p.y, r: GEAR.smoke.v.radius, t0: t, t1: t + GEAR.smoke.v.time });
    else this.decoys.push({ x: p.x, y: p.y, at: t + GEAR.decoy.v.delay, by: id });
    this.emit({ k: 'gear', id, g, x: p.x, y: p.y });
  }

  get t(): number {
    return ((this.pausedAt || Date.now()) - this.startAt) / 1000;
  }

  /** Entraînement : figer le casse le temps de lire une fiche, puis le reprendre là où il en était. */
  setPause(on: boolean) {
    if (this.tuto < 0 || this.done || on === !!this.pausedAt) return;
    if (on) this.pausedAt = Date.now();
    else {
      this.startAt += Date.now() - this.pausedAt;
      this.pausedAt = 0;
    }
    this.send(this.audience(), { t: 'hpause', h: this.id, startAt: this.startAt, pz: this.pausedAt || undefined });
  }

  /** Joueurs partis (test) : on garde leur état pour qu'un retour ne remette rien à zéro. */
  private departed = new Map<string, HP>();

  addPlayer(info: HeistPlayerInfo, stats = newStats()) {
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
      sk: [0, 0, 0],
      stats,
      dg: -1,
      uni: false,
      plug: '',
      cd: 0,
      job: null,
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
      levelName: this.levelName,
      startAt: this.startAt,
      duration: this.duration,
      players: [...this.players.values()].map((p) => p.info),
      operators: [...this.operators.values()].map((o) => o.info),
      role,
      version: this.version,
      layers: this.layers,
      hints: this.hints,
      features: this.features,
      rev: this.rev,
      stages: this.stages,
      crew: this.crew,
      tuto: this.tuto >= 0 ? this.tuto : undefined,
      pz: this.pausedAt || undefined,
      swap: this.swap,
      expert: this.expert,
      board: this.boardOn ? this.board : undefined,
      torch: this.torch || undefined,
      evening: this.evening,
      weather: this.weather !== DEFAULT_WEATHER ? this.weather : undefined,
      showers: this.showers.length ? this.showers : undefined,
      van: this.van,
      vehicle: this.vehicle,
    };
  }

  /** Composition changée : chacun reçoit la nouvelle fiche du casse (son rôle a pu changer). */
  private broadcastInfo() {
    for (const id of this.audience()) this.send([id], { t: 'heist', info: this.info(this.players.has(id) ? 'robber' : this.operators.has(id) ? 'operator' : 'spectator') });
  }

  /** Couches de sécurité de chacun d'après sa place (van, terrain, console). */
  private relayer() {
    if (!this.crew) return;
    this.layers = crewLayers(
      [
        ...[...this.players.values()].map((p) => ({ id: p.info.id, post: p.info.post, field: true, plugged: !!p.plug })),
        ...[...this.operators.values()].map((o) => ({ id: o.info.id, post: o.info.post, field: false })),
      ],
      !this.swap && this.tuto < 0,
    );
    // Complice au van (entraînement en scène) : il voit toute la sécurité, pour guider le joueur.
    for (const id of this.operators.keys()) if (id.startsWith('npc:')) this.layers[id] = ALL_LAYERS;
  }

  audience(): string[] {
    return [...this.players.keys(), ...this.operators.keys(), ...this.spectators];
  }

  emit(ev: HeistEvent) {
    const t = Math.max(0, this.t);
    this.replayEvents.push([Math.round(t * 100) / 100, ev]);
    this.send(this.audience(), { t: 'hev', h: this.id, ev });
    this.scene?.onEvent(ev);
  }

  private deny(p: HP | string, msg: string) {
    const id = typeof p === 'string' ? p : p.info.id;
    this.send([id], { t: 'hev', h: this.id, ev: { k: 'deny', id, msg } });
  }

  private running(): boolean {
    return !this.done && this.t >= 0 && !this.pausedAt;
  }

  // ── Messages des joueurs ───────────────────────────────────
  onPos(id: string, x: number, y: number, a: number, m: number, s: number, cred?: number) {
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
    // Le Leurre signale sa crédibilité : elle ne peut que baisser.
    if (p.dg > 0 && typeof cred === 'number' && Number.isFinite(cred) && cred < p.dg) {
      p.dg = Math.max(0, cred);
      if (p.dg <= 0) this.unmask(p);
    }
    if (p.plug) {
      const pt = this.targetPoint(p.plug, p);
      if (!pt || Math.hypot(pt.x - p.x, pt.y - p.y) > pt.r + 0.3) this.unplug(p);
    }
    this.checkExtraction(p);
  }

  // ── Tableau ───────────────────────────────────────────────
  /** Ajouter un tracé, effacer l'un des siens, tout effacer : ceux qui sont au van, pendant le casse. */
  onDraw(id: string, op: DrawOp) {
    if (!this.boardOn || !this.running() || !this.operators.has(id)) return;
    let out: DrawOp;
    if (op?.k === 'add') {
      const s = cleanStroke(op.s);
      if (!s || this.board.length >= BOARD_MAX) return;
      const st: Stroke = { id: `${id}:${++this.strokeN}`, by: id, ...s };
      this.board.push(st);
      out = { k: 'add', s: st };
    } else if (op?.k === 'del') {
      const i = this.board.findIndex((s) => s.id === op.id && s.by === id);
      if (i < 0) return;
      this.board.splice(i, 1);
      out = { k: 'del', id: op.id };
    } else if (op?.k === 'clear') {
      if (!this.board.length) return;
      this.board = [];
      out = { k: 'clear' };
    } else return;
    this.send(this.audience(), { t: 'draw', h: this.id, op: out });
  }

  // ── Van ou terrain ────────────────────────────────────────
  /** Un opérateur entre dans le bâtiment, ou y remonte depuis le trottoir. */
  onSwitch(id: string) {
    if (!this.features.field || !this.crew || !this.running()) return;
    const t = this.t;
    const op = this.operators.get(id);
    if (op) {
      this.operators.delete(id);
      this.opCd[id] = op.cd;
      this.addPlayer(op.info, op.stats);
      const p = this.players.get(id)!;
      p.emp = 0;
      p.immuneUntil = t + IMMUNITY_TIME;
      // Le Guetteur entre déguisé ; démasqué, il le reste jusqu'à la fin du casse.
      const cred = this.cred[id] ?? 1;
      p.dg = op.info.post === 'guard' && cred > 0 ? cred : -1;
    } else {
      const p = this.players.get(id);
      if (!p || !p.info.post) return;
      if (p.st !== 0 || p.carry || !this.world.isOutside(p.x, p.y)) return this.deny(p, 'Revenez sur le trottoir, les mains vides, pour remonter dans le van');
      // Crédibilité du Leurre gardée pour sa prochaine sortie (démasqué : zéro) ; un autre poste n'y touche pas.
      if (p.info.post === 'guard' && (p.dg >= 0 || this.cred[id] !== undefined)) this.cred[id] = Math.max(0, p.dg);
      p.plug = '';
      p.act = null;
      this.players.delete(id);
      this.operators.set(id, { info: p.info, cd: this.opCd[id] ?? 0, stats: p.stats });
    }
    this.relayer();
    this.rev++;
    this.emit({ k: 'switch', id, field: !!op });
    this.broadcastInfo();
  }

  /** Entraînement en scène : le joueur parle au complice installé au cadran. */
  onCall(id: string, k: SceneCall) {
    if (this.running() && (k === 'stop' || k === 'left' || k === 'right' || k === 'ok')) this.scene?.call(id, k);
  }

  // ── Changer de poste ──────────────────────────────────────
  /**
   * Moins de 4 joueurs : on prend un personnage qu'aucun autre joueur ne tient, au van ou sur le terrain. Celui
   * qu'on quitte sur le terrain y reste, immobile (`park:<poste>`) : les gardes peuvent l'arrêter, et n'importe
   * qui peut le reprendre. Sans corps laissé à ce poste, on le prend au van.
   */
  onPost(id: string, post: Post, lvl: number) {
    if (!this.swap || !this.running() || !POSTS.includes(post)) return;
    const op = this.operators.get(id);
    const me = this.players.get(id);
    if (!op && !me) return;
    const from = (op ?? me)!;
    if (!from.info.post || from.info.post === post) return;
    const parkId = `park:${post}`;
    const parked = this.players.get(parkId);
    if (!parked && [...this.players.values(), ...this.operators.values()].some((q) => q.info.id !== id && q.info.post === post)) return this.deny(id, `Un autre joueur est déjà ${POST_INFO[post].name}`);
    if (me && me.st !== 0) return this.deny(id, 'Attendez d’être relâché pour changer de personnage');
    const info: HeistPlayerInfo = { ...from.info, post, lvl, gadget: defaultGadget(post, lvl) };
    const stats = from.stats;
    // Le personnage quitté : au van, on en descend ; sur le terrain, il reste où il est.
    if (op) {
      this.operators.delete(id);
      this.opCd[id] = op.cd;
    } else if (me) {
      this.unplug(me);
      me.act = null;
      me.job = null;
      me.m = 0;
      const post0 = from.info.post;
      this.moveBody(me, `park:${post0}`);
      me.info.name = `${POST_INFO[post0].name} (laissé)`;
      me.stats = newStats();
    }
    // Le personnage pris : un corps laissé sur le terrain, sinon le poste au van.
    if (parked) {
      this.moveBody(parked, id);
      parked.info = info;
      parked.stats = stats;
    } else this.operators.set(id, { info, cd: this.opCd[id] ?? 0, stats });
    this.relayer();
    this.rev++;
    this.emit({ k: 'post', id, post });
    this.broadcastInfo();
  }

  /** Un corps change d'identifiant (laissé sur place, ou repris) : ce qu'il porte le suit. */
  private moveBody(p: HP, to: string) {
    const from = p.info.id;
    this.players.delete(from);
    p.info = { ...p.info, id: to };
    this.players.set(to, p);
    for (const it of this.items) if (it.c === from) it.c = to;
    if (this.keyHolder === from) this.keyHolder = to;
    if (!this.replayIds.includes(to)) this.replayIds.push(to);
  }

  /**
   * Corps laissés sur le terrain : personne pour les jouer, le serveur les surveille comme le ferait un client (contact,
   * gardes, chien, caméras, lasers ; le soupçon monte et retombe de même). onCaught et onSpot font le reste.
   */
  private watchParked(t: number, dt: number) {
    const w = this.world;
    for (const [id, p] of this.players) {
      if (!id.startsWith('park:') || p.st !== 0 || t < p.immuneUntil) continue;
      let rate = 0;
      let by = '';
      let hit = '';
      for (const g of w.guards) {
        if (this.down(g.o.id, t)) continue;
        const q = w.guardPose(g, t, this.dyn);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < GUARD_TOUCH) hit = g.o.id;
        const r = g.o.role === 'dog' ? (d < DOG_SMELL && losClear(w.block, q.x, q.y, p.x, p.y) ? DOG_SMELL_RATE : 0) : guardSeeRate(q, p.x, p.y, w.block);
        if (r > rate) [rate, by] = [r, g.o.id];
      }
      for (const c of w.cams) {
        const cs = w.camState(c, t, this.dyn);
        const r = cs.on ? cameraSeeRate(c, cs.a, p.x, p.y, w.block) : 0;
        if (r > rate) [rate, by] = [r, c.o.id];
      }
      for (const l of w.lasers) if (w.laserState(l, t, this.dyn).on && laserTouches(l, p.x, p.y, p.x, p.y, PLAYER_R)) hit = l.o.id;
      p.s = rate > 0 ? Math.min(1, p.s + rate * dt) : Math.max(0, p.s - SUSP_DECAY * dt);
      if (hit) this.onCaught(id, hit);
      else if (p.s >= 1) {
        this.onCaught(id, by);
        this.onSpot(id, by);
      }
    }
  }

  private plug(p: HP, consoleId: string) {
    p.plug = consoleId;
    p.act = null;
    this.relayer();
    this.emit({ k: 'plug', id: p.info.id, on: true });
  }

  private unplug(p: HP) {
    if (!p.plug) return;
    p.plug = '';
    p.job = null;
    this.relayer();
    this.emit({ k: 'plug', id: p.info.id, on: false });
  }

  /** Le Leurre est démasqué : les gardes sont en alerte et il redevient un cambrioleur ordinaire (Expert : casse raté). */
  private unmask(p: HP) {
    p.dg = -1;
    this.cred[p.info.id] = 0;
    this.addAlarm(this.t, 6);
    this.emit({ k: 'unmask', id: p.info.id });
    this.raise(1, 'unmask');
    this.fail('unmask');
  }

  // ── Coffre à combinaison ──────────────────────────────────
  /** Le joueur au coffre tourne le cadran. */
  onDial(id: string, v: number) {
    if (!this.atDial(id) || !Number.isFinite(v)) return;
    this.dialV = ((Math.round(v) % DIAL_SIZE) + DIAL_SIZE) % DIAL_SIZE;
  }

  /** Validation du nombre affiché : bon, un cran de plus (le dernier ouvre le coffre) ; mauvais, alarme et tout est à refaire. */
  onCrack(id: string) {
    if (!this.atDial(id)) return;
    // En scène, pas d'alarme sur un mauvais nombre : le complice reprend le joueur.
    if (this.scene && this.dialV !== this.combo![this.cracked]) return this.scene.miss(id);
    if (this.dialV === this.combo![this.cracked]) {
      this.cracked++;
      const done = this.cracked >= DIAL_STEPS;
      this.emit({ k: 'crack', id, ok: true, done });
      if (done) this.openVault(id);
    } else {
      this.cracked = 0;
      this.addAlarm(this.t, DIAL_ALARM);
      this.emit({ k: 'crack', id, ok: false, done: false });
      this.raise(1, 'dial');
    }
  }

  /**
   * Coffre ouvert (combinaison trouvée, ou perçage sans cadran) : l'alarme sonne jusqu'à l'arrivée de la police.
   * Règles avancées : au cadran ou avec la clé du chef, il s'ouvre sans bruit (pas d'alarme ni de police).
   */
  private openVault(by: string, how: VaultWay = this.combo ? 'dial' : 'plain') {
    const t = this.t;
    this.dyn.vaultOpen = true;
    this.vaultOpened = true;
    this.vaultProgress = 1;
    this.vaultHow ??= how;
    const silent = !!this.rules.vaultWays && (how === 'dial' || how === 'key');
    if (!silent) {
      // Alarme jusqu'à l'arrivée de la police : les gardes sont en alerte. En scène, pas de police : on sort sans chrono.
      if (!this.scene) this.escapeUntil = this.escapeUntil ? Math.min(this.escapeUntil, t + ESCAPE_TIME) : t + ESCAPE_TIME;
      this.addAlarm(t, ESCAPE_TIME);
    }
    for (const p of this.players.values()) if (p.act?.target === 'vault' || p.act?.target === '@drill' || p.act?.target === '@charge') p.act = null;
    this.emit({ k: 'vault', by, how, silent: silent || undefined });
  }

  // ── Règles avancées (shared/rules.ts) ─────────────────────
  /** Garde hors d'état : assommé, neutralisé ou endormi. */
  private down(gid: string, t = this.t): boolean {
    return !!this.dyn.ko[gid] || this.asleep(gid, t);
  }

  /** Un coéquipier (autre que `p`) est-il tout près, dans le dos du garde ? */
  private helper(p: HP, pose: { x: number; y: number; a: number }): boolean {
    return [...this.players.values()].some((q) => q !== p && q.st === 0 && Math.hypot(q.x - pose.x, q.y - pose.y) <= TAKEDOWN_RANGE + 0.8 && behindGuard(pose, q.x, q.y));
  }

  /** L'opérateur vidéo regarde-t-il ses écrans ? Pas s'il est à terre, endormi, soudoyé, attiré ailleurs, baratiné ou maîtrisé. */
  private monitorUp(t: number): boolean {
    const m = this.monitor;
    if (!m) return true;
    const id = m.o.id;
    return !this.down(id, t) && !((this.dyn.bribed[id] ?? 0) > t) && !this.lureHome(id) && !this.baratins[id] && !this.grips[id];
  }

  /**
   * Méfiance (1) ou alerte (2). Une nouvelle cause de méfiance pendant la méfiance fait passer en alerte (sauf
   * `escalate` faux : la perceuse, le chien). L'alerte appelle la police et réveille les renforts.
   */
  private raise(lvl: 1 | 2, cause: AlertCause, escalate = true) {
    if (!this.rules.tiers || this.done) return;
    const t = this.t;
    if (this.alertLvl === 2) return;
    if (lvl === 1 && !(this.alertLvl === 1 && escalate)) {
      const was = this.alertLvl;
      this.alertLvl = 1;
      this.maxAlert = Math.max(this.maxAlert, 1) as AlertLevel;
      this.waryUntil = Math.max(this.waryUntil, t + WARY_TIME);
      this.addAlarm(t, this.waryUntil - t);
      if (was !== 1) this.emit({ k: 'alert', lvl: 1, cause });
      return;
    }
    this.alertLvl = 2;
    this.maxAlert = 2;
    if (!this.scene) this.escapeUntil = this.escapeUntil ? Math.min(this.escapeUntil, t + ALERT_POLICE) : t + ALERT_POLICE;
    this.addAlarm(t, this.escapeUntil - t);
    this.emit({ k: 'alert', lvl: 2, cause });
    // Les renforts se lèvent et partent vers le coffre.
    const woke: string[] = [];
    for (const g of this.world.guards) {
      if (!g.o.reserve || (this.dyn.sleep[g.o.id] ?? 0) < FOREVER) continue;
      this.dyn.sleep[g.o.id] = t;
      for (const st of this.dyn.stops[g.o.id] ?? []) if (st[1] >= FOREVER) st[1] = t;
      woke.push(g.o.id);
    }
    if (woke.length) this.emit({ k: 'reinforce', guards: woke });
  }

  /** Repéré par un employé de nuit, ou par une caméra que l'opérateur vidéo regarde : l'alerte, et les gardes alentour viennent. */
  onSpot(id: string, by: string) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0 || !this.rules.tiers) return;
    const t = this.t;
    if (t < p.immuneUntil || (this.spotCd[id] ?? 0) > t || this.inSmoke(p.x, p.y, t)) return;
    const g = this.world.guards.find((x) => x.o.id === by);
    const cam = this.world.cams.find((c) => c.o.id === by);
    let cause: AlertCause;
    if (g) {
      if (arrests(g.o) || this.down(by, t) || (this.dyn.bribed[by] ?? 0) > t) return;
      cause = g.o.role === 'monitor' ? 'camera' : 'staff';
    } else if (cam) {
      if (!this.monitor || !this.monitorUp(t) || !this.world.camState(cam, t, this.dyn).on) return;
      cause = 'camera';
    } else return;
    this.spotCd[id] = t + 3;
    this.raise(2, cause);
    const guards = this.lureGuards(p.x, p.y, ALERT_CALL, WHISTLE_WAIT, (x) => arrests(x.o));
    this.emit({ k: 'spot', id, by, guards });
  }

  /** Par l'échelle de secours et la verrière : on descend dans le bâtiment, ou on remonte dehors. */
  private climb(p: HP, skyId: string) {
    const s = this.world.skylights.find((x) => x.id === skyId);
    if (!s) return;
    const out = this.world.isOutside(p.x, p.y);
    const [x, y] = out ? [s.x + 0.5, s.y + 0.5] : [s.lx + 0.5, s.ly + 0.5];
    p.x = x;
    p.y = y;
    p.immuneUntil = this.t + IMMUNITY_TIME;
    if (out) this.roofEntry = true;
    this.emit({ k: 'rope', id: p.info.id, down: out, x, y });
  }

  /** Binômes : à chaque appel radio, si l'un ne répond plus, l'autre donne l'alerte et va voir. */
  private radioCall() {
    for (const [pair, gs] of this.pairs) {
      if (this.radioLost.has(pair)) continue;
      const out = gs.filter((g) => this.down(g.o.id));
      const up = gs.filter((g) => !this.down(g.o.id));
      if (!out.length || !up.length) continue;
      this.radioLost.add(pair);
      const body = this.items.find((i) => i.id === 'body:' + out[0].o.id);
      const at = body ?? this.world.guardPose(out[0], this.t, this.dyn);
      for (const g of up) this.lureOne(g, at.x, at.y);
      this.emit({ k: 'radio', guard: up[0].o.id, partner: out[0].o.id });
      this.raise(2, 'radio');
    }
  }

  /** Les chiens flairent la piste fraîche laissée dans le bâtiment et la remontent jusqu'à celui qui l'a laissée. */
  private dogStep(t: number) {
    // La piste : où chacun est passé dans le bâtiment, ces dernières secondes.
    if (t >= this.trailT) {
      this.trailT = t + 0.4;
      for (const p of this.players.values()) if (p.st === 0 && !this.offline.has(p.info.id) && !this.world.isOutside(p.x, p.y)) this.trail.push({ id: p.info.id, x: p.x, y: p.y, t });
      this.trail = this.trail.filter((s) => t - s.t <= SCENT_TIME);
    }
    for (const g of this.dogs) {
      const gid = g.o.id;
      if (this.down(gid, t) || this.lureHome(gid) || this.baratins[gid]) continue;
      const q = this.world.guardPose(g, t, this.dyn);
      let best: (typeof this.trail)[number] | null = null;
      for (const s of this.trail) if (Math.hypot(s.x - q.x, s.y - q.y) < SCENT_RANGE && (!best || s.t > best.t)) best = s;
      const p = best && this.players.get(best.id);
      if (!p || p.st !== 0 || this.world.isOutside(p.x, p.y)) continue;
      const go = walkPath(this.world.walk, q.x, q.y, p.x, p.y);
      if (!go || pathLength(go) > SCENT_FOLLOW || !this.lureOne(g, p.x, p.y, DOG_SNIFF, go)) continue;
      this.emit({ k: 'bark', guard: gid, x: q.x, y: q.y });
      this.raise(1, 'bark', false);
    }
  }

  /** Charge explosive : elle saute, le coffre s'ouvre, ceux qui sont trop près sont arrêtés, tout le bâtiment l'entend. */
  private explode() {
    const b = this.bomb!;
    this.bomb = null;
    const hit = [...this.players.values()].filter((p) => p.st === 0 && Math.hypot(p.x - b.x, p.y - b.y) < BLAST_RADIUS);
    this.emit({ k: 'boom', x: b.x, y: b.y, hit: hit.map((p) => p.info.id) });
    for (const p of hit) this.arrest(p, '@boom');
    if (!this.dyn.vaultOpen) this.openVault(b.by, 'boom');
    this.raise(2, 'boom');
    this.lureGuards(b.x, b.y, ALERT_CALL, WHISTLE_WAIT, (g) => arrests(g.o));
  }

  private atDial(id: string): boolean {
    const p = this.players.get(id);
    if (!p || !this.combo || this.cracked >= DIAL_STEPS || !this.running() || p.st !== 0 || this.vaultBlock()) return false;
    const pt = this.targetPoint('vault')!;
    return Math.hypot(pt.x - p.x, pt.y - p.y) <= pt.r + 0.45;
  }

  // ── Casse en chaîne ───────────────────────────────────────
  /** Ce qui empêche encore d'ouvrir le coffre, '' sinon. */
  vaultBlock(): string {
    if (this.todo.has('alarm')) return 'Alarme du coffre armée : il faut la couper depuis la console du local technique';
    if (this.todo.has('key')) return 'Il faut la clé du coffre : un garde l’a sur lui 🔑';
    return '';
  }

  // ── Serrure de la porte de service ──────────────────────
  /** Qui soulève la goupille en ce moment (le Technicien, [E] maintenu à la porte). */
  private picker(): HP | undefined {
    return [...this.players.values()].find((p) => p.act?.target === '@service' && p.st === 0);
  }

  /** La goupille monte tant qu'on la soulève (trop haut : elle saute) ; la ronde passe dans la rue. */
  private lockStep(t: number, dt: number) {
    if (!this.todo.has('service')) return;
    const p = this.picker();
    if (!p) this.lock.h = 0;
    else {
      this.lock.h += dt / PIN_RISE;
      if (this.lock.h >= 1) {
        this.releasePin(p);
        p.act = null;
      }
    }
    const pt = this.patrol;
    if (!pt.next) return;
    if (!pt.ph && t >= pt.next) {
      pt.ph = 1;
      pt.until = t + PATROL_WARN;
      this.emit({ k: 'patrol', ph: 1 });
    } else if (pt.ph === 1 && t >= pt.until) {
      pt.ph = 2;
      pt.until = t + PATROL_PASS;
      pt.seen = false;
      this.emit({ k: 'patrol', ph: 2 });
    } else if (pt.ph === 2) {
      // Vu la main sur la serrure : tout est à refaire.
      const q = this.picker();
      if (q && !pt.seen) {
        pt.seen = true;
        q.act = null;
        this.lock = { n: 0, h: 0, z: pinZone() };
        this.emit({ k: 'spotted', id: q.info.id });
      }
      if (t >= pt.until) {
        pt.ph = 0;
        pt.next = t + PATROL_GAP[0] + Math.random() * (PATROL_GAP[1] - PATROL_GAP[0]);
        this.emit({ k: 'patrol', ph: 0 });
      }
    }
  }

  /** Goupille relâchée : calée, ou ratée (une nouvelle zone est tirée, pour qu'on ne la trouve pas seul à tâtons). */
  private releasePin(p: HP) {
    if (!this.todo.has('service')) return;
    const r = pinRelease(this.lock.h, this.lock.z);
    if (r === 'set') this.lock.n++;
    else if (r === 'high') this.lock.n = Math.max(0, this.lock.n - 1);
    this.lock.h = 0;
    this.lock.z = pinZone();
    this.emit({ k: 'pin', id: p.info.id, r, n: this.lock.n });
    if (this.lock.n >= this.lockPins) {
      p.act = null;
      this.clearStage('service', p.info.id);
    } else if (p.act) p.act.p = this.lock.n / this.lockPins;
  }

  private clearStage(st: StageKey, by: string) {
    if (!this.todo.delete(st)) return;
    if (st === 'service') this.dyn.sealed = false;
    this.emit({ k: 'stage', id: by, stage: st });
  }

  /** Durée d'une étape : son responsable va plus vite que les autres. */

  private ctCount(c: ContractPost): number {
    return c === 'guard' ? this.pockets.size : this.techCuts;
  }

  private bumpContract(c: ContractPost) {
    const need = this.contracts[c];
    if (!need || this.contractsDone.has(c) || this.ctCount(c) < need) return;
    this.contractsDone.add(c);
    this.emit({ k: 'contract', post: c });
  }

  /** Baratin mené jusqu'au bout : le Leurre fait les poches du garde (et prend la clé du coffre s'il l'a). */
  private pickpocket(p: HP, gid: string) {
    if (!this.features.chain || !this.crew || this.pockets.has(gid)) return;
    this.pockets.add(gid);
    this.searched.add(gid);
    const key = gid === this.keyGuard && this.todo.has('key');
    const card = this.dropCard(gid, p.x, p.y);
    this.emit({ k: 'pocket', id: p.info.id, guard: gid, key, card });
    // Le Leurre subtilise la clé et la laisse tomber discrètement : à l'équipe de la ramasser.
    if (key) this.dropKey(p.x, p.y);
    this.bumpContract('guard');
  }

  /** Branché à la console : couper l'alarme du coffre, brouiller l'appel à la police. */
  onConsole(id: string, k: string) {
    const p = this.players.get(id);
    if (!p || !p.plug || p.st !== 0 || !this.running()) return;
    const t = this.t;
    if ((k === 'jam' || k === 'alarm' || k === 'blackout') && p.info.post !== 'hacker') return this.deny(p, 'C’est le travail du Hacker : laissez-le faire');
    if (k === 'blackout') {
      // Panne de secteur : toutes les caméras s'éteignent un moment (une fois par casse).
      if (!this.talent(p, 'blackout') || this.once.has('blackout')) return;
      this.once.add('blackout');
      const until = t + TALENTS.blackout.v.time;
      for (const c of this.world.cams) if ((this.powers[c.o.id] ?? 0) < until) this.powers[c.o.id] = until;
      p.stats.powers++;
      this.updatePowers(t);
      this.emit({ k: 'blackout', id, until });
      return;
    }
    if (k === 'jam') {
      if (!this.escapeUntil || this.jams <= 0) return;
      this.jams--;
      this.escapeUntil += JAM_TIME;
      this.addAlarm(t, this.escapeUntil - t);
      p.stats.powers++;
      this.emit({ k: 'jam', id, until: this.escapeUntil });
      return;
    }
    if (k === 'alarm' && this.todo.has('alarm')) p.job = { k, p: 0 };
  }

  onAct(id: string, target: string | null) {
    const p = this.players.get(id);
    if (!p) return;
    if (!target) {
      if (p.act?.target === '@service' && this.running()) this.releasePin(p);
      p.act = null;
      return;
    }
    if (!this.running() || p.st !== 0) return;
    const pt = this.targetPoint(target, p);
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
      // Badge tombé d'un garde : il s'ajoute aux badges de l'équipe.
      if (item.k === 'card') {
        this.items = this.items.filter((i) => i !== item);
        this.keys.add(item.type);
        this.emit({ k: 'key', id, color: item.type });
        return;
      }
      // La clé du coffre se ramasse sans occuper les mains.
      if (item.k === 'vaultkey') {
        this.items = this.items.filter((i) => i !== item);
        this.keyHolder = id;
        this.clearStage('key', id);
        return;
      }
      if (item.k === 'diamond' && !this.dyn.vaultOpen) return;
      if (item.k === 'body' && this.stuns[item.id.slice(5)]) return this.deny(p, 'Il va bientôt se relever : filez plutôt !');
      if (p.carry) return this.deny(p, 'Mains pleines — lâchez d’abord ce que vous portez (G)');
      item.c = id;
      p.carry = item.id;
      if (item.k === 'diamond') this.diamondTouched = true;
      this.emit({ k: 'pick', id, item: item.id, kind: item.k });
      return;
    }
    // Fouiller un garde à terre (Guetteur) : la clé du coffre ou son badge tombent par terre.
    if (target.startsWith('@search:')) {
      const gid = target.slice(8);
      if (!this.crew || p.info.post !== 'guard') return this.deny(p, 'Seul le Guetteur sait faire les poches d’un garde');
      if (!this.dyn.ko[gid]) return;
      if (this.searched.has(gid)) return this.deny(p, 'Ses poches sont déjà vides');
      p.act = { target, p: 0 };
      return;
    }
    // Uniforme volé (Guetteur, déguisé) : sur un garde à terre, les mains vides.
    if (target.startsWith('@uniform:')) {
      const gid = target.slice(9);
      if (!this.crew || !this.talent(p, 'uniform')) return this.deny(p, 'Il faut l’Uniforme volé du Guetteur');
      if (this.once.has('uniform')) return this.deny(p, 'Uniforme volé : déjà pris dans ce casse');
      if (!this.dyn.ko[gid]) return;
      if (p.carry) return this.deny(p, 'Il faut les mains vides');
      if (!(p.dg > 0)) return this.deny(p, 'Il faut être déguisé pour passer en uniforme');
      p.act = { target, p: 0 };
      return;
    }
    // Perceuse de poche (Technicien) : un trou dans un mur intérieur ; Coupe-verre (Coureur) : une vitre découpée.
    if (target.startsWith('@hole:')) {
      const c = this.holeCell(target);
      if (!c) return;
      const glass = this.level.tiles[idx(c[0], c[1])] === TILE.GLASS;
      const tool: TalentId = glass ? 'glass' : 'drill';
      if (!this.crew || !this.talent(p, tool)) return this.deny(p, glass ? 'Il faut le Coupe-verre du Coureur' : 'Il faut la Perceuse de poche du Technicien');
      if (this.once.has(tool)) return this.deny(p, `${TALENTS[tool].name} : déjà servi dans ce casse`);
      if (p.carry) return this.deny(p, 'Il faut les mains vides');
      p.act = { target, p: 0 };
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
        // Faux badge (marché noir) : la porte s'ouvre tout de suite. Sinon, Crochetage (Technicien) : lentement.
        if (this.hasGear(id, 'badge')) {
          this.spend(id, 'badge');
          this.dyn.unlocked[door.id] = true;
          this.emit({ k: 'unlock', id, door: door.id });
          this.emit({ k: 'gear', id, g: 'badge', x: p.x, y: p.y });
        } else if (this.talent(p, 'lockpick')) p.act = { target, p: 0 };
        else this.deny(p, 'Il vous faut le badge de cette couleur');
        return;
      }
      this.dyn.unlocked[door.id] = true;
      this.emit({ k: 'unlock', id, door: door.id });
      return;
    }
    const con = this.world.consoles.find((c) => c.id === target);
    if (con) {
      if (!this.crew) return;
      if (p.info.post !== 'hacker') return this.deny(p, 'Seul le Hacker peut se brancher à la console');
      if (p.plug) this.unplug(p);
      else this.plug(p, con.id);
      return;
    }
    // Actions maintenues
    // Neutraliser (R dans le dos, ou sur un garde assommé) : le garde ne se relèvera pas. Seul le Guetteur le peut, un nombre limité de fois.
    if (target.startsWith('kill:')) {
      const gid = target.slice(5);
      const g = this.world.guards.find((x) => x.o.id === gid);
      const down = !!this.stuns[gid];
      if (!g || (this.dyn.ko[gid] && !down)) return;
      if (!this.crew || p.info.post !== 'guard') return this.deny(p, 'Seul le Guetteur peut neutraliser un garde');
      if (!strikable(g.o)) return this.deny(p, DOG_DENY);
      if (this.neutralized >= this.neutralizeMax(p)) return this.deny(p, 'Plus de neutralisation pour ce casse');
      const pose = this.world.guardPose(g, t, this.dyn);
      if (!down && (!(behindGuard(pose, p.x, p.y) || this.asleep(gid, t)) || this.baratins[gid] || this.grips[gid])) return this.deny(p, 'Il vous voit ! Passez dans son dos');
      if (!down && g.o.role === 'chief' && !this.helper(p, pose)) return this.deny(p, CHIEF_DENY);
      // Neutraliser prend du temps (R maintenu) : un garde debout est maîtrisé sur place, le regard droit devant lui.
      if (!down) {
        const stops = (this.dyn.stops[gid] ??= []);
        // Déjà arrêté (une ronde suspendue) : pas de second arrêt, qui compterait double.
        const stop: [number, number, number, number] | null = stops.some((st) => t > st[0] && t < st[1]) ? null : [t, t + NEUTRALIZE_TIME + 1, pose.x + Math.cos(pose.a), pose.y + Math.sin(pose.a)];
        if (stop) stops.push(stop);
        this.grips[gid] = { by: id, stop };
      }
      p.act = { target, p: 0 };
      return;
    }
    const guard = this.world.guards.find((g) => g.o.id === target);
    if (guard) {
      if (this.dyn.ko[target]) return;
      if (this.asleep(target) && !behindGuard(this.world.guardPose(guard, t, this.dyn), p.x, p.y) && p.dg > 0) return this.deny(p, 'Il dort : inutile de le baratiner');
      // Par derrière : on l'assomme (tout le monde en équipe, jamais en solo ; le Guetteur proprement, les autres pour moins
      // longtemps et avec du bruit). De face : seul le Guetteur déguisé peut l'approcher… pour le baratiner.
      const pose = this.world.guardPose(guard, t, this.dyn);
      const striker = this.crew;
      // Endormi, on l'approche de tous côtés.
      const back = (behindGuard(pose, p.x, p.y) || this.asleep(target, t)) && !this.baratins[target];
      if (back) {
        if (!striker) return this.deny(p, 'En solo, on n’assomme personne');
        if (!strikable(guard.o)) return this.deny(p, DOG_DENY);
        if (Math.hypot(pose.x - p.x, pose.y - p.y) > TAKEDOWN_RANGE + 0.45) return;
        // Le chef est trop costaud pour un seul : un coéquipier doit être dans son dos, tout près.
        if (guard.o.role === 'chief' && !this.helper(p, pose)) return this.deny(p, CHIEF_DENY);
        this.takedown(target, pose.x, pose.y, id, false);
        return;
      }
      if (!(p.dg > 0)) return this.deny(p, striker ? 'Il vous voit ! Passez dans son dos pour l’assommer' : 'En solo, on n’assomme personne');
      if (!talkable(guard.o)) return this.deny(p, guard.o.role === 'dog' ? 'On ne baratine pas un chien' : 'Le chef de la sécurité ne se laisse pas baratiner');
      if (this.baratins[target]) return;
      if (this.lureHome(target)) return this.deny(p, 'Il a entendu quelque chose : il ne vous écoute pas');
      if ((this.baratinCd[target] ?? 0) > t) return this.deny(p, 'Ce garde se méfie de vous maintenant… essayez-en un autre');
      if (this.baratined >= BARATIN_MAX) return this.deny(p, 'Plus de baratin pour ce casse');
      if (this.tuto < 0) this.baratined++;
      p.act = { target, p: 0 };
      this.baratins[target] = p.info.id;
      (this.dyn.stops[target] ??= []).push([t, t + BARATIN_TIME, p.x, p.y]);
      // En uniforme, un garde qui parle à un garde n'a rien d'étonnant : la crédibilité ne baisse pas.
      if (!p.uni) p.dg = Math.max(0, p.dg - BARATIN_COST);
      this.emit({ k: 'baratin', id, guard: target });
      if (p.dg <= 0) this.unmask(p);
      return;
    }
    const laser = this.world.lasers.find((l) => l.o.id === target);
    if (laser) {
      if (!this.crew || p.info.post !== 'tech' || (this.powers[target] ?? 0) >= FOREVER) return;
      if (this.cutsLeft() <= 0) return this.deny(p, 'Plus de pince : plus de laser à couper pour de bon dans ce casse');
      p.act = { target, p: 0 };
      return;
    }
    const gate = this.world.gates.find((g) => g.id === target);
    if (gate) {
      if (!this.crew || p.info.post !== 'tech' || (this.powers[target] ?? 0) >= FOREVER) return;
      if (!this.world.gateOpen(gate, this.dyn)) return this.deny(p, 'La grille doit être ouverte pour que vous la caliez');
      p.act = { target, p: 0 };
      return;
    }
    if (target === '@service') {
      if (!this.todo.has('service')) return;
      if (p.info.post !== STAGE_OWNER.service) return this.deny(p, 'Seul le Technicien peut crocheter la porte de service');
      // Une goupille à la fois : elle monte tant que [E] est maintenu, et se juge quand on relâche.
      p.act = { target, p: this.lock.n / this.lockPins };
      this.lock.h = 0;
      if (!this.patrol.next) this.patrol.next = t + PATROL_FIRST;
      return;
    }
    if (target.startsWith('@rope:')) {
      if (!this.world.skylights.some((s) => s.id === target.slice(6))) return;
      if (p.carry) return this.deny(p, 'Il faut les mains vides pour grimper');
      p.act = { target, p: 0 };
      return;
    }
    if (target === '@drill' || target === '@charge' || target === '@vkey') {
      if (!this.rules.vaultWays || this.dyn.vaultOpen) return;
      const block = this.vaultBlock();
      if (block) return this.deny(p, block);
      if (target === '@vkey') {
        if (this.keyHolder !== id) return this.deny(p, 'Il faut la clé du chef');
        this.openVault(id, 'key');
        return;
      }
      const need = target === '@drill' ? 'drill' : 'charge';
      const it = p.carry ? this.items.find((i) => i.id === p.carry) : null;
      if (it?.k !== need) return this.deny(p, need === 'drill' ? 'Il faut la perceuse (à l’atelier)' : 'Il faut la charge explosive (à l’atelier)');
      if (need === 'charge' && this.bomb) return;
      p.act = { target, p: need === 'drill' ? this.vaultProgress : 0 };
      return;
    }
    if (target === 'vault') {
      if (this.dyn.vaultOpen) return;
      const block = this.vaultBlock();
      if (block) return this.deny(p, block);
      if (this.combo && this.cracked < DIAL_STEPS) return this.deny(p, 'Trouvez d’abord la combinaison du cadran');
      p.act = { target, p: this.vaultProgress };
      return;
    }
    const term = this.world.terminals.find((tt) => tt.id === target);
    if (term) {
      if ((this.terms[term.id] ?? -1) > t) return;
      if (this.crew && p.info.post !== 'hacker') return this.deny(p, 'Seul le Hacker peut pirater un terminal');
      p.act = { target, p: 0 };
      return;
    }
    const mate = this.players.get(target);
    if (mate && mate.st === 1 && mate !== p) {
      p.act = { target, p: 0 };
      return;
    }
  }

  /** G : lâcher ce qu'on porte ; les mains vides, poser la clé du coffre. */
  onDrop(id: string) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0) return;
    if (p.carry) return this.dropCarry(p);
    if (this.keyHolder !== id) return;
    this.keyHolder = '';
    this.items.push({ id: 'vaultkey', k: 'vaultkey', type: 0, x: p.x, y: p.y, c: null, sec: false });
    this.emit({ k: 'dropped', id, item: 'vaultkey', x: p.x, y: p.y });
  }

  /** Talent du Coureur à usage unique : Sprint ou Fantôme. */
  onSkill(id: string, skill: Skill) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0 || !SKILLS.includes(skill)) return;
    const i = SKILLS.indexOf(skill);
    if (p.sk[i] || !this.talent(p, skill)) return;
    p.sk[i] = this.t + TALENTS[skill].v.time;
    this.emit({ k: 'skill', id, skill, until: p.sk[i] });
  }

  /** Sifflet du Coureur (consommable) : les gardes à portée de voix viennent voir, fouillent un moment puis retournent à leur ronde. */
  onWhistle(id: string) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0) return;
    if (this.crew && p.info.post !== 'runner') return this.deny(p, 'Seul le Coureur a un sifflet');
    if (this.whistled >= this.whistleMax(p)) return this.deny(p, 'Plus de sifflet pour ce casse');
    const guards = this.lureGuards(p.x, p.y);
    // Entraînement : le sifflet ne s'épuise pas, pour réessayer si personne n'a entendu.
    if (this.tuto < 0) this.whistled++;
    this.emit({ k: 'whistle', id, x: p.x, y: p.y, guards });
  }

  /**
   * Un bruit en (x, y) (sifflet, leurre sonore, perceuse, alerte) : les gardes à portée de marche (`range`) viennent
   * voir, fouillent `wait` s, puis retournent à leur ronde. `only` : seulement ces gardes-là.
   */
  private lureGuards(x: number, y: number, range = WHISTLE_RANGE, wait = WHISTLE_WAIT, only?: (g: GuardInfo) => boolean): string[] {
    const t = this.t;
    const guards: string[] = [];
    for (const g of this.world.guards) {
      const gid = g.o.id;
      if (this.dyn.ko[gid] || this.baratins[gid] || this.asleep(gid, t) || (only && !only(g))) continue;
      const q = this.world.guardPose(g, t, this.dyn);
      const go = walkPath(this.world.walk, q.x, q.y, x, y);
      if (!go || pathLength(go) > range) continue;
      if (this.lureOne(g, x, y, wait, go)) guards.push(gid);
    }
    return guards;
  }

  /** Un garde va en (x, y) (par `go`, ou le plus court chemin), y fouille `wait` s, puis retourne au point de sa ronde qu'il avait quitté. */
  private lureOne(g: GuardInfo, x: number, y: number, wait = WHISTLE_WAIT, go?: number[]): boolean {
    const t = this.t;
    const gid = g.o.id;
    const q = this.world.guardPose(g, t, this.dyn);
    const path = go ?? walkPath(this.world.walk, q.x, q.y, x, y);
    if (!path) return false;
    // Déjà attiré : il retournera au point de sa ronde qu'il avait quitté.
    const [hx, hy] = this.lureHome(gid) ?? [q.x, q.y];
    const back = walkPath(this.world.walk, x, y, hx, hy);
    if (!back) return false;
    this.cutLures(gid, t);
    const v = guardSpeed(g.o);
    const t1 = t + pathLength(path) / v + wait;
    (this.dyn.lures[gid] ??= []).push([t, t1, ...path], [t1, t1 + pathLength(back) / v, ...back]);
    return true;
  }

  onEmp(id: string) {
    const p = this.players.get(id);
    if (!p || !this.running() || p.st !== 0) return;
    // Sans brouilleur de base (en équipe), celui du marché noir.
    if (p.emp > 0) p.emp--;
    else if (this.hasGear(id, 'emp')) this.spend(id, 'emp');
    else return;
    p.stats.emps++;
    const t = this.t;
    this.dyn.emps.push({ x: p.x, y: p.y, t0: t, t1: t + EMP_DURATION });
    this.emit({ k: 'emp', id, x: p.x, y: p.y });
  }

  /** Pouvoir d'opérateur sur un dispositif de sa couche (caméra, laser, grille, garde). */
  onPower(id: string, target: string) {
    if (!this.running()) return;
    const t = this.t;
    const fp = this.players.get(id);
    if (fp) {
      // Branché à la console du local technique : couper une caméra, ou (Accès distant) pirater un terminal.
      if (!fp.plug || fp.st !== 0 || t < fp.cd) return;
      const cam = this.world.cams.find((c) => c.o.id === target);
      if (!cam) return;
      if ((this.powers[target] ?? 0) >= FOREVER) return this.deny(fp, 'Cette caméra est détruite');
      this.powers[target] = t + this.powerTime(fp, 'camera');
      fp.cd = t + CONSOLE_COOLDOWN;
      fp.stats.powers++;
      this.updatePowers(t);
      this.emit({ k: 'power', id, target, kind: 'camera', until: this.powers[target] });
      return;
    }
    const op = this.operators.get(id);
    if (!op) return;
    if (t < op.cd) return;
    const o = this.level.objects.find((x) => x.id === target);
    const layer = deviceLayer(o?.kind);
    if (!o || !layer || !(this.layers[id] & layer)) return;
    if (o.kind === 'camera' && this.features.console && this.crew)
      return this.deny(id, 'Réseau vidéo isolé : il faut se brancher à la console du local technique');
    if ((this.powers[o.id] ?? 0) >= FOREVER || this.dyn.ko[o.id]) return;
    this.powers[o.id] = t + this.powerTime(op, o.kind);
    op.cd = t + POWER_COOLDOWN;
    op.stats.powers++;
    this.updatePowers(t);
    this.emit({ k: 'power', id, target: o.id, kind: o.kind, until: this.powers[o.id] });
  }

  /**
   * Cellule d'un trou (« @hole:x,y ») : un mur intérieur ou une vitre, bordé d'au moins deux cases praticables (le trou
   * mène quelque part), et jamais le mur d'enceinte.
   */
  private holeCell(target: string): [number, number] | null {
    const m = /^@hole:(\d+),(\d+)$/.exec(target);
    if (!m) return null;
    const x = Number(m[1]),
      y = Number(m[2]);
    if (!isInterior(x, y)) return null;
    const t = this.level.tiles[idx(x, y)];
    if (t !== TILE.WALL && t !== TILE.GLASS) return null;
    if (this.dyn.holes.some(([hx, hy]) => hx === x && hy === y)) return null;
    let open = 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
      if (this.world.walk[idx(x + dx, y + dy)]) open++;
    return open >= 2 ? [x, y] : null;
  }

  /** Faux appel radio (Guetteur, au van, une fois par casse) : le garde le plus proche du point va le fouiller. */
  onDispatch(id: string, x: number, y: number) {
    const op = this.operators.get(id);
    if (!op || !this.running() || !this.talent(op, 'dispatch') || this.once.has('dispatch') || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const t = this.t;
    const cx = Math.max(0, Math.min(GRID_W - 1, Math.floor(x))),
      cy = Math.max(0, Math.min(GRID_H - 1, Math.floor(y)));
    if (!this.world.walk[idx(cx, cy)]) return this.deny(id, 'Visez une case où un garde peut marcher');
    const px = cx + 0.5,
      py = cy + 0.5;
    let best: { g: GuardInfo; go: number[]; len: number } | null = null;
    for (const g of this.world.guards) {
      const gid = g.o.id;
      if (this.dyn.ko[gid] || this.baratins[gid] || this.asleep(gid, t) || g.o.role === 'dog') continue;
      const q = this.world.guardPose(g, t, this.dyn);
      const go = walkPath(this.world.walk, q.x, q.y, px, py);
      if (!go) continue;
      const len = pathLength(go);
      if (len > TALENTS.dispatch.v.range || (best && len >= best.len)) continue;
      best = { g, go, len };
    }
    this.once.add('dispatch');
    op.stats.powers++;
    const guard = best && this.lureOne(best.g, px, py, TALENTS.dispatch.v.wait, best.go) ? best.g.o.id : null;
    this.emit({ k: 'dispatch', id, x: px, y: py, guard });
  }

  /** Prise pirate (Hacker, au van, une fois par casse) : une caméra coupée malgré la console. */
  onTap(id: string, target: string) {
    const op = this.operators.get(id);
    const cam = this.world.cams.find((c) => c.o.id === target);
    if (!op || !cam || !this.running() || !this.talent(op, 'tap') || this.once.has('tap')) return;
    if ((this.powers[target] ?? 0) >= FOREVER) return this.deny(id, 'Cette caméra est détruite');
    const t = this.t;
    this.once.add('tap');
    this.powers[target] = t + this.powerTime(op, 'camera');
    op.stats.powers++;
    this.updatePowers(t);
    this.emit({ k: 'power', id, target, kind: 'camera', until: this.powers[target] });
    this.emit({ k: 'tap', id, target });
  }

  /** Boîte de dérivation (Technicien, au van, une fois par casse) : le circuit du dispositif visé est inversé un moment. */
  onJunction(id: string, target: string) {
    const op = this.operators.get(id);
    if (!op || !this.running() || !this.talent(op, 'junction') || this.once.has('junction')) return;
    const o = this.level.objects.find((x) => x.id === target);
    if (!o || !('channel' in o) || o.channel < 0) return this.deny(id, 'Visez un dispositif relié à un circuit ▲ ● ■');
    const t = this.t;
    const until = t + TALENTS.junction.v.time;
    this.once.add('junction');
    this.flips[o.channel] = until;
    op.stats.powers++;
    this.updateChannels(t);
    this.emit({ k: 'junction', id, ch: o.channel, until });
  }

  /** Badge cloné (Hacker, à la console, une fois par casse) : une porte à badge déverrouillée pour toute l'équipe. */
  onClone(id: string, target: string) {
    const p = this.players.get(id);
    const door = this.world.lockdoors.find((d) => d.id === target);
    if (!p || !door || !p.plug || p.st !== 0 || !this.running() || !this.talent(p, 'clone') || this.once.has('clone')) return;
    if (this.dyn.unlocked[door.id]) return this.deny(p, 'Cette porte est déjà ouverte');
    this.once.add('clone');
    this.dyn.unlocked[door.id] = true;
    p.stats.powers++;
    this.emit({ k: 'unlock', id, door: door.id });
    this.emit({ k: 'clone', id, door: door.id });
  }

  /** Durée d'un pouvoir sur ce dispositif, allongée par le talent de son poste. */
  private powerTime(p: { info: HeistPlayerInfo }, kind: string): number {
    const bonus = kind === 'guard' ? (this.talent(p, 'divert') ? TALENTS.divert.v.bonus : 0) : kind === 'camera' ? (this.talent(p, 'loop') ? TALENTS.loop.v.bonus : 0) : this.talent(p, 'bypass') ? TALENTS.bypass.v.bonus : 0;
    return POWER_TIME[kind] + bonus;
  }

  /** Court-circuit (Technicien, au van, une fois par casse) : tout le circuit du dispositif visé est coupé. */
  onShort(id: string, target: string) {
    const op = this.operators.get(id);
    if (!op || !this.running() || !this.talent(op, 'short') || this.once.has('short')) return;
    const o = this.level.objects.find((x) => x.id === target);
    if (!o || (o.kind !== 'laser' && o.kind !== 'gate' && o.kind !== 'camera')) return;
    // Son circuit ▲ ● ■ ; hors circuit, tout ce qui l'entoure.
    const ch = o.channel;
    const t = this.t;
    const until = t + TALENTS.short.v.time;
    this.once.add('short');
    for (const x of this.level.objects)
      if ((x.kind === 'laser' || x.kind === 'camera' || x.kind === 'gate') && (ch >= 0 ? x.channel === ch : Math.hypot(x.x - o.x, x.y - o.y) <= TALENTS.short.v.range) && (this.powers[x.id] ?? 0) < until)
        this.powers[x.id] = until;
    op.stats.powers++;
    this.updatePowers(t);
    this.emit({ k: 'short', id, ch, until });
  }

  /** Somnifère (Guetteur, au van, une fois par casse) : le garde s'endort sur place ; il ne voit plus rien. */
  onSleep(id: string, target: string) {
    const op = this.operators.get(id);
    const g = this.world.guards.find((x) => x.o.id === target);
    if (!op || !g || !this.running() || !this.talent(op, 'sleep') || this.once.has('sleep') || this.dyn.ko[target]) return;
    const t = this.t;
    const until = t + TALENTS.sleep.v.time;
    const pose = this.world.guardPose(g, t, this.dyn);
    this.once.add('sleep');
    this.cutLures(target, t);
    (this.dyn.stops[target] ??= []).push([t, until, pose.x + Math.cos(pose.a), pose.y + Math.sin(pose.a)]);
    this.dyn.sleep[target] = until;
    op.stats.powers++;
    this.emit({ k: 'sleep', id, guard: target, until });
  }

  /** Branché à la console : détruire une caméra pour tout le casse (nombre limité). */
  onDestroy(id: string, target: string) {
    const p = this.players.get(id);
    const cam = this.world.cams.find((c) => c.o.id === target);
    if (!p || !cam || !p.plug || p.st !== 0 || !this.running() || this.killsLeft() <= 0) return;
    const t = this.t;
    if (t < p.cd) return;
    if ((this.powers[target] ?? 0) >= FOREVER) return this.deny(p, 'Cette caméra est déjà détruite');
    this.camKilled++;
    this.powers[target] = FOREVER;
    p.cd = t + CONSOLE_COOLDOWN;
    p.stats.powers++;
    this.updatePowers(t);
    this.emit({ k: 'destroy', id, target });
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
    const kind = this.level.objects.find((o) => o.id === by)?.kind;
    if (this.dyn.ko[by] || this.asleep(by, t)) return;
    // Passe-muraille : à plat ventre, les lasers passent au-dessus.
    if (kind === 'laser' && p.sk[2] > t) return;
    const g = kind === 'guard' ? this.world.guards.find((g) => g.o.id === by) : undefined;
    // L'employé de nuit et l'opérateur vidéo n'arrêtent personne ; les caméras que regarde l'opérateur donnent l'alerte, sans arrêter.
    if ((g && !arrests(g.o)) || (kind === 'camera' && this.monitor)) return;
    const role = g?.o.role;
    // Soudoyé, ou dans un fumigène, on n'est pas vu (un laser, si)… mais un garde qu'on bouscule vous attrape quand même.
    // Le chien, lui, vous sent même dans la fumée.
    const q = g && this.world.guardPose(g, t, this.dyn);
    const touch = !!q && Math.hypot(q.x - p.x, q.y - p.y) < GUARD_TOUCH + 0.6;
    if (!touch && ((this.dyn.bribed[by] ?? 0) > t || ((kind === 'guard' || kind === 'camera') && role !== 'dog' && this.inSmoke(p.x, p.y, t)))) return;
    // Déguisé, on ne se fait prendre que par un laser… ou par un garde ou une caméra près du coffre (marge pour le décalage réseau).
    // Le chef de la sécurité et le chien ne se laissent pas tromper par le déguisement.
    const v = this.world.vault;
    // Uniforme volé : même près du coffre, un garde de plus n'étonne personne.
    const restricted = !p.uni && (kind === 'guard' || kind === 'camera') && Math.hypot(v.x + 1 - p.x, v.y + 1 - p.y) < RESTRICTED_RANGE + 1;
    if (p.dg > 0 && kind !== 'laser' && !restricted && role !== 'chief' && role !== 'dog') return;
    this.arrest(p, by);
  }

  private arrest(p: HP, by: string) {
    const t = this.t;
    const id = p.info.id;
    p.st = 1;
    p.arrestedAt = t;
    // Entraînement : on repart vite, d'un point de reprise proche (voir la scène).
    p.rt = t + (this.scene ? SCENE_RESPAWN : RESPAWN_TIME);
    // Bon avocat (marché noir) : pas de frais pour cette arrestation, et l'on repart plus vite.
    if (this.hasGear(id, 'lawyer')) {
      this.spend(id, 'lawyer');
      this.lawyered++;
      p.rt = Math.min(p.rt, t + RESPAWN_TIME * GEAR.lawyer.v.respawn);
    }
    p.act = null;
    p.job = null;
    p.uni = false;
    p.m = 0;
    p.s = 1;
    p.stats.arrests++;
    const layer = deviceLayer(this.level.objects.find((o) => o.id === by)?.kind);
    if (layer && !(this.layers[id] & layer)) p.stats.blind++;
    this.dropCarry(p);
    this.addAlarm(t);
    this.emit({ k: 'arrest', id, by: String(by).slice(0, 40), x: p.x, y: p.y });
    this.raise(1, 'arrest');
    if (this.fail('arrest')) return;
    // Plus personne de libre : tout le monde repart vite du van.
    if ([...this.players.values()].every((q) => q.st === 1)) for (const q of this.players.values()) q.rt = Math.min(q.rt, t + 2.5);
  }

  /** Mode Expert : une faute fait rater le casse sur-le-champ. */
  private fail(cause: NonNullable<HeistResult['cause']>): boolean {
    if (!this.expert) return false;
    this.cause = cause;
    this.finish(false);
    return true;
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
    this.emit({ k: 'dropped', id: p.info.id, item: item.id, x: item.x, y: item.y });
  }

  private checkExtraction(p: HP) {
    if (!p.carry || p.carry.startsWith('body:') || !this.world.isOutside(p.x, p.y)) return;
    const item = this.items.find((i) => i.id === p.carry);
    // Les outils ne sont pas du butin : on les garde en main.
    if (item && item.k !== 'diamond' && item.k !== 'valuable') return;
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

  targetPoint(target: string, p?: HP): { x: number; y: number; r: number } | null {
    const w = this.world;
    if (target === '@service') return { x: w.entry.x + 0.5, y: w.entry.y + 0.5, r: INTERACT_RANGE + 0.3 };
    if (target.startsWith('@hole:')) {
      const c = this.holeCell(target);
      return c ? { x: c[0] + 0.5, y: c[1] + 0.5, r: INTERACT_RANGE + 0.3 } : null;
    }
    if (target.startsWith('@uniform:') || target.startsWith('@search:')) {
      const body = this.items.find((i) => i.k === 'body' && i.id === 'body:' + target.slice(target.indexOf(':') + 1));
      return body ? { x: body.x, y: body.y, r: INTERACT_RANGE } : null;
    }
    const con = w.consoles.find((c) => c.id === target);
    if (con) return { x: con.x + 0.5, y: con.y + 0.5, r: INTERACT_RANGE + 0.2 };
    const g = w.guards.find((x) => x.o.id === target || 'kill:' + x.o.id === target);
    if (g && target !== g.o.id) {
      const pose = w.guardPose(g, this.t, this.dyn);
      return { x: pose.x, y: pose.y, r: TAKEDOWN_RANGE };
    }
    if (g) {
      const pose = w.guardPose(g, this.t, this.dyn);
      return { x: pose.x, y: pose.y, r: BARATIN_RANGE };
    }
    const la = w.lasers.find((l) => l.o.id === target);
    if (la) {
      // Émetteur le plus proche : la pince coupe le laser à sa source.
      const d1 = p ? Math.hypot(la.x1 - p.x, la.y1 - p.y) : 0,
        d2 = p ? Math.hypot(la.x2 - p.x, la.y2 - p.y) : 1;
      return d1 <= d2 ? { x: la.x1, y: la.y1, r: INTERACT_RANGE } : { x: la.x2, y: la.y2, r: INTERACT_RANGE };
    }
    const gt = w.gates.find((x) => x.id === target);
    if (gt) return { x: gt.x + 0.5, y: gt.y + 0.5, r: INTERACT_RANGE + 0.2 };
    if (target === 'vault' || target === '@drill' || target === '@charge' || target === '@vkey') return { x: w.vault.x + 1, y: w.vault.y + 1, r: INTERACT_RANGE + 0.75 };
    if (target.startsWith('@rope:')) {
      // Dehors : au pied de l'échelle de secours ; dedans : sous la verrière.
      const s = w.skylights.find((x) => x.id === target.slice(6));
      if (!s) return null;
      return !p || w.isOutside(p.x, p.y) ? { x: s.lx + 0.5, y: s.ly + 0.5, r: INTERACT_RANGE } : { x: s.x + 0.5, y: s.y + 0.5, r: INTERACT_RANGE };
    }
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
    const guardPoses = this.world.guards.filter((g) => !this.dyn.ko[g.o.id]).map((g) => this.world.guardPose(g, t, this.dyn));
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
    // Boîte de dérivation : le circuit est inversé le temps du gadget.
    for (let c = 0; c < ch.length; c++) if ((this.flips[c] ?? 0) > t) ch[c] = !ch[c];
    this.dyn.ch = ch;
  }

  tick() {
    const t = this.t;
    const dt = Math.max(0, Math.min(0.2, t - this.lastT));
    this.lastT = t;
    if (this.running()) {
      this.updateChannels(t);
      this.updatePowers(t);
      this.lockStep(t, dt);
      this.watchParked(t, dt);
      // Temps passé à chaque poste : l'XP de la mission se partage d'après lui.
      for (const p of [...this.players.values(), ...this.operators.values()]) {
        const post = p.info.post;
        if (post) p.stats.posts[post] = (p.stats.posts[post] ?? 0) + dt;
      }
      // Coffre : progression partagée.
      let drillers = 0;
      for (const p of this.players.values()) {
        if (p.st !== 0 || !p.act) continue;
        const pt = this.targetPoint(p.act.target, p);
        if (!pt || Math.hypot(pt.x - p.x, pt.y - p.y) > pt.r + 0.5) {
          p.act = null;
          continue;
        }
        if (p.act.target === 'vault') drillers++;
      }
      if (drillers > 0 && !this.dyn.vaultOpen) {
        this.vaultProgress = Math.min(1, this.vaultProgress + (dt / VAULT_TIME) * (drillers >= 2 ? 1.8 : 1));
        if (this.vaultProgress >= 1) this.openVault([...this.players.values()].find((p) => p.act?.target === 'vault')?.info.id ?? '');
      }
      for (const p of this.players.values()) {
        if (!p.act) continue;
        if (p.act.target === 'vault') {
          p.act.p = this.vaultProgress;
          continue;
        }
        const tg = p.act.target;
        if (tg === '@service') {
          if (!this.todo.has('service')) p.act = null;
          continue;
        }
        // Verrière : grimper les mains vides.
        if (tg.startsWith('@rope:')) {
          if (p.carry) {
            p.act = null;
            continue;
          }
          p.act.p += dt / ROPE_TIME;
          if (p.act.p >= 1) {
            p.act = null;
            this.climb(p, tg.slice(6));
          }
          continue;
        }
        // Perceuse : le coffre cède peu à peu, mais chaque bruit attire les gardes alentour.
        if (tg === '@drill' || tg === '@charge') {
          const it = p.carry ? this.items.find((i) => i.id === p.carry) : null;
          if (it?.k !== (tg === '@drill' ? 'drill' : 'charge') || this.dyn.vaultOpen || (tg === '@charge' && this.bomb)) {
            p.act = null;
            continue;
          }
          if (tg === '@drill') {
            this.vaultProgress = Math.min(1, this.vaultProgress + dt / DRILL_TIME);
            p.act.p = this.vaultProgress;
            this.drillNoise += dt;
            if (this.drillNoise >= DRILL_NOISE) {
              this.drillNoise = 0;
              const v = this.world.vault;
              const guards = this.lureGuards(v.x + 1, v.y + 2.2);
              this.emit({ k: 'noise', x: v.x + 1, y: v.y + 1, guards });
              this.raise(1, 'drill', false);
            }
            if (this.vaultProgress >= 1) {
              p.act = null;
              this.openVault(p.info.id, 'drill');
            }
            continue;
          }
          // Charge explosive : posée contre le coffre, elle saute quelques secondes plus tard.
          p.act.p += dt / CHARGE_PLANT;
          if (p.act.p >= 1) {
            p.act = null;
            p.carry = null;
            this.items = this.items.filter((i) => i !== it);
            const v = this.world.vault;
            this.bomb = { x: v.x + 1, y: v.y + 2.2, at: t + CHARGE_DELAY, by: p.info.id };
            this.emit({ k: 'plant', id: p.info.id, at: this.bomb.at });
          }
          continue;
        }
        // Fouille d'un garde à terre : au bout, ses poches sont vides (clé du coffre, badge au sol).
        if (tg.startsWith('@search:')) {
          const gid = tg.slice(8);
          if (!this.dyn.ko[gid] || this.searched.has(gid)) {
            p.act = null;
            continue;
          }
          p.act.p += dt / SEARCH_TIME;
          if (p.act.p >= 1) {
            p.act = null;
            this.searchBody(p, gid);
          }
          continue;
        }
        // Uniforme volé : au bout, le Guetteur est déguisé en garde.
        if (tg.startsWith('@uniform:')) {
          const gid = tg.slice(9);
          if (p.carry || !this.dyn.ko[gid] || this.once.has('uniform') || !(p.dg > 0)) {
            p.act = null;
            continue;
          }
          p.act.p += dt / TALENTS.uniform.v.time;
          if (p.act.p >= 1) {
            p.act = null;
            this.once.add('uniform');
            p.uni = true;
            p.stats.powers++;
            this.emit({ k: 'uniform', id: p.info.id, guard: gid });
          }
          continue;
        }
        // Trou dans un mur (bruyant) ou vitre découpée (sans bruit) : au bout, la case devient un passage pour tout le monde.
        if (tg.startsWith('@hole:')) {
          const c = this.holeCell(tg);
          const glass = !!c && this.level.tiles[idx(c[0], c[1])] === TILE.GLASS;
          const tool: TalentId = glass ? 'glass' : 'drill';
          if (!c || p.carry || this.once.has(tool)) {
            p.act = null;
            continue;
          }
          p.act.p += dt / TALENTS[tool].v.time;
          if (!glass) {
            this.holeNoise += dt;
            if (this.holeNoise >= TALENTS.drill.v.noise) {
              this.holeNoise = 0;
              const guards = this.lureGuards(c[0] + 0.5, c[1] + 0.5);
              this.emit({ k: 'noise', x: c[0] + 0.5, y: c[1] + 0.5, guards });
              this.raise(1, 'drill', false);
            }
          }
          if (p.act.p >= 1) {
            p.act = null;
            this.once.add(tool);
            this.dyn.holes.push(c);
            this.world.applyHoles(this.dyn.holes);
            p.stats.powers++;
            // Le bruit du dernier coup : les gardes alentour viennent voir le trou.
            const guards = glass ? [] : this.lureGuards(c[0] + 0.5, c[1] + 0.5);
            this.emit({ k: 'hole', id: p.info.id, x: c[0], y: c[1], glass, guards });
          }
          continue;
        }
        if (tg.startsWith('kill:')) {
          const gid = tg.slice(5);
          // Le garde assommé s'est relevé, ou un autre l'a mis à terre : on lâche.
          if (!this.stuns[gid] && this.grips[gid]?.by !== p.info.id) {
            p.act = null;
            continue;
          }
          // Le coup à deux : un garde assommé à l'instant se neutralise bien plus vite.
          const fresh = !!this.stuns[gid] && t - (this.stunAt[gid] ?? -1e9) < NEUTRALIZE_FRESH;
          p.act.p += dt / (fresh ? NEUTRALIZE_TIME_FRESH : NEUTRALIZE_TIME);
          if (p.act.p >= 1) {
            p.act = null;
            delete this.grips[gid];
            const pose = this.world.guardPose(this.world.guards.find((g) => g.o.id === gid)!, t, this.dyn);
            this.takedown(gid, pose.x, pose.y, p.info.id, true);
          }
          continue;
        }
        if (this.baratins[tg] === p.info.id) {
          const stop = this.dyn.stops[tg][this.dyn.stops[tg].length - 1];
          p.act.p = Math.min(1, (t - stop[0]) / (stop[1] - stop[0]));
          if (t >= stop[1]) {
            p.act = null;
            this.pickpocket(p, tg);
          }
          continue;
        }
        const laser = this.world.lasers.find((l) => l.o.id === tg);
        const gate = this.world.gates.find((g) => g.id === tg);
        if (laser || gate) {
          if (gate && !this.world.gateOpen(gate, this.dyn)) {
            p.act = null;
            continue;
          }
          p.act.p += dt / (laser ? CUT_TIME : WEDGE_TIME);
          if (p.act.p >= 1) {
            this.powers[tg] = FOREVER;
            p.act = null;
            this.updatePowers(t);
            this.emit(laser ? { k: 'cut', id: p.info.id, laser: tg } : { k: 'wedge', id: p.info.id, gate: tg });
            if (laser) {
              this.laserCut++;
              this.techCuts++;
              this.bumpContract('tech');
            }
          }
          continue;
        }
        const term = this.world.terminals.find((tm) => tm.id === p.act!.target);
        if (term) {
          // Le Hacker sur le terrain pirate deux fois plus vite.
          p.act.p += (dt / TERMINAL_HACK) * (this.crew && p.info.post === 'hacker' ? 2 : 1);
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
          p.act.p += dt / TALENTS.lockpick.v.time;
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
      // Travaux à la console : ils avancent tant qu'on reste branché.
      for (const p of this.players.values()) {
        if (!p.job) continue;
        if (!p.plug || p.st !== 0) {
          p.job = null;
          continue;
        }
        p.job.p += (dt / ALARM_CUT) * (this.talent(p, 'transfer') ? TALENTS.transfer.v.speed : 1);
        if (p.job.p < 1) continue;
        p.job = null;
        this.clearStage('alarm', p.info.id);
      }
      // Règles avancées : la charge qui saute, la radio des binômes, les chiens, les écrans de l'opérateur vidéo, la fin de la méfiance.
      if (this.bomb && t >= this.bomb.at) this.explode();
      if (this.pairs.size && t >= this.radioAt) {
        this.radioAt = nextRadio(t);
        this.radioCall();
      }
      if (this.dogs.length) this.dogStep(t);
      if (this.monitor && !this.monitorUp(t)) {
        for (const c of this.world.cams) if ((this.powers[c.o.id] ?? 0) < t + 0.3) this.powers[c.o.id] = t + 0.3;
        this.updatePowers(t);
      }
      if (this.alertLvl === 1 && t >= this.waryUntil) {
        this.alertLvl = 0;
        this.emit({ k: 'alert', lvl: 0 });
      }
      // Leurres sonores : ils sonnent à leur heure
      for (const d of this.decoys.filter((d) => t >= d.at)) this.emit({ k: 'decoy', id: d.by, x: d.x, y: d.y, guards: this.lureGuards(d.x, d.y) });
      this.decoys = this.decoys.filter((d) => t < d.at);
      this.endBaratins(t);
      this.endGrips(t);
      this.spotBodies(t, dt);
      for (const [gid, until] of Object.entries(this.stuns)) if (t >= until) this.wake(gid);
      // Retour au van des arrêtés (à l'entraînement, au point de reprise du chapitre s'il y en a un).
      for (const p of this.players.values()) {
        if (p.st === 1 && t >= p.rt) {
          const [x, y] = this.scene?.checkpoint ?? this.world.entry.spawns[this.spawnIdx++ % this.world.entry.spawns.length];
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
      this.scene?.tick(t);
      // Pas de chrono : seule une durée imposée en dev termine le casse (jamais à l'entraînement).
      if (this.duration > 0 && t >= this.duration && this.tuto < 0) this.finish(false);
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

  /** Badge que portait ce garde : il tombe au sol, n'importe qui peut le ramasser. Renvoie sa couleur. */
  private dropCard(gid: string, x: number, y: number): number | undefined {
    const card = this.world.guards.find((g) => g.o.id === gid)?.o.card;
    if (card === undefined || this.cardsDropped.has(gid)) return undefined;
    this.cardsDropped.add(gid);
    this.items.push({ id: 'card:' + gid, k: 'card', type: card, x: x - 0.4, y: y + 0.3, c: null, sec: false });
    return card;
  }

  /** Clé du coffre au sol, un peu à côté (pour qu'on la voie) : n'importe qui peut la ramasser. */
  private dropKey(x: number, y: number) {
    if (!this.items.some((i) => i.k === 'vaultkey')) this.items.push({ id: 'vaultkey', k: 'vaultkey', type: 0, x: x + 0.45, y: y + 0.35, c: null, sec: false });
  }

  /** Garde à terre : il ne patrouille plus et son corps reste au sol. Assommé, il se relève au bout de STUN_TIME ; neutralisé (`kill`), jamais, et son corps se porte. */
  private takedown(gid: string, x: number, y: number, by: string, kill: boolean) {
    const t = this.t;
    // Déjà assommé (neutralisé à terre) : il ne se relèvera pas, son corps reste où il est.
    const down = !!this.stuns[gid];
    delete this.stuns[gid];
    this.dyn.ko[gid] = true;
    delete this.baratins[gid];
    // Le Guetteur frappe proprement et sait chercher : le porteur de la clé du coffre la laisse tomber (règles avancées :
    // la clé du chef), le badge aussi. Un autre poste assomme moins longtemps, avec du bruit, et laisse les poches au Guetteur.
    const who = this.players.get(by)?.info ?? this.operators.get(by)?.info;
    const pro = kill || !who || who.post === 'guard';
    const g0 = this.world.guards.find((x) => x.o.id === gid)!;
    const chief = !down && !!this.rules.vaultWays && g0.o.role === 'chief' && !this.chiefKey;
    if (chief) this.chiefKey = true;
    const key = pro && !down && !this.searched.has(gid) && ((gid === this.keyGuard && this.todo.has('key')) || chief);
    if (key) this.dropKey(x, y);
    const card = pro && !down && !this.searched.has(gid) ? this.dropCard(gid, x, y) : undefined;
    if (pro) this.searched.add(gid);
    const stun = pro ? STUN_TIME : STUN_TIME_ROUGH;
    if (!kill) this.stunAt[gid] = t;
    this.takedowns++;
    const home = this.lureHome(gid);
    if (kill) this.neutralized++;
    else if (home) {
      // Attiré par un sifflet : il se relève où il est tombé, puis retourne à sa ronde.
      this.cutLures(gid, t);
      const g = this.world.guards.find((x) => x.o.id === gid)!;
      const back = walkPath(this.world.walk, x, y, home[0], home[1]) ?? [x, y, home[0], home[1]];
      const up = t + stun;
      this.dyn.lures[gid].push([t, up, x, y], [up, up + pathLength(back) / guardSpeed(g.o), ...back]);
      this.stuns[gid] = up;
    } else {
      // Ronde suspendue pendant qu'il est à terre : il la reprend là où il est tombé. Un renfort qui dort (sa ronde est
      // déjà suspendue jusqu'à l'alerte) se rendort en se relevant.
      const stops = (this.dyn.stops[gid] ??= []);
      if (!stops.some((st) => st[1] >= FOREVER)) {
        for (const st of stops) st[1] = Math.min(st[1], t);
        stops.push([t, t + stun, x, y]);
      }
      this.stuns[gid] = t + stun;
    }
    if (!down) this.items.push({ id: 'body:' + gid, k: 'body', type: 0, x, y, c: null, sec: false, home: [x, y] });
    // Le coup moins propre fait du bruit : les gardes tout près viennent voir.
    const guards = !pro && !down ? this.lureGuards(x, y, KO_NOISE_RANGE) : [];
    this.emit({ k: 'takedown', id: by, guard: gid, key, kill, card, guards: guards.length ? guards : undefined });
  }

  /** Le Guetteur fouille un garde à terre : la clé du coffre ou son badge tombent par terre (pas de contrat pour ça). */
  private searchBody(p: HP, gid: string) {
    if (this.searched.has(gid)) return;
    this.searched.add(gid);
    const body = this.items.find((i) => i.id === 'body:' + gid);
    const x = body?.x ?? p.x,
      y = body?.y ?? p.y;
    const g0 = this.world.guards.find((g) => g.o.id === gid);
    const chief = !!g0 && !!this.rules.vaultWays && g0.o.role === 'chief' && !this.chiefKey;
    if (chief) this.chiefKey = true;
    const key = (gid === this.keyGuard && this.todo.has('key')) || chief;
    if (key) this.dropKey(x, y);
    const card = this.dropCard(gid, x, y);
    this.emit({ k: 'pocket', id: p.info.id, guard: gid, key, card });
  }

  /** Garde assommé qui se relève : il reprend sa ronde. */
  private wake(gid: string) {
    delete this.stuns[gid];
    delete this.dyn.ko[gid];
    this.items = this.items.filter((i) => i.id !== 'body:' + gid);
    this.emit({ k: 'wake', guard: gid });
  }

  /** Point de ronde où revient un garde attiré par un sifflet, ou null s'il fait sa ronde. */
  private lureHome(gid: string): [number, number] | null {
    const l = this.dyn.lures[gid]?.at(-1);
    return l && l[1] > this.t ? [l[l.length - 2], l[l.length - 1]] : null;
  }

  /** Détour interrompu à l'instant t : le garde s'arrête là où il est. */
  private cutLures(gid: string, t: number) {
    const ls = this.dyn.lures[gid]?.filter((l) => l[0] < t) ?? [];
    for (const l of ls) l[1] = Math.min(l[1], t);
    this.dyn.lures[gid] = ls;
  }

  /** Coups de sifflet permis par casse : un de plus avec le talent du Coureur. */
  private whistleMax(p: HP): number {
    void p;
    return WHISTLE;
  }

  /** Neutralisations permises par casse (Guetteur seulement) : une de plus avec son talent. */
  private neutralizeMax(p: HP): number {
    void p;
    return NEUTRALIZE;
  }

  /** Un garde qui voit un corps (au sol ou porté) donne l'alerte générale : casse raté. */
  private spotBodies(t: number, dt: number) {
    const bodies = this.items.filter((i) => i.k === 'body' && !i.found);
    if (!bodies.length) return;
    // Portes ouvertes par un passage proche (comme à l'écran) : fermées, elles cachent les corps.
    const guards = this.world.guards.filter((g) => !this.dyn.ko[g.o.id] && !this.asleep(g.o.id, t) && !((this.dyn.bribed[g.o.id] ?? 0) > t)).map((g) => ({ id: g.o.id, pose: this.world.guardPose(g, t, this.dyn) }));
    const near = (x: number, y: number) => [...this.players.values(), ...guards.map((g) => g.pose)].some((q) => Math.abs(q.x - x) < 1.15 && Math.abs(q.y - y) < 1.15);
    const block = this.world.updateBlock(this.world.doors.map((d) => (!d.lock || !!this.dyn.unlocked[d.lock.id]) && near(d.x + 0.5, d.y + 0.5)));
    for (const g of guards) {
      let sees: Item | null = null;
      for (const b of bodies) {
        const c = b.c ? this.players.get(b.c) : null;
        const x = c ? c.x : b.x,
          y = c ? c.y : b.y;
        if (guardSeeRate(g.pose, x, y, block) > 0) sees = b;
      }
      if (!sees) {
        delete this.bodySeen[g.id];
        continue;
      }
      this.bodySeen[g.id] = (this.bodySeen[g.id] ?? 0) + dt;
      if (this.bodySeen[g.id] >= BODY_SPOT_TIME) {
        // Entraînement : pas d'échec ; alerte, et le corps retourne là où le garde est tombé.
        if (this.scene) {
          const holder = sees.c ? this.players.get(sees.c) : null;
          if (holder) holder.carry = null;
          sees.c = null;
          [sees.x, sees.y] = sees.home ?? [sees.x, sees.y];
          this.bodySeen = {};
          this.addAlarm(t, 6);
          this.scene.bodySeen();
          return;
        }
        // Paliers d'alerte : ce n'est pas fini, c'est l'alerte ; le garde va voir le corps.
        if (this.rules.tiers) {
          sees.found = true;
          this.bodySeen = {};
          this.emit({ k: 'body', guard: g.id, body: sees.id });
          const gi = this.world.guards.find((x) => x.o.id === g.id);
          if (gi) this.lureOne(gi, sees.x, sees.y);
          this.raise(2, 'body');
          return;
        }
        this.bodyFound = true;
        this.addAlarm(t, 30);
        this.emit({ k: 'body', guard: g.id, body: sees.id });
        this.finish(false);
        return;
      }
    }
  }

  /** Baratins terminés ou interrompus : le garde reprend sa ronde et se méfie un moment. */
  private endBaratins(t: number) {
    for (const [g, pid] of Object.entries(this.baratins)) {
      const p = this.players.get(pid);
      const stop = this.dyn.stops[g][this.dyn.stops[g].length - 1];
      if (p && p.st === 0 && p.act?.target === g && t < stop[1]) continue;
      if (stop[1] > t) stop[1] = t;
      delete this.baratins[g];
      this.baratinCd[g] = t + BARATIN_COOLDOWN;
    }
  }

  /** Neutralisation interrompue (R relâché, trop loin, arrêté) : le garde reprend sa ronde. */
  private endGrips(t: number) {
    for (const [g, { by, stop }] of Object.entries(this.grips)) {
      const p = this.players.get(by);
      if (p && p.st === 0 && p.act?.target === 'kill:' + g) continue;
      if (stop && stop[1] > t) stop[1] = t;
      delete this.grips[g];
    }
  }

  finish(success: boolean) {
    if (this.done) return;
    this.done = success ? 1 : 2;
    this.endT = this.duration > 0 ? Math.min(this.duration, Math.max(0, this.t)) : Math.max(0, this.t);
    // Le van démarre : ceux qui sont encore dans le bâtiment (libres) y restent.
    if (success && this.features.chain && this.crew)
      this.left = [...this.players.values()].filter((p) => p.st !== 1 && !this.offline.has(p.info.id) && !this.world.isOutside(p.x, p.y)).length;
    for (const p of this.players.values()) p.act = null;
    this.emit({ k: 'end', success });
    this.ended = true;
    this.onEnd(this);
  }

  /** Ce joueur (sur le terrain ou au van) a-t-il ce talent ? Il faut tenir son poste (seul, on a ceux de son niveau). */
  private talent(p: { info: HeistPlayerInfo }, id: TalentId): boolean {
    return hasTalent(id, p.info, this.crew);
  }

  /** Quelqu'un dans l'équipe a-t-il ce talent ? */
  private teamHas(id: TalentId): boolean {
    return [...this.players.values(), ...this.operators.values()].some((p) => this.talent(p, id));
  }

  /** Caméras qu'on peut encore détruire depuis la console (Sabotage : une de plus). */
  killsLeft(): number {
    return CAM_DESTROY - this.camKilled;
  }

  /** Lasers qu'on peut encore couper pour de bon à la pince (Pince de rechange : un de plus). */
  cutsLeft(): number {
    return LASER_CUTS - this.laserCut;
  }

  /** Garde endormi (Somnifère) : il ne voit plus rien. */
  private asleep(gid: string, t = this.t): boolean {
    return (this.dyn.sleep[gid] ?? 0) > t;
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
        dg: Math.round(p.dg * 100) / 100,
        un: p.uni || undefined,
        pl: p.plug,
        jb: p.job ? { k: p.job.k, p: Math.round(p.job.p * 1000) / 1000 } : null,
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
      cd: Object.fromEntries([...[...this.operators.entries()].map(([id, o]) => [id, o.cd]), ...[...this.players.values()].filter((p) => p.plug).map((p) => [p.info.id, p.cd])]),
      van: [...this.operators.keys()],
      ly: this.layers,
      stops: this.dyn.stops,
      lures: this.dyn.lures,
      kill: this.killsLeft(),
      pince: this.cutsLeft(),
      dial: this.combo ? { n: this.cracked, v: this.dialV, at: [...this.players.keys()].some((id) => this.atDial(id)), sig: this.cracked < DIAL_STEPS ? Math.round(dialSignal(this.dialV, this.combo[this.cracked]) * 1000) / 1000 : 0 } : null,
      ko: Object.keys(this.dyn.ko),
      stun: this.stuns,
      pk: this.searched.size ? [...this.searched] : undefined,
      sa: Object.keys(this.stunAt).length ? this.stunAt : undefined,
      nz: this.neutralized,
      bz: this.baratined,
      wh: this.whistled,
      todo: [...this.todo],
      jam: this.jams,
      al: this.rules.tiers ? [this.alertLvl, Math.round(this.waryUntil * 100) / 100] : undefined,
      bomb: this.bomb ? { x: this.bomb.x, y: this.bomb.y, at: this.bomb.at } : undefined,
      vk: this.keyHolder || undefined,
      zz: Object.keys(this.dyn.sleep).length ? this.dyn.sleep : undefined,
      rush: this.dyn.rush.length ? this.dyn.rush : undefined,
      smk: this.dyn.smokes.length ? this.dyn.smokes : undefined,
      brb: Object.keys(this.dyn.bribed).length ? this.dyn.bribed : undefined,
      kit: this.kit.size ? Object.fromEntries([...this.kit].map(([id, k]) => [id, [...k]])) : undefined,
      dco: this.decoys.length ? this.decoys.map((d) => ({ x: d.x, y: d.y, at: d.at })) : undefined,
      once: this.once.size ? [...this.once] : undefined,
      holes: this.dyn.holes.length ? this.dyn.holes : undefined,
      jct: Object.entries(this.flips).find(([, until]) => until > t) ? (Object.entries(this.flips).filter(([, u]) => u > t).map(([c, u]) => [Number(c), u])[0] as [number, number]) : undefined,
      sealed: this.dyn.sealed,
      lock: this.todo.has('service')
        ? { n: this.lock.n, h: Math.round(this.lock.h * 1000) / 1000, z: Math.round(this.lock.z * 1000) / 1000, on: !!this.picker(), pat: this.patrol.ph, need: this.lockPins }
        : undefined,
      ct: Object.fromEntries(Object.entries(this.contracts).map(([c, need]) => [c, [Math.min(need, this.ctCount(c as ContractPost)), need]])),
      sc: this.scene?.snap(),
    };
  }

  /** Défis du bâtiment réussis pendant ce casse. */
  private featsWon(stats: Record<string, PlayerStats>) {
    return featsWon(this.level, {
      success: this.done === 1,
      time: this.done ? this.endT : Math.max(0, this.t),
      arrests: Object.values(stats).reduce((a, s) => a + s.arrests, 0),
      alert: this.maxAlert,
      takedowns: this.takedowns,
      roof: this.roofEntry,
      vault: this.vaultHow,
      valuables: this.items.filter((i) => i.k === 'valuable' && i.sec).length,
    });
  }

  result(): HeistResult {
    const stats: Record<string, PlayerStats> = {};
    for (const p of this.players.values()) stats[p.info.id] = p.stats;
    for (const [id, o] of this.operators) stats[id] = o.stats;
    return {
      success: this.done === 1,
      time: this.done ? this.endT : Math.max(0, this.t),
      diamond: this.items.some((i) => i.k === 'diamond' && i.sec),
      valuables: this.items.filter((i) => i.k === 'valuable' && i.sec).length,
      vaultOpened: this.vaultOpened,
      body: this.bodyFound,
      cause: this.cause,
      expert: this.expert,
      diamondTouched: this.diamondTouched,
      police: this.police,
      contracts: [...this.contractsDone],
      left: this.left,
      lawyered: this.lawyered || undefined,
      alert: this.rules.tiers ? this.maxAlert : undefined,
      vaultHow: this.vaultHow,
      feats: this.rules.feats ? this.featsWon(stats) : undefined,
      arrests: Object.values(stats).reduce((a, s) => a + s.arrests, 0),
      stats,
      replay: { dt: REPLAY_DT, ids: this.replayIds, frames: this.replayFrames, events: this.replayEvents },
      evening: this.evening,
    };
  }
}

function newStats(): PlayerStats {
  return { arrests: 0, frees: 0, secured: 0, emps: 0, dist: 0, hacks: 0, blind: 0, powers: 0, posts: {} };
}

/** Tracé reçu d'un joueur : forme connue, points dans la grille (arrondis), texte court. */
function cleanStroke(s: Partial<Stroke> | undefined): Pick<Stroke, 'k' | 'pts' | 'text'> | null {
  const k = s?.k;
  if ((k !== 'line' && k !== 'arrow' && k !== 'text') || !Array.isArray(s?.pts)) return null;
  const n = k === 'line' ? Math.min(s.pts.length >> 1, BOARD_POINTS) : k === 'arrow' ? 2 : 1;
  if (s.pts.length >> 1 < n || (k === 'line' && n < 2)) return null;
  const pts: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const v = Number(s.pts[i]);
    if (!Number.isFinite(v)) return null;
    pts.push(Math.round(Math.max(0, Math.min(i % 2 ? GRID_H : GRID_W, v)) * 100) / 100);
  }
  if (k !== 'text') return { k, pts };
  const text = String(s.text ?? '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, BOARD_TEXT);
  return text ? { k, pts, text } : null;
}
