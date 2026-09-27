// Instance de casse côté serveur : arbitre l'état dynamique (objets, mécanismes, arrestations)
// d'un groupe de cambrioleurs dans un bâtiment. Les dispositifs de sécurité sont déterministes
// (fonctions du temps) et la détection est calculée par chaque client pour lui-même.
import {
  ALARM_CUT,
  ALARM_DURATION,
  BARATIN_COOLDOWN,
  BARATIN_COST,
  BARATIN_RANGE,
  BARATIN_TIME,
  CAM_DESTROY,
  CONSOLE_COOLDOWN,
  CUT_TIME,
  LASER_CUTS,
  EMP_CHARGES,
  BODY_SPOT_TIME,
  CHECKIN_DELAY,
  CHECKIN_TIME,
  FILES_TIME,
  FOREVER,
  DIAL_ALARM,
  RADIO_BLUFFS,
  RADIO_IMMUNITY,
  RADIO_TIME,
  TAKEDOWN_RANGE,
  TAKEDOWN_TIME,
  WEDGE_TIME,
  ESCAPE_TIME,
  EMP_DURATION,
  FREE_TIME,
  IMMUNITY_TIME,
  INTERACT_RANGE,
  JAM_TIME,
  JAMS,
  RESPAWN_TIME,
  SERVICE_PICK,
  TERMINAL_ACTIVE,
  TERMINAL_HACK,
  VAULT_TIME,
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
  makeCombination,
  makeRadio,
  NO_FEATURES,
  radioAnswer,
  STAGE_OWNER,
  type ContractPost,
  type Features,
  type RadioBook,
  type StageKey,
} from '../shared/crew';
import { cloneLevel } from '../shared/level';
import { ALL_LAYERS, deviceLayer, empCharges, LAYER, POSTS, POST_INFO, POWER_COOLDOWN, POWER_TIME, type Post } from '../shared/roles';
import type { ConsoleJob, HeistEvent, HeistInfo, HeistPlayerInfo, HeistResult, HeistSnap, PlayerStats, S2C } from '../shared/protocol';
import { GHOST_TIME, LOCKPICK_TIME, RUNNER_TALENT, SPRINT_TIME, type Skill } from '../shared/talents';
import { TUTO_STAGES } from '../shared/tutorial';
import { emptyDyn, type Dyn, type Level } from '../shared/types';
import { guardSeeRate, World } from '../shared/world';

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
  /** Leurre : crédibilité du déguisement (0 à 1), -1 sans déguisement */
  dg: number;
  /** console du local technique où le joueur est branché ('' sinon) */
  plug: string;
  /** recharge des pouvoirs à la console */
  cd: number;
  /** travail en cours à la console (alarme du coffre, fichiers) */
  job: { k: ConsoleJob; p: number } | null;
}

interface Item {
  id: string;
  k: 'diamond' | 'valuable' | 'body' | 'vaultkey';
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
  /** mécaniques d'équipe actives (vrais casses de la campagne ou de l'Atelier) */
  features?: Features;
  /** entraînement : rôle joué (indice dans TUTO_STAGES) */
  tuto?: number;
  /** moins de 4 joueurs : chacun peut changer de poste en cours de casse */
  swap?: boolean;
  /** mode Expert : toute faute fait rater le casse */
  expert?: boolean;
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
  /** un garde a découvert un corps (casse raté) */
  bodyFound = false;
  /** mode Expert : toute faute (arrestation, pointage manqué, Leurre démasqué) fait rater le casse */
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
  radioBook: RadioBook | null = null;
  radioCall: { id: string; guard: string; until: number; answer: string; opts: string[] } | null = null;
  bluffs = RADIO_BLUFFS;
  /** révision de la composition (van / terrain) */
  rev = 0;
  /** casse en chaîne : étapes restantes, porteur de la clé du coffre, brouillages de la police restants */
  todo = new Set<StageKey>();
  stages: StageKey[] = [];
  keyGuard = '';
  jams = 0;
  /** caméras que le Hacker peut encore détruire depuis la console */
  camKills = CAM_DESTROY;
  /** lasers que le Technicien peut encore couper à la pince */
  laserCuts = LASER_CUTS;
  /** contrats des opérateurs : objectif par poste, gardes dépouillés, lasers coupés par le Technicien, fichiers copiés */
  contracts: Partial<Record<ContractPost, number>> = {};
  contractsDone = new Set<ContractPost>();
  pockets = new Set<string>();
  techCuts = 0;
  files = 0;
  /** pointage radio : gardes assommés que la centrale va appeler, appel en cours */
  private checkins: { guard: string; at: number }[] = [];
  checkin: { guard: string; until: number; answer: string; opts: string[] } | null = null;
  /** complices restés dans le bâtiment au départ du van */
  left = 0;
  /** entraînement : rôle joué (-1 hors entraînement) et missions accomplies */
  tuto = -1;
  tutoDone: boolean[] = [];
  /** crédibilité du Leurre conservée quand il remonte dans le van */
  private cred: Record<string, number> = {};
  /** recharge du pouvoir au van, conservée pendant qu'on est sur le terrain */
  private opCd: Record<string, number> = {};
  /** baratins en cours (garde → joueur) et méfiance des gardes déjà baratinés (garde → fin) */
  private baratins: Record<string, string> = {};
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
    this.crew = this.operators.size > 0;
    this.swap = !!o.swap && this.crew;
    this.expert = !!o.expert;
    this.features = o.features ?? NO_FEATURES;
    if (o.tuto !== undefined) {
      this.tuto = o.tuto;
      this.tutoDone = TUTO_STAGES[o.tuto].missions.map(() => false);
    }
    // Changement de poste, entraînement : chacun ne voit que la couche de son poste, dès le départ.
    if (this.swap || this.tuto >= 0) this.relayer();
    if (this.features.dial) this.combo = makeCombination();
    if (this.features.radio) this.radioBook = makeRadio(this.world.guards.map((g) => g.o.id));
    if (this.features.chain && this.crew) {
      // Changement de poste possible : chaque poste a son étape, même s'il n'est pas tenu au départ.
      const posts = this.swap ? POSTS : [...this.operators.values()].map((o) => o.info.post);
      const counts = { guards: this.world.guards.length, consoles: this.world.consoles.length, lasers: this.world.lasers.length };
      this.stages = chainStages(posts, counts);
      for (const st of this.stages) this.todo.add(st);
      this.contracts = crewContracts(posts, counts);
      this.jams = counts.consoles ? JAMS : 0;
      if (this.todo.has('key')) this.keyGuard = keyGuardOf(this.world.guards.map((g) => g.o));
      this.dyn.sealed = this.todo.has('service');
    }
  }

  get t(): number {
    return (Date.now() - this.startAt) / 1000;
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
      sk: [0, 0],
      stats,
      dg: -1,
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
      features: this.features,
      radio: this.radioBook ?? undefined,
      rev: this.rev,
      stages: this.stages,
      crew: this.crew,
      tuto: this.tuto >= 0 ? this.tuto : undefined,
      swap: this.swap,
      expert: this.expert,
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
  }

  audience(): string[] {
    return [...this.players.keys(), ...this.operators.keys(), ...this.spectators];
  }

  private emit(ev: HeistEvent) {
    const t = Math.max(0, this.t);
    this.replayEvents.push([Math.round(t * 100) / 100, ev]);
    this.send(this.audience(), { t: 'hev', h: this.id, ev });
    // Entraînement : l'événement accomplit peut-être une mission (le casse se termine au tick suivant).
    if (this.tuto >= 0 && !this.done) TUTO_STAGES[this.tuto].missions.forEach((m, i) => (this.tutoDone[i] ||= m.done(ev)));
  }

  private deny(p: HP | string, msg: string) {
    const id = typeof p === 'string' ? p : p.info.id;
    this.send([id], { t: 'hev', h: this.id, ev: { k: 'deny', id, msg } });
  }

  private running(): boolean {
    return !this.done && this.t >= 0;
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

  // ── Changer de poste ──────────────────────────────────────
  /** Moins de 4 joueurs : au van seulement, on prend un poste qu'aucun autre joueur ne tient. */
  onPost(id: string, post: Post, lvl: number) {
    if (!this.swap || !this.running() || !POSTS.includes(post)) return;
    const op = this.operators.get(id);
    if (!op) return this.players.has(id) ? this.deny(id, 'Remontez dans le van pour changer de poste') : undefined;
    if (op.info.post === post) return;
    if ([...this.players.values(), ...this.operators.values()].some((q) => q.info.id !== id && q.info.post === post)) return this.deny(id, `Un autre joueur est déjà ${POST_INFO[post].name}`);
    op.info = { ...op.info, post, lvl };
    this.relayer();
    this.rev++;
    this.emit({ k: 'post', id, post });
    this.broadcastInfo();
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
    if (this.dialV === this.combo![this.cracked]) {
      this.cracked++;
      const done = this.cracked >= DIAL_STEPS;
      this.emit({ k: 'crack', id, ok: true, done });
      if (done) this.openVault(id);
    } else {
      this.cracked = 0;
      this.addAlarm(this.t, DIAL_ALARM);
      this.emit({ k: 'crack', id, ok: false, done: false });
    }
  }

  /** Coffre ouvert (combinaison trouvée, ou perçage sans cadran) : l'alarme sonne jusqu'à l'arrivée de la police. */
  private openVault(by: string) {
    const t = this.t;
    this.dyn.vaultOpen = true;
    this.vaultOpened = true;
    this.vaultProgress = 1;
    // Alarme jusqu'à l'arrivée de la police : les gardes sont en alerte.
    this.escapeUntil = t + ESCAPE_TIME;
    this.addAlarm(t, ESCAPE_TIME);
    for (const p of this.players.values()) if (p.act?.target === 'vault') p.act = null;
    this.emit({ k: 'vault', by });
  }

  private atDial(id: string): boolean {
    const p = this.players.get(id);
    if (!p || !this.combo || this.cracked >= DIAL_STEPS || !this.running() || p.st !== 0 || this.vaultBlock()) return false;
    const pt = this.targetPoint('vault')!;
    return Math.hypot(pt.x - p.x, pt.y - p.y) <= pt.r + 0.45;
  }

  // ── Radio des gardes ──────────────────────────────────────
  /** Qui répond à la radio : le Guetteur s'il est au van, sinon tout opérateur au van qui surveille les gardes. */
  private radioOps(): string[] {
    const ops = [...this.operators.values()].filter((o) => (this.layers[o.info.id] ?? 0) & LAYER.GUARDS);
    const guard = ops.filter((o) => o.info.post === 'guard');
    return (guard.length ? guard : ops).map((o) => o.info.id);
  }

  private startRadio(p: HP, guard: string) {
    const t = this.t;
    const answer = radioAnswer(this.radioBook!, guard);
    const opts = this.radioOpts(answer);
    p.st = 2;
    p.act = null;
    p.m = 0;
    this.radioCall = { id: p.info.id, guard, until: t + RADIO_TIME, answer, opts };
    (this.dyn.stops[guard] ??= []).push([t, t + RADIO_TIME + 1, p.x, p.y]);
    this.emit({ k: 'radio', id: p.info.id, guard, until: t + RADIO_TIME });
  }

  /** La bonne réponse et trois leurres, dans le désordre. */
  private radioOpts(answer: string): string[] {
    const others = this.radioBook!.book.map(([, a]) => a).filter((a) => a !== answer);
    const opts = [answer];
    while (opts.length < 4 && others.length) opts.push(others.splice(Math.floor(Math.random() * others.length), 1)[0]);
    return opts.sort(() => Math.random() - 0.5);
  }

  /** Réponse radio : à l'appel d'un garde (interpellation, depuis le van) ou au pointage d'un garde assommé. */
  onRadio(id: string, answer: string, checkin = false) {
    if (checkin) {
      if (this.checkin && this.checkinOps().includes(id)) this.endCheckin(answer === this.checkin.answer, id);
      return;
    }
    if (!this.radioOps().includes(id)) return;
    const rc = this.radioCall;
    if (!rc) return;
    this.endRadio(answer === rc.answer, id);
  }

  // ── Pointage radio ────────────────────────────────────────
  /** Qui répond au pointage : le Guetteur, où qu'il soit (il a le carnet sur lui) ; sans Guetteur libre, tout opérateur au van ; sinon, tout joueur libre. */
  private checkinOps(): string[] {
    const inside = [...this.players.values()].filter((p) => p.st === 0);
    const guard = [...this.operators.values(), ...inside].find((q) => q.info.post === 'guard');
    if (guard) return [guard.info.id];
    return (this.operators.size ? [...this.operators.values()] : inside).map((q) => q.info.id);
  }

  /** La centrale appelle un garde assommé : le Guetteur doit répondre à sa place. */
  private updateCheckin(t: number) {
    if (this.checkin && t >= this.checkin.until) this.endCheckin(false, '');
    if (this.checkin || this.radioCall || !this.checkins.length || this.checkins[0].at > t) return;
    // Entraînement : la centrale attend que le Guetteur soit remonté au van.
    if (this.tuto >= 0 && !this.radioOps().length) return;
    const { guard } = this.checkins.shift()!;
    // Personne pour répondre : la centrale s'inquiète aussitôt.
    if (!this.checkinOps().length) {
      this.addAlarm(t);
      this.emit({ k: 'checkinend', guard, by: '', ok: false });
      this.fail('checkin');
      return;
    }
    const answer = radioAnswer(this.radioBook!, guard);
    // Entraînement : pas de chrono, le temps de lire le carnet de codes.
    const until = this.tuto >= 0 ? FOREVER : t + CHECKIN_TIME;
    this.checkin = { guard, until, answer, opts: this.radioOpts(answer) };
    this.emit({ k: 'checkin', guard, until, by: this.checkinOps() });
  }

  private endCheckin(ok: boolean, by: string) {
    const c = this.checkin;
    if (!c) return;
    this.checkin = null;
    if (!ok) this.addAlarm(this.t);
    // Entraînement : raté, la centrale rappelle un peu plus tard.
    if (!ok && this.tuto >= 0) this.checkins.push({ guard: c.guard, at: this.t + 5 });
    this.emit({ k: 'checkinend', guard: c.guard, by, ok });
    if (!ok) this.fail('checkin');
  }

  // ── Casse en chaîne ───────────────────────────────────────
  /** Ce qui empêche encore d'ouvrir le coffre, '' sinon. */
  vaultBlock(): string {
    if (this.todo.has('alarm')) return 'Alarme du coffre armée : il faut la couper depuis la console du local technique';
    if (this.todo.has('key')) return 'Il faut la clé du coffre : un garde l’a sur lui 🔑';
    return '';
  }

  private clearStage(st: StageKey, by: string) {
    if (!this.todo.delete(st)) return;
    if (st === 'service') this.dyn.sealed = false;
    this.emit({ k: 'stage', id: by, stage: st });
  }

  /** Durée d'une étape : son responsable va plus vite que les autres. */

  private ctCount(c: ContractPost): number {
    return c === 'guard' ? this.pockets.size : c === 'hacker' ? this.files : this.techCuts;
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
    const key = gid === this.keyGuard && this.todo.has('key');
    this.emit({ k: 'pocket', id: p.info.id, guard: gid, key });
    // Le Leurre subtilise la clé et la laisse tomber discrètement : c'est au Coureur de la ramasser.
    if (key) this.dropKey(p.x, p.y);
    this.bumpContract('guard');
  }

  /** Branché à la console : couper l'alarme du coffre, copier les fichiers, brouiller l'appel à la police. */
  onConsole(id: string, k: string) {
    const p = this.players.get(id);
    if (!p || !p.plug || p.st !== 0 || !this.running()) return;
    const t = this.t;
    if ((k === 'jam' || k === 'alarm') && p.info.post !== 'hacker') return this.deny(p, 'C’est le travail du Hacker : laissez-le faire');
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
    else if (k === 'files' && this.contracts.hacker && !this.files) {
      if (p.info.post !== 'hacker') return this.deny(p, 'Ces fichiers sont le contrat du Hacker : laissez-le faire');
      p.job = { k, p: 0 };
    }
  }

  /** Fin de l'appel radio ; `bluff` : réussite par un bluff (en consomme un) plutôt qu'en assommant le garde. */
  private endRadio(ok: boolean, by: string, bluff = true) {
    const rc = this.radioCall;
    if (!rc) return;
    const t = this.t;
    this.radioCall = null;
    // Bluff réussi : le garde confirme (« bien reçu ») puis reprend sa ronde.
    const stop = this.dyn.stops[rc.guard]?.[this.dyn.stops[rc.guard].length - 1];
    if (stop && stop[1] > t) stop[1] = t + (ok ? 1.2 : 0);
    this.emit({ k: 'radioend', id: rc.id, by, ok });
    const p = this.players.get(rc.id);
    if (!p || p.st !== 2) return;
    p.st = 0;
    if (ok) {
      if (bluff) this.bluffs--;
      p.s = 0;
      p.immuneUntil = t + RADIO_IMMUNITY;
    } else this.arrest(p, rc.guard);
  }

  onAct(id: string, target: string | null) {
    const p = this.players.get(id);
    if (!p) return;
    if (!target) {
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
      // La clé du coffre se ramasse sans occuper les mains.
      if (item.k === 'vaultkey') {
        if (this.crew && p.info.post !== 'runner') return this.deny(p, 'Seul le Coureur peut prendre la clé : c’est lui qui va dans la salle du coffre');
        this.items = this.items.filter((i) => i !== item);
        this.clearStage('key', id);
        return;
      }
      if (item.k === 'diamond' && !this.dyn.vaultOpen) return;
      if (item.k === 'valuable' && this.crew && p.info.post !== 'runner') return this.deny(p, 'Seul le Coureur peut voler les objets de valeur');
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
        if (this.runnerLvl(p) >= RUNNER_TALENT.lockpick) p.act = { target, p: 0 };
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
    const guard = this.world.guards.find((g) => g.o.id === target);
    if (guard) {
      if (this.dyn.ko[target]) return;
      // Par derrière : le Guetteur l'assomme (en équipe, c'est son métier). De face : seul le Leurre peut l'approcher… pour le baratiner.
      const pose = this.world.guardPose(guard, t, this.dyn);
      const striker = !this.crew || p.info.post === 'guard';
      if (behindGuard(pose, p.x, p.y) && !this.baratins[target]) {
        if (!striker) return this.deny(p, 'Seul le Guetteur peut assommer un garde');
        p.act = { target: 'ko:' + target, p: 0 };
        return;
      }
      if (!(p.dg > 0)) return this.deny(p, striker ? 'Il vous voit ! Passez dans son dos pour l’assommer' : 'Seul le Guetteur peut assommer un garde');
      if (this.baratins[target]) return;
      if ((this.baratinCd[target] ?? 0) > t) return this.deny(p, 'Ce garde se méfie de vous maintenant… essayez-en un autre');
      p.act = { target, p: 0 };
      this.baratins[target] = p.info.id;
      (this.dyn.stops[target] ??= []).push([t, t + BARATIN_TIME, p.x, p.y]);
      p.dg = Math.max(0, p.dg - BARATIN_COST);
      this.emit({ k: 'baratin', id, guard: target });
      if (p.dg <= 0) this.unmask(p);
      return;
    }
    const laser = this.world.lasers.find((l) => l.o.id === target);
    if (laser) {
      if (!this.crew || p.info.post !== 'tech' || (this.powers[target] ?? 0) >= FOREVER) return;
      if (this.laserCuts <= 0) return this.deny(p, 'Plus de pince : un seul laser coupé pour de bon par casse');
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
      p.act = { target, p: 0 };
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
    if (p.sk[i] || this.runnerLvl(p) < RUNNER_TALENT[skill]) return;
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
    if (!this.running()) return;
    const t = this.t;
    const fp = this.players.get(id);
    if (fp) {
      // Branché à la console du local technique : couper une caméra.
      const cam = this.world.cams.find((c) => c.o.id === target);
      if (!fp.plug || fp.st !== 0 || t < fp.cd || !cam) return;
      if ((this.powers[target] ?? 0) >= FOREVER) return this.deny(fp, 'Cette caméra est détruite');
      this.powers[target] = t + POWER_TIME.camera;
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
    this.powers[o.id] = t + POWER_TIME[o.kind];
    op.cd = t + POWER_COOLDOWN;
    op.stats.powers++;
    this.updatePowers(t);
    this.emit({ k: 'power', id, target: o.id, kind: o.kind, until: this.powers[o.id] });
  }

  /** Branché à la console : détruire une caméra pour tout le casse (nombre limité). */
  onDestroy(id: string, target: string) {
    const p = this.players.get(id);
    const cam = this.world.cams.find((c) => c.o.id === target);
    if (!p || !cam || !p.plug || p.st !== 0 || !this.running() || this.camKills <= 0) return;
    const t = this.t;
    if (t < p.cd) return;
    if ((this.powers[target] ?? 0) >= FOREVER) return this.deny(p, 'Cette caméra est déjà détruite');
    this.camKills--;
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
    if (this.dyn.ko[by]) return;
    // Déguisé, on ne se fait prendre que par un laser.
    if (p.dg > 0 && kind !== 'laser') return;
    // Repéré par un garde : la centrale reçoit un appel… que le Guetteur peut bluffer.
    if (kind === 'guard' && this.radioBook && this.crew && this.bluffs > 0 && !this.radioCall && this.radioOps().length) return this.startRadio(p, by);
    this.arrest(p, by);
  }

  private arrest(p: HP, by: string) {
    const t = this.t;
    const id = p.info.id;
    p.st = 1;
    p.arrestedAt = t;
    p.rt = t + RESPAWN_TIME;
    p.act = null;
    p.job = null;
    p.m = 0;
    p.s = 1;
    p.stats.arrests++;
    const layer = deviceLayer(this.level.objects.find((o) => o.id === by)?.kind);
    if (layer && !(this.layers[id] & layer)) p.stats.blind++;
    this.dropCarry(p);
    this.addAlarm(t);
    this.emit({ k: 'arrest', id, by: String(by).slice(0, 40), x: p.x, y: p.y });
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
    this.emit({ k: 'dropped', id: p.info.id, item: item.id });
  }

  private checkExtraction(p: HP) {
    if (!p.carry || p.carry.startsWith('body:') || !this.world.isOutside(p.x, p.y)) return;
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

  targetPoint(target: string, p?: HP): { x: number; y: number; r: number } | null {
    const w = this.world;
    if (target === '@service') return { x: w.entry.x + 0.5, y: w.entry.y + 0.5, r: INTERACT_RANGE + 0.3 };
    const con = w.consoles.find((c) => c.id === target);
    if (con) return { x: con.x + 0.5, y: con.y + 0.5, r: INTERACT_RANGE + 0.2 };
    const g = w.guards.find((x) => x.o.id === target || 'ko:' + x.o.id === target);
    if (g && target.startsWith('ko:')) {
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
          if (!this.todo.has('service')) {
            p.act = null;
            continue;
          }
          p.act.p += dt / SERVICE_PICK;
          if (p.act.p >= 1) {
            p.act = null;
            this.clearStage('service', p.info.id);
          }
          continue;
        }
        if (tg.startsWith('ko:')) {
          const gid = tg.slice(3);
          const g = this.world.guards.find((x) => x.o.id === gid)!;
          const pose = this.world.guardPose(g, t, this.dyn);
          // Le garde s'est retourné : raté.
          if (this.dyn.ko[gid] || !behindGuard(pose, p.x, p.y)) {
            p.act = null;
            continue;
          }
          p.act.p += dt / TAKEDOWN_TIME;
          if (p.act.p >= 1) {
            p.act = null;
            this.takedown(gid, pose.x, pose.y, p.info.id);
          }
          continue;
        }
        if (this.baratins[tg] === p.info.id) {
          const stop = this.dyn.stops[tg][this.dyn.stops[tg].length - 1];
          p.act.p = Math.min(1, (t - stop[0]) / BARATIN_TIME);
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
              this.laserCuts--;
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
      // Travaux à la console : ils avancent tant qu'on reste branché.
      for (const p of this.players.values()) {
        if (!p.job) continue;
        if (!p.plug || p.st !== 0) {
          p.job = null;
          continue;
        }
        p.job.p += dt / (p.job.k === 'alarm' ? ALARM_CUT : FILES_TIME);
        if (p.job.p < 1) continue;
        const k = p.job.k;
        p.job = null;
        if (k === 'alarm') this.clearStage('alarm', p.info.id);
        else {
          this.files = 1;
          this.bumpContract('hacker');
        }
      }
      this.endBaratins(t);
      this.spotBodies(t, dt);
      if (this.radioBook) this.updateCheckin(t);
      if (this.radioCall && (t >= this.radioCall.until || !this.players.has(this.radioCall.id))) this.endRadio(false, '');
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
      // Entraînement : toutes les missions du rôle sont faites.
      if (this.tuto >= 0 && this.tutoDone.every(Boolean)) this.finish(true);
      // Entraînement : pas de chrono.
      if (t >= this.duration && this.tuto < 0) this.finish(false);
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

  /** Clé du coffre au sol, un peu à côté (pour qu'on la voie) : seul le Coureur peut la ramasser. */
  private dropKey(x: number, y: number) {
    if (!this.items.some((i) => i.k === 'vaultkey')) this.items.push({ id: 'vaultkey', k: 'vaultkey', type: 0, x: x + 0.45, y: y + 0.35, c: null, sec: false });
  }

  /** Garde assommé : il ne patrouille plus, son corps devient un objet qu'on peut porter. */
  private takedown(gid: string, x: number, y: number, by: string) {
    this.dyn.ko[gid] = true;
    delete this.baratins[gid];
    // Le porteur de la clé du coffre : elle tombe par terre, à ramasser. Dans 20 s, la centrale l'appellera pour son pointage.
    const key = gid === this.keyGuard && this.todo.has('key');
    if (key) this.dropKey(x, y);
    if (this.features.chain && this.radioBook && this.crew) this.checkins.push({ guard: gid, at: this.t + CHECKIN_DELAY });
    // Assommé en pleine conversation radio : l'interpellé est libre, sans bluff.
    if (this.radioCall?.guard === gid) this.endRadio(true, by, false);
    this.items.push({ id: 'body:' + gid, k: 'body', type: 0, x, y, c: null, sec: false });
    this.emit({ k: 'takedown', id: by, guard: gid, key });
  }

  /** Un garde qui voit un corps (au sol ou porté) donne l'alerte générale : casse raté. */
  private spotBodies(t: number, dt: number) {
    const bodies = this.items.filter((i) => i.k === 'body');
    if (!bodies.length) return;
    // Portes ouvertes par un passage proche (comme à l'écran) : fermées, elles cachent les corps.
    const guards = this.world.guards.filter((g) => !this.dyn.ko[g.o.id]).map((g) => ({ id: g.o.id, pose: this.world.guardPose(g, t, this.dyn) }));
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

  finish(success: boolean) {
    if (this.done) return;
    this.done = success ? 1 : 2;
    this.endT = Math.min(this.duration, Math.max(0, this.t));
    // Le van démarre : ceux qui sont encore dans le bâtiment (libres) y restent.
    if (success && this.features.chain && this.crew)
      this.left = [...this.players.values()].filter((p) => p.st !== 1 && !this.offline.has(p.info.id) && !this.world.isOutside(p.x, p.y)).length;
    for (const p of this.players.values()) p.act = null;
    this.emit({ k: 'end', success });
    this.ended = true;
    this.onEnd(this);
  }

  /** Niveau des talents du Coureur : seulement à ce poste (seul, on les a tous). */
  private runnerLvl(p: HP): number {
    return !this.crew || p.info.post === 'runner' ? (p.info.lvl ?? 0) : 0;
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
      kill: this.camKills,
      pince: this.laserCuts,
      dial: this.combo ? { n: this.cracked, v: this.dialV, sig: this.cracked < DIAL_STEPS ? Math.round(dialSignal(this.dialV, this.combo[this.cracked]) * 1000) / 1000 : 0 } : null,
      radio: this.radioCall ? { id: this.radioCall.id, guard: this.radioCall.guard, until: this.radioCall.until, opts: this.radioCall.opts } : null,
      bluffs: this.radioBook ? this.bluffs : 0,
      ko: Object.keys(this.dyn.ko),
      todo: [...this.todo],
      jam: this.jams,
      sealed: this.dyn.sealed,
      checkin: this.checkin ? { guard: this.checkin.guard, until: this.checkin.until, opts: this.checkin.opts, by: this.checkinOps() } : null,
      ct: Object.fromEntries(Object.entries(this.contracts).map(([c, need]) => [c, [Math.min(need, this.ctCount(c as ContractPost)), need]])),
      tm: this.tuto >= 0 ? this.tutoDone : undefined,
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
      body: this.bodyFound,
      cause: this.cause,
      expert: this.expert,
      diamondTouched: this.diamondTouched,
      police: this.police,
      contracts: [...this.contractsDone],
      left: this.left,
      arrests: Object.values(stats).reduce((a, s) => a + s.arrests, 0),
      stats,
      replay: { dt: REPLAY_DT, ids: this.replayIds, frames: this.replayFrames, events: this.replayEvents },
    };
  }
}

function newStats(): PlayerStats {
  return { arrests: 0, frees: 0, secured: 0, emps: 0, dist: 0, hacks: 0, blind: 0, powers: 0 };
}
