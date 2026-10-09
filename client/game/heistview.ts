// Vue de casse : simulation locale du joueur, détection, interactions, interpolation des coéquipiers,
// HUD et rendu. Sert au vrai casse, aux tests de plan et au mode spectateur.
import { DIRS4, idx, isInterior, valuableName } from '../../shared/level';
import { moveCircle } from '../../shared/collision';
import {
  BARATIN_COST,
  BARATIN_MAX,
  BARATIN_RANGE,
  BARATIN_TIME,
  BOARD_POINTS,
  BX0,
  BX1,
  BY0,
  BY1,
  BOARD_TEXT,
  CHANNELS,
  CAM_DESTROY,
  CAMERA_FOV,
  CAMERA_RANGE,
  CONSOLE_COOLDOWN,
  CRED_DECAY,
  EMP_CHARGES,
  FOREVER,
  GRID_H,
  GRID_W,
  ESCAPE_TIME,
  GUARD_FEEL,
  GUARD_TOUCH,
  IMMUNITY_TIME,
  INTERACT_RANGE,
  JAM_TIME,
  KEY_COLORS,
  NEUTRALIZE,
  NEUTRALIZE_TIME,
  STUN_TIME_ROUGH,
  SEARCH_TIME,
  NEUTRALIZE_TIME_FRESH,
  NEUTRALIZE_FRESH,
  KO_NOISE_RANGE,
  PLAYER_R,
  PLAYER_SPEED,
  TILE,
  RESTRICTED_RANGE,
  SCORE,
  SPEED_WITH_BODY,
  SPEED_WITH_DIAMOND,
  SPEED_WITH_VALUABLE,
  PLAYER_COLORS,
  STUN_TIME,
  SUSP_DECAY,
  TAKEDOWN_RANGE,
  TERMINAL_ACTIVE,
  VALUABLE_COUNT,
  VAN_ARRIVAL,
  WHISTLE,
  WHISTLE_RANGE,
} from '../../shared/constants';
import {
  BARATIN_LINES,
  behindGuard,
  CONTRACT_TEXT,
  DIAL_SIZE,
  DIAL_STEPS,
  DISGUISES,
  disguiseOf,
  GUARD_REPLIES,
  LOCK_PINS,
  NO_FEATURES,
  PIN_RISE,
  PIN_ZONE,
  STAGE_OWNER,
  STAGE_TEXT,
  type ContractPost,
  type StageKey,
} from '../../shared/crew';
import { distToSegment, lerpAngle, losClear } from '../../shared/geometry';
import { ALERT_CAUSES, ALERT_NAMES, arrests, CHARGE_DELAY, DOG_SMELL, DOG_SMELL_RATE, FEAT_BONUS, FEAT_FAST, FEATS, GUARD_ROLES, levelFeats, strikable, talkable, TOOLS, type AlertLevel, type FeatId, type VaultWay } from '../../shared/rules';
import type { DrawOp, HeistEvent, HeistInfo, HeistResult, HeistSnap, PingKind, PSnap, SceneCall, Stroke } from '../../shared/protocol';
import { ALL_LAYERS, blindTo, deviceLayer, LAYER, POST_INFO, POSTS, POWER_COOLDOWN, POWER_TIME, roleInfo, type Post } from '../../shared/roles';
import { ARREST_FEE, fmtMoney, fmtTime } from '../../shared/scoring';
import { emptyDyn, type Dyn } from '../../shared/types';
import { hasTalent, SKILLS, TALENTS, type Skill, type TalentId } from '../../shared/talents';
import { EVENINGS } from '../../shared/evenings';
import { DEFAULT_SEASON, levelSeason, RAIN_FEEL, rainingAt, SEASONS } from '../../shared/season';
import { WEATHERS } from '../../shared/weather';
import { GEAR, type GearId } from '../../shared/gear';
import { TUTO_STAGES } from '../../shared/tutorial';
import { TutoCoach } from './tutocoach';
import { cameraSeeRate, guardSeeRate, laserTouches, type World } from '../../shared/world';
import { sound, type Floor } from '../audio/sound';
import { net } from '../net';
import { Scene, SWEEP_PERIOD, type Actor, type Bubble } from '../render/scene';
import { Stage } from '../render/stage';
import { VAN_COLOR } from '../render/theme';
import { store } from '../store';
import { avatar, icon } from '../ui/common';
import { clear, h, modal, toast } from '../ui/dom';
import { isTyping, Keys } from './input';
import { openPingWheel, PINGS } from './pings';
import { prefs } from '../prefs';

/** Arrivée du van : la caméra reste sur la porte (s après le départ du van), puis recule (s) ; largeur du cadre (cases). */
const INTRO_HOLD = 1.1;
const INTRO_OUT = 1.15;
const INTRO_W = 14;
/**
 * Dans le bâtiment, la caméra suit de près : au moins CLOSE_W cases de large et CLOSE_H de haut à l'écran (la portée
 * d'un garde reste toujours visible), regard porté de CLOSE_LOOK cases devant soi, zoom en CLOSE_TIME s ; résolution
 * maximale des calques de près (pixels par case).
 */
const CLOSE_W = 22;
const CLOSE_H = 13.4;
const CLOSE_LOOK = 1.6;
const CLOSE_TIME = 0.7;
const CLOSE_RES = 120;

interface Local {
  x: number;
  y: number;
  a: number;
  moving: boolean;
  walk: number;
  susp: number;
  st: number;
  carry: string | null;
  emp: number;
  immuneUntil: number;
  pendingCaught: number;
  lastSend: number;
  stepAcc: number;
}

interface Cand {
  id: string;
  x: number;
  y: number;
  r: number;
  label: string;
  hold: boolean;
  deny?: boolean;
  /** dans le dos d'un garde : R le neutralise */
  strike?: boolean;
}

interface Remote {
  buf: { t: number; x: number; y: number; a: number; m: number }[];
  walk: number;
  snap: PSnap;
}

export interface HeistViewOpts {
  onLeave?: () => void;
  onEnded?: (r: HeistResult, validated: boolean) => void;
  title?: string;
}

export class HeistView {
  el: HTMLElement;
  info: HeistInfo;
  world: World;
  private stage: Stage;
  private scene: Scene;
  private keys: Keys | null = null;
  private raf = 0;
  private last = performance.now();
  private snap: HeistSnap | null = null;
  private remote = new Map<string, Remote>();
  private me: Local | null = null;
  private dyn: Dyn = emptyDyn();
  private offs: (() => void)[] = [];
  private hold: string | null = null;
  private target: Cand | null = null;
  private watchers = new Map<string, number>();
  private pings: { x: number; y: number; t0: number; color: string; k?: PingKind }[] = [];
  /** compte à rebours partagé en cours : « maintenant » à l'heure serveur `at` (ms), lancé par `by` ; dernier chiffre affiché */
  private count: { at: number; by: string; last: number } | null = null;
  /** entraînement : dernier repère posé sur l'endroit de la mission en cours */
  private spotPing = 0;
  /** entraînement en scène : répliques en cours des complices (fin d'affichage, en ms) */
  private says = new Map<string, { text: string; until: number }>();
  /** tableau : tracés de l'équipe, tracé en cours, outil choisi */
  private board: Stroke[] = [];
  private drawing: Stroke | null = null;
  private tool: BoardTool | null = null;
  private boardBar = h('div', { class: 'hud board-bar panel hidden' });
  private prepText: HTMLInputElement | null = null;
  private names = new Map<string, { name: string; look: number; color: number }>();
  private ended = false;
  private lastCount = 99;
  private hudAcc = 1;
  /** averse en cours (pastille sous le chrono, annonce dans le fil) */
  private showerEl: HTMLElement | null = null;
  private wasRaining = false;
  /** poste de commande du van : télémétrie qui défile, tour du scanner en cours */
  private ticker = h('div', { class: 'vc-ticker' });
  private tickerKey = '';
  private sweepRev = 0;
  private hackAcc = 0;
  private bannerTimer = 0;
  private perf = { acc: 0, n: 0 };
  /** Couches de sécurité visibles par le joueur local. */
  private layers = ALL_LAYERS;
  /** Repéré par quelque chose d'invisible pour soi. */
  private unseenWatch = false;
  /** Leurre : situation louche, et vu dans cette situation (la crédibilité baisse) */
  private shady = false;
  private seenShady = false;
  /** Dispositif survolé par un opérateur (cible de son pouvoir). */
  private powerTarget: { id: string; x: number; y: number } | null = null;
  private hint = h('div', { class: 'hud tuto-hint hidden' });
  /** entraînement : fiches à valider, rappel de la mission en cours, carnet */
  private coach: TutoCoach | null = null;
  /** Fuite après le perçage du coffre : compte à rebours avant la police, flash rouge. */
  private escape = h('div', { class: 'escape-hud hidden' });
  private escapeFlash = h('div', { class: 'escape-flash hidden' });
  private escapeSec = -1;
  /** Arrivée du van pendant le compte à rebours (seulement si l'on est là avant) : son joué, top départ donné */
  private arrival = false;
  /** arrivée du van : la caméra cadre d'abord la porte (voir updateIntroCam) */
  private intro = false;
  /** caméra rapprochée dans le bâtiment : 0 vue d'ensemble, 1 de près (voir updateCam) */
  private camK = 0;
  /** centre de la caméra rapprochée (lissé) et regard porté devant soi (cases) */
  private camC: { x: number; y: number } | null = null;
  private look = { x: 0, y: 0 };
  /** plan du bâtiment déplié (M maintenu) : vue d'ensemble, on ne bouge plus */
  private planHeld = false;
  /** relève de la garde déjà annoncée */
  private rushSaid = false;
  /** dernier dépliage ou repliage du plan (ms) : la caméra va plus vite */
  private planAt = 0;
  private planEl = h('div', { class: 'plan-frame hidden' }, h('div', { class: 'plan-tag' }, 'Plan du bâtiment · relâchez M pour reprendre'));
  private arrivalHeard = false;
  private went = false;
  /** Leurre : crédibilité locale (elle ne fait que baisser) */
  private cred = 1;
  /** position recalée sur le serveur (on peut entrer en cours de casse) */
  private synced = false;
  /** console : pouvoir choisi pour le prochain clic sur une caméra (touches 1 / 2 ou clic sur sa case) */
  private camPower: 'cut' | 'destroy' = 'cut';
  /** opérateur : pouvoir armé (clic sur sa case), sorte de dispositif visée par le prochain clic */
  private armed: string | null = null;
  /** panneaux des mécaniques d'équipe */
  /** coffre à cadran : panneau du joueur installé au cadran, capteur de vibrations du van */
  private dialEl = h('div', { class: 'hud dial-panel panel hidden' });
  private sensorEl = h('div', { class: 'hud sensor-panel panel hidden' });
  private dialing = false;
  private dialV = 0;
  private dialHold: { dir: number; since: number; last: number } | null = null;
  private sigHist: { at: number; sig: number }[] = [];
  /** branché à la console : travaux (alarme du coffre, fichiers) et brouillage de la police */
  private consoleEl = h('div', { class: 'hud console-panel panel hidden' });
  /** Serrure de la porte de service : les goupilles au stéthoscope pour l'équipe, leur seul nombre pour le Technicien. */
  private lockEl = h('div', { class: 'hud lock-panel panel hidden' });
  private lockKey = '';
  /** ronde de police à la porte de service : phase vue au dernier instantané, instant de son annonce (-1 : aucune) */
  private patrolPh = 0;
  private patrolAt = -1;
  /** réception du dernier instantané : la goupille continue de monter entre deux instantanés */
  private lockAt = 0;
  /** habillage du poste de commande (opérateur en équipe) */
  private cockpit: HTMLElement | null = null;
  private vanBtn = h(
    'button',
    { class: 'van-btn hidden', onclick: () => this.switchPlace() },
    h('span', { class: 'vb-ico' }, icon('door')),
    h('span', { class: 'vb-txt' }, h('span', { class: 'vb-title' }, 'Sortir du van'), h('span', { class: 'vb-sub' }, 'Entrer dans le bâtiment')),
    h('kbd', null, 'E'),
  );
  /** moins de 4 joueurs : changer de personnage (au van ou sur le terrain) */
  private postBar = h('div', { class: 'post-bar panel hidden' });
  private postKey = '';
  /** badge du rôle sous le chrono (le poste peut changer en cours de casse) */
  private roleChip = h('div', { class: 'role-chip' });
  private roleKey = '';
  private panelKey = '';
  /** barre des pouvoirs, en bas à droite : les tuiles, et le bouton qui la replie (icônes seules) */
  private abRow = h('div', { class: 'ab-row' });
  private abFoldBtn = h('button', { class: 'ab-fold', onclick: () => this.toggleFold() });
  private abilityEl = h('div', { class: 'hud ability-bar hidden' }, this.abRow, this.abFoldBtn);
  private hud!: {
    timer: HTMLElement;
    timerBox: HTMLElement;
    team: HTMLElement;
    obj: HTMLElement;
    feed: HTMLElement;
    prompt: HTMLElement;
    keybar: HTMLElement;
    banner: HTMLElement;
    unseen: HTMLElement;
  };

  constructor(
    container: HTMLElement,
    info: HeistInfo,
    private opts: HeistViewOpts = {},
  ) {
    this.info = info;
    for (const p of [...info.players, ...(info.operators ?? [])]) this.names.set(p.id, { name: p.name, look: p.look, color: p.color });
    this.el = h('div', { class: 'heist-view', style: { position: 'absolute', inset: '0' } });
    const canvasBox = h('div', { class: 'h-canvas' });
    this.el.append(canvasBox);
    container.append(this.el);
    this.stage = new Stage(canvasBox, { l: 290, r: 300, t: 70, b: 70 });
    // Effets allégés : pas d'écran haute densité pour la scène.
    if (prefs.lowFx) this.stage.maxDpr = 1;
    this.scene = new Scene(this.stage, info.level, info.van ?? VAN_COLOR, info.weather === 'day', levelSeason(info.level), info.vehicle);
    this.world = this.scene.world;
    // Le coffre, cible du casse, figure toujours sur le plan ; avec les Repérages (marché noir), caméras et lasers aussi.
    this.scene.discovered.add(this.world.vault.id);
    if ([...info.players, ...(info.operators ?? [])].some((p) => p.gear?.includes('intel'))) for (const o of info.level.objects) if (o.kind === 'camera' || o.kind === 'laser') this.scene.discovered.add(o.id);
    if (info.role !== 'spectator') this.layers = info.layers?.[store.me] ?? ALL_LAYERS;
    this.scene.layers = this.layers;
    this.stage.onResize = () => {
      this.fitPads();
      this.scene.rebuild();
    };
    // Arrivé avant la fin du compte à rebours : on verra le van arriver (horloge locale de la scène).
    this.went = this.t >= 0;
    if (this.t < -0.5) {
      this.arrival = true;
      // La caméra cadre d'abord la porte : les calques sont rendus à cette échelle.
      this.intro = true;
      this.stage.view = this.introView(1);
      this.fitPads();
      this.scene.startArrival(Date.now() + (-VAN_ARRIVAL - this.t) * 1000);
    }
    this.fitPads();
    this.board = [...(info.board ?? [])];
    this.buildHud();
    // Entraînement : accueil, présentation du rôle puis une fiche par mission (le casse attend qu'on les valide).
    if (info.tuto !== undefined) this.coach = new TutoCoach(info.id, info.tuto, !!info.pz, this.hint);
    // Tableau : on dessine sur le plan (avant les pouvoirs et les signaux).
    canvasBox.addEventListener('pointerdown', (e) => this.boardDown(e), true);
    canvasBox.addEventListener('pointermove', (e) => this.boardMove(e, canvasBox), true);
    const onUp = () => this.boardUp();
    window.addEventListener('pointerup', onUp);
    this.offs.push(() => window.removeEventListener('pointerup', onUp));
    const robber = info.role === 'robber' && info.players.some((p) => p.id === store.me);
    if (robber) {
      const i = info.players.findIndex((p) => p.id === store.me);
      const [x, y] = this.world.entry.spawns[i % this.world.entry.spawns.length];
      this.me = { x, y, a: -Math.PI / 2, moving: false, walk: 0, susp: 0, st: 0, carry: null, emp: EMP_CHARGES, immuneUntil: 0, pendingCaught: 0, lastSend: 0, stepAcc: 0 };
      this.keys = new Keys();
      this.keys.onPress = (code) => this.onPress(code);
      this.keys.onRelease = (code) => this.onRelease(code);
      // Branché à la console : clic sur une caméra, selon le pouvoir choisi (la couper ou la détruire).
      canvasBox.addEventListener('contextmenu', (e) => this.pingWheel(e, canvasBox));
      canvasBox.addEventListener('pointermove', (e) => {
        if (!this.plugged) return (this.powerTarget = null);
        const w = this.stage.toWorld(e.clientX, e.clientY);
        this.powerTarget = this.findPowerTarget(w.x, w.y, 'camera') ?? (this.cloneReady() ? this.findPowerTarget(w.x, w.y, 'lockdoor') : null);
      });
      canvasBox.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const w = this.stage.toWorld(e.clientX, e.clientY);
        if (this.plugged) {
          const tg = this.findPowerTarget(w.x, w.y, 'camera') ?? (this.cloneReady() ? this.findPowerTarget(w.x, w.y, 'lockdoor') : null);
          if (tg) {
            // Badge cloné : une porte à badge, depuis la console, sans recharge.
            if (this.world.lockdoors.some((d) => d.id === tg.id)) {
              net.send({ t: 'clone', target: tg.id });
              return;
            }
            if (!this.powerReady) {
              toast('Console en recharge', 'warn');
              sound.error();
            } else if (this.camPower === 'destroy') {
              net.send({ t: 'destroy', target: tg.id });
              this.camPower = 'cut';
            } else net.send({ t: 'power', target: tg.id });
            return;
          }
        }
        net.send({ t: 'mark', x: w.x, y: w.y });
      });
    }
    if (this.isOperator) {
      // Opérateur : clic sur un dispositif de sa couche = pouvoir, ailleurs = signal au Coureur.
      canvasBox.addEventListener('pointermove', (e) => {
        const w = this.stage.toWorld(e.clientX, e.clientY);
        this.powerTarget = this.findPowerTarget(w.x, w.y, this.armed ?? undefined);
        canvasBox.style.cursor = this.powerTarget ? 'pointer' : 'crosshair';
      });
      canvasBox.addEventListener('contextmenu', (e) => this.pingWheel(e, canvasBox));
      canvasBox.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const w = this.stage.toWorld(e.clientX, e.clientY);
        // Faux appel radio : le point cliqué, où qu'il soit.
        if (this.armed === 'dispatch') {
          net.send({ t: 'dispatch', x: w.x, y: w.y });
          this.armed = null;
          this.updateAbilities();
          return;
        }
        const tg = this.findPowerTarget(w.x, w.y, this.armed ?? undefined);
        if (!tg) {
          // Pouvoir armé : un clic à côté l'annule (pas de signal).
          if (this.armed) this.armPower(this.armed);
          else net.send({ t: 'mark', x: w.x, y: w.y });
          return;
        }
        // Talents à usage unique : pas de recharge.
        if (this.armed === 'sleep' || this.armed === 'short' || this.armed === 'tap' || this.armed === 'junction') net.send({ t: this.armed, target: tg.id });
        else if (!this.powerReady) {
          toast('Pouvoir en recharge', 'warn');
          sound.error();
          return;
        } else net.send({ t: 'power', target: tg.id });
        this.armed = null;
        this.updateAbilities();
      });
    }
    this.offs.push(
      net.on('snap', (m) => m.h === info.id && this.onSnap(m.s)),
      net.on('hev', (m) => m.h === info.id && this.onEvent(m.ev)),
      net.on('hend', (m) => m.h === info.id && this.onEnd(m.result, m.validated)),
      net.on('hpause', (m) => {
        if (m.h !== this.info.id) return;
        this.info.startAt = m.startAt;
        this.info.pz = m.pz;
      }),
      net.on('draw', (m) => m.h === this.info.id && this.onDraw(m.op)),
      net.on('mark', (m) => {
        this.pings.push({ x: m.x, y: m.y, t0: Date.now(), color: (m.k && PINGS[m.k].color) || this.accent(m.id), k: m.k });
        if (this.pings.length > 6) this.pings.shift();
        // Un ordre (stop, fonce, danger) s'entend et s'écrit dans le fil ; un simple point, juste un petit bruit.
        if (m.k && m.k !== 'here') {
          if (m.k === 'stop') sound.error();
          else if (m.k === 'go') sound.good();
          else sound.beep(true);
          this.feed(`${PINGS[m.k].icon} ${this.who(m.id)} : ${PINGS[m.k].label} !`, m.k === 'go' ? 'good' : 'info');
        } else sound.tick();
      }),
      net.on('count', (m) => {
        this.count = { at: m.at, by: m.id, last: Infinity };
      }),
    );
    // Tab : changer de poste (moins de 4 joueurs), sinon relire son rôle à tout moment.
    const onTab = (e: KeyboardEvent) => {
      if (e.code !== 'Tab' || e.repeat || isTyping(e) || document.querySelector('.modal-back')) return;
      // Tab ne sert qu'à changer de personnage (la fiche du rôle a son bouton sous le chrono).
      if (!this.canSwap) return;
      e.preventDefault();
      this.nextPost();
    };
    window.addEventListener('keydown', onTab);
    this.offs.push(() => window.removeEventListener('keydown', onTab));
    // H : replier ou déplier la barre des pouvoirs.
    const onFold = (e: KeyboardEvent) => {
      if (!prefs.is(e.code, 'fold') || e.repeat || isTyping(e) || document.querySelector('.modal-back')) return;
      this.toggleFold();
    };
    window.addEventListener('keydown', onFold);
    this.offs.push(() => window.removeEventListener('keydown', onFold));
    // T : compte à rebours partagé, pour toute l'équipe.
    const onCount = (e: KeyboardEvent) => {
      if (!prefs.is(e.code, 'count') || e.repeat || this.info.role === 'spectator' || this.ended || isTyping(e) || document.querySelector('.modal-back')) return;
      net.send({ t: 'count' });
    };
    window.addEventListener('keydown', onCount);
    this.offs.push(() => window.removeEventListener('keydown', onCount));
    // Au van : E pour sortir dans le bâtiment, comme le bouton.
    const onExit = (e: KeyboardEvent) => {
      if (!prefs.is(e.code, 'interact') || e.repeat || !this.canExitVan || isTyping(e) || document.querySelector('.modal-back')) return;
      this.switchPlace();
    };
    window.addEventListener('keydown', onExit);
    this.offs.push(() => window.removeEventListener('keydown', onExit));
    // Entraînement en scène, au van : E « Stop ! » puis « Valide ! », flèches : un cran au cadran.
    if (this.tuto) {
      const onCall = (e: KeyboardEvent) => {
        const dial = this.snap?.sc?.dial;
        if (!dial || !this.isOperator || this.sensorEl.classList.contains('hidden') || isTyping(e) || document.querySelector('.modal-back')) return;
        if (prefs.is(e.code, 'interact') && !e.repeat) this.sceneCall(dial === 'sweep' ? 'stop' : 'ok');
        else if (dial === 'hold' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) this.sceneCall(e.code === 'ArrowLeft' ? 'left' : 'right');
        else return;
        e.preventDefault();
      };
      window.addEventListener('keydown', onCall);
      this.offs.push(() => window.removeEventListener('keydown', onCall));
    }
    this.raf = requestAnimationFrame(() => this.frame());
    (window as unknown as { __heist: HeistView }).__heist = this;
  }

  /** Carte la plus grande possible, sans que le HUD latéral ne recouvre le bâtiment. */
  private fitPads() {
    // Au van, le tableau de bord occupe le bas de l'écran.
    const dash = this.tactical ? 30 : 0;
    const W = this.stage.w,
      H = this.stage.h - dash;
    let s = W > 1150 ? Math.min((W / 2 - 290) / 14, (H - 110) / 20) : Math.min((W - 24) / 32, (H - 110) / 20);
    s = Math.max(10, s);
    const px = Math.max(8, (W - 32 * s) / 2),
      py = Math.max(8, (H - 20 * s) / 2);
    this.stage.pad = { l: px, r: px, t: py, b: py + dash };
    this.stage.fit();
  }

  get t(): number {
    // Entraînement en pause (fiche ouverte) : le temps est figé.
    return ((this.info.pz ?? net.now()) - this.info.startAt) / 1000;
  }

  get isRobber(): boolean {
    return !!this.me;
  }

  get isOperator(): boolean {
    return this.info.role === 'operator';
  }

  /** Au van, en équipe : on regarde l'écran du scanner (pas d'image en direct, les coéquipiers en échos), une fois le van garé. */
  private get tactical(): boolean {
    return this.isOperator && this.crew && !this.scene.arriving;
  }

  /**
   * Entraînement en scène : un garde retourné depuis le van, l'écran montre l'intérieur le temps de l'effet,
   * pour voir ce que fait le pouvoir (le garde qui se retourne, le complice qui passe) ; et pendant l'ouverture.
   */
  private get peek(): boolean {
    // L'ouverture de l'entraînement : la rue, le van qui arrive.
    if (this.el.classList.contains('in-opening')) return true;
    const s = this.snap;
    return !!this.tuto && this.isOperator && !!s && this.world.guards.some((g) => (s.pw[g.o.id] ?? 0) > s.t);
  }

  /** Habillage du van affiché ou non selon `tactical` (il bascule quand le van se gare). */
  private syncVanMode() {
    const on = this.tactical;
    if (on === this.el.classList.contains('van-mode')) return;
    this.el.classList.toggle('van-mode', on);
    this.cockpit?.classList.toggle('hidden', !on);
    this.fitPads();
    this.scene.rebuild();
  }

  private get powerReady(): boolean {
    const s = this.snap;
    return !!s && s.t >= 0 && !this.ended && (s.cd[store.me] ?? 0) <= s.t;
  }

  /** Dispositifs de sa couche visables par un pouvoir (garde, caméra, laser, grille), d'une seule sorte si `only`. */
  private powerTargets(only?: string): { id: string; kind: string; x: number; y: number; d: (x: number, y: number) => number }[] {
    const w = this.world;
    const t = Math.max(0, this.t);
    const out: { id: string; kind: string; x: number; y: number; d: (x: number, y: number) => number }[] = [];
    // Somnifère : les gardes ; Court-circuit : un dispositif relié à un circuit ▲ ● ■ ; Accès distant : les terminaux.
    // Somnifère : les gardes ; Court-circuit : un laser ou une grille ; Prise pirate : une caméra ; Boîte de dérivation : un
    // dispositif relié à un circuit ; Badge cloné : une porte à badge.
    const want = (kind: string, ch = -1) =>
      only === 'sleep' ? kind === 'guard' : only === 'short' ? kind === 'laser' || kind === 'gate' : only === 'tap' ? kind === 'camera' : only === 'junction' ? ch >= 0 : only === 'lockdoor' ? kind === 'lockdoor' : kind !== 'lockdoor' && (!only || kind === only);
    const add = (id: string, kind: string, px: number, py: number, d?: (x: number, y: number) => number, ch = -1) => {
      if ((kind !== 'lockdoor' && !(this.layers & deviceLayer(kind))) || !want(kind, ch)) return;
      out.push({ id, kind, x: px, y: py, d: d ?? ((x, y) => Math.hypot(px - x, py - y)) });
    };
    for (const g of w.guards) {
      if (this.dyn.ko[g.o.id]) continue;
      // Écran du van : on vise l'écho du garde, là où le scanner l'a vu (pas sa position réelle).
      const p = this.tactical ? this.scene.blips.get(g.o.id) : w.guardPose(g, t, this.dyn);
      if (p) add(g.o.id, 'guard', p.x, p.y);
    }
    for (const c of w.cams) add(c.o.id, 'camera', c.ox, c.oy, undefined, c.o.channel);
    for (const l of w.lasers) add(l.o.id, 'laser', l.o.x + 0.5, l.o.y + 0.5, (x, y) => distToSegment(x, y, l.x1, l.y1, l.x2, l.y2) + 0.3, l.o.channel);
    for (const g of w.gates) add(g.id, 'gate', g.x + 0.5, g.y + 0.5, undefined, g.channel);
    for (const d of w.lockdoors) if (!this.dyn.unlocked[d.id]) add(d.id, 'lockdoor', d.x + 0.5, d.y + 0.5);
    return out;
  }

  /** Dispositif de sa couche le plus proche du pointeur, d'une seule sorte si `only`. */
  private findPowerTarget(x: number, y: number, only?: string): { id: string; x: number; y: number } | null {
    let best: { id: string; x: number; y: number } | null = null,
      bd = 0.9;
    for (const tg of this.powerTargets(only)) {
      const d = tg.d(x, y);
      if (d >= bd) continue;
      bd = d;
      best = { id: tg.id, x: tg.x, y: tg.y };
    }
    return best;
  }

  get isEnded(): boolean {
    return this.ended;
  }

  /** Installé au cadran : Échap sert alors à se relever. */
  get isDialing(): boolean {
    return this.dialing;
  }

  /** Nouvelle composition (quelqu'un entre ou remonte dans le van) sans changement de rôle pour soi. */
  setInfo(info: HeistInfo) {
    this.info = info;
    this.board = [...(info.board ?? this.board)];
    for (const p of [...info.players, ...(info.operators ?? [])]) this.names.set(p.id, { name: p.name, look: p.look, color: p.color });
    this.hudAcc = 1;
  }

  private get features() {
    return this.info.features ?? NO_FEATURES;
  }

  /** Partie en équipe : les mécaniques d'équipe s'appliquent. */
  private get crew(): boolean {
    return this.info.crew ?? this.info.players.length + (this.info.operators?.length ?? 0) > 1;
  }

  /** Entraînement : le rôle en cours. */
  private get tuto() {
    return this.info.tuto === undefined ? null : TUTO_STAGES[this.info.tuto];
  }

  private get mine(): PSnap | undefined {
    return this.snap?.p.find((p) => p.id === store.me);
  }

  private get plugged(): boolean {
    return !!this.mine?.pl;
  }

  private get disguised(): boolean {
    return (this.mine?.dg ?? -1) > 0;
  }

  private postOf(id: string) {
    return [...this.info.players, ...(this.info.operators ?? [])].find((p) => p.id === id)?.post;
  }

  private layersOf(id: string): number {
    return this.snap?.ly?.[id] ?? this.info.layers?.[id] ?? ALL_LAYERS;
  }

  /** Opérateurs au van qui surveillent les lasers : eux seuls lisent le capteur du coffre. */
  private sensorReaders(): string[] {
    const van = this.snap?.van ?? (this.info.operators ?? []).map((o) => o.id);
    return van.filter((id) => this.layersOf(id) & LAYER.LASERS);
  }

  /**
   * Qui lit le capteur du coffre : les opérateurs au van qui surveillent les lasers, sinon ceux du terrain.
   * Quand on peut changer de poste, pas de repli : il faut qu'un opérateur passe Technicien au van.
   */
  private readsSensor(): boolean {
    const readers = this.sensorReaders();
    if (readers.length) return readers.includes(store.me);
    return !this.info.swap && !!this.me;
  }

  /** Au van, casse en cours : on peut sortir dans le bâtiment (bouton ou E). */
  private get canExitVan(): boolean {
    return this.isOperator && this.features.field && this.crew && this.t >= 0 && !this.ended;
  }

  /** Moins de 4 joueurs, casse en cours : on peut changer de personnage, au van comme sur le terrain. */
  private get canSwap(): boolean {
    return !!this.info.swap && (this.isOperator || !!this.me) && this.t >= 0 && !this.ended;
  }

  /** Poste tenu par soi, pris par un autre joueur, ou libre (au van, ou son corps laissé sur le terrain). */
  private postState(post: Post): 'me' | 'off' | 'free' {
    const holder = [...this.info.players, ...(this.info.operators ?? [])].find((p) => p.post === post);
    return holder?.id === store.me ? 'me' : holder && !holder.id.startsWith('park:') ? 'off' : 'free';
  }

  /** Tab : le poste libre suivant, dans l'ordre des boutons. */
  private nextPost() {
    const i = POSTS.indexOf(this.myPost() ?? 'runner');
    const post = [...POSTS.slice(i + 1), ...POSTS.slice(0, i)].find((p) => this.postState(p) === 'free');
    if (!post) return;
    net.send({ t: 'post', post });
    sound.click();
  }

  /** Étiquette du rôle sous le chrono, d'après le poste et la place du moment. */
  private updateRoleChip() {
    const role = roleInfo(this.layers, this.isOperator, this.myPost());
    // Au van, le scanner montre toute la sécurité.
    const sees = this.tactical ? 'toute la sécurité' : role?.sees;
    const key = role ? `${role.emoji}|${role.name}|${sees}` : '';
    // Le panneau du chrono prend la couleur du rôle.
    if (role) this.roleChip.parentElement?.style.setProperty('--role', role.color);
    if (role && key !== this.roleKey) {
      // Changement de poste en cours de casse : le badge ressaute.
      const changed = !!this.roleKey;
      this.roleKey = key;
      clear(this.roleChip);
      this.roleChip.style.setProperty('--role', role.color);
      this.roleChip.append(
        h('span', { class: 'rc-ico' }, role.emoji),
        h('div', { class: 'rc-name' }, role.name),
        h('div', { class: 'rc-sees' }, `Voit ${sees}`),
      );
      if (changed) {
        this.roleChip.classList.remove('pop');
        void this.roleChip.offsetWidth;
        this.roleChip.classList.add('pop');
      }
    }
    return role;
  }

  /** Boutons de poste : ceux tenus par un autre joueur sont grisés. */
  private updatePostBar(show: boolean) {
    this.postBar.classList.toggle('hidden', !show);
    if (!show) return;
    const key = POSTS.map((p) => [...this.info.players, ...(this.info.operators ?? [])].find((q) => q.post === p)?.id ?? '').join();
    if (key === this.postKey) return;
    this.postKey = key;
    clear(this.postBar);
    this.postBar.append(h('div', { class: 'kicker' }, 'Changer de personnage', h('kbd', null, 'Tab')));
    const all = [...this.info.players, ...(this.info.operators ?? [])];
    const row = h('div', { class: 'post-toks' });
    for (const post of POSTS) {
      const st = this.postState(post);
      const info = POST_INFO[post];
      const holder = all.find((p) => p.post === post);
      const tok = h(
        'button',
        {
          class: 'post-tok ' + st,
          disabled: st !== 'free',
          'data-tip':
            st === 'me' ? `Vous êtes ${info.name}` : st === 'off' ? `${holder?.name} est ${info.name}` : holder ? `Reprendre le ${info.name}, laissé sur place` : `Devenir ${info.name} au van`,
          onclick: () => {
            net.send({ t: 'post', post });
            sound.click();
          },
        },
        h('span', { class: 'pt-ico' }, info.emoji),
        st === 'off' && holder && avatar(holder.look, holder.color, 22),
        h('span', { class: 'pt-name' }, st === 'me' ? 'Vous' : info.name),
      );
      tok.style.setProperty('--role', info.color);
      row.append(tok);
    }
    this.postBar.append(row);
  }

  // ── Tableau ───────────────────────────────────────────────
  /** Tableau activé pour la partie : on dessine et on voit les tracés au van seulement, pendant le casse. */
  private get canDraw(): boolean {
    return !!this.info.board && this.isOperator && this.t >= 0 && !this.ended;
  }

  /** Couleur choisie par le joueur (signaux, tracés). */
  private accent(id: string): string {
    const c = this.names.get(id)?.color ?? store.room?.players.find((p) => p.id === id)?.color ?? 0;
    return PLAYER_COLORS[c].color;
  }

  private onDraw(op: DrawOp) {
    if (op.k === 'add') this.board.push(op.s);
    else if (op.k === 'del') this.board = this.board.filter((s) => s.id !== op.id);
    else this.board = [];
  }

  private boardDown(e: PointerEvent) {
    if (!this.canDraw || !this.tool || e.button !== 0) return;
    e.stopPropagation();
    this.prepText?.blur();
    const w = this.stage.toWorld(e.clientX, e.clientY);
    const x = round2(w.x),
      y = round2(w.y);
    if (this.tool === 'text') return this.askText(x, y, e.clientX, e.clientY);
    if (this.tool === 'erase') {
      const s = this.strokeAt(x, y);
      if (s) net.send({ t: 'draw', op: { k: 'del', id: s.id } });
      return;
    }
    this.drawing = { id: '', by: store.me, k: this.tool, pts: [x, y, x, y] };
  }

  private boardMove(e: PointerEvent, box: HTMLElement) {
    if (!this.canDraw || !this.tool) return;
    e.stopPropagation();
    box.style.cursor = this.tool === 'text' ? 'text' : this.tool === 'erase' ? 'cell' : 'crosshair';
    const d = this.drawing;
    if (!d) return;
    const w = this.stage.toWorld(e.clientX, e.clientY);
    const x = round2(w.x),
      y = round2(w.y);
    const n = d.pts.length;
    // Flèche : droite, du point de départ au pointeur. Trait : un point tous les 0,12 case.
    if (d.k === 'arrow' || (n === 4 && d.pts[0] === d.pts[2] && d.pts[1] === d.pts[3])) {
      d.pts[n - 2] = x;
      d.pts[n - 1] = y;
    } else if (Math.hypot(x - d.pts[n - 2], y - d.pts[n - 1]) >= 0.12 && n < BOARD_POINTS * 2) d.pts.push(x, y);
  }

  private boardUp() {
    const d = this.drawing;
    this.drawing = null;
    if (d && this.canDraw) net.send({ t: 'draw', op: { k: 'add', s: d } });
  }

  /** Gomme : son propre tracé le plus proche du pointeur (le plus récent d'abord). */
  private strokeAt(x: number, y: number): Stroke | null {
    for (let i = this.board.length - 1; i >= 0; i--) {
      const s = this.board[i];
      if (s.by !== store.me) continue;
      const p = s.pts;
      if (s.k === 'text' ? Math.hypot(x - p[0], y - p[1]) < 0.8 : p.some((_, j) => j % 2 === 0 && j + 3 < p.length && distToSegment(x, y, p[j], p[j + 1], p[j + 2], p[j + 3]) < 0.4)) return s;
    }
    return null;
  }

  /** Texte : un champ à l'endroit du clic ; Entrée pour le poser, Échap pour renoncer. */
  private askText(x: number, y: number, cx: number, cy: number) {
    const r = this.el.getBoundingClientRect();
    const input = h('input', { class: 'prep-text', maxlength: String(BOARD_TEXT), placeholder: 'Texte…', style: { left: `${cx - r.left}px`, top: `${cy - r.top}px` } }) as HTMLInputElement;
    const done = (ok: boolean) => {
      if (this.prepText !== input) return;
      this.prepText = null;
      const text = input.value.trim();
      input.remove();
      if (ok && text && this.canDraw) net.send({ t: 'draw', op: { k: 'add', s: { id: '', by: store.me, k: 'text', pts: [x, y], text } } });
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') done(true);
      else if (e.key === 'Escape') done(false);
    });
    input.addEventListener('blur', () => done(true));
    this.el.append(input);
    this.prepText = input;
    // Après le mousedown du même clic, qui reprendrait le focus.
    setTimeout(() => input.focus());
  }

  /** Outils du tableau (colonne à gauche). */
  private buildBoardBar() {
    const tools: [BoardTool | null, string, string][] = [
      [null, '🖱', 'Pointer'],
      ['line', '✏️', 'Trait'],
      ['arrow', '➜', 'Flèche'],
      ['text', '🔤', 'Texte'],
      ['erase', '🧽', 'Gomme'],
    ];
    const tips: Partial<Record<string, string>> = { '': 'Clic sur le plan : pouvoirs et signaux', erase: 'Efface un de vos tracés' };
    const toolBtns = tools.map(([k, emo, label]) =>
      h('button', { class: 'btn small prep-tool', 'data-tool': k ?? '', 'data-tip': tips[k ?? ''], onclick: () => ((this.tool = k), sound.click(), this.updateBoard()) }, emo, ' ', label),
    );
    const clearBtn = h('button', { class: 'btn small ghost', onclick: () => (sound.click(), net.send({ t: 'draw', op: { k: 'clear' } })) }, '🗑 Tout effacer');
    this.boardBar.append(h('div', { class: 'kicker' }, '📝 Tableau'), ...toolBtns, clearBtn);
  }

  private updateBoard() {
    const draw = this.canDraw;
    this.boardBar.classList.toggle('hidden', !draw);
    if (!draw) this.prepText?.blur();
    for (const b of this.boardBar.querySelectorAll<HTMLElement>('.prep-tool')) b.classList.toggle('primary', b.dataset.tool === (this.tool ?? ''));
  }

  /** Entrer dans le bâtiment (depuis le van) ou y remonter (depuis le trottoir). */
  private switchPlace() {
    if (this.t < 0 || this.ended) return;
    net.send({ t: 'switch' });
    sound.click();
  }

  // ── Poste de commande du van ──────────────────────────────
  /**
   * Habillage du van : l'écran cathodique est monté dans la caisse du camion (plafond à plafonnier,
   * parois de tôle ondulée, désodorisant qui se balance), posé sur un établi (tableau de bord).
   */
  private buildCockpit(): HTMLElement {
    const leds = (colors: string[]) => h('div', { class: 'vc-leds' }, ...colors.map((c, i) => h('span', { class: `led ${c}`, style: { animationDelay: `${((i * 0.73) % 2.3).toFixed(2)}s` } })));
    return h(
      'div',
      { class: 'van-cockpit' },
      h('div', { class: 'vc-crt' }),
      h('div', { class: 'vc-frame' }, h('span', { class: 'vc-c tl' }), h('span', { class: 'vc-c tr' }), h('span', { class: 'vc-c bl' }), h('span', { class: 'vc-c br' })),
      h('div', { class: 'vc-wall l' }),
      h('div', { class: 'vc-wall r' }),
      h('div', { class: 'vc-ceiling' }, h('span', { class: 'vc-dome' })),
      h('div', { class: 'vc-glow' }),
      h('div', { class: 'vc-tree' }, h('span', { class: 'cord' }), h('span', { class: 'leaf' })),
      h(
        'div',
        { class: 'vc-desk' },
        h(
          'div',
          { class: 'vc-dash' },
          leds(['g', 'g', 'a', 'g', 'r']),
          h('div', { class: 'vc-rec' }, h('span', { class: 'dot' }), 'LIAISON'),
          h('div', { class: 'vc-screen' }, this.ticker),
          h('div', { class: 'vc-bars' }, h('span'), h('span'), h('span'), h('span')),
          leds(['a', 'g', 'g', 'r', 'g', 'a']),
        ),
      ),
    );
  }

  /** Télémétrie du tableau de bord : ce que le poste surveille, en direct. */
  private updateTicker() {
    const w = this.world;
    const t = Math.max(0, this.t);
    const parts = [`VAN · ${this.info.levelName.toUpperCase()}`, 'SCAN 360°'];
    // Seulement ce que le bâtiment contient : pas de « 0/0 ».
    if (w.guards.length) parts.push(`GARDES EN RONDE ${w.guards.filter((g) => !this.dyn.ko[g.o.id]).length}`);
    if (w.cams.length) parts.push(`CAMÉRAS ACTIVES ${w.cams.filter((c) => w.camState(c, t, this.dyn).on).length}/${w.cams.length}`);
    if (w.lasers.length) parts.push(`LASERS ACTIFS ${w.lasers.filter((la) => w.laserState(la, t, this.dyn).on).length}/${w.lasers.length}`);
    parts.push(`ÉQUIPE SUR LE TERRAIN ${this.snap?.p.length ?? 0}`, 'FRÉQ. 446,2 MHz', 'CANAL CHIFFRÉ');
    const text = parts.join('   ◆   ') + '   ◆   ';
    if (text === this.tickerKey) return;
    this.tickerKey = text;
    clear(this.ticker);
    this.ticker.append(h('span', null, text), h('span', null, text));
  }

  // ── HUD ─────────────────────────────────────────────────
  private buildHud() {
    const title = this.opts.title ?? (this.info.mode === 'test' ? 'Test du plan' : this.isRobberInfo() ? 'Le casse' : this.isOperator ? 'Au van' : 'En direct');
    const timer = h('div', { class: 'tt' + (this.info.duration > 0 ? '' : ' hidden') }, fmtTime(this.info.duration));
    // La soirée du casse (pluie, panne de courant, garde zélé) se lit sous le chrono.
    const ev = this.info.evening ? EVENINGS[this.info.evening] : null;
    const wt = this.info.weather ? WEATHERS[this.info.weather] : null;
    const season = levelSeason(this.info.level);
    const ss = season !== DEFAULT_SEASON ? SEASONS[season] : null;
    this.showerEl = h('div', { class: 'tl-evening hidden', 'data-tip': `Averse : la pluie couvre vos pas, un garde qui vous tourne le dos ne vous sent plus qu’à moitié moins loin (${SEASONS[season].rain.for / 60} min toutes les ${SEASONS[season].rain.every / 60} min en ${SEASONS[season].name.toLowerCase()}).` }, '🌧 Averse');
    // Règles avancées : le palier d'alerte, sous le chrono.
    this.alertEl = this.info.level.rules?.tiers ? h('div', { class: 'tl-alert' }) : null;
    // Panneau du haut, compact : le rôle sur une ligne, puis le titre et les étiquettes (jour, saison, soirée, alerte) en ligne.
    const tags = h('div', { class: 'tl-tags' }, h('div', { class: 'tl' }, title), ev ? h('div', { class: 'tl-evening', 'data-tip': ev.desc }, `${ev.icon} ${ev.name}`) : null, wt ? h('div', { class: 'tl-evening', 'data-tip': wt.desc }, `${wt.icon} ${wt.name}`) : null, ss ? h('div', { class: 'tl-evening', 'data-tip': ss.desc }, `${ss.icon} ${ss.name}`) : null, this.showerEl, this.alertEl);
    const timerBox = h('div', { class: 'hud hud-timer panel' }, timer, tags);
    const team = h('div', { class: 'hud hud-team panel' });
    const obj = h('div', { class: 'hud hud-obj panel' });
    const feed = h('div', { class: 'hud hud-feed' });
    const prompt = h('div', { class: 'prompt floating hidden' });
    const keybar = h('div', { class: 'keybar' });
    const bottom = h('div', { class: 'hud hud-bottom' }, this.postBar, this.vanBtn, keybar);
    const banner = h('div', { class: 'banner hidden' });
    const unseen = h('div', { class: 'unseen-warn hidden' }, '👀 Quelque chose vous repère… demandez à l’équipe !');
    this.escapeFlash.classList.toggle('runner', this.isRobberInfo());
    this.el.append(this.abilityEl);
    if (this.isOperator && this.crew) {
      this.cockpit = this.buildCockpit();
      this.cockpit.classList.add('hidden');
      this.el.append(this.cockpit);
    }
    this.syncVanMode();
    this.buildBoardBar();
    this.el.append(this.escapeFlash, timerBox, team, obj, feed, bottom, prompt, banner, unseen, this.hint, this.escape, this.dialEl, this.sensorEl, this.consoleEl, this.lockEl, this.boardBar, this.planEl);
    const role = this.updateRoleChip();
    if (role && (this.isRobberInfo() || this.isOperator))
      timerBox.insertBefore(
        h('div', { class: 'tl-role' }, this.roleChip, h('button', { class: 'role-help', onclick: () => this.showRole(), 'data-tip': 'Mon rôle et mes actions' + (this.info.swap ? '' : ' (Tab)'), 'aria-label': 'Mon rôle et mes actions' }, 'ⓘ')),
        tags,
      );
    if (this.opts.onLeave) {
      const b = h(
        'div',
        { class: 'test-banner', style: { top: '92px' } },
        h('span', { class: 'rec' }),
        'Test en cours — réussissez le casse pour valider le plan',
        h('button', { class: 'btn small danger', onclick: () => this.opts.onLeave?.() }, icon('x'), 'Quitter le test'),
      );
      this.el.append(b);
    }
    if (!this.isRobberInfo() && !this.isOperator) {
      const tag = h('div', { class: 'hud spectate-tag' }, icon('eye'), this.info.mode === 'test' ? 'Test en cours' : 'Vous regardez l’équipe en action');
      this.el.append(tag);
      keybar.classList.add('hidden');
    }
    this.hud = { timer, timerBox, team, obj, feed, prompt, keybar, banner, unseen };
    this.updateHud();
  }

  private isRobberInfo() {
    return this.info.role === 'robber' && this.info.players.some((p) => p.id === store.me);
  }

  /** Mécaniques d'équipe de ce bâtiment, expliquées dans la fiche du rôle. */
  private buildFeatureCard(): HTMLElement | null {
    const f = this.features;
    const lines: string[] = [];
    if (f.dial) lines.push('🔐 Coffre à cadran : le Coureur tourne le cadran, le Technicien voit les vibrations du mécanisme et le guide jusqu’aux 3 bons nombres.');
    if (this.crew) lines.push(`💫 Dans le dos d’un garde, E l’assomme : ${STUN_TIME} s sans bruit pour le Guetteur, ${STUN_TIME_ROUGH} s et bruyant pour les autres. Seul le Guetteur fouille un garde à terre (clé, badge) et le neutralise pour de bon (R maintenu ${NEUTRALIZE_TIME} s, ${NEUTRALIZE} fois par casse ; cachez le corps). Un garde qui voit un corps à terre : casse raté.`);
    if (f.field && this.crew) lines.push('🚪 Les opérateurs peuvent entrer : le Guetteur déguisé baratine les gardes, le Technicien coupe un laser à la pince… mais au van, plus personne ne voit.');
    if (f.console && this.crew) lines.push('🖥 Réseau vidéo isolé : les caméras se coupent et se détruisent depuis la console du local technique, où seul le Hacker peut se brancher.');
    if (f.chain && this.crew) {
      const st = this.info.stages ?? [];
      if (st.includes('service')) lines.push('🔧 Porte de service verrouillée : le Technicien la crochète à l’aveugle ; les autres voient les goupilles et la ronde, et lui disent quand relâcher.');
      if (st.includes('alarm')) lines.push('📡 Coffre sous alarme : le Hacker la coupe à la console (et brouille la police pendant la fuite).');
      if (st.includes('key')) lines.push('👁 Clé du coffre sur un garde 🔑, mais lequel ? Le Guetteur déguisé fait les poches… ou l’assomme : la clé tombe par terre.');
      lines.push(`🚐 Tout le monde dehors avant le départ du van : ${fmtMoney(ARREST_FEE)} par complice abandonné.`);
    }
    if (!lines.length) return null;
    return h('div', { class: 'feature-card' }, h('div', { class: 'rc-kicker' }, 'Sur ce bâtiment'), ...lines.map((l) => h('div', { class: 'fc-line' }, l)));
  }

  /** L'entraînement n'a que le diamant. */
  private hasValuables(): boolean {
    return this.info.level.objects.some((o) => o.kind === 'valuable');
  }

  /** Le Coureur, s'il est dans le bâtiment (il peut remonter au van). */
  private get fieldRunner() {
    return this.info.players.find((p) => p.post === 'runner');
  }

  private runnerName(): string {
    const r = this.fieldRunner;
    return r ? (r.id === store.me ? 'Vous' : r.name) : '?';
  }

  private myPost() {
    return [...this.info.players, ...(this.info.operators ?? [])].find((p) => p.id === store.me)?.post;
  }

  /** Fenêtre « Mon rôle » : carte de rôle (selon sa place du moment), mécaniques du bâtiment, commandes. */
  private showRole() {
    if (this.info.role === 'spectator') return;
    const k = (s: string) => h('kbd', null, s);
    const line = (keys: (string | HTMLElement)[], text: string) => h('div', { class: 'rs-key' }, h('span', null, ...keys), h('span', null, text));
    const post = this.myPost();
    const keys: HTMLElement[] = [];
    if (this.me) {
      keys.push(line([k('Z'), k('Q'), k('S'), k('D'), ' / flèches'], 'Se déplacer'));
      keys.push(line([k('E')], 'Interagir (maintenir pour percer, pirater…)'));
      keys.push(line([k('G')], 'Lâcher ce que vous portez (objet, corps), puis la clé du coffre'));
      if (this.features.dial) keys.push(line([k('E'), ' au coffre'], 'S’installer au cadran : ← → tourner, E valider, Échap se relever'));
      if (this.canStrike()) {
        keys.push(line(['Dans le dos d’un garde, ', k('E')], `L’assommer (il se relève au bout de ${STUN_TIME} s)`));
        if (this.neutralizeMax()) keys.push(line(['Dans le dos d’un garde, ', k('R'), ` maintenu ${NEUTRALIZE_TIME} s`], 'Le neutraliser pour de bon (cachez le corps !)'));
      }
      if (this.canWhistle()) keys.push(line([k('C')], 'Siffler : les gardes proches viennent voir (consommable)'));
      if (this.disguised) keys.push(line(['Face à un garde, ', k('E')], 'Le baratiner (coûte de la crédibilité)'));
      if (post === 'tech') keys.push(line(['Près d’un laser, ', k('E')], 'Le couper à la pince, pour de bon (une fois par casse)'));
      if (this.features.console && (!this.crew || post === 'hacker')) keys.push(line(['À la console, ', k('E')], 'Se brancher : 1 couper une caméra, 2 la détruire, puis clic sur la caméra'));
      if (this.features.field && post) keys.push(line(['Sur le trottoir, ', k('E')], 'Remonter dans le van'));
      if (this.layers === ALL_LAYERS) keys.push(line([k('F')], 'Brouilleur : coupe caméras et lasers alentour'));
    } else {
      keys.push(line(['Clic sur un écho ou un dispositif'], 'Utiliser votre pouvoir (puis recharge)'));
      keys.push(line(['Clic ailleurs'], 'Signaler un endroit à l’équipe'));
      if (this.features.field) keys.push(line([k('E'), ' ou « Sortir du van »'], 'Rejoindre le bâtiment (vous perdez la vue du van)'));
      if (this.features.dial && this.readsSensor()) keys.push(line(['Capteur du coffre'], 'Guidez le Coureur jusqu’au pic de vibration'));
    }
    if (this.canSwap) keys.push(line([k('Tab')], 'Changer de personnage (le suivant libre) : celui que vous quittez sur le terrain reste sur place'));
    let close = () => {};
    close = modal(
      h(
        'div',
        { class: 'role-sheet' },
        this.buildRoleCard(),
        h('div', { class: 'rs-keys' }, h('div', { class: 'rc-kicker' }, 'Vos commandes'), ...keys),
        this.buildFeatureCard(),
        h('button', { class: 'btn primary', onclick: () => close() }, 'Retour au casse'),
      ),
      { width: '560px' },
    );
  }

  /** Rôle du joueur (« Oreillette ») : Coureur aveugle ou opérateur, et qui voit quoi dans l'équipe. */
  private buildRoleCard(): HTMLElement | null {
    const role = roleInfo(this.layers, this.isOperator, this.myPost());
    if (!role || !(this.isRobberInfo() || this.isOperator)) return null;
    const ops = (this.info.operators ?? [])
      .filter((p) => p.id !== store.me)
      .map((p) => {
        const r = roleInfo(this.layersOf(p.id), true, p.post);
        return r ? h('span', { class: 'rc-mate', style: { color: r.color } }, `${r.emoji} ${p.name} est ${r.name}`) : null;
      });
    const runner = this.fieldRunner;
    const body = this.isOperator
      ? [
          this.tactical
            ? h(
                'div',
                { class: 'rc-sees' },
                'Vous êtes au van, devant l’écran du scanner : vous voyez ',
                h('b', null, 'toute la sécurité'),
                ' sur tout le plan (les gardes en échos, à chaque passage du faisceau). Pas d’image en direct : vos coéquipiers ne sont que des échos sur le radar. Sur le terrain, vous ne verrez plus que ',
                h('b', null, role.sees),
                '.',
              )
            : h('div', { class: 'rc-sees' }, 'Vous restez au van et voyez ', h('b', null, role.sees), ' sur tout le plan.'),
          runner
            ? h('div', { class: 'rc-blind' }, `🏃 ${runner.name} est dans le bâtiment : il ne voit NI les caméras NI les lasers, et les gardes seulement quand ils sont devant lui. Guidez-le !`)
            : h('div', { class: 'rc-blind' }, '🏃 En équipe, le Coureur est dans le bâtiment : il ne voit NI les caméras NI les lasers. Vous le guidez.'),
          h('div', { class: 'rc-perk' }, role.perk),
        ]
      : [
          h('div', { class: 'rc-sees' }, 'Vous êtes dans le bâtiment : vous voyez ', h('b', null, role.sees.replace(/devant lui$/, 'devant vous')), '.'),
          h('div', { class: 'rc-blind' }, '🙈 Vous ne voyez PAS ', h('b', null, blindTo(this.layers).join(' ni ')), ' : ils sont là quand même !'),
          h('div', { class: 'rc-perk' }, this.myPost() && this.myPost() !== 'runner' ? role.perk : 'Vos opérateurs voient la sécurité depuis le van et peuvent neutraliser des dispositifs. Écoutez-les !'),
        ];
    return h(
      'div',
      { class: 'role-card', style: { borderColor: role.color } },
      h('div', { class: 'rc-kicker' }, 'Votre rôle'),
      h('div', { class: 'rc-name', style: { color: role.color } }, `${role.emoji} ${role.name}`),
      ...body,
      h('div', { class: 'rc-mates' }, ...ops),
      h('div', { class: 'rc-tip' }, '🎧 Parlez-vous : chacun ne voit qu’une partie de la sécurité.'),
    );
  }

  private alertEl: HTMLElement | null = null;
  /** pour les défis : quelqu'un a assommé ou neutralisé un garde */
  private tookDown = false;

  /** Palier d'alerte (règles avancées) : calme, méfiance (et ce qu'il en reste), alerte. */
  private updateAlert(t: number) {
    const el = this.alertEl;
    if (!el) return;
    const [lvl, until] = this.snap?.al ?? [0, 0];
    const text = lvl === 1 ? `${ALERT_NAMES[1]} · ${Math.max(0, Math.ceil(until - t))} s` : ALERT_NAMES[lvl];
    if (el.textContent !== text) el.textContent = text;
    el.className = 'tl-alert lvl' + lvl;
  }

  private updateHud() {
    const t = this.t;
    const s = this.snap;
    this.updateAlert(t);
    this.updateHint(s);
    this.updateBoard();
    // Minuteur : seulement quand une durée est imposée (dev), jamais à l'entraînement.
    const remain = t < 0 ? this.info.duration : Math.max(0, this.info.duration - t);
    this.hud.timer.textContent = fmtTime(remain);
    const timed = this.info.duration > 0 && !this.tuto;
    this.hud.timer.classList.toggle('hidden', !timed);
    this.hud.timerBox.classList.toggle('urgent', timed && t >= 0 && remain <= 30 && !this.ended);
    // Équipe
    const team = this.hud.team;
    clear(team);
    team.append(h('div', { class: 'kicker' }, 'L’équipe'));
    const players = s?.p ?? this.info.players.map((p) => ({ id: p.id, st: 0, c: null, e: EMP_CHARGES, rt: 0 }) as unknown as PSnap);
    for (const p of players) {
      const n = this.names.get(p.id);
      if (!n) continue;
      const item = p.c ? s?.items.find((i) => i.id === p.c) : null;
      const post = this.postOf(p.id);
      const where = p.pl ? '🖥 Branché au local technique' : p.dg > 0 ? `🎭 ${DISGUISES[disguiseOf(p.id)].name} · ${Math.round(p.dg * 100)} %` : post && post !== 'runner' ? `${POST_INFO[post].emoji} Sur le terrain` : 'En mission';
      const status =
        p.st === 1
          ? `Arrêté · ${Math.max(0, Math.ceil(p.rt - t))} s`
          : item
            ? item.k === 'diamond'
              ? '💎 le diamant'
              : item.k === 'body'
                ? '🧍 porte un corps'
                : item.k === 'drill' || item.k === 'charge'
                  ? `${TOOLS[item.type].icon} ${TOOLS[item.type].name}`
                  : `🖼 ${valuableName(this.info.level, item.type)}`
            : where;
      team.append(
        h(
          'div',
          { class: 'hm' + (p.st === 1 ? ' arrested' : '') },
          avatar(n.look, n.color, 34),
          h('div', null, h('div', null, (roleInfo(this.layersOf(p.id), false, this.postOf(p.id))?.emoji ?? '') + ' ' + n.name + (p.id === store.me ? ' (vous)' : '')), h('div', { class: 'st' }, status)),
          h('span', { 'data-tip': 'Brouilleur IEM', style: { opacity: p.e > 0 ? '1' : '0.25', color: '#5ce1ff' } }, icon('bolt')),
        ),
      );
    }
    for (const op of this.info.operators ?? []) {
      const r = roleInfo(this.layersOf(op.id), true, op.post);
      const cd = Math.max(0, Math.ceil((s?.cd[op.id] ?? 0) - Math.max(0, s?.t ?? 0)));
      team.append(
        h(
          'div',
          { class: 'hm' },
          avatar(op.look, op.color, 34),
          h('div', null, h('div', null, `${r?.emoji ?? ''} ${op.name}${op.id === store.me ? ' (vous)' : ''}`), h('div', { class: 'st' }, `Au van · ${r?.name ?? ''}`)),
          h('span', { 'data-tip': cd ? `Pouvoir dans ${cd} s` : 'Pouvoir prêt', style: { color: r?.color ?? '#fff', opacity: cd ? '0.35' : '1', fontSize: '12px', fontWeight: '800' } }, cd ? `${cd} s` : '●'),
        ),
      );
    }
    // Objectifs
    const obj = this.hud.obj;
    clear(obj);
    // Entraînement : les chapitres de la scène remplacent les objectifs du casse.
    if (this.tuto) this.appendTuto(obj, s);
    else {
      const vaultOpen = !!s?.vo;
      const diamond = s?.items.find((i) => i.k === 'diamond');
      const carrying = !!diamond?.c;
      const secured = !!diamond?.sec;
      const row = (done: boolean, cur: boolean, text: string, extra: string | null = null) =>
        h('div', { class: 'obj' + (done ? ' done' : cur ? ' cur' : '') }, h('div', { class: 'ck' }, done ? icon('check') : null), text, extra ? h('span', { class: 'mono muted', style: { fontSize: '12px' } }, extra) : h('span'));
      const mission = this.appendMission(obj, s);
      obj.append(h('div', { class: 'kicker' }, 'Objectifs'));
      // Casse en chaîne : chaque étape a son responsable.
      const todo = s?.todo ?? [];
      for (const st of this.info.stages ?? []) obj.append(row(!todo.includes(st), todo.includes(st), `${POST_INFO[STAGE_OWNER[st]].emoji} ${STAGE_TEXT[st]}`));
      const ways = !!this.info.level.rules?.vaultWays;
      obj.append(
        s?.dial
          ? row(vaultOpen, !vaultOpen && !todo.some((st) => st !== 'service'), ways ? 'Ouvrir le coffre (cadran, clé du chef, perceuse ou explosif)' : 'Ouvrir le coffre au cadran', !vaultOpen ? `${s.dial.n} / ${DIAL_STEPS}` : null)
          : row(vaultOpen, !vaultOpen && !todo.some((st) => st !== 'service'), 'Percer le coffre', !vaultOpen && (s?.vault ?? 0) > 0 ? `${Math.round((s?.vault ?? 0) * 100)} %` : null),
        row(carrying || secured, vaultOpen && !carrying && !secured, 'Prendre le diamant'),
        row(secured, carrying, 'Le ramener au van'),
      );
      if (this.hasValuables()) obj.append(h('div', { class: 'divider' }), row((s?.loot.v ?? 0) >= VALUABLE_COUNT, false, 'Objets de valeur', `${s?.loot.v ?? 0} / ${VALUABLE_COUNT}`));
      // Défis du bâtiment : ceux qui sont encore possibles, ceux qui sont déjà perdus.
      const feats = levelFeats(this.info.level);
      if (feats.length) {
        obj.append(h('div', { class: 'divider' }), h('div', { class: 'kicker' }, 'Défis'));
        const state = this.featState(s, t);
        obj.append(
          h(
            'div',
            { class: 'feat-row' },
            ...feats.map((f) => {
              const st = state.get(f);
              return h('span', { class: 'feat-chip' + (st?.lost ? ' lost' : st?.done ? ' done' : ''), 'data-tip': featTip(f, st) }, FEATS[f].icon);
            }),
          ),
        );
      }
      // Contrats des opérateurs : un objectif personnel chacun.
      // Avec « Votre mission », son contrat y figure déjà : on n'affiche pas ceux de toute l'équipe.
      const ct = Object.entries(s?.ct ?? {}) as [ContractPost, [number, number]][];
      if (ct.length && !mission) {
        obj.append(h('div', { class: 'divider' }), h('div', { class: 'kicker' }, `Contrats · ${fmtMoney(SCORE.contract)} chacun`));
        for (const [c, [n, need]] of ct) obj.append(row(n >= need, false, `${POST_INFO[c].emoji} ${CONTRACT_TEXT[c](need)}`, need > 1 ? `${n} / ${need}` : null));
      }
    }
    if (s?.keys.length)
      obj.append(
        h(
          'div',
          { class: 'row', style: { gap: '8px', fontSize: '12px', fontWeight: '700', color: 'var(--muted)' } },
          'Badges',
          h('div', { class: 'keys-row' }, ...s.keys.map((k) => h('span', { class: 'kc', style: { background: KEY_COLORS[k].color, color: KEY_COLORS[k].color }, 'data-tip': `Badge ${KEY_COLORS[k].name}` }))),
        ),
      );
    // Barre de touches
    if (this.me) {
      const kb = this.hud.keybar;
      clear(kb);
      kb.append(
        ...(this.dialing ? [] : [h('span', null, h('kbd', null, (['up', 'left', 'down', 'right'] as const).map((a) => prefs.label(a)).join('')), h('kbd', null, 'Flèches'), 'Se déplacer')]),
        h('span', null, h('kbd', null, prefs.label('interact')), 'Interagir'),
        h('span', { class: this.me.carry || this.snap?.vk === store.me ? '' : 'off' }, h('kbd', null, prefs.label('drop')), 'Lâcher'),
        ...(this.dialing || this.plugged ? [] : [h('span', null, h('kbd', null, prefs.label('plan')), 'Plan')]),
        ...(this.dialing ? [h('span', null, h('kbd', null, '←'), h('kbd', null, '→'), 'Tourner'), h('span', null, h('kbd', null, prefs.label('interact')), 'Valider'), h('span', null, h('kbd', null, 'Échap'), 'Se relever')] : []),
        ...(this.plugged
          ? [h('span', { class: this.powerReady ? '' : 'off' }, h('kbd', null, '1'), 'Couper'), h('span', { class: this.powerReady && (this.snap?.kill ?? 0) > 0 ? '' : 'off' }, h('kbd', null, '2'), 'Détruire')]
          : [h('span', null, 'Clic', ' Signaler')]),
        h('span', null, 'Clic droit', ' Ordres'),
        h('span', null, h('kbd', null, prefs.label('count')), 'Compte à rebours'),
      );
    } else if (this.isOperator) {
      const kb = this.hud.keybar;
      clear(kb);
      kb.append(
        h('span', null, 'Clic sur un écho ou un dispositif', this.tactical ? ' Pouvoir (voir à droite)' : ' Pouvoir'),
        h('span', null, 'Clic ailleurs', ' Signaler au Coureur'),
        h('span', null, 'Clic droit', ' Ordres'),
        h('span', null, h('kbd', null, prefs.label('count')), 'Compte à rebours'),
      );
    }
    this.vanBtn.classList.toggle('hidden', !this.canExitVan);
    this.updatePostBar(this.canSwap);
    this.updateRoleChip();
    this.updateAbilities();
    // Le fil d'actualité se range sous le panneau des objectifs, quelle que soit sa hauteur, sans descendre sur la
    // colonne des pouvoirs (les plus anciens messages sont coupés) ; la consigne, sous l'équipe.
    const feedTop = obj.offsetTop + obj.offsetHeight + 10;
    this.hud.feed.style.top = `${feedTop}px`;
    const abShown = !this.abilityEl.classList.contains('hidden');
    this.el.style.setProperty('--ab-w', abShown ? `${this.abilityEl.offsetWidth}px` : '0px');
    const floor = abShown ? this.abilityEl.offsetTop : this.el.clientHeight - 58;
    this.hud.feed.style.maxHeight = `${Math.max(0, floor - feedTop - 10)}px`;
    this.hint.style.top = `${this.hud.team.offsetTop + this.hud.team.offsetHeight + 10}px`;
    // Les outils du tableau se rangent sous la consigne (ou sous l'équipe), jamais par-dessus.
    const under = this.hint.classList.contains('hidden') ? this.hud.team : this.hint;
    this.boardBar.style.top = `${under.offsetTop + under.offsetHeight + 10}px`;
    this.updatePanels();
    // Serrure écoutée depuis le van : en haut, sous le chrono, loin de la porte et de la ronde (en bas, sauf porte au nord).
    const up = this.lockEl.classList.contains('center') && this.world.entry.side !== 'N';
    this.lockEl.style.top = up ? `${this.hud.timerBox.offsetTop + this.hud.timerBox.offsetHeight + 10}px` : '';
    this.lockEl.style.bottom = up ? 'auto' : '';
  }

  /** Où en est chaque défi pendant ce casse (d'après ce que le client sait) : perdu (et pourquoi), ou déjà fait. */
  private featState(s: HeistSnap | null, t: number): Map<FeatId, FeatState> {
    const out = new Map<FeatId, FeatState>();
    const al = (s?.al?.[0] ?? 0) as AlertLevel;
    if (al > 0) this.ghostWhy ||= ALERT_NAMES[al].toLowerCase();
    if ((s?.p ?? []).some((p) => p.st === 1)) this.ghostWhy ||= 'un cambrioleur arrêté';
    if (this.ghostWhy) out.set('ghost', { lost: this.ghostWhy });
    if (this.tookDown) out.set('pacifist', { lost: 'un garde mis à terre' });
    if (this.roofDone) out.set('roof', { done: true });
    const how = VAULT_HOW[this.openedHow as VaultWay] ?? '';
    if (s?.vo) for (const f of ['key', 'boom'] as const) out.set(f, this.openedHow === f ? { done: true } : { lost: `coffre ouvert ${how || 'autrement'}` });
    if (t >= FEAT_FAST) out.set('fast', { lost: 'temps dépassé' });
    if ((s?.loot.v ?? 0) >= VALUABLE_COUNT) out.set('sweep', { done: true });
    return out;
  }
  /** Défi « Fantômes » : la première méfiance ou arrestation qui l'a fait perdre */
  private ghostWhy = '';
  private roofDone = false;
  private openedHow = '';

  // ── Panneaux des mécaniques d'équipe ─────────────────────
  private updatePanels() {
    const s = this.snap;
    this.updateConsole(s);
    this.updateLock(s);
    // Coffre à cadran : le cadran pour qui s'y est installé, le capteur pour qui le lit.
    const dl = s?.dial ?? null;
    // Tant que le coffre est sous alarme ou fermé à clé, personne n'est au cadran.
    const dialOn = !!dl && dl.n < DIAL_STEPS && !s?.vo && !this.ended && !s?.todo?.some((st) => st !== 'service');
    const showDial = dialOn && this.dialing;
    // Entraînement : le capteur seulement quand le complice est installé au cadran.
    // Personne au van ne surveille les lasers alors qu'on peut changer de poste : on invite à passer Technicien.
    const needTech = !!this.info.swap && !this.sensorReaders().length;
    const showSensor = dialOn && !this.dialing && this.isOperator && (this.readsSensor() || needTech) && (!this.tuto || !!s?.sc?.dial);
    const selfSensor = showDial && this.readsSensor();
    // En scène : on guide le complice au cadran avec des boutons (et le clavier).
    const call = showSensor ? (s?.sc?.dial ?? '') : '';
    const key = [showDial, showSensor, selfSensor, needTech, dl?.n, call].join('|');
    if (key !== this.panelKey) {
      this.panelKey = key;
      this.dialEl.classList.toggle('hidden', !showDial);
      this.sensorEl.classList.toggle('hidden', !showSensor);
      const dots = () => h('div', { class: 'dial-dots' }, ...Array.from({ length: DIAL_STEPS }, (_, i) => h('span', { class: i < (dl?.n ?? 0) ? 'on' : '' })));
      if (showDial) {
        clear(this.dialEl);
        this.dialEl.append(
          h('div', { class: 'kicker' }, 'Cadran du coffre'),
          dots(),
          dialFace(),
          ...(selfSensor ? [h('canvas', { class: 'sensor', width: 560, height: 150 })] : []),
          h(
            'div',
            { class: 'muted small' },
            selfSensor
              ? 'Tournez jusqu’au pic de vibration, puis validez. Un mauvais nombre déclenche l’alarme !'
              : this.tuto
                ? // Entraînement : c'est la complice, au van, qui lit les vibrations (et pas d'alarme sur un mauvais nombre).
                  `${this.who(this.sensorReaders()[0] ?? '')} lit les vibrations au van : tournez doucement, et validez à son « valide ! ».`
                : 'Le Technicien voit les vibrations : laissez-le vous guider. Un mauvais nombre déclenche l’alarme !',
          ),
        );
      }
      if (showSensor && needTech) {
        clear(this.sensorEl);
        this.sensorEl.append(
          h('div', { class: 'kicker' }, '🔐 Capteur de vibrations du coffre'),
          dots(),
          h(
            'div',
            { class: 'muted small' },
            this.postState('tech') === 'off'
              ? `Seul le Technicien lit les vibrations du coffre, au van : il doit y remonter pour guider ${this.runnerName()} jusqu’aux bons nombres.`
              : `Seul le Technicien lit les vibrations du coffre : passez Technicien (Tab) pour guider ${this.runnerName()} jusqu’aux bons nombres.`,
          ),
        );
      } else if (showSensor) {
        clear(this.sensorEl);
        const btn = (k: SceneCall, label: string, kbd: string, primary = false) =>
          h('button', { class: 'btn small' + (primary ? ' primary' : ''), onclick: () => this.sceneCall(k) }, label, h('kbd', null, kbd));
        this.sensorEl.append(
          h('div', { class: 'kicker' }, '🔐 Capteur de vibrations du coffre'),
          dots(),
          h('canvas', { class: 'sensor', width: 560, height: 150 }),
          h('div', { class: 'muted small' }, `${this.runnerName()} tourne le cadran sans rien sentir : le pic, c’est le bon nombre. Guidez-le… « STOP ! »`),
          ...(call === 'sweep' ? [h('div', { class: 'scene-calls' }, btn('stop', '✋ « Stop ! »', prefs.label('interact'), true))] : []),
          ...(call === 'hold' ? [h('div', { class: 'scene-calls' }, btn('left', '◀', '←'), btn('ok', '✅ « Valide ! »', prefs.label('interact'), true), btn('right', '▶', '→'))] : []),
        );
      }
    }
  }

  /**
   * Serrure de la porte de service. Le Technicien crochète à l'aveugle : il ne voit que les goupilles déjà calées.
   * Les autres, au stéthoscope, voient la goupille monter vers sa zone et la ronde arriver : à eux de lui dire.
   */
  private updateLock(s: HeistSnap | null) {
    const l = s?.lock;
    const tech = this.myPost() === 'tech';
    const atDoor = this.target?.id === '@service' || this.mine?.act?.target === '@service';
    // Au stéthoscope, le panneau n'apparaît que pendant le crochetage (ou quand une ronde arrive) : avant, l'objectif suffit.
    const mode = !l || this.ended || this.info.role === 'spectator' ? '' : tech ? (atDoor ? 'pick' : '') : l.on || l.pat ? 'listen' : '';
    // Au van, au centre (en haut, voir updateHud) ; sur le terrain, à gauche (l'invite de la porte est au centre, en bas).
    const center = mode === 'listen' && !!s?.van.includes(store.me);
    const key = [mode, l?.n, l?.pat, l?.on, center].join('|');
    if (key !== this.lockKey) {
      this.lockKey = key;
      this.lockEl.classList.toggle('hidden', !mode);
      this.lockEl.classList.toggle('center', center);
      clear(this.lockEl);
      const guide = this.tuto ? 'de Lulu' : 'de l’équipe';
      if (mode === 'pick')
        this.lockEl.append(
          h('div', { class: 'kicker' }, '🔧 Serrure de la porte de service'),
          h('div', { class: 'dial-dots' }, ...Array.from({ length: l!.need ?? LOCK_PINS }, (_, i) => h('span', { class: i < l!.n ? 'on' : '' }))),
          h(
            'div',
            { class: 'muted small' },
            l!.on ? `Vous ne sentez rien : relâchez [E] au « Maintenant ! » ${guide}.` : `Maintenez [E] pour soulever une goupille, et relâchez au « Maintenant ! » ${guide}.`,
          ),
        );
      else if (mode === 'listen') {
        const techId = [...this.info.players, ...(this.info.operators ?? [])].find((p) => p.post === 'tech')?.id;
        const tname = techId ? this.who(techId) : 'Le Technicien';
        this.lockEl.append(
          h('div', { class: 'kicker' }, '🩺 Stéthoscope : la serrure de la porte'),
          h(
            'div',
            { class: 'lock-pins' },
            ...Array.from({ length: l!.need ?? LOCK_PINS }, (_, i) =>
              h('div', { class: 'lock-pin' + (i < l!.n ? ' set' : i === l!.n ? ' cur' : '') }, ...(i === l!.n ? [h('span', { class: 'lock-zone' }), h('span', { class: 'lock-fill' })] : [])),
            ),
          ),
          ...(l!.pat === 1 ? [h('div', { class: 'lock-patrol' }, '🚓 Une ronde arrive dans la rue : « Stop ! », qu’il lâche tout !')] : []),
          ...(l!.pat === 2 ? [h('div', { class: 'lock-patrol' }, l!.on ? '🚨 Elle passe… et il touche la serrure !' : '🚓 La ronde passe : qu’il ne touche à rien.')] : []),
          h(
            'div',
            { class: 'muted small' },
            l!.on
              ? `${tname} soulève la goupille sans rien sentir : criez « Maintenant ! » quand elle est dans la zone verte.`
              : `${tname} crochète la porte à l’aveugle : vous seuls voyez les goupilles. Guidez-le à la voix.`,
          ),
        );
      }
    }
  }

  /** La goupille en cours, animée à chaque image (elle monte à vitesse fixe tant que le Technicien la soulève). */
  private drawLock() {
    const l = this.snap?.lock;
    const zone = this.lockEl.querySelector('.lock-zone') as HTMLElement | null;
    const fill = this.lockEl.querySelector('.lock-fill') as HTMLElement | null;
    if (!zone || !fill || !l) return;
    const y = l.on ? Math.min(1, l.h + (performance.now() - this.lockAt) / 1000 / PIN_RISE) : 0;
    zone.style.bottom = `${l.z * 100}%`;
    zone.style.height = `${PIN_ZONE * 100}%`;
    fill.style.height = `${y * 100}%`;
    fill.parentElement!.classList.toggle('in', l.on && y >= l.z && y <= l.z + PIN_ZONE);
  }

  private consoleKey = '';
  /** Branché à la console : couper l'alarme du coffre, brouiller la police. */
  private updateConsole(s: HeistSnap | null) {
    const mine = this.mine;
    const on = !!mine?.pl && !this.ended && !!s;
    const hacker = this.myPost() === 'hacker';
    const alarm = on && hacker && !!s!.todo?.includes('alarm');
    const jam = on && hacker && (s!.esc ?? 0) > 0 && (s!.jam ?? 0) > 0;
    const blackout = on && hacker && this.talent('blackout') && !s!.once?.includes('blackout');
    const job = mine?.jb?.k ?? '';
    const show = alarm || jam || blackout;
    const key = [show, alarm, jam, blackout, job].join('|');
    if (key !== this.consoleKey) {
      this.consoleKey = key;
      this.consoleEl.classList.toggle('hidden', !show);
      clear(this.consoleEl);
      const btn = (k: 'alarm' | 'jam' | 'blackout', label: string) =>
        h('button', { class: 'btn small' + (job === k ? ' primary' : ''), disabled: job === k, onclick: () => (net.send({ t: 'console', k }), sound.click()) }, job === k ? `${label}…` : label);
      if (show)
        this.consoleEl.append(
          h('div', { class: 'kicker' }, '🖥 Console du local technique'),
          ...(alarm ? [btn('alarm', 'Couper l’alarme du coffre')] : []),
          ...(jam ? [btn('jam', `🚨 Brouiller l’appel à la police (+${JAM_TIME} s)`)] : []),
          ...(blackout ? [btn('blackout', `🔌 ${TALENTS.blackout.name} : toutes les caméras éteintes ${TALENTS.blackout.v.time} s`)] : []),
          ...(job ? [h('div', { class: 'console-bar' }, h('span'))] : []),
          h('div', { class: 'muted small' }, job ? 'Restez branché jusqu’au bout : s’éloigner interrompt.' : 'Cliquez une tâche : elle avance tant que vous restez branché.'),
        );
    }
    const bar = this.consoleEl.querySelector('.console-bar span') as HTMLElement | null;
    if (bar) bar.style.width = `${Math.round((mine?.jb?.p ?? 0) * 100)}%`;
  }

  /** Cadran et capteur : animés à chaque image. */
  private drawDial() {
    const now = performance.now();
    this.sigHist = this.sigHist.filter((p) => now - p.at < 5000);
    const face = this.dialEl.querySelector('.dial-rot') as SVGGElement | null;
    if (face) face.setAttribute('transform', `rotate(${(-this.dialV * 360) / DIAL_SIZE} 100 100)`);
    const num = this.dialEl.querySelector('.dial-num');
    if (num) num.textContent = String(this.dialV).padStart(2, '0');
    for (const cv of [...this.dialEl.querySelectorAll('canvas'), ...this.sensorEl.querySelectorAll('canvas')] as HTMLCanvasElement[]) {
      if (cv.offsetParent === null) continue;
      const c = cv.getContext('2d')!;
      const W = cv.width,
        H = cv.height;
      c.clearRect(0, 0, W, H);
      c.fillStyle = '#050b14';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = 'rgba(92, 240, 200, 0.12)';
      c.lineWidth = 1;
      for (let y = 0; y <= H; y += H / 5) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(W, y);
        c.stroke();
      }
      // Courbe qui défile de droite à gauche, avec un léger bruit de mesure.
      c.beginPath();
      for (let x = 0; x <= W; x += 2) {
        const at = now - (1 - x / W) * 5000;
        let sig = 0;
        for (const p of this.sigHist) if (p.at <= at) sig = p.sig;
        const noise = Math.sin(at / 37) * 0.03 + Math.sin(at / 11) * 0.02;
        const y = H - 8 - Math.max(0, Math.min(1, sig + noise)) * (H - 20);
        if (x === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.strokeStyle = '#5cf0c8';
      c.lineWidth = 2.5;
      c.shadowColor = '#5cf0c8';
      c.shadowBlur = 8;
      c.stroke();
      c.shadowBlur = 0;
      const last = this.sigHist[this.sigHist.length - 1]?.sig ?? 0;
      if (last >= 0.99) {
        c.fillStyle = '#ffcc4d';
        c.font = '700 22px "Space Grotesk Variable", sans-serif';
        c.fillText('▲ C’EST ICI !', W - 170, 30);
      }
    }
  }

  /** Entraînement en scène : parler au complice installé au cadran. */
  private sceneCall(k: SceneCall) {
    net.send({ t: 'call', k });
    sound.click();
  }

  /** Tourner le cadran d'un cran. */
  private stepDial(dir: number) {
    this.dialV = (this.dialV + dir + DIAL_SIZE) % DIAL_SIZE;
    net.send({ t: 'dial', v: this.dialV });
    sound.tick();
  }

  /**
   * « Votre mission » : les tâches du poste du joueur, chacune avec la façon de la faire.
   * Le reste du panneau garde la vue d'ensemble de l'équipe.
   */
  private appendMission(obj: HTMLElement, s: HeistSnap | null): boolean {
    const post = this.myPost();
    if (!post || !this.crew || this.info.role === 'spectator') return false;
    const todo = s?.todo ?? [];
    const inside = !!this.me;
    const items: [boolean, string, string][] = [];
    // Étapes du casse confiées à ce poste
    const how: Record<string, string> = {
      service: `${inside ? '' : 'Sortez du van (E). '}Devant la porte, maintenez E : relâchez au « Maintenant ! » de l’équipe, qui voit les goupilles.`,
      alarm: inside ? 'Branchez-vous à la console (E), puis « Couper l’alarme du coffre ».' : 'Entrez, rejoignez la console du local technique et branchez-vous (E).',
      key: inside ? 'Un garde l’a, mais lequel ? Baratinez-les jusqu’au bout (poches) ou assommez-les : la clé tombe par terre, n’importe qui peut la ramasser.' : 'Entrez déguisé : un des gardes a la clé, à vous de trouver lequel.',
    };
    for (const st of this.info.stages ?? []) if (STAGE_OWNER[st] === post) items.push([!todo.includes(st), STAGE_TEXT[st], how[st]]);
    // Rôle permanent du poste
    const dl = s?.dial;
    if (post === 'runner') {
      const blocked = todo.some((st) => st !== 'service');
      if (!s?.vo) {
        if (dl && dl.n < DIAL_STEPS) items.push([false, `Trouver la combinaison du cadran (${dl.n}/${DIAL_STEPS})`, blocked ? 'Le coffre est encore verrouillé : attendez l’équipe.' : 'Au coffre, E pour vous installer ; le Technicien vous guide.']);
        else items.push([false, 'Percer le coffre', 'Maintenez E devant le coffre.']);
      } else items.push([!!s.loot.d, 'Ramener le diamant au van', 'Vite : la police arrive !']);
    }
    if (post === 'tech' && dl && dl.n < DIAL_STEPS && !s?.vo) items.push([false, 'Guider le Coureur au cadran', this.readsSensor() ? 'Regardez le capteur : le pic, c’est le bon nombre.' : 'Le capteur est au van : restez-y ou laissez un coéquipier le lire.']);
    if (post === 'hacker' && (s?.jam ?? 0) > 0 && s?.esc) items.push([false, 'Brouiller l’appel à la police', 'Branché à la console : bouton « Brouiller » (+10 s).']);
    // Contrat personnel
    const ct = (s?.ct ?? {})[post as ContractPost];
    if (ct) items.push([ct[0] >= ct[1], CONTRACT_TEXT[post as ContractPost](ct[1]) + (ct[1] > 1 ? ` (${ct[0]}/${ct[1]})` : ''), `Contrat : ${fmtMoney(SCORE.contract)} pour l’équipe.`]);
    if (!items.length) return false;
    const info = POST_INFO[post];
    obj.append(
      h(
        'div',
        { class: 'my-mission', style: { borderColor: info.color } },
        h('div', { class: 'kicker', style: { color: info.color } }, `Votre mission · ${info.emoji} ${info.name}`),
        ...items.map(([done, text, tip]) =>
          h('div', { class: 'mm-item' + (done ? ' done' : '') }, h('div', { class: 'ck' }, done ? icon('check') : null), h('div', null, h('div', { class: 'mm-text' }, text), done ? null : h('div', { class: 'mm-how' }, tip))),
        ),
      ),
    );
    return true;
  }

  /** Entraînement : les chapitres de la scène (l’objectif du moment est dans le rappel, à gauche). */
  private appendTuto(obj: HTMLElement, s: HeistSnap | null) {
    const tuto = this.tuto!;
    const info = POST_INFO[tuto.post];
    // Les chapitres de la scène, sans détail (l'objectif du moment est dans la consigne).
    const cur = s?.done === 1 ? tuto.scene.chapters.length : (s?.sc?.ch ?? 0);
    obj.append(
      h(
        'div',
        { class: 'my-mission', style: { borderColor: info.color } },
        h('div', { class: 'kicker', style: { color: info.color } }, `Entraînement ${this.info.tuto! + 1}/${TUTO_STAGES.length} · ${info.emoji} ${tuto.scene.title}`),
        ...tuto.scene.chapters.map((c, i) =>
          h('div', { class: 'mm-item' + (i < cur ? ' done' : i === cur ? '' : ' later') }, h('div', { class: 'ck' }, i < cur ? icon('check') : null), h('div', { class: 'mm-text' }, c)),
        ),
      ),
    );
  }

  /** Barre des pouvoirs : chaque capacité du joueur, sa touche et son état (recharge, charges, actif). */
  /** Replier ou déplier la barre des pouvoirs (retenu d'un casse à l'autre). */
  private toggleFold() {
    prefs.setAbFold(!prefs.abFold);
    sound.click();
    this.updateAbilities();
  }

  private updateAbilities() {
    const s = this.snap;
    const el = this.abRow;
    clear(el);
    this.abilityEl.classList.add('hidden');
    if (!s || this.ended || this.info.role === 'spectator' || s.t < 0) return;
    const t = s.t;
    type Slot = { icon: string; name: string; key?: string; tip: string; frac: number; text: string; state: 'ready' | 'cd' | 'used' | 'on' | 'off'; pick?: () => void; sel?: boolean };
    const slots: Slot[] = [];
    /** Recharge : `until` fin de la recharge, `total` sa durée. */
    const cool = (until: number, total: number): Pick<Slot, 'frac' | 'text' | 'state'> =>
      until > t ? { frac: 1 - (until - t) / total, text: `${Math.ceil(until - t)} s`, state: 'cd' } : { frac: 1, text: 'Prêt', state: 'ready' };
    if (this.isOperator) {
      const ly = this.layers;
      const w = this.world;
      // Un pouvoir par sorte de dispositif présente sur le bâtiment ; la recharge leur est commune.
      const cd = cool(s.cd[store.me] ?? 0, POWER_COOLDOWN);
      const power = (kind: string, icon: string, name: string, tip: string) =>
        slots.push({ icon, name, key: 'Clic', tip: `${tip} Recharge commune à vos pouvoirs : ${POWER_COOLDOWN} s.`, ...cd, pick: () => this.armPower(kind), sel: this.armed === kind });
      if (ly & LAYER.GUARDS && w.guards.length) power('guard', '↩️', 'Retourner un garde', `Clic sur l’écho d’un garde : il se retourne ${this.powerTime('guard')} s.`);
      if (ly & LAYER.CAMERAS && w.cams.length && !this.features.console) power('camera', '📷', 'Couper une caméra', `Clic sur une caméra : coupée ${this.powerTime('camera')} s.`);
      if (ly & LAYER.LASERS && w.lasers.length) power('laser', '🔴', 'Couper un laser', `Clic sur un laser : coupé ${this.powerTime('laser')} s.`);
      if (ly & LAYER.LASERS && w.gates.length) power('gate', '🚧', 'Ouvrir une grille', `Clic sur une grille : ouverte ${this.powerTime('gate')} s.`);
      // Talents à usage unique, depuis le van : ils ne dépendent pas de la recharge.
      const once = (id: TalentId, icon: string) => {
        if (!this.talent(id)) return;
        const used = !!s.once?.includes(id);
        slots.push({ icon, name: TALENTS[id].name, key: 'Clic', tip: plain(TALENTS[id].desc), frac: used ? 0 : 1, text: used ? 'Utilisé' : '×1', state: used ? 'used' : 'ready', pick: used ? undefined : () => this.armPower(id), sel: this.armed === id });
      };
      if (ly & LAYER.GUARDS && w.guards.length) once('sleep', '💤');
      if (ly & LAYER.GUARDS && w.guards.length) once('dispatch', '📻');
      if (ly & LAYER.LASERS && w.lasers.length + w.gates.length) once('short', '⚡');
      if (ly & LAYER.LASERS && w.level.objects.some((o) => 'channel' in o && o.channel >= 0)) once('junction', '🔀');
      if (ly & LAYER.CAMERAS && w.cams.length && this.features.console) once('tap', '🔌');
      if (ly & LAYER.CAMERAS && this.features.console && !this.talent('tap')) slots.push({ icon: '📷', name: 'Caméras', tip: 'Réseau vidéo isolé : elles se coupent depuis la console du local technique (Hacker seulement), pas depuis le van.', frac: 0, text: 'Console', state: 'off' });
    } else if (this.me) {
      const mine = this.mine;
      if (this.plugged) {
        const cd = cool(s.cd[store.me] ?? 0, CONSOLE_COOLDOWN);
        const kill = s.kill ?? 0;
        slots.push({ icon: '📷', name: 'Couper une caméra', key: '1', tip: `Choisissez ce pouvoir, puis clic sur une caméra : coupée ${POWER_TIME.camera} s. Recharge commune avec la destruction : ${CONSOLE_COOLDOWN} s.`, ...cd, pick: () => this.pickCamPower('cut'), sel: this.camPower === 'cut' });
        slots.push({ icon: '💥', name: 'Détruire une caméra', key: '2', tip: `Choisissez ce pouvoir, puis clic sur une caméra : éteinte pour tout le casse. ${CAM_DESTROY > 1 ? `${CAM_DESTROY} fois` : 'Une fois'} par casse ; recharge commune avec la coupure.`, ...(kill > 0 ? { ...cd, text: cd.state === 'ready' ? `×${kill}` : cd.text } : { frac: 0, text: 'Utilisé', state: 'used' as const }), pick: () => this.pickCamPower('destroy'), sel: this.camPower === 'destroy' });
      }
      if (this.crew && this.postOf(store.me) === 'tech' && this.world.lasers.length) {
        const n = s.pince ?? 0;
        slots.push({ icon: '✂️', name: 'Pince', key: prefs.label('interact'), tip: `Près d’un bout de laser, maintenez ${prefs.label('interact')} : coupé pour tout le casse. ${n > 1 ? `Encore ${n} fois` : 'Encore une fois'} dans ce casse.`, frac: n > 0 ? 1 : 0, text: n > 0 ? `×${n}` : 'Utilisé', state: n > 0 ? 'ready' : 'used' });
      }
      if (this.plugged && s.esc && (s.jam ?? 0) > 0) slots.push({ icon: '📵', name: 'Brouiller la police', tip: 'Bouton de la console : la police arrive 10 s plus tard.', frac: 1, text: `×${s.jam}`, state: 'ready' });
      const skill = (i: 0 | 1 | 2, icon: string, name: string, key: string, dur: number, tip: string) => {
        const end = mine?.sk[i] ?? 0;
        slots.push(end === 0 ? { icon, name, key, tip, frac: 1, text: 'Prêt', state: 'ready' } : end > t ? { icon, name, key, tip, frac: (end - t) / dur, text: `${Math.ceil(end - t)} s`, state: 'on' } : { icon, name, key, tip, frac: 0, text: 'Utilisé', state: 'used' });
      };
      if (this.talent('sprint')) skill(0, '💨', TALENTS.sprint.name, prefs.label('sprint'), TALENTS.sprint.v.time, plain(TALENTS.sprint.desc));
      if (this.talent('ghost')) skill(1, '👻', TALENTS.ghost.name, prefs.label('ghost'), TALENTS.ghost.v.time, plain(TALENTS.ghost.desc));
      if (this.talent('crawl')) skill(2, '🐍', TALENTS.crawl.name, prefs.label('crawl'), TALENTS.crawl.v.time, plain(TALENTS.crawl.desc));
      // Gadgets du terrain qui s'emploient sur place (E) : coupe-verre, perceuse de poche, badge cloné (à la console)
      const tool = (id: TalentId, icon: string, key: string, extra = '') => {
        if (!this.talent(id)) return;
        const used = !!s.once?.includes(id);
        slots.push({ icon, name: TALENTS[id].name, key, tip: plain(TALENTS[id].desc) + extra, frac: used ? 0 : 1, text: used ? 'Utilisé' : '×1', state: used ? 'used' : 'ready' });
      };
      tool('glass', '🪟', prefs.label('interact'));
      tool('drill', '🔩', prefs.label('interact'));
      if (mine?.un) slots.push({ icon: '👮', name: TALENTS.uniform.name, tip: 'Vous êtes en uniforme : rien de ce que vous faites ne paraît louche, même près du coffre. Perdu si l’on vous arrête.', frac: 1, text: 'Porté', state: 'on' });
      else tool('uniform', '👮', prefs.label('interact'));
      if (this.plugged) tool('clone', '🪪', 'Clic', ' Cliquez sur la porte à badge voulue.');
      if (this.canWhistle()) {
        const n = this.whistleMax() - (s.wh ?? 0);
        slots.push({ icon: '📣', name: 'Sifflet', key: prefs.label('whistle'), tip: 'Les gardes proches viennent voir d’où vient le bruit, fouillent un moment puis retournent à leur ronde.', frac: n > 0 ? 1 : 0, text: n > 0 ? `×${n}` : 'Utilisé', state: n > 0 ? 'ready' : 'used' });
      }
      if (this.crew) {
        // Tout le monde assomme dans le dos d'un garde : le Guetteur proprement (et il fouille), les autres avec du bruit.
        const pro = this.myPost() === 'guard';
        slots.push({ icon: '💫', name: 'Assommer', key: prefs.label('interact'), tip: pro ? `Dans le dos d’un garde, appuyez sur ${prefs.label('interact')} : il tombe sans bruit et se relève ${STUN_TIME} s plus tard. Fouillez-le (${prefs.label('interact')}, ${SEARCH_TIME} s) : clé du coffre, badge. Qu’aucun autre garde ne voie le corps !` : `Dans le dos d’un garde, appuyez sur ${prefs.label('interact')} : il tombe et se relève ${STUN_TIME_ROUGH} s plus tard. Le coup fait du bruit : les gardes à moins de ${KO_NOISE_RANGE} cases viennent voir. Seul le Guetteur fouille ses poches.`, frac: 1, text: 'Illimité', state: 'ready' });
      }
      if (this.neutralizeMax()) {
        // Guetteur : de face, le baratin (tant qu'il reste de la crédibilité) ; de dos, neutraliser.
        const dg = mine?.dg ?? 0;
        const cost = BARATIN_COST;
        const left = Math.min(BARATIN_MAX - (s.bz ?? 0), Math.ceil(dg / cost - 1e-9));
        const bar = dg <= 0 ? 'Démasqué' : left > 0 ? `×${left}` : 'Utilisé';
        const time = BARATIN_TIME;
        slots.push({ icon: '🗣️', name: 'Baratiner', key: prefs.label('interact'), tip: `Face à un garde, tout près, maintenez ${prefs.label('interact')} ${String(time).replace('.', ',')} s : il s’arrête et ne regarde que vous ; mené au bout, vous lui faites les poches. ${BARATIN_MAX} fois par casse, ${Math.round(cost * 100)} % de crédibilité chacun.`, frac: left > 0 && dg > 0 ? 1 : 0, text: bar, state: left > 0 && dg > 0 ? 'ready' : 'used' });
        const n = this.neutralizeMax() - (s.nz ?? 0);
        slots.push({ icon: '🪢', name: 'Neutraliser', key: prefs.label('ghost'), tip: `Dans le dos d’un garde (ou sur un garde assommé), maintenez ${prefs.label('ghost')} ${NEUTRALIZE_TIME} s : il ne se relèvera pas. Cachez son corps !`, frac: n > 0 ? 1 : 0, text: n > 0 ? `×${n}` : 'Utilisé', state: n > 0 ? 'ready' : 'used' });
      }
      // Marché noir : le matériel qui reste (celui qui agit dès le départ a déjà servi, sauf l'avocat)
      const kit = this.myKit();
      const keyOf: Partial<Record<GearId, string>> = { smoke: prefs.label('smoke'), decoy: prefs.label('decoy'), emp: prefs.label('emp'), badge: prefs.label('interact') };
      for (const g of kit) {
        if (g === 'emp' && this.layers === ALL_LAYERS && this.me.emp > 0) continue;
        slots.push({ icon: GEAR[g].icon, name: GEAR[g].name, key: keyOf[g], tip: plain(GEAR[g].desc), frac: 1, text: GEAR[g].use === 'start' ? 'Actif' : '×1', state: GEAR[g].use === 'start' ? 'on' : 'ready' });
      }
      if (this.layers === ALL_LAYERS) slots.push({ icon: '⚡', name: 'Brouilleur', key: prefs.label('emp'), tip: 'Coupe caméras et lasers alentour quelques secondes.', frac: this.me.emp > 0 ? 1 : 0, text: `×${this.me.emp}`, state: this.me.emp > 0 ? 'ready' : 'used' });
    }
    for (const sl of slots)
      el.append(
        h(
          'div',
          { class: `ab-slot ab-${sl.state}${sl.pick ? ' ab-pick' : ''}${sl.sel ? ' ab-sel' : ''}`, 'data-tip': `<b>${sl.name}</b>${sl.key ? ` · <kbd>${sl.key}</kbd>` : ''}<br>${sl.tip}`, onpointerdown: sl.pick },
          h('div', { class: 'ab-icon' }, sl.icon),
          h('div', { class: 'ab-name' }, sl.name),
          sl.key ? h('kbd', { class: 'ab-key' }, sl.key) : null,
          h('div', { class: 'ab-bar' }, h('span', { style: { width: `${Math.round(Math.max(0, Math.min(1, sl.frac)) * 100)}%` } })),
          h('div', { class: 'ab-text' }, sl.text),
        ),
      );
    if (!slots.length) return;
    const folded = prefs.abFold;
    this.abilityEl.classList.remove('hidden');
    this.abilityEl.classList.toggle('folded', folded);
    clear(this.abFoldBtn);
    this.abFoldBtn.append(h('span', null, folded ? '▴' : '▾'), h('kbd', null, prefs.label('fold')));
    this.abFoldBtn.dataset.tip = folded ? 'Déplier la barre des pouvoirs' : 'Replier la barre des pouvoirs : les icônes seules, pour dégager la vue';
  }

  /** Opérateur : armer (ou désarmer) le pouvoir d'une sorte de dispositif ; ses cibles sont alors cerclées sur le plan. */
  private armPower(kind: string) {
    if (this.armed === kind) this.armed = null;
    else if (!ONCE_POWERS.has(kind) && !this.powerReady) {
      toast('Pouvoir en recharge', 'warn');
      sound.error();
      return;
    } else {
      this.armed = kind;
      toast(ARM_HINT[kind], 'info', 2200);
    }
    sound.click();
    this.updateAbilities();
  }

  /** Console : choisir le pouvoir du prochain clic sur une caméra. */
  private pickCamPower(p: 'cut' | 'destroy') {
    if (p === 'destroy' && (this.snap?.kill ?? 0) <= 0) {
      toast('Plus de caméra à détruire pour ce casse', 'warn');
      sound.error();
      return;
    }
    this.camPower = p;
    sound.click();
    this.updateAbilities();
  }

  /** Consigne de la zone où se trouve le Coureur (ou soi-même, sur le terrain), pour son poste. */
  private updateHint(s: HeistSnap | null) {
    const hints = this.info.hints;
    // Entraînement : le rappel de la mission en cours est tenu par les fiches (voir tutocoach.ts).
    if (!hints || this.tuto) return;
    const runner = this.me ?? s?.p.find((p) => p.id === this.fieldRunner?.id);
    const x = Math.floor(runner?.x ?? -1),
      y = Math.floor(runner?.y ?? -1);
    const post = this.myPost();
    const hidden = this.ended || (s?.t ?? -1) < 0;
    const zone = hidden ? undefined : hints.find(([x0, y0, x1, y1, , p]) => (!p || p === post) && x >= x0 && x <= x1 && y >= y0 && y <= y1)?.[4];
    const key = zone ?? '';
    if (this.hint.dataset.key !== key) {
      this.hint.dataset.key = key;
      clear(this.hint);
      if (zone) this.hint.append(zone);
    }
    this.hint.classList.toggle('hidden', !key);
  }

  private feed(text: string, kind: 'good' | 'bad' | 'info' | 'other' = 'info') {
    const el = h('div', { class: 'feed-item ' + kind }, text);
    this.hud.feed.prepend(el);
    while (this.hud.feed.children.length > 3) this.hud.feed.lastChild!.remove();
    setTimeout(() => {
      el.style.transition = 'opacity .6s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 700);
    }, 7000);
  }

  /** Message externe (progression de l'autre casse). */
  pushFeed(text: string, kind: 'good' | 'bad' | 'info' | 'other' = 'other') {
    this.feed(text, kind);
  }

  private banner(big: string, sub: string, color = '#fff', ms = 2200, action?: HTMLElement) {
    const b = this.hud.banner;
    clear(b);
    b.append(h('div', { class: 'banner-inner' }, h('div', { class: 'big', style: { color } }, big), sub ? h('div', { class: 'sub' }, sub) : null, action ?? null));
    b.classList.remove('hidden');
    clearTimeout(this.bannerTimer);
    if (ms > 0) this.bannerTimer = window.setTimeout(() => b.classList.add('hidden'), ms);
  }

  // ── Réseau ──────────────────────────────────────────────
  private onSnap(s: HeistSnap) {
    this.snap = s;
    this.lockAt = performance.now();
    this.dyn.ch = s.ch;
    this.dyn.emps = s.emps;
    this.dyn.alarms = s.alarms;
    this.dyn.vaultOpen = s.vo;
    this.dyn.ovr = {};
    for (const [id, until] of Object.entries(s.pw)) if (until > s.t) this.dyn.ovr[id] = true;
    this.dyn.unlocked = {};
    for (const id of s.unl) this.dyn.unlocked[id] = true;
    this.dyn.stops = s.stops ?? {};
    this.dyn.lures = s.lures ?? {};
    this.dyn.holes = s.holes ?? [];
    this.world.applyHoles(this.dyn.holes);
    if (s.dial) this.sigHist.push({ at: performance.now(), sig: s.dial.sig });
    this.dyn.ko = Object.fromEntries((s.ko ?? []).map((id) => [id, true as const]));
    this.dyn.sleep = s.zz ?? {};
    this.dyn.rush = s.rush ?? [];
    this.dyn.smokes = s.smk ?? [];
    this.dyn.bribed = s.brb ?? {};
    // Relève de la garde : annoncée quand elle commence.
    const rush = this.dyn.rush[0];
    if (rush && !this.rushSaid && s.t >= rush[0]) {
      this.rushSaid = true;
      sound.beep(true);
      this.feed('🔄 Relève de la garde : les rondes accélèrent quelques secondes !', 'bad');
    }
    this.dyn.sealed = !!s.sealed;
    // Ce que l'on voit change quand on entre, qu'on remonte ou qu'on se branche.
    const ly = s.ly?.[store.me];
    if (this.info.role !== 'spectator' && ly !== undefined && ly !== this.layers) {
      this.layers = ly;
      this.scene.layers = ly;
    }
    for (const p of s.p) {
      let r = this.remote.get(p.id);
      if (!r) {
        r = { buf: [], walk: 0, snap: p };
        this.remote.set(p.id, r);
      }
      r.snap = p;
      const lastB = r.buf[r.buf.length - 1];
      if (!lastB || s.t > lastB.t) r.buf.push({ t: s.t, x: p.x, y: p.y, a: p.a, m: p.m });
      if (r.buf.length > 30) r.buf.shift();
      if (!this.names.has(p.id)) {
        const rp = store.room?.players.find((q) => q.id === p.id);
        if (rp) this.names.set(p.id, { name: rp.name, look: rp.look, color: rp.color });
      }
    }
    const me = this.me;
    const mine = s.p.find((p) => p.id === store.me);
    if (me && mine) {
      me.carry = mine.c;
      me.emp = mine.e;
      if (!this.synced) {
        this.synced = true;
        me.x = mine.x;
        me.y = mine.y;
      }
      if (mine.dg >= 0) this.cred = Math.min(this.cred, mine.dg);
      if (mine.st === 1 && me.st === 0) {
        me.st = 1;
        this.releaseHold();
      } else if (mine.st === 0 && me.st === 1 && !me.pendingCaught) {
        me.st = 0;
      }
      if (me.pendingCaught && mine.st === 0 && performance.now() - me.pendingCaught > 900) {
        me.pendingCaught = 0;
        me.susp = 0.6;
      }
      if (mine.st === 1) {
        me.pendingCaught = 0;
        // Arrêté : la position fait foi côté serveur (utile après un rechargement de page).
        me.x = mine.x;
        me.y = mine.y;
      }
      // Désynchronisation importante : on se recale sur le serveur.
      if (mine.st === 0 && !me.pendingCaught && Math.hypot(mine.x - me.x, mine.y - me.y) > 3.5) {
        me.x = mine.x;
        me.y = mine.y;
      }
    }
    // Entraînement : l'objectif du moment, et son endroit signalé sur le plan.
    if (this.tuto) {
      this.coach?.updateScene(s.sc);
      // Nouveau chapitre : son titre en grand, un instant.
      if (s.sc && this.coach?.newChapter(s.sc.ch)) {
        const sc = this.tuto.scene;
        const info = POST_INFO[this.tuto.post];
        this.banner(sc.chapters[s.sc.ch], `${info.emoji} ${sc.title} · Chapitre ${s.sc.ch + 1}/${sc.chapters.length}`, info.color, 1900);
      }
      const now = Date.now();
      if (s.sc?.spot && now - this.spotPing > 2000) {
        this.spotPing = now;
        this.pings.push({ x: s.sc.spot[0], y: s.sc.spot[1], t0: now, color: '#ffcc4d' });
        if (this.pings.length > 6) this.pings.shift();
      }
    }
    // Fin du casse déjà actée (message de fin manqué, par exemple après une reconnexion).
    if (s.done && !this.ended) {
      this.ended = true;
      this.releaseHold();
      sound.drill(false);
      sound.suspicion(0);
      this.banner(s.done === 1 ? 'CASSE TERMINÉ' : 'CASSE RATÉ', s.done === 1 ? 'Le diamant est à l’abri.' : '', s.done === 1 ? '#ffcc4d' : '#ff8a95', 0);
    }
  }

  private who(id: string): string {
    return id === store.me ? 'Vous' : this.names.get(id)?.name ?? '???';
  }

  private onEvent(ev: HeistEvent) {
    const me = this.me;
    const t = this.t;
    const isMe = 'id' in ev && ev.id === store.me;
    switch (ev.k) {
      case 'arrest': {
        // Défi « Fantômes » : une arrestation suffit à le perdre.
        this.ghostWhy ||= 'un cambrioleur arrêté';
        sound.caught();
        this.alarmSound();
        this.scene.fx.shake = Math.max(this.scene.fx.shake, 0.6);
        this.scene.fx.flash = 0.7;
        this.scene.fx.flashColor = '255, 40, 70';
        this.scene.fx.ring(ev.x, ev.y, '#ff4d5e', 2.2);
        const kind = this.world.level.objects.find((o) => o.id === ev.by)?.kind;
        const layer = deviceLayer(kind);
        const victim = isMe ? this.layers : (this.info.layers?.[ev.id] ?? ALL_LAYERS);
        const blind = !!layer && !(victim & layer);
        const cause = CAUSES[kind ?? ''] ?? '';
        if (isMe && me) {
          me.st = 1;
          me.pendingCaught = 0;
          me.susp = 1;
          this.releaseHold();
          const alone = (this.snap?.p.length ?? this.info.players.length) <= 1;
          const sub = this.info.expert
            ? 'Le casse est raté.'
            : this.tuto
              ? 'Pas grave : on reprend dans un instant, un peu avant.'
              : alone
                ? 'Retour au van dans quelques secondes…'
                : 'Un coéquipier peut vous libérer… sinon retour au van.';
          if (blind) this.banner('ARRÊTÉ !', `Par ${cause} que vous ne pouviez pas voir… personne ne vous a prévenu ?`, '#ff4d5e', 3200);
          else this.banner('ARRÊTÉ !', sub, '#ff4d5e');
        }
        this.feed(`🚨 ${this.who(ev.id)} ${isMe ? 'vous êtes fait' : 's’est fait'} pincer${cause ? ` par ${cause}` : ''}${blind ? ' hors de sa vue 🙈' : ' !'}`, 'bad');
        break;
      }
      case 'free':
        sound.freed();
        if (isMe && me) {
          me.st = 0;
          me.susp = 0;
          me.immuneUntil = t + IMMUNITY_TIME;
          this.banner('LIBÉRÉ !', `Merci ${this.who(ev.by)} !`, '#3ddc97', 1400);
        }
        this.feed(`🔓 ${this.who(ev.id)} libéré par ${this.who(ev.by)}`, 'good');
        break;
      case 'respawn':
        if (isMe && me) {
          me.x = ev.x;
          me.y = ev.y;
          me.st = 0;
          me.susp = 0;
          me.pendingCaught = 0;
          me.immuneUntil = t + IMMUNITY_TIME;
        }
        break;
      case 'pick': {
        sound.pickup();
        const it = this.snap?.items.find((i) => i.id === ev.item);
        if (it) this.scene.fx.glint(it.x, it.y, '#bff6ff');
        if (ev.kind === 'diamond') {
          this.feed(`💎 ${this.who(ev.id)} ${isMe ? 'tenez' : 'tient'} le diamant !`, 'good');
          if (isMe) this.banner('LE DIAMANT !', 'Filez au van, vite !', '#8ff0ff', 1800);
        } else if (ev.kind === 'body') this.feed(`🧍 ${this.who(ev.id)} ${isMe ? 'portez' : 'porte'} un corps : cachez-le vite !`, 'info');
        else if (ev.kind === 'drill' || ev.kind === 'charge') {
          const tool = TOOLS[ev.kind === 'drill' ? 0 : 1];
          this.feed(`${tool.icon} ${this.who(ev.id)} ${isMe ? 'prenez' : 'prend'} : ${tool.name.toLowerCase()}`, 'info');
        } else this.feed(`🖼 ${this.who(ev.id)} : ${valuableName(this.info.level, it?.type ?? 0)} dérobé`, 'info');
        break;
      }
      case 'dropped':
        this.feed(`${this.who(ev.id)} ${isMe ? 'lâchez' : 'lâche'} ${ev.item === 'diamond' ? 'le diamant' : ev.item === 'vaultkey' ? 'la clé du coffre 🔑' : 'un objet'}`, 'info');
        break;
      case 'vault': {
        sound.vaultOpen();
        const v = this.world.vault;
        this.scene.fx.spark(v.x + 1, v.y + 1, 30, '#ffd27a');
        this.scene.fx.ring(v.x + 1, v.y + 1, '#ffcc4d', 2.5);
        const how = VAULT_HOW[ev.how ?? 'plain'];
        this.openedHow = ev.how ?? '';
        // Règles avancées : au cadran ou à la clé, le coffre s'ouvre sans bruit.
        if (ev.silent) this.banner('COFFRE OUVERT', 'Sans un bruit : prenez le diamant', '#3ddc97', 2000);
        else {
          this.alarmSound();
          this.banner('ALARME !', `Coffre ouvert : ${ESCAPE_TIME} s pour ramener le diamant au van`, '#ff4d5e', 2200);
        }
        this.feed(`🔐 Le coffre est ouvert${how ? ` ${how}` : ''} !`, 'good');
        break;
      }
      case 'alert': {
        const cause = ev.cause ? ALERT_CAUSES[ev.cause].text : '';
        if (ev.lvl > 0) this.ghostWhy ||= cause || ALERT_NAMES[ev.lvl].toLowerCase();
        if (ev.lvl === 2) {
          this.alarmSound();
          this.banner('ALERTE !', `${cause ? cause[0].toUpperCase() + cause.slice(1) : 'Alerte'} : la police arrive, les renforts se lèvent`, '#ff4d5e', 2600);
          this.feed(`🚨 Alerte : ${cause}. La police est appelée !`, 'bad');
        } else if (ev.lvl === 1) {
          sound.beep(true);
          this.feed(`⚠️ Méfiance : ${cause}. Les gardes pressent le pas ; une autre faute et c’est l’alerte.`, 'bad');
        } else this.feed('😌 Retour au calme', 'info');
        break;
      }
      case 'radio':
        this.alarmSound();
        this.feed('📻 Un garde du binôme ne répond plus à la radio : son partenaire part voir !', 'bad');
        break;
      case 'bark': {
        sound.whistle();
        this.scene.fx.ring(ev.x, ev.y, '#ffaa5a', 2.4, 0.8);
        this.feed('🐕 Le chien a flairé une piste : il la remonte !', 'bad');
        break;
      }
      case 'spot': {
        const g = this.world.guards.find((x) => x.o.id === ev.by);
        const who = g ? GUARD_ROLES[g.o.role ?? 'staff'].name.toLowerCase() : 'une caméra';
        this.feed(`👀 ${this.who(ev.id)} ${isMe ? 'êtes repéré' : 'est repéré'} par ${g ? `l’${who}` : who}${ev.guards.length ? ` : ${ev.guards.length} garde${ev.guards.length > 1 ? 's arrivent' : ' arrive'}` : ''}`, 'bad');
        if (isMe) sound.caught();
        break;
      }
      case 'rope':
        sound.whoosh();
        if (ev.down) this.roofDone = true;
        if (isMe && me) {
          me.x = ev.x;
          me.y = ev.y;
          me.immuneUntil = t + IMMUNITY_TIME;
        }
        this.feed(`🪢 ${this.who(ev.id)} ${ev.down ? (isMe ? 'descendez' : 'descend') + ' par la verrière' : (isMe ? 'remontez' : 'remonte') + ' sur le toit'}`, 'info');
        break;
      case 'noise':
        sound.drill(true);
        this.scene.fx.ring(ev.x, ev.y, '#ffb547', WHISTLE_RANGE, 0.9);
        if (ev.guards.length) this.feed(`🔩 La perceuse fait du bruit : ${ev.guards.length} garde${ev.guards.length > 1 ? 's viennent' : ' vient'} voir`, 'bad');
        break;
      case 'plant':
        sound.click();
        this.feed(`🧨 ${this.who(ev.id)} ${isMe ? 'posez' : 'pose'} la charge : elle saute dans ${CHARGE_DELAY} s, éloignez-vous !`, 'bad');
        if (isMe) this.banner('ÉLOIGNEZ-VOUS !', `La charge saute dans ${CHARGE_DELAY} s`, '#ffb547', 1600);
        break;
      case 'boom':
        sound.caught();
        this.scene.fx.shake = Math.max(this.scene.fx.shake, 1);
        this.scene.fx.flash = 0.9;
        this.scene.fx.flashColor = '255, 180, 80';
        this.scene.fx.spark(ev.x, ev.y, 40, '#ffb547');
        this.scene.fx.ring(ev.x, ev.y, '#ffb547', 3);
        this.feed(`💥 Le coffre saute !${ev.hit.length ? ` ${ev.hit.map((id) => this.who(id)).join(', ')} : trop près !` : ''}`, 'good');
        break;
      case 'reinforce':
        this.feed(`💤 Les renforts se lèvent (${ev.guards.length})`, 'bad');
        break;
      case 'secure': {
        sound.secure();
        const v = this.world.entry.van;
        this.scene.fx.text(v.x, v.y - 0.5, ev.kind === 'diamond' ? `+${fmtMoney(SCORE.diamond)}` : `+${fmtMoney(SCORE.valuable)}`, '#ffcc4d', ev.kind === 'diamond');
        this.scene.fx.glint(v.x, v.y, '#ffe9a0');
        this.feed(ev.kind === 'diamond' ? '💰 Le diamant est dans le van !' : `💰 Objet de valeur mis à l’abri (${this.who(ev.id)})`, 'good');
        break;
      }
      case 'key':
        sound.key();
        this.feed(`🪪 Badge ${KEY_COLORS[ev.color].name} récupéré`, 'good');
        break;
      case 'unlock':
        sound.unlockDoor();
        break;
      case 'skill':
        if (ev.skill === 'sprint') {
          sound.whoosh();
          this.feed(`💨 ${this.who(ev.id)} ${isMe ? 'sprintez' : 'sprinte'} (${TALENTS.sprint.v.time} s)`, 'info');
        } else {
          sound.emp();
          this.feed(`👻 ${this.who(ev.id)} ${isMe ? 'devenez invisible' : 'devient invisible'} (${TALENTS.ghost.v.time} s)`, 'info');
        }
        break;
      case 'lever':
        sound.lever();
        break;
      case 'hack': {
        sound.hackDone();
        const tm = this.world.terminals.find((x) => x.id === ev.terminal);
        if (tm) this.feed(`💻 Terminal piraté : circuit ${CHANNELS[tm.channel].short} actif ${TERMINAL_ACTIVE} s`, 'good');
        break;
      }
      case 'emp':
        sound.emp();
        this.scene.fx.ring(ev.x, ev.y, '#8fe9ff', 3.6, 0.8);
        this.scene.fx.flash = 0.5;
        this.scene.fx.flashColor = '120, 220, 255';
        this.feed(`⚡ ${this.who(ev.id)} ${isMe ? 'déclenchez' : 'déclenche'} un brouilleur`, 'info');
        break;
      case 'power': {
        const o = this.world.level.objects.find((x) => x.id === ev.target);
        const g = this.world.guards.find((x) => x.o.id === ev.target);
        const c = this.world.cams.find((x) => x.o.id === ev.target);
        const pos = g ? this.world.guardPose(g, Math.max(0, t), this.dyn) : c ? { x: c.ox, y: c.oy } : o ? { x: o.x + 0.5, y: o.y + 0.5 } : null;
        const visible = !!(this.layers & deviceLayer(ev.kind)) || this.info.role === 'spectator';
        if (pos && visible) this.scene.fx.ring(pos.x, pos.y, '#8fe9ff', 1.4, 0.6);
        sound.emp();
        const what = POWER_TEXT[ev.kind] ?? 'neutralise un dispositif';
        this.feed(`🎧 ${isMe ? (POWER_DONE[ev.kind] ?? 'Dispositif neutralisé') : `${this.who(ev.id)} ${what}`} (${POWER_TIME[ev.kind] ?? 0} s)`, 'good');
        break;
      }
      case 'whistle': {
        sound.whistle();
        // L'onde du sifflet montre jusqu'où il porte.
        this.scene.fx.ring(ev.x, ev.y, '#ffe07a', WHISTLE_RANGE, 1.2);
        const n = ev.guards.length;
        const come = n ? `${n} garde${n > 1 ? 's viennent' : ' vient'} voir` : 'personne n’a entendu';
        this.feed(`📣 ${this.who(ev.id)} ${isMe ? 'sifflez' : 'siffle'} : ${come}`, n ? 'info' : 'other');
        break;
      }
      case 'takedown': {
        if (ev.kill) sound.stab();
        else sound.caught();
        const g = this.world.guards.find((x) => x.o.id === ev.guard);
        if (g) this.scene.fx.ring(this.world.guardPose(g, Math.max(0, t), this.dyn).x, this.world.guardPose(g, Math.max(0, t), this.dyn).y, '#ffe07a', 1.2, 0.5);
        // Paliers d'alerte : un corps découvert donne l'alerte, ce n'est pas fini.
        const found = this.world.level.rules?.tiers ? 'c’est l’alerte' : 'c’est fini';
        if (ev.kill) this.feed(`🪢 ${this.who(ev.id)} ${isMe ? 'neutralisez' : 'neutralise'} un garde. Cachez le corps : s’il est vu, ${found} !`, 'good');
        else {
          const pro = this.postOf(ev.id) === 'guard';
          this.feed(`💫 ${this.who(ev.id)} ${isMe ? 'assommez' : 'assomme'} un garde : il se relève dans ${pro ? STUN_TIME : STUN_TIME_ROUGH} s. S’il est vu à terre, ${found} !`, 'good');
          if (ev.guards?.length) {
            const pos = g && this.world.guardPose(g, Math.max(0, t), this.dyn);
            if (pos) this.scene.fx.ring(pos.x, pos.y, '#ffb547', KO_NOISE_RANGE, 0.9);
            this.feed(`👂 Le coup a fait du bruit : ${ev.guards.length} garde${ev.guards.length > 1 ? 's viennent' : ' vient'} voir !`, 'bad');
          }
        }
        this.tookDown = true;
        if (ev.key) this.feed('🔑 La clé du coffre tombe par terre : ramassez-la !', 'good');
        else if ((this.snap?.todo ?? []).includes('key')) this.feed('🔑 Pas de clé sur lui…', 'info');
        if (ev.card !== undefined) this.feed(`🪪 Il avait le badge ${KEY_COLORS[ev.card].name} : il est tombé par terre`, 'good');
        break;
      }
      case 'body':
        this.alarmSound();
        this.feed('🚨 Un garde a découvert un corps ! Alerte générale.', 'bad');
        break;
      case 'switch':
        sound.whoosh();
        this.feed(ev.field ? `🚪 ${this.who(ev.id)} ${isMe ? 'entrez' : 'entre'} dans le bâtiment${this.postOf(ev.id) === 'guard' ? ' (déguisé 🎭)' : ''}` : `🚐 ${this.who(ev.id)} ${isMe ? 'remontez' : 'remonte'} dans le van`, 'info');
        break;
      case 'post':
        sound.whoosh();
        this.feed(`🔄 ${this.who(ev.id)} ${isMe ? 'devenez' : 'devient'} ${POST_INFO[ev.post].name}`, 'info');
        break;
      case 'plug':
        sound.hackDone();
        this.feed(ev.on ? `🖥 ${this.who(ev.id)} ${isMe ? 'êtes branché' : 'est branché'} au local technique : caméras sous contrôle` : `🖥 ${this.who(ev.id)} ${isMe ? 'vous débranchez' : 'se débranche'}`, ev.on ? 'good' : 'info');
        break;
      case 'baratin':
        sound.tick();
        this.feed(`🎭 ${this.who(ev.id)} ${isMe ? 'baratinez' : 'baratine'} un garde`, 'good');
        break;
      case 'unmask': {
        this.alarmSound();
        const n = DISGUISES[disguiseOf(ev.id)].name;
        if (isMe) this.banner('DÉMASQUÉ !', `Ce n’était pas ${n}… les gardes vous ont reconnu !`, '#ff4d5e', 2600);
        this.feed(`🚨 ${n} était en fait ${this.who(ev.id)} !`, 'bad');
        break;
      }
      case 'cut':
        sound.emp();
        this.feed(`✂️ ${this.who(ev.id)} ${isMe ? 'coupez' : 'coupe'} un laser à la pince : éteint pour de bon`, 'good');
        break;
      case 'wedge':
        sound.lever();
        this.feed(`🔧 ${this.who(ev.id)} ${isMe ? 'calez' : 'cale'} une grille ouverte`, 'good');
        break;
      case 'destroy':
        sound.emp();
        this.feed(`💥 ${this.who(ev.id)} ${isMe ? 'détruisez' : 'détruit'} une caméra : éteinte pour de bon`, 'good');
        break;
      case 'crack':
        if (ev.ok) {
          sound.key();
          if (ev.done) {
            this.dialing = false;
            this.feed('🔓 Combinaison trouvée : le coffre s’ouvre !', 'good');
          } else this.feed('🔐 Un nombre de la combinaison trouvé !', 'good');
        } else {
          sound.error();
          this.alarmSound();
          this.feed('❌ Mauvais nombre : alarme ! La combinaison est à refaire', 'bad');
          if (isMe) this.banner('MAUVAIS NOMBRE !', 'Les gardes sont en alerte…', '#ff4d5e', 1800);
        }
        break;
      case 'stage': {
        sound.unlockDoor();
        const owner = POST_INFO[STAGE_OWNER[ev.stage]];
        const msg: Record<StageKey, string> = {
          service: 'Porte de service ouverte : l’équipe peut entrer !',
          alarm: 'Alarme du coffre coupée !',
          key: 'Clé du coffre récupérée 🔑',
        };
        this.feed(`${owner.emoji} ${msg[ev.stage]} (${this.who(ev.id)})`, 'good');
        const rest = (this.snap?.todo ?? []).filter((st) => st !== ev.stage && st !== 'service');
        if (ev.stage === 'service') this.banner('PORTE OUVERTE', 'L’équipe peut entrer', '#3ddc97', 1600);
        else if (!rest.length) this.banner('COFFRE ACCESSIBLE', 'Au cadran !', '#3ddc97', 1800);
        break;
      }
      case 'pin': {
        const n = `${ev.n}/${this.snap?.lock?.need ?? LOCK_PINS}`;
        if (ev.r === 'set') sound.key();
        else if (ev.r === 'low') sound.tick();
        else sound.error();
        const txt = { set: `goupille calée (${n})`, low: `goupille relâchée trop tôt : elle retombe (${n})`, high: `goupille relâchée trop tard : elle saute, avec celle d’avant (${n})` }[ev.r];
        this.feed(`🔧 ${this.who(ev.id)} : ${txt}`, ev.r === 'set' ? 'good' : ev.r === 'high' ? 'bad' : 'info');
        break;
      }
      case 'patrol':
        // Seuls les coéquipiers du Technicien voient la rue : lui n'en sait rien.
        if (this.myPost() === 'tech') break;
        if (ev.ph === 1) {
          this.alarmSound();
          this.feed('🚓 Une ronde arrive dans la rue : le Technicien doit tout lâcher !', 'bad');
        } else if (ev.ph === 0) this.feed('🚓 La ronde est passée', 'info');
        break;
      case 'spotted':
        sound.caught();
        this.feed(`🚨 ${this.who(ev.id)} ${isMe ? 'êtes vu' : 'est vu'} la main sur la serrure : toutes les goupilles retombent`, 'bad');
        if (isMe) this.banner('VU !', 'Toutes les goupilles sont retombées', '#ff4d5e', 1800);
        break;
      case 'pocket':
        sound.key();
        this.feed(`👛 ${this.who(ev.id)} ${isMe ? 'faites' : 'fait'} les poches d’un garde${ev.key ? ' : la clé du coffre ! Posée au sol 🔑' : ev.card !== undefined ? ` : le badge ${KEY_COLORS[ev.card].name}, posé au sol 🪪` : (this.snap?.todo ?? []).includes('key') ? ' : pas de clé sur lui…' : ''}`, 'good');
        break;
      case 'contract':
        sound.secure();
        this.feed(`📜 Contrat ${POST_INFO[ev.post].emoji} ${POST_INFO[ev.post].name} rempli : +${fmtMoney(SCORE.contract)}`, 'good');
        break;
      case 'jam':
        sound.emp();
        this.feed(`📡 ${this.who(ev.id)} ${isMe ? 'brouillez' : 'brouille'} l’appel à la police : +${JAM_TIME} s !`, 'good');
        break;
      case 'blackout':
        sound.emp();
        this.feed(`🔌 ${this.who(ev.id)} ${isMe ? 'coupez' : 'coupe'} le secteur : toutes les caméras s’éteignent ${TALENTS.blackout.v.time} s !`, 'good');
        break;
      case 'short':
        sound.emp();
        this.feed(`⚡ ${this.who(ev.id)} ${isMe ? 'court-circuitez' : 'court-circuite'} ${ev.ch >= 0 ? `le circuit ${['▲', '●', '■'][ev.ch]}` : 'les dispositifs alentour'} : tout est coupé ${TALENTS.short.v.time} s !`, 'good');
        break;
      case 'gear':
        if (ev.g === 'smoke') {
          sound.whoosh();
          this.feed(`${GEAR.smoke.icon} ${this.who(ev.id)} ${isMe ? 'lancez' : 'lance'} un fumigène`, 'info');
        } else if (ev.g === 'decoy') {
          sound.click();
          this.feed(`${GEAR.decoy.icon} ${this.who(ev.id)} ${isMe ? 'posez' : 'pose'} un leurre sonore : il sonne dans ${GEAR.decoy.v.delay} s`, 'info');
        } else if (ev.g === 'badge') this.feed(`${GEAR.badge.icon} ${this.who(ev.id)} ${isMe ? 'ouvrez' : 'ouvre'} une porte avec un faux badge`, 'good');
        break;
      case 'decoy': {
        sound.whistle();
        this.scene.fx.ring(ev.x, ev.y, '#ffb547', WHISTLE_RANGE, 1.2);
        const n = ev.guards.length;
        this.feed(`${GEAR.decoy.icon} Le leurre sonne : ${n ? `${n} garde${n > 1 ? 's viennent' : ' vient'} voir` : 'personne n’a entendu'}`, n ? 'good' : 'other');
        break;
      }
      case 'sleep':
        sound.whoosh();
        this.feed(`💤 ${this.who(ev.id)} ${isMe ? 'endormez' : 'endort'} un garde : il ne voit plus rien pendant ${TALENTS.sleep.v.time} s`, 'good');
        break;
      case 'dispatch':
        sound.whistle();
        this.scene.fx.ring(ev.x, ev.y, '#ffd166', 1.6, 0.9);
        this.feed(ev.guard ? `📻 ${this.who(ev.id)} ${isMe ? 'envoyez' : 'envoie'} un garde fouiller là-bas (${TALENTS.dispatch.v.wait} s)` : `📻 Faux appel radio : aucun garde assez près pour y aller`, ev.guard ? 'good' : 'other');
        break;
      case 'tap':
        this.feed(`🔌 ${this.who(ev.id)} ${isMe ? 'piratez' : 'pirate'} le réseau vidéo : une caméra coupée malgré la console`, 'good');
        break;
      case 'junction':
        sound.emp();
        this.feed(`🔀 ${this.who(ev.id)} ${isMe ? 'inversez' : 'inverse'} le circuit ${['▲', '●', '■'][ev.ch]} pendant ${TALENTS.junction.v.time} s`, 'good');
        break;
      case 'clone':
        this.feed(`🪪 ${this.who(ev.id)} ${isMe ? 'clonez' : 'clone'} un badge : une porte déverrouillée pour toute l’équipe`, 'good');
        break;
      case 'uniform':
        sound.pickup();
        this.feed(`👮 ${this.who(ev.id)} ${isMe ? 'passez' : 'passe'} en uniforme : un garde de plus dans le bâtiment`, 'good');
        break;
      case 'hole': {
        if (ev.glass) sound.unlockDoor();
        else sound.drill(true);
        this.scene.fx.spark(ev.x + 0.5, ev.y + 0.5, 14, ev.glass ? '#bfe9ff' : '#c9b48a');
        const n = ev.guards.length;
        this.feed(ev.glass ? `🪟 ${this.who(ev.id)} ${isMe ? 'découpez' : 'découpe'} une vitre : le passage est ouvert` : `🔩 ${this.who(ev.id)} ${isMe ? 'percez' : 'perce'} un mur : passage ouvert${n ? `, ${n} garde${n > 1 ? 's viennent' : ' vient'} voir` : ''}`, n ? 'bad' : 'good');
        break;
      }
      case 'wake':
        this.feed('💫 Un garde assommé se relève et reprend sa ronde', 'info');
        break;
      case 'say':
        // Réplique d'un complice : bulle au-dessus de lui, le temps de la lire, et ligne dans le fil.
        this.says.set(ev.id, { text: ev.text, until: performance.now() + Math.min(6500, 2500 + ev.text.length * 45) });
        this.feed(`💬 ${this.who(ev.id)} : « ${ev.text} »`, 'other');
        this.coach?.addLine(this.who(ev.id), ev.text);
        // Sa voix : grésillée à la radio quand le complice n'est pas sur le plan (au van).
        sound.voice(ev.text, !this.snap?.p.some((q) => q.id === ev.id));
        break;
      case 'deny':
        if (isMe) {
          toast(ev.msg, 'warn');
          sound.error();
        }
        break;
      case 'end':
        break;
    }
    this.hudAcc = 1;
  }

  private onEnd(r: HeistResult, validated: boolean) {
    if (this.ended) return;
    this.ended = true;
    this.releaseHold();
    sound.drill(false);
    sound.suspicion(0);
    const isTest = this.info.mode === 'test';
    const tuto = this.tuto;
    // Entraînement : rôle maîtrisé (fiche de bilan, le suivant arrive sur « J'ai compris »), ou raté (on le recommence).
    if (tuto) {
      if (r.success) {
        sound.secure();
        this.scene.fx.confetti(this.world.entry.van.x, this.world.entry.van.y, 90);
        this.coach?.finish();
      } else {
        sound.fail();
        this.banner(r.police ? 'LA POLICE EST LÀ' : r.body ? 'CORPS DÉCOUVERT' : 'RATÉ', 'Pas grave : on recommence ce rôle dans quelques secondes…', '#ff8a95', 0);
      }
      this.opts.onEnded?.(r, validated);
      return;
    }
    if (r.success) {
      // La musique se coupe : on n'entend plus que le van qui démarre… puis la police.
      sound.music(null);
      sound.getaway(this.info.vehicle);
      this.scene.startGetaway(Date.now());
      const v = this.world.entry.van;
      this.scene.fx.confetti(v.x, v.y, 90);
      this.banner(
        isTest ? (validated ? 'PLAN VALIDÉ !' : 'CASSE RÉUSSI') : 'CASSE RÉUSSI !',
        isTest ? (validated ? 'Votre plan est faisable : vous pouvez le sauvegarder.' : 'Mais le plan a été modifié entre-temps : relancez un test.') : `en ${fmtTime(r.time)} · ${r.valuables} objet${r.valuables > 1 ? 's' : ''} de valeur`,
        '#ffcc4d',
        0,
      );
    } else if (r.body) {
      sound.fail();
      this.banner('CORPS DÉCOUVERT', 'Un garde a trouvé votre victime : alerte générale, le casse est fichu.', '#ff4d5e', 0);
    } else if (r.cause) {
      sound.fail();
      this.banner(...FAIL[r.cause], '#ff4d5e', 0);
    } else if (r.police) {
      sound.fail();
      this.banner('LA POLICE EST LÀ', 'Le diamant n’a pas quitté le bâtiment à temps…', '#ff4d5e', 0);
    } else {
      sound.fail();
      this.banner(isTest ? 'TEST TERMINÉ' : 'CASSE RATÉ', isTest ? 'Le plan n’est pas validé.' : 'Le diamant vous a échappé…', '#ff8a95', 0);
    }
    this.opts.onEnded?.(r, validated);
  }

  // ── Entrées ─────────────────────────────────────────────
  private onPress(code: string) {
    const me = this.me;
    if (!me || this.info.pz) return;
    // Installé au cadran : les flèches tournent (voir updateLocal), E valide, Échap pour se relever.
    if (this.dialing) {
      // Un cran dès l'appui (même bref) ; le maintien fait tourner en continu (voir updateLocal).
      const dir = code === 'ArrowLeft' || prefs.is(code, 'left') ? -1 : code === 'ArrowRight' || prefs.is(code, 'right') ? 1 : 0;
      if (dir) {
        const now = performance.now();
        this.dialHold = { dir, since: now, last: now };
        this.stepDial(dir);
      } else if (prefs.is(code, 'interact') || code === 'Enter') {
        net.send({ t: 'crack' });
        sound.click();
      } else if (code === 'Escape') this.dialing = false;
      return;
    }
    if (prefs.is(code, 'plan')) this.setPlan(true);
    else if (prefs.is(code, 'interact') || code === 'Enter') {
      if (me.st !== 0 || this.t < 0 || this.ended) return;
      const c = this.target;
      if (!c) return;
      if (c.deny) {
        toast(c.label, 'warn');
        sound.error();
        return;
      }
      if (c.id === '@van') return this.switchPlace();
      if (c.id === '@dial') {
        this.dialing = true;
        this.dialV = this.snap?.dial?.v ?? 0;
        this.dialHold = null;
        return;
      }
      net.send({ t: 'act', target: c.id });
      if (c.hold) this.hold = c.id;
    } else if (prefs.is(code, 'drop')) {
      if (me.carry || this.snap?.vk === store.me) net.send({ t: 'drop' });
    } else if (this.plugged && (code === 'Digit1' || code === 'Digit2')) this.pickCamPower(code === 'Digit1' ? 'cut' : 'destroy');
    else if (prefs.is(code, 'sprint')) this.useSkill('sprint');
    else if (prefs.is(code, 'crawl')) this.useSkill('crawl');
    else if (prefs.is(code, 'ghost')) {
      // Dans le dos d'un garde, R le neutralise ; ailleurs, c'est le Fantôme du Coureur.
      const c = this.target;
      if (!c?.strike || !this.neutralizeMax()) return this.useSkill('ghost');
      if (me.st !== 0 || this.t < 0 || this.ended) return;
      if (this.neutralizeMax() <= (this.snap?.nz ?? 0)) {
        toast('Plus de neutralisation pour ce casse', 'warn');
        sound.error();
        return;
      }
      // R maintenu : le garde est neutralisé au bout de NEUTRALIZE_TIME (relâcher interrompt).
      net.send({ t: 'act', target: 'kill:' + c.id });
      this.hold = c.id;
    }
    else if (prefs.is(code, 'whistle') && this.canWhistle()) {
      if (me.st !== 0 || this.t < 0 || this.ended) return;
      if (this.whistleMax() <= (this.snap?.wh ?? 0)) {
        toast('Plus de sifflet pour ce casse', 'warn');
        sound.error();
        return;
      }
      net.send({ t: 'whistle' });
    }
    else if (prefs.is(code, 'smoke') || prefs.is(code, 'decoy')) {
      // Marché noir : fumigène, leurre sonore
      const g = prefs.is(code, 'smoke') ? 'smoke' : 'decoy';
      if (me.st !== 0 || this.t < 0 || this.ended) return;
      if (this.myKit().includes(g)) net.send({ t: 'gear', id: g });
      else {
        toast(`Pas de ${GEAR[g].name.toLowerCase()} : il s’achète au marché noir`, 'warn');
        sound.error();
      }
    } else if (prefs.is(code, 'emp')) {
      if (me.st !== 0 || this.t < 0 || this.ended) return;
      if (me.emp > 0 || this.myKit().includes('emp')) net.send({ t: 'emp' });
      else {
        toast(this.layers === ALL_LAYERS ? 'Brouilleur déjà utilisé' : 'Pas de brouilleur : vos opérateurs ont leurs pouvoirs', 'warn');
        sound.error();
      }
    }
  }

  private useSkill(skill: Skill) {
    const me = this.me!;
    if (me.st !== 0 || this.t < 0 || this.ended || !this.talent(skill)) return;
    if (this.mySkills()[SKILLS.indexOf(skill)]) {
      toast(`${TALENTS[skill].name} : déjà utilisé`, 'warn');
      sound.error();
      return;
    }
    net.send({ t: 'skill', skill });
  }

  /** Matériel du marché noir qui me reste pour ce casse. */
  private myKit(): GearId[] {
    return this.snap?.kit?.[store.me] ?? [];
  }

  /** Pleut-il en ce moment ? Soirée pluvieuse, ou une averse de la saison (voir shared/season.ts). */
  private raining(t = this.t): boolean {
    if (store.dev && store.noRain) return false;
    return rainingAt(t, this.info.showers);
  }

  /** Le joueur local tel que le casse le connaît (poste, niveau à ce poste), sur le terrain ou au van. */
  private meInfo() {
    return [...this.info.players, ...(this.info.operators ?? [])].find((p) => p.id === store.me);
  }

  /** Le joueur local a-t-il ce talent (comme le serveur) ? */
  private talent(id: TalentId): boolean {
    return hasTalent(id, this.meInfo(), this.crew);
  }

  /** Distance à laquelle un garde vous sent, même de dos (Pas feutré : de plus près). */
  private feel(): number {
    const rain = this.raining() ? RAIN_FEEL : 1;
    return (this.talent('soft') ? TALENTS.soft.v.feel : GUARD_FEEL) * rain;
  }

  /** Durée d'un pouvoir du van, allongée par le talent de son poste (comme le serveur). */
  private powerTime(kind: string): number {
    const bonus = kind === 'guard' ? (this.talent('divert') ? TALENTS.divert.v.bonus : 0) : kind === 'camera' ? (this.talent('loop') ? TALENTS.loop.v.bonus : 0) : this.talent('bypass') ? TALENTS.bypass.v.bonus : 0;
    return POWER_TIME[kind] + bonus;
  }

  /** Assommer : tout le monde sur le terrain, en équipe (jamais en solo) ; neutraliser et fouiller, le Guetteur seulement. */
  private canStrike(): boolean {
    return this.crew && !!this.me;
  }

  /** Sifflet : le Coureur seulement (seul, on l'a toujours). */
  private canWhistle(): boolean {
    return !this.crew || this.myPost() === 'runner';
  }

  /** Coups de sifflet permis par casse (comme le serveur) : un de plus avec le talent du Coureur. */
  private whistleMax(): number {
    return WHISTLE;
  }

  /** Neutralisations permises par casse (comme le serveur) : Guetteur seulement, une de plus avec son talent. */
  private neutralizeMax(): number {
    if (!this.crew || this.myPost() !== 'guard') return 0;
    return NEUTRALIZE;
  }

  /** Fin du Sprint, du Fantôme et du Passe-muraille du joueur local (0 : pas encore utilisé). */
  private mySkills(): [number, number, number] {
    return this.snap?.p.find((p) => p.id === store.me)?.sk ?? [0, 0, 0];
  }

  /** Badge cloné : branché à la console, le gadget encore inutilisé. */
  private cloneReady(): boolean {
    return this.talent('clone') && !this.snap?.once?.includes('clone');
  }

  private onRelease(code: string) {
    if ((prefs.is(code, 'interact') || prefs.is(code, 'ghost') || code === 'Enter') && this.hold) this.releaseHold();
    if (prefs.is(code, 'plan')) this.setPlan(false);
  }

  /** Plan du bâtiment déplié (M maintenu) : la vue d'ensemble revient, et l'on reste sur place le temps de le lire. */
  private setPlan(on: boolean) {
    if (on === this.planHeld) return;
    this.planHeld = on;
    this.planAt = performance.now();
    this.planEl.classList.toggle('hidden', !on);
    if (on) {
      if (this.hold) this.releaseHold();
      sound.click();
    }
  }

  private releaseHold() {
    if (this.hold) {
      net.send({ t: 'act', target: null });
      this.hold = null;
    }
    sound.drill(false);
  }

  // ── Boucle ──────────────────────────────────────────────
  private frame() {
    this.raf = requestAnimationFrame(() => this.frame());
    const now = performance.now();
    const raw = now - this.last;
    const dt = Math.min(0.05, raw / 1000);
    this.last = now;
    this.adaptQuality(raw);
    this.updateIntroCam();
    this.syncVanMode();
    const t = this.t;
    if (this.me && !this.info.pz) this.updateLocal(dt, t);
    // Arrivée du van (musique coupée, bruit du moteur), compte à rebours
    if (t < 0) {
      const n = Math.ceil(-t);
      if (n !== this.lastCount && n <= 3) {
        if (this.isRobberInfo()) sound.beep(false);
        if (this.arrival && t >= -VAN_ARRIVAL && (this.isRobberInfo() || this.isOperator)) this.banner(String(n), '', '#ffcc4d', 800);
      }
      this.lastCount = n;
      if (this.arrival && t >= -VAN_ARRIVAL && !this.arrivalHeard) {
        this.arrivalHeard = true;
        sound.music(null);
        sound.arrival(this.info.vehicle);
      }
    } else if (!this.went) {
      this.went = true;
      if (this.isRobberInfo()) {
        sound.beep(true);
        this.banner('GO !', '', '#ffcc4d', 900);
      }
      // Marché noir : ce qui agit dès le départ, et qui l'a apporté.
      for (const g of ['passkey', 'intel', 'bribe'] as const) {
        const by = [...this.info.players, ...(this.info.operators ?? [])].find((p) => p.gear?.includes(g));
        if (!by) continue;
        const what = { passkey: 'la porte de service a une goupille de moins', intel: 'caméras et lasers notés sur le plan', bribe: `un garde regarde ailleurs ${GEAR.bribe.v.time} s` }[g];
        this.feed(`${GEAR[g].icon} ${GEAR[g].name} (${this.who(by.id)}) : ${what}`, 'good');
      }
      // La soirée du casse, annoncée au départ.
      if (this.info.evening) {
        const ev = EVENINGS[this.info.evening];
        this.feed(`${ev.icon} ${ev.name} : ${ev.desc}`, 'info');
      }
      // Le van est garé : la musique reprend.
      if (this.arrivalHeard) sound.music('heist');
    }
    // Averses de la saison : la pastille sous le chrono, et une ligne dans le fil quand ça commence ou cesse.
    if (this.info.showers?.length && t >= 0 && !this.ended) {
      const now = this.raining(t);
      if (now !== this.wasRaining) {
        this.wasRaining = now;
        this.showerEl?.classList.toggle('hidden', !now);
        this.feed(now ? '🌧 Il se met à pleuvoir : la pluie couvre vos pas' : '🌤 La pluie cesse : vos pas s’entendent de nouveau', 'info');
      }
    }
    this.hudAcc += dt;
    if (this.hudAcc > 0.2) {
      this.hudAcc = 0;
      this.updateHud();
      if (this.tactical) this.updateTicker();
    }
    // Scanner du van : un ping à chaque tour du faisceau.
    const rev = Math.floor(Date.now() / 1000 / SWEEP_PERIOD);
    if (rev !== this.sweepRev) {
      this.sweepRev = rev;
      if (this.tactical && t >= 0 && !this.ended) sound.sonar();
    }
    this.updateEscape(t);
    // Musique adaptative : la suspicion ouvre la couche de tension, la fuite celle de poursuite.
    sound.intensity = this.ended ? 0 : (this.snap?.esc ?? 0) > 0 ? 1 : Math.min(0.8, this.me?.susp ?? 0);
    this.updateCount();
    this.updateCam(dt);
    // Ambiance : la rue, le bâtiment (néons), le van ; le cœur qui bat quand un garde vous soupçonne.
    sound.ambience(this.ended ? null : this.inside ? 'inside' : this.tactical ? 'van' : 'street', { rain: this.raining(), dark: this.info.evening === 'blackout' && t < EVENINGS.blackout.v.time, day: this.info.weather === 'day' });
    if (this.me && !this.ended) sound.heartbeat(this.me.st === 0 ? this.me.susp : 0);
    this.render(dt, t);
    this.placePrompt();
    this.drawDial();
    this.drawLock();
  }

  /** Coffre percé : compte à rebours avant la police, bips sur les dix dernières secondes. */
  private updateEscape(t: number) {
    const esc = this.snap?.esc ?? 0;
    const on = esc > 0 && !this.ended;
    this.escape.classList.toggle('hidden', !on);
    this.escapeFlash.classList.toggle('hidden', !on);
    if (!on) return;
    const left = Math.max(0, esc - t);
    const sec = Math.ceil(left);
    this.escape.textContent = `🚨 Police dans ${left.toFixed(1)} s${this.features.chain && this.crew ? ' · tout le monde dehors !' : ''}`;
    this.escape.classList.toggle('urgent', left <= 10);
    this.escapeFlash.classList.toggle('urgent', left <= 10);
    if (sec !== this.escapeSec) {
      if (this.escapeSec >= 0 && sec <= 10 && sec > 0) sound.beep(sec <= 3);
      this.escapeSec = sec;
    }
  }

  /** Qualité adaptative : si l'affichage rame, on réduit la définition du rendu. */
  /** Arrivée du van : la caméra cadre la façade et la porte, puis recule jusqu'au plan entier avant que le van se gare. */
  private updateIntroCam() {
    if (!this.intro) return;
    const tau = this.scene.arrivalTime(Date.now());
    const k = tau === null ? 0 : tau < INTRO_HOLD ? 1 : Math.max(0, 1 - (tau - INTRO_HOLD) / INTRO_OUT);
    this.stage.view = this.introView(k * k * (3 - 2 * k));
    this.stage.fit();
    if (k <= 0) this.intro = false;
  }

  /** Sol sous ce point, pour le bruit des pas : le revêtement de la pièce, ou la rue (une flaque s'il pleut). */
  private floorAt(x: number, y: number): Floor {
    if (this.world.isOutside(x, y)) return this.raining() ? 'puddle' : 'street';
    const paint = this.info.level.paint[Math.floor(y) * GRID_W + Math.floor(x)];
    return (['wood', 'marble', 'carpet', 'tile', 'concrete'] as const)[paint] ?? 'concrete';
  }

  /** Sirène : elle vient du côté du coffre, d'où part l'alarme. */
  private alarmSound() {
    const v = this.world.vault;
    const x = this.me?.x ?? (this.stage.w / 2 - this.stage.ox) / this.stage.scale;
    sound.alarm((v.x + 1 - x) / 10);
  }

  /** Roue des signaux (clic droit) : un ordre pour l'équipe, posé là où l'on a cliqué. */
  private pingWheel(e: MouseEvent, box: HTMLElement) {
    e.preventDefault();
    if (this.info.role === 'spectator' || this.ended) return;
    const w = this.stage.toWorld(e.clientX, e.clientY);
    openPingWheel(box, e.clientX, e.clientY, (k) => net.send({ t: 'mark', x: w.x, y: w.y, k }));
  }

  /** Compte à rebours partagé : « 3, 2, 1 » puis « Maintenant ! », au même instant chez toute l'équipe. */
  private updateCount() {
    const c = this.count;
    if (!c) return;
    const rem = (c.at - net.now()) / 1000;
    const n = Math.ceil(rem);
    if (rem > 0 && n !== c.last) {
      c.last = n;
      this.banner(String(n), `⏱ ${this.who(c.by)}`, '#5ce1ff', 950);
      sound.beep(false);
    } else if (rem <= 0) {
      this.banner('MAINTENANT !', `⏱ ${this.who(c.by)}`, '#7dffb2', 1100);
      sound.beep(true);
      this.count = null;
    }
  }

  /** Dans le bâtiment, en vrai casse : pas au van, ni aux écrans de la console, ni le plan déplié. */
  private get inside(): boolean {
    const me = this.me;
    return !!me && this.info.mode === 'real' && !this.tactical && !this.world.isOutside(me.x, me.y);
  }

  /** Échelle de la vue rapprochée (pixels par case), toujours plus près que la vue d'ensemble. */
  private closeScale(full: number): number {
    return Math.max(full * 1.2, Math.min(this.stage.w / CLOSE_W, this.stage.h / CLOSE_H));
  }

  /**
   * Caméra : vue d'ensemble dehors (et au van, à la console, plan déplié) ; dans le bâtiment, elle plonge vers le
   * joueur et le suit, le regard porté devant lui. Les calques sont redessinés plus finement de près.
   */
  private updateCam(dt: number) {
    const st = this.stage;
    const me = this.me;
    const close = this.inside && !this.plugged && !this.planHeld && !this.ended;
    const speed = performance.now() - this.planAt < 600 ? 1 / 0.25 : 1 / CLOSE_TIME;
    this.camK = close ? Math.min(1, this.camK + dt * speed) : Math.max(0, this.camK - dt * speed);
    // Vue d'ensemble de référence (marges du HUD, arrivée du van)
    if (!this.intro) this.fitPads();
    const full = st.scale;
    const res = this.inside || this.camK > 0 ? Math.min(prefs.lowFx ? 72 : CLOSE_RES, Math.round(this.closeScale(full) * st.dpr)) : 0;
    if (res !== this.scene.res && (res > st.texScale || this.scene.res)) {
      this.scene.res = res > st.texScale ? res : 0;
      this.scene.rebuild();
    }
    if (this.camK <= 0 || !me) {
      this.camC = null;
      return;
    }
    const s1 = this.closeScale(full);
    const fx = (st.w / 2 - st.ox) / full,
      fy = (st.h / 2 - st.oy) / full;
    // Regard porté dans le sens de la marche ; la vue ne déborde pas de plus de 2 cases au-delà du bâtiment
    const k0 = Math.min(1, dt * 2.5);
    this.look.x += ((me.moving ? Math.cos(me.a) * CLOSE_LOOK : 0) - this.look.x) * k0;
    this.look.y += ((me.moving ? Math.sin(me.a) * CLOSE_LOOK : 0) - this.look.y) * k0;
    const hold = (c: number, half: number, lo: number, hi: number) => (hi - lo <= 2 * half ? (lo + hi) / 2 : Math.max(lo + half, Math.min(hi - half, c)));
    const tx = hold(me.x + this.look.x, st.w / 2 / s1, BX0 - 2, BX1 + 3),
      ty = hold(me.y + this.look.y, st.h / 2 / s1, BY0 - 2, BY1 + 3);
    if (!this.camC) this.camC = { x: tx, y: ty };
    const kc = Math.min(1, dt * 7);
    this.camC.x += (tx - this.camC.x) * kc;
    this.camC.y += (ty - this.camC.y) * kc;
    const k = this.camK * this.camK * (3 - 2 * this.camK);
    const s = Math.exp(Math.log(full) + (Math.log(s1) - Math.log(full)) * k);
    const cx = fx + (this.camC.x - fx) * k,
      cy = fy + (this.camC.y - fy) * k;
    st.scale = s;
    st.ox = st.w / 2 - cx * s;
    st.oy = st.h / 2 - cy * s;
  }

  /** Cadre de la caméra : la porte et la rue devant elle (`k` = 1), le plan entier (`k` = 0). */
  private introView(k: number) {
    const e = this.world.entry;
    const w = INTRO_W,
      h = (INTRO_W * GRID_H) / GRID_W;
    const cx = e.x + 0.5 + (e.ox - e.x) * 1.6,
      cy = e.y + 0.5 + (e.oy - e.y) * 1.6;
    const lerp = (a: number, b: number) => a + (b - a) * k;
    return { x: lerp(0, cx - w / 2), y: lerp(0, cy - h / 2), w: lerp(GRID_W, w), h: lerp(GRID_H, h) };
  }

  private adaptQuality(frameMs: number) {
    if (frameMs > 200 || document.hidden) return;
    this.perf.acc += frameMs;
    this.perf.n++;
    if (this.perf.acc < 3000) return;
    const avg = this.perf.acc / this.perf.n;
    this.perf = { acc: 0, n: 0 };
    // Mesure exposée aux scripts de bout en bout (voir scripts/team.mjs) : durée moyenne d'une image (ms).
    const dbg = (window as unknown as { __ct?: { perf?: { frameMs: number; samples: number } } }).__ct;
    if (dbg) dbg.perf = { frameMs: Math.round(avg * 10) / 10, samples: (dbg.perf?.samples ?? 0) + 1 };
    const st = this.stage;
    const dpr = Math.min(st.maxDpr, window.devicePixelRatio || 1);
    if (avg > 24 && dpr > 1) {
      st.maxDpr = Math.max(1, dpr - 0.5);
      st.resize();
    }
  }

  private placePrompt() {
    const c = this.target;
    if (!c) return;
    const lift = c.id === 'vault' ? 1.35 : 0.75;
    const sp = this.stage.toScreen(c.x, c.y - lift);
    const p = this.hud.prompt;
    p.style.left = `${sp.x}px`;
    p.style.top = `${sp.y}px`;
  }

  private updateLocal(dt: number, t: number) {
    const me = this.me!;
    const w = this.world;
    const canAct = t >= 0 && !this.ended && me.st === 0 && !me.pendingCaught;
    // Au cadran : on ne bouge plus, les flèches tournent (de plus en plus vite si on les maintient).
    const dl = this.snap?.dial;
    const v0 = w.vault;
    if (this.dialing && (!canAct || !dl || dl.n >= DIAL_STEPS || this.snap?.vo || Math.hypot(v0.x + 1 - me.x, v0.y + 1 - me.y) > INTERACT_RANGE + 0.9)) this.dialing = false;
    if (this.dialing) {
      const dir = Math.sign(this.keys!.axis().x);
      const now = performance.now();
      if (!dir) this.dialHold = null;
      else if (!this.dialHold || this.dialHold.dir !== dir) {
        this.dialHold = { dir, since: now, last: now };
        this.stepDial(dir);
      } else {
        const held = now - this.dialHold.since;
        const every = held > 1400 ? 35 : held > 350 ? 90 : Infinity;
        if (now - this.dialHold.last >= every) {
          this.dialHold.last = now;
          this.stepDial(dir);
        }
      }
    }
    // Déplacement
    const ax = canAct && !this.dialing && !this.planHeld ? this.keys!.axis() : { x: 0, y: 0 };
    const item = me.carry ? this.snap?.items.find((i) => i.id === me.carry) : null;
    const sk = this.mySkills();
    const sprint = t < sk[0] ? TALENTS.sprint.v.mult : 1;
    // Passe-muraille : à plat ventre, on avance au ralenti.
    const crawl = t < sk[2] ? TALENTS.crawl.v.mult : 1;
    const speed = (item ? (item.k === 'diamond' ? SPEED_WITH_DIAMOND : item.k === 'body' ? SPEED_WITH_BODY : SPEED_WITH_VALUABLE) : PLAYER_SPEED) * sprint * crawl;
    const px = me.x,
      py = me.y;
    me.moving = ax.x !== 0 || ax.y !== 0;
    if (me.moving) {
      [me.x, me.y] = moveCircle(me.x, me.y, ax.x * speed * dt, ax.y * speed * dt, PLAYER_R, (cx, cy) => w.solidAt(cx, cy, this.dyn));
      me.a = lerpAngle(me.a, Math.atan2(ax.y, ax.x), Math.min(1, dt * 16));
      me.walk += dt * speed * 3.2;
      me.stepAcc += dt;
      if (me.stepAcc > (item ? 0.38 : 0.3)) {
        me.stepAcc = 0;
        sound.step(!!item, this.floorAt(me.x, me.y));
        if (Math.random() < 0.5) this.scene.fx.dust(me.x - Math.cos(me.a) * 0.2, me.y - Math.sin(me.a) * 0.2);
        // Dans le bâtiment, l'onde de chaque pas montre jusqu'où un garde vous sent, même de dos.
        if (this.inside) this.scene.fx.ring(me.x, me.y, 'rgba(170, 205, 255, 0.55)', this.feel(), 0.5);
      }
    }
    // Détection
    this.watchers.clear();
    if (canAct && t >= me.immuneUntil) {
      let rate = 0,
        by = '';
      const block = w.block;
      // Fantôme : ni les gardes ni les caméras ne vous voient (le contact et les lasers, si).
      const ghost = t < sk[1];
      const feel = this.feel();
      // Leurre déguisé : on le voit sans l'arrêter… tant qu'il ne fait rien de louche.
      const disg = this.disguised;
      const v = w.vault;
      // Uniforme volé : un garde de plus près du coffre n'étonne personne, et rien n'est louche.
      const uni = !!this.mine?.un;
      const restricted = !uni && Math.hypot(v.x + 1 - me.x, v.y + 1 - me.y) < RESTRICTED_RANGE;
      const shady = disg && !uni && (!!me.carry || (!!this.hold && !w.guards.some((g) => g.o.id === this.hold)) || restricted);
      let seenShady = false;
      // Fumigène (marché noir) : ni les gardes ni les caméras ne voient qui est dedans.
      const smoked = this.dyn.smokes.some((sm) => t >= sm.t0 && t < sm.t1 && Math.hypot(sm.x - me.x, sm.y - me.y) < sm.r);
      // Règles avancées : l'employé de nuit, l'opérateur vidéo et les caméras qu'il regarde donnent l'alerte au lieu d'arrêter.
      const monitored = w.guards.some((g) => g.o.role === 'monitor');
      const spotters = new Set<string>();
      for (const g of w.guards) {
        if (this.dyn.ko[g.o.id] || (this.dyn.sleep[g.o.id] ?? 0) > t) continue;
        const p = w.guardPose(g, t, this.dyn);
        const role = g.o.role;
        const harmless = !arrests(g.o);
        if (harmless) spotters.add(g.o.id);
        // Le chef et le chien ne se laissent pas tromper par le déguisement.
        const fooled = disg && role !== 'chief' && role !== 'dog';
        if (!fooled && !harmless && Math.hypot(p.x - me.x, p.y - me.y) < GUARD_TOUCH) {
          this.caught(g.o.id);
          return;
        }
        // Le chien vous sent tout autour de lui, même dans la fumée ou invisible ; il ne voit pas plus loin.
        if (role === 'dog') {
          const d = Math.hypot(p.x - me.x, p.y - me.y);
          if (d < DOG_SMELL && losClear(block, p.x, p.y, me.x, me.y)) {
            this.watchers.set(g.o.id, 1);
            if (DOG_SMELL_RATE > rate) {
              rate = DOG_SMELL_RATE;
              by = g.o.id;
            }
          }
          continue;
        }
        if (ghost || smoked || (this.dyn.bribed[g.o.id] ?? 0) > t) continue;
        const r = guardSeeRate(p, me.x, me.y, block, feel);
        if (r > 0) {
          if (fooled) {
            // Près du coffre, un garde ou une caméra qui voit le Leurre le fait arrêter sur-le-champ.
            if (restricted) {
              if (harmless) this.spot(g.o.id);
              else this.caught(g.o.id);
              return;
            }
            if (shady) {
              seenShady = true;
              this.watchers.set(g.o.id, 1);
            }
            continue;
          }
          this.watchers.set(g.o.id, 1);
          if (r > rate) {
            rate = r;
            by = g.o.id;
          }
        }
      }
      for (const c of w.cams) {
        const s = w.camState(c, t, this.dyn);
        if (!s.on || ghost || smoked) continue;
        if (monitored) spotters.add(c.o.id);
        const r = cameraSeeRate(c, s.a, me.x, me.y, block);
        if (r > 0 && disg) {
          if (restricted) {
            if (monitored) this.spot(c.o.id);
            else this.caught(c.o.id);
            return;
          }
          if (shady) {
            seenShady = true;
            this.watchers.set(c.o.id, 1);
          }
          continue;
        }
        if (r > 0) {
          this.watchers.set(c.o.id, 1);
          if (r > rate) {
            rate = r;
            by = c.o.id;
          }
        }
      }
      const crawling = t < this.mySkills()[2];
      for (const l of w.lasers) {
        if (!w.laserState(l, t, this.dyn).on || crawling) continue;
        if (laserTouches(l, px, py, me.x, me.y, PLAYER_R)) {
          this.scene.fx.spark(me.x, me.y, 12, '#ff5a70');
          this.caught(l.o.id);
          return;
        }
      }
      if (rate > 0) me.susp = Math.min(1, me.susp + rate * dt);
      else me.susp = Math.max(0, me.susp - SUSP_DECAY * dt);
      if (seenShady) this.cred = Math.max(0, this.cred - CRED_DECAY * dt);
      this.shady = shady;
      this.seenShady = seenShady;
      for (const k of this.watchers.keys()) this.watchers.set(k, disg ? 1 - this.cred : me.susp);
      this.unseenWatch = rate > 0 && [...this.watchers.keys()].every((id) => !this.canSee(id));
      if (me.susp >= 1) {
        // Repéré par qui n'arrête pas : l'alerte (il ne peut pas vous arrêter).
        if (spotters.has(by)) this.spot(by);
        else this.caught(by);
        return;
      }
    } else if (me.st === 0 && !me.pendingCaught) me.susp = Math.max(0, me.susp - SUSP_DECAY * dt);
    if (!canAct) this.unseenWatch = this.shady = this.seenShady = false;
    this.hud.unseen.classList.toggle('hidden', !this.unseenWatch);
    sound.suspicion(canAct ? me.susp : 0);
    // Interactions
    this.target = canAct && !this.dialing ? this.findTarget() : null;
    if (this.hold && (!this.target || this.target.id !== this.hold)) this.releaseHold();
    const mine = this.snap?.p.find((p) => p.id === store.me);
    const holdingVault = this.hold === 'vault' && !!mine?.act;
    sound.drill(holdingVault && !this.dyn.vaultOpen);
    if (holdingVault && Math.random() < 0.5) {
      const v = w.vault;
      this.scene.fx.spark(v.x + 1 + (me.x - v.x - 1) * 0.35, v.y + 1 + (me.y - v.y - 1) * 0.35, 2);
    }
    if (this.hold && this.hold !== 'vault' && mine?.act) {
      this.hackAcc += dt;
      if (this.hackAcc > 0.14) {
        this.hackAcc = 0;
        sound.hackTick();
      }
    }
    this.renderPrompt();
    // Envoi de position (20 Hz), une fois calé sur le serveur (un corps repris sur le terrain n'est pas à l'entrée)
    const nowMs = performance.now();
    if (this.synced && nowMs - me.lastSend > 50 && (me.moving || nowMs - me.lastSend > 250)) {
      me.lastSend = nowMs;
      net.send({ t: 'pos', x: me.x, y: me.y, a: me.a, m: me.moving ? 1 : 0, s: me.susp, ...(this.disguised ? { d: Math.round(this.cred * 1000) / 1000 } : {}) });
    }
  }

  /** Le joueur local voit-il ce dispositif (garde, caméra) ? */
  private canSee(id: string): boolean {
    const layer = deviceLayer(this.world.level.objects.find((o) => o.id === id)?.kind);
    return !layer || !!(this.layers & layer);
  }

  /** Repéré par un employé de nuit ou une caméra regardée par l'opérateur vidéo : le serveur donne l'alerte. */
  private spotWait = 0;
  private spot(by: string) {
    const me = this.me!;
    me.susp = 0.45;
    const now = performance.now();
    if (now < this.spotWait) return;
    this.spotWait = now + 2500;
    net.send({ t: 'spot', by });
  }

  private caught(by: string) {
    const me = this.me!;
    if (me.pendingCaught) return;
    me.pendingCaught = performance.now();
    me.susp = 1;
    this.releaseHold();
    net.send({ t: 'caught', by });
  }

  /** Mur intérieur (ou vitre) à percer tout près : bordé d'au moins deux cases praticables, pas encore percé. */
  private holeCellNear(px: number, py: number, glass: boolean): [number, number] | null {
    const w = this.world;
    const cx = Math.floor(px),
      cy = Math.floor(py);
    let best: [number, number] | null = null,
      bd = INTERACT_RANGE + 0.3;
    for (let y = cy - 1; y <= cy + 1; y++)
      for (let x = cx - 1; x <= cx + 1; x++) {
        if (!isInterior(x, y)) continue;
        const t = w.level.tiles[idx(x, y)];
        if (t !== (glass ? TILE.GLASS : TILE.WALL) || this.dyn.holes.some(([hx, hy]) => hx === x && hy === y)) continue;
        let open = 0;
        for (const [dx, dy] of DIRS4) if (w.walk[idx(x + dx, y + dy)]) open++;
        if (open < 2) continue;
        const d = Math.hypot(x + 0.5 - px, y + 0.5 - py);
        if (d < bd) {
          bd = d;
          best = [x, y];
        }
      }
    return best;
  }

  private findTarget(): Cand | null {
    const me = this.me!;
    const s = this.snap;
    const w = this.world;
    if (!s) return null;
    const cands: Cand[] = [];
    const kc = new Set(s.kc);
    for (const k of w.keycards) if (!kc.has(k.id)) cands.push({ id: k.id, x: k.x + 0.5, y: k.y + 0.5, r: INTERACT_RANGE, label: `Ramasser le badge ${KEY_COLORS[k.color].name}`, hold: false });
    const vx = w.vault.x + 1,
      vy = w.vault.y + 1;
    for (const it of s.items) {
      if (it.c || it.sec) continue;
      if (it.k === 'vaultkey') {
        cands.push({ id: it.id, x: it.x, y: it.y, r: INTERACT_RANGE, label: 'Ramasser la clé du coffre 🔑', hold: false });
        continue;
      }
      if (it.k === 'body') {
        const gid = it.id.slice(5);
        const guardPost = this.crew && this.myPost() === 'guard';
        // Le Guetteur fouille un garde à terre (clé du coffre, badge) : c'est ce que propose d'abord le corps.
        if (guardPost && !s.pk?.includes(gid) && !me.carry) {
          cands.push({ id: '@search:' + gid, x: it.x, y: it.y, r: INTERACT_RANGE, label: `Fouiller ses poches (${SEARCH_TIME} s)`, hold: true });
          continue;
        }
        // Garde assommé : le Guetteur peut encore le neutraliser (R), sans passer dans son dos ; vite, s'il vient de tomber.
        if (s.stun[gid] && guardPost) {
          const left = this.neutralizeMax() > (s.nz ?? 0);
          const fresh = s.t - (s.sa?.[gid] ?? -1e9) < NEUTRALIZE_FRESH;
          cands.push({ id: gid, x: it.x, y: it.y, r: TAKEDOWN_RANGE, label: left ? `Garde assommé (R maintenu ${fresh ? NEUTRALIZE_TIME_FRESH : NEUTRALIZE_TIME} s : le neutraliser)` : 'Garde assommé : il va se relever', hold: false, strike: true });
          continue;
        }
        // Uniforme volé : tant qu'il n'est pas pris, c'est ce que propose le corps (on le porte ensuite).
        if (guardPost && this.talent('uniform') && !s.once?.includes('uniform') && !me.carry && this.disguised) {
          cands.push({ id: '@uniform:' + gid, x: it.x, y: it.y, r: INTERACT_RANGE, label: `Prendre son uniforme (${TALENTS.uniform.v.time} s)`, hold: true });
          continue;
        }
        cands.push({ id: it.id, x: it.x, y: it.y, r: INTERACT_RANGE, label: 'Porter le corps (G pour le déposer)', hold: false, deny: !!me.carry });
        continue;
      }
      if (it.k === 'drill' || it.k === 'charge') {
        cands.push({ id: it.id, x: it.x, y: it.y, r: INTERACT_RANGE, label: `Prendre : ${TOOLS[it.type].icon} ${TOOLS[it.type].name}`, hold: false, deny: !!me.carry });
        continue;
      }
      if (it.k === 'card') {
        cands.push({ id: it.id, x: it.x, y: it.y, r: INTERACT_RANGE, label: `Ramasser le badge ${KEY_COLORS[it.type].name}`, hold: false });
        continue;
      }
      if (it.k === 'diamond') {
        if (!s.vo) continue;
        const inVault = Math.abs(it.x - vx) < 0.01 && Math.abs(it.y - vy) < 0.01;
        cands.push({ id: it.id, x: it.x, y: it.y, r: inVault ? INTERACT_RANGE + 0.75 : INTERACT_RANGE, label: 'Prendre le diamant', hold: false, deny: !!me.carry });
      } else cands.push({ id: it.id, x: it.x, y: it.y, r: INTERACT_RANGE, label: `Voler : ${valuableName(this.info.level, it.type)}`, hold: false, deny: !!me.carry });
    }
    // Règles avancées : la perceuse ou la charge en main, ou la clé du chef, ouvrent le coffre autrement qu'au cadran.
    const carried = me.carry ? s.items.find((i) => i.id === me.carry) : null;
    const ways = !!this.world.level.rules?.vaultWays;
    if (!s.vo && ways && carried?.k === 'drill') cands.push({ id: '@drill', x: vx, y: vy, r: INTERACT_RANGE + 0.75, label: 'Percer le coffre à la perceuse (bruyant !)', hold: true });
    else if (!s.vo && ways && carried?.k === 'charge')
      cands.push(
        s.bomb
          ? { id: 'vault', x: vx, y: vy, r: INTERACT_RANGE + 0.75, label: 'Une charge est déjà posée : éloignez-vous !', hold: false, deny: true }
          : { id: '@charge', x: vx, y: vy, r: INTERACT_RANGE + 0.75, label: `Poser la charge explosive (elle saute ${CHARGE_DELAY} s après)`, hold: true },
      );
    else if (!s.vo && ways && s.vk === store.me) cands.push({ id: '@vkey', x: vx, y: vy, r: INTERACT_RANGE + 0.75, label: 'Ouvrir le coffre avec la clé du chef (sans bruit)', hold: false });
    else if (!s.vo) {
      const todo = s.todo ?? [];
      if (todo.includes('alarm')) cands.push({ id: 'vault', x: vx, y: vy, r: INTERACT_RANGE + 0.75, label: 'Coffre sous alarme : le Hacker doit la couper à la console', hold: false, deny: true });
      else if (todo.includes('key')) cands.push({ id: 'vault', x: vx, y: vy, r: INTERACT_RANGE + 0.75, label: 'Il faut la clé du coffre : un garde l’a sur lui 🔑', hold: false, deny: true });
      else if (s.dial && s.dial.n < DIAL_STEPS) cands.push({ id: '@dial', x: vx, y: vy, r: INTERACT_RANGE + 0.75, label: 'S’installer au cadran du coffre', hold: false });
      else cands.push({ id: 'vault', x: vx, y: vy, r: INTERACT_RANGE + 0.75, label: 'Percer le coffre', hold: true });
    }
    if (s.sealed) {
      const e = w.entry;
      const tech = this.postOf(store.me) === 'tech';
      cands.push({ id: '@service', x: e.x + 0.5, y: e.y + 0.5, r: INTERACT_RANGE + 0.3, label: tech ? 'Crocheter la porte de service' : 'Porte verrouillée : seul le Technicien peut la crocheter', hold: tech, deny: !tech });
    }
    const t = s.t;
    if (this.crew) {
      const hacker = this.postOf(store.me) === 'hacker';
      for (const c of w.consoles)
        cands.push({ id: c.id, x: c.x + 0.5, y: c.y + 0.5, r: INTERACT_RANGE + 0.2, label: !hacker ? 'Console : seul le Hacker peut s’y brancher' : this.mine?.pl === c.id ? 'Se débrancher' : 'Se brancher : voir et piloter les caméras', hold: false, deny: !hacker });
      if (this.disguised)
        for (const g of w.guards) {
          if (this.dyn.ko[g.o.id]) continue;
          const p = w.guardPose(g, t, this.dyn);
          if (behindGuard(p, me.x, me.y)) continue;
          if (!talkable(g.o)) cands.push({ id: g.o.id, x: p.x, y: p.y, r: BARATIN_RANGE, label: g.o.role === 'dog' ? 'On ne baratine pas un chien' : 'Le chef ne se laisse pas baratiner', hold: false, deny: true });
          else cands.push({ id: g.o.id, x: p.x, y: p.y, r: BARATIN_RANGE, label: g.o.role === 'staff' ? 'Baratiner l’employé (jusqu’au bout : son badge)' : 'Baratiner le garde (jusqu’au bout : ses poches)', hold: true });
        }
      if (this.postOf(store.me) === 'tech') {
        for (const la of w.lasers) {
          if ((s.pw[la.o.id] ?? 0) >= FOREVER) continue;
          for (const [ex, ey] of [
            [la.x1, la.y1],
            [la.x2, la.y2],
          ])
            cands.push(
              (s.pince ?? 0) > 0
                ? { id: la.o.id, x: ex, y: ey, r: INTERACT_RANGE, label: 'Couper le laser à la pince (pour de bon)', hold: true }
                : { id: la.o.id, x: ex, y: ey, r: INTERACT_RANGE, label: 'Plus de pince : un seul laser coupé pour de bon par casse', hold: false, deny: true },
            );
        }
        for (const g of w.gates)
          if ((s.pw[g.id] ?? 0) < FOREVER && w.gateOpen(g, this.dyn)) cands.push({ id: g.id, x: g.x + 0.5, y: g.y + 0.5, r: INTERACT_RANGE + 0.2, label: 'Caler la grille ouverte', hold: true });
      }
    }
    for (const l of w.levers) cands.push({ id: l.o.id, x: l.ix, y: l.iy, r: INTERACT_RANGE, label: `Actionner le levier ${CHANNELS[l.o.channel].short}`, hold: false });
    // Gadgets : la perceuse de poche (un mur intérieur) et le coupe-verre (une vitre), les mains vides, une fois par casse
    if (this.crew && !me.carry)
      for (const [id, glass] of [
        ['drill', false],
        ['glass', true],
      ] as const) {
        if (!this.talent(id) || s.once?.includes(id)) continue;
        const c = this.holeCellNear(me.x, me.y, glass);
        if (c) cands.push({ id: `@hole:${c[0]},${c[1]}`, x: c[0] + 0.5, y: c[1] + 0.5, r: INTERACT_RANGE + 0.3, label: glass ? `Découper la vitre (${TALENTS.glass.v.time} s, sans bruit)` : `Percer le mur (${TALENTS.drill.v.time} s, bruyant !)`, hold: true });
      }
    // Verrière : par l'échelle de secours dehors, ou sous la verrière dedans (les mains vides).
    for (const sk of w.skylights) {
      const out = w.isOutside(me.x, me.y);
      cands.push({
        id: '@rope:' + sk.id,
        x: out ? sk.lx + 0.5 : sk.x + 0.5,
        y: out ? sk.ly + 0.5 : sk.y + 0.5,
        r: INTERACT_RANGE,
        label: me.carry ? 'Il faut les mains vides pour grimper' : out ? 'Monter sur le toit et descendre par la verrière' : 'Remonter sur le toit par la corde',
        hold: !me.carry,
        deny: !!me.carry,
      });
    }
    // En équipe, seul le Hacker pirate les terminaux (comme le serveur).
    const hacks = !this.crew || this.myPost() === 'hacker';
    for (const tm of w.terminals)
      if ((s.term[tm.id] ?? -1) <= s.t)
        cands.push({ id: tm.id, x: tm.x + 0.5, y: tm.y + 0.5, r: INTERACT_RANGE + 0.2, label: hacks ? `Pirater le terminal ${CHANNELS[tm.channel].short}` : 'Terminal : seul le Hacker peut le pirater', hold: hacks, deny: !hacks });
    for (const d of w.lockdoors) {
      if (this.dyn.unlocked[d.id]) continue;
      const has = s.keys.includes(d.color);
      const fake = !has && this.myKit().includes('badge');
      const pick = !has && !fake && this.talent('lockpick');
      cands.push({
        id: d.id,
        x: d.x + 0.5,
        y: d.y + 0.5,
        r: INTERACT_RANGE + 0.3,
        label: has ? 'Déverrouiller la porte' : fake ? `${GEAR.badge.icon} Ouvrir avec le faux badge` : pick ? 'Crocheter la porte' : `Il faut le badge ${KEY_COLORS[d.color].name}`,
        hold: pick,
        deny: !has && !fake && !pick,
      });
    }
    for (const p of s.p) if (p.id !== store.me && p.st === 1) cands.push({ id: p.id, x: p.x, y: p.y, r: INTERACT_RANGE, label: `Libérer ${this.who(p.id)}`, hold: true });
    // Assommer un garde : seulement dans son dos. Le Guetteur frappe proprement (et peut neutraliser) ; les autres, pour moins longtemps et avec du bruit.
    if (this.canStrike()) {
      const pro = this.myPost() === 'guard';
      const label = !pro ? `Assommer le garde (${STUN_TIME_ROUGH} s, bruyant)` : this.neutralizeMax() > (s.nz ?? 0) ? `Assommer le garde (R maintenu ${NEUTRALIZE_TIME} s : le neutraliser)` : 'Assommer le garde';
      for (const g of w.guards) {
        if (this.dyn.ko[g.o.id] || !strikable(g.o)) continue;
        const p = w.guardPose(g, s.t, this.dyn);
        if (!behindGuard(p, me.x, me.y) && !((this.dyn.sleep[g.o.id] ?? 0) > s.t)) continue;
        cands.push({ id: g.o.id, x: p.x, y: p.y, r: TAKEDOWN_RANGE, label: g.o.role === 'chief' ? 'Maîtriser le chef (à deux : un coéquipier dans son dos)' : label, hold: false, strike: true });
      }
    }
    let best: Cand | null = null,
      bd = Infinity;
    for (const c of cands) {
      const d = Math.hypot(c.x - me.x, c.y - me.y);
      if (d <= c.r && d - (c.deny ? 0.3 : 0) < bd) {
        bd = d;
        best = c;
      }
    }
    // Sur le trottoir, remonter dans le van ne passe qu'après le reste (la porte de service, par exemple).
    const post = this.postOf(store.me);
    if (!best && this.crew && this.features.field && post && !me.carry && w.isOutside(me.x, me.y))
      best = { id: '@van', x: me.x, y: me.y, r: 1, label: 'Remonter dans le van', hold: false };
    if (best?.deny && best.label.startsWith('Prendre')) best = { ...best, label: 'Mains pleines — lâchez d’abord votre objet (G)' };
    if (best?.deny && (best.label.startsWith('Voler') || best.label.startsWith('Porter'))) best = { ...best, label: 'Mains pleines — lâchez d’abord votre objet (G)' };
    return best;
  }

  private promptKey = '';
  private renderPrompt() {
    const c = this.target;
    const key = c ? `${c.id}|${c.label}|${this.hold === c.id}` : '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    const p = this.hud.prompt;
    clear(p);
    if (!c) {
      p.classList.add('hidden');
      return;
    }
    p.classList.remove('hidden');
    p.classList.toggle('deny', !!c.deny);
    if (c.deny) p.append(icon('x'), c.label);
    else p.append(h('kbd', null, 'E'), c.hold ? (this.hold === c.id ? 'Maintenez… ' : 'Maintenir — ') + c.label : c.label);
  }

  private render(dt: number, t: number) {
    const s = this.snap;
    const actors: Actor[] = [];
    const renderT = (s ? Math.min(t, s.t + 0.25) : t) - 0.1;
    // En équipe, le rôle de chacun s'affiche à côté de son nom.
    const roleOf = (id: string) => {
      const post = this.crew ? this.postOf(id) : undefined;
      return post ? { emoji: POST_INFO[post].emoji, color: POST_INFO[post].color } : undefined;
    };
    if (s)
      for (const p of s.p) {
        const n = this.names.get(p.id) ?? { name: '?', look: 0, color: 0 };
        const item = p.c ? s.items.find((i) => i.id === p.c) : null;
        const carry = item ? (item.k === 'diamond' ? 1 : item.k === 'drill' || item.k === 'charge' ? 10 + item.type : item.type + 2) : 0;
        if (this.me && p.id === store.me) {
          const me = this.me;
          actors.push({ id: p.id, x: me.x, y: me.y, a: me.a, moving: me.moving, walk: me.walk, color: n.color, look: n.look, carry, arrested: me.st === 1 || !!me.pendingCaught, name: n.name, local: true, susp: me.susp, respawnIn: p.rt - t, act: p.act?.p ?? 0, ghost: t < p.sk[1], disguise: p.dg > 0 ? disguiseOf(p.id) : -1, uniform: !!p.un, role: roleOf(p.id), cred: this.disguised ? { v: this.cred, shady: this.shady, dropping: this.seenShady } : undefined });
          continue;
        }
        const r = this.remote.get(p.id);
        if (!r) continue;
        const pos = interp(r.buf, renderT);
        if (pos.m) r.walk += dt * 10;
        actors.push({ id: p.id, x: pos.x, y: pos.y, a: pos.a, moving: !!pos.m, walk: r.walk, color: n.color, look: n.look, carry, arrested: p.st === 1, name: p.on ? n.name : `${n.name} (hors ligne)`, local: false, susp: p.s, respawnIn: p.rt - t, act: p.act?.p ?? 0, offline: !p.on, ghost: t < p.sk[1], disguise: p.dg > 0 ? disguiseOf(p.id) : -1, uniform: !!p.un, role: roleOf(p.id) });
      }
    else if (this.me) {
      const n = this.names.get(store.me);
      actors.push({ id: store.me, x: this.me.x, y: this.me.y, a: this.me.a, moving: this.me.moving, walk: this.me.walk, color: n?.color ?? store.myColor, look: n?.look ?? store.look, carry: 0, arrested: false, name: n?.name ?? store.name, local: true, susp: 0, respawnIn: 0, act: 0 });
    }
    let alarm = 0;
    for (const [a, b] of this.dyn.alarms) if (t >= a && t <= b) alarm = Math.max(alarm, Math.min(1, (b - t) / 2));
    // Branché à la console, on regarde les écrans : tout le plan. Au van, l'écran du scanner : pas d'image
    // en direct, les coéquipiers ne sont que des échos.
    const tactical = this.tactical && !this.peek;
    const full = !tactical && !this.me;
    // Branché à la console : on voit ce que filment les caméras allumées (en plus de ce qui nous entoure).
    const camViews = this.plugged
      ? this.world.cams.flatMap((c) => {
          const cs = this.world.camState(c, Math.max(0, t), this.dyn);
          return cs.on ? [{ x: c.ox, y: c.oy, cone: { a: cs.a, fov: CAMERA_FOV, r: CAMERA_RANGE } }] : [];
        })
      : [];
    const tgt = this.target;
    const bubbles = this.bubbles(actors, t);
    // Au van, l'écran du scanner montre toute la sécurité à chacun ; sur le terrain, seulement la couche de son poste.
    this.scene.layers = tactical ? ALL_LAYERS : this.layers;
    const pat = s?.lock?.pat ?? 0;
    if (pat === 1 && this.patrolPh !== 1) this.patrolAt = t;
    this.patrolPh = pat;
    this.scene.render({
      t: Math.max(0, t),
      dt,
      dyn: this.dyn,
      levers: s?.lev ?? {},
      terms: s?.term ?? {},
      vault: s?.vault ?? 0,
      vaultOpen: !!s?.vo,
      drilling: this.hold === 'vault',
      items: s?.items ?? this.defaultItems(),
      stun: s?.stun,
      cardsTaken: new Set(s?.kc ?? []),
      actors,
      fullVision: full,
      // Lampe torche : dans le bâtiment, chacun ne voit bien que devant lui.
      viewers: tactical ? [] : [...actors.map((a) => ({ x: a.x, y: a.y, torch: this.info.torch && !this.world.isOutside(a.x, a.y) ? a.a : undefined })), ...camViews],
      watchers: this.watchers,
      alarm,
      highlight: tgt && !tgt.deny ? { x: tgt.x, y: tgt.y, r: tgt.id === 'vault' ? 1.25 : 0.55 } : this.powerTarget && this.powerReady ? { x: this.powerTarget.x, y: this.powerTarget.y, r: 0.6 } : null,
      pings: this.pings,
      board: this.isOperator ? (this.drawing ? [...this.board, this.drawing] : this.board).map((s) => ({ s, color: this.accent(s.by) })) : undefined,
      armed: this.armedTargets(),
      now: Date.now(),
      bubbles,
      avoid: bubbles.length || this.camK > 0.5 ? this.avoidRects() : undefined,
      plugged: new Set((s?.p ?? []).map((p) => p.pl).filter(Boolean)),
      tactical,
      // Le toit ne s'efface qu'une fois entré dans le bâtiment.
      roof: this.scene.arriving || (!!this.me && this.world.isOutside(this.me.x, this.me.y)),
      // De près : ce qui sort du cadre (coéquipiers, signaux) est indiqué au bord de l'écran.
      edge: this.camK > 0.5,
      // Détecteur (un Technicien de ce niveau tient son poste) : le Coureur aperçoit les lasers tout proches.
      foresight: tactical && this.talent('foresight') ? TALENTS.foresight.v.time : undefined,
      // Ronde de police : seuls les coéquipiers du Technicien voient la rue, lui n'en sait rien.
      patrol: this.patrolAt >= 0 && this.myPost() !== 'tech' ? t - this.patrolAt : undefined,
      rain: this.raining(),
      decoys: s?.dco,
      bomb: s?.bomb,
      // Panne de courant : le bâtiment reste dans le noir jusqu'au groupe électrogène.
      dark: this.info.evening === 'blackout' && t < EVENINGS.blackout.v.time,
    });
  }

  /** Ce que les bulles évitent : l'invite d'action et les panneaux visibles, en pixels d'écran. */
  private avoidRects() {
    const base = this.stage.canvas.getBoundingClientRect();
    const els = [this.hud.prompt, this.hud.timerBox, this.hud.team, this.hint, this.hud.obj, this.hud.feed, this.abilityEl, this.consoleEl, this.dialEl, this.sensorEl, this.vanBtn, this.postBar, this.hud.keybar];
    return els
      .filter((el) => el.offsetParent !== null && !el.classList.contains('hidden'))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x0: r.left - base.left, y0: r.top - base.top, x1: r.right - base.left, y1: r.bottom - base.top }));
  }

  /** Cibles du pouvoir armé, cerclées sur le plan (console : les caméras, en rouge pour la destruction). */
  private armedTargets(): { pts: { x: number; y: number }[]; color: string } | null {
    if (!this.powerReady) return null;
    if (this.plugged) return { pts: this.powerTargets('camera'), color: this.camPower === 'destroy' ? '#ff5a5a' : '#5ce1ff' };
    return this.isOperator && this.armed ? { pts: this.powerTargets(this.armed), color: '#5ce1ff' } : null;
  }

  /** Bulles : le Leurre baratine un garde, un garde appelle la centrale. */
  private bubbles(actors: Actor[], t: number): Bubble[] {
    const s = this.snap;
    if (!s || t < 0) return [];
    const out: Bubble[] = [];
    const phase = Math.floor(t / 2.4);
    const seesGuards = !!(this.layers & LAYER.GUARDS);
    for (const p of s.p) {
      if (!p.act || p.dg <= 0) continue;
      const g = this.world.guards.find((x) => x.o.id === p.act!.target);
      const a = actors.find((x) => x.id === p.id);
      if (!g || !a || this.dyn.ko[g.o.id]) continue;
      const lines = BARATIN_LINES[disguiseOf(p.id)];
      out.push({ x: a.x, y: a.y - 0.75, text: lines[phase % lines.length], color: '#ff7ac8' });
      if (seesGuards || p.id === store.me) {
        const gp = this.world.guardPose(g, t, this.dyn);
        out.push({ x: gp.x, y: gp.y + 0.2, text: GUARD_REPLIES[(phase + g.o.x) % GUARD_REPLIES.length], color: '#5c7cff' });
      }
    }
    // Entraînement en scène : ce que disent les complices.
    const now = performance.now();
    for (const [id, say] of this.says) {
      // Complice au van : sa voix passe par la radio, au-dessus du joueur.
      const a = actors.find((x) => x.id === id);
      const radio = !a ? actors.find((x) => x.id === store.me) : undefined;
      if (now > say.until) this.says.delete(id);
      else if (a ?? radio) out.push({ x: (a ?? radio)!.x, y: (a ?? radio)!.y - 0.75, text: radio ? `📻 ${say.text}` : say.text, color: this.accent(id) });
    }
    // Casse en chaîne : la porte de service verrouillée, le garde qui a la clé du coffre.
    // (le joueur qui peut la crocheter a déjà la consigne sous les yeux)
    if (s.sealed && this.target?.id !== '@service') {
      const e = this.world.entry;
      out.push({ x: e.x + 0.5, y: e.y + 1.1, text: '🔒 Porte de service', color: '#5cf0c8' });
    }
    return out;
  }

  private defaultItems() {
    const v = this.world.vault;
    return [
      { id: 'diamond', k: 'diamond' as const, type: 0, x: v.x + 1, y: v.y + 1, c: null, sec: false },
      ...this.world.valuables.map((o) => ({ id: o.id, k: 'valuable' as const, type: o.type, x: o.x + 0.5, y: o.y + 0.5, c: null, sec: false })),
    ];
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.releaseHold();
    sound.drill(false);
    sound.suspicion(0);
    sound.ambience(null);
    this.keys?.destroy();
    this.offs.forEach((o) => o());
    this.coach?.destroy();
    this.stage.destroy();
    clearTimeout(this.bannerTimer);
    this.el.remove();
  }
}

/** Cadran de coffre gradué de 0 à 99 ; le groupe « dial-rot » tourne, le repère reste en haut. */
function dialFace(): HTMLElement {
  const NS = 'http://www.w3.org/2000/svg';
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const svg = el('svg', { viewBox: '0 0 200 200', class: 'dial-svg' });
  svg.append(el('circle', { cx: 100, cy: 100, r: 96, class: 'dial-rim' }));
  const rot = el('g', { class: 'dial-rot' });
  rot.append(el('circle', { cx: 100, cy: 100, r: 86, class: 'dial-disc' }));
  for (let i = 0; i < DIAL_SIZE; i++) {
    const a = (i / DIAL_SIZE) * Math.PI * 2 - Math.PI / 2;
    const len = i % 10 === 0 ? 12 : i % 5 === 0 ? 8 : 4;
    const r1 = 84,
      r2 = 84 - len;
    rot.append(el('line', { x1: 100 + Math.cos(a) * r1, y1: 100 + Math.sin(a) * r1, x2: 100 + Math.cos(a) * r2, y2: 100 + Math.sin(a) * r2, class: i % 10 === 0 ? 'dial-tick big' : 'dial-tick' }));
    if (i % 10 === 0) {
      const txt = el('text', { x: 100 + Math.cos(a) * 60, y: 100 + Math.sin(a) * 60 + 5, class: 'dial-lbl' });
      txt.textContent = String(i);
      rot.append(txt);
    }
  }
  rot.append(el('circle', { cx: 100, cy: 100, r: 30, class: 'dial-knob' }));
  svg.append(rot, el('path', { d: 'M100 2 L92 16 L108 16 Z', class: 'dial-mark' }));
  return h('div', { class: 'dial' }, svg as unknown as HTMLElement, h('div', { class: 'dial-num' }, '00'));
}

/** Entraînement : dernier rôle annoncé (pour ne pas réannoncer un rôle que l'on recommence). */

const CAUSES: Record<string, string> = { guard: 'un garde', camera: 'une caméra', laser: 'un laser' };
/** Mode Expert : faute qui a fait rater le casse, titre et sous-titre de la bannière de fin. */
const FAIL: Record<NonNullable<HeistResult['cause']>, [string, string]> = {
  arrest: ['ARRÊTÉ', 'Une seule arrestation suffit : le casse est fichu.'],
  unmask: ['DÉMASQUÉ', 'Les gardes ont reconnu le Guetteur sous son déguisement : le casse est fichu.'],
};
const POWER_TEXT: Record<string, string> = { guard: 'détourne un garde', camera: 'coupe une caméra', laser: 'coupe un laser', gate: 'ouvre une grille' };
/** Gadgets du van : sans recharge, une fois par casse. */
const ONCE_POWERS = new Set(['sleep', 'short', 'tap', 'junction', 'dispatch']);
const ARM_HINT: Record<string, string> = {
  dispatch: 'Faux appel radio prêt : cliquez l’endroit où envoyer le garde le plus proche',
  tap: 'Prise pirate prête : cliquez sur une caméra',
  junction: 'Boîte de dérivation prête : cliquez sur un dispositif relié à un circuit ▲ ● ■',
  guard: 'Pouvoir armé : cliquez sur l’écho d’un garde',
  camera: 'Pouvoir armé : cliquez sur une caméra',
  laser: 'Pouvoir armé : cliquez sur un laser',
  gate: 'Pouvoir armé : cliquez sur une grille',
  sleep: 'Somnifère prêt : cliquez sur l’écho d’un garde',
  short: 'Court-circuit prêt : cliquez sur un laser ou une grille',
};

/** Texte d'un talent sans sa mise en forme ([touche], **gras**), pour une infobulle. */
function plain(text: string): string {
  return text.replace(/\[([^\]]+)\]/g, '$1').replace(/\*\*/g, '');
}
/** Comment le coffre a été ouvert, pour le fil et les défis. */
const VAULT_HOW: Record<VaultWay, string> = { dial: 'au cadran', key: 'avec la clé du chef', drill: 'à la perceuse', boom: 'à l’explosif', plain: '' };

/** Un défi pendant le casse : perdu (et pourquoi), ou déjà fait (il reste à réussir le casse). */
interface FeatState {
  lost?: string;
  done?: boolean;
}

/** Infobulle d'un défi : ce qu'il faut faire, ce qui le fait perdre, où il en est. */
function featTip(f: FeatId, st?: FeatState): string {
  const d = FEATS[f];
  const where = st?.lost
    ? `<span class="ft-lost">✖ Perdu : ${st.lost}</span>`
    : st?.done
      ? '<span class="ft-done">✔ Fait : il reste à réussir le casse</span>'
      : '<span class="ft-open">● Encore possible</span>';
  return `<div class="ft"><b>${d.icon} ${d.name}</b> · +${fmtMoney(FEAT_BONUS)} · ${d.desc}.<div class="ft-sec"><b>Comment :</b> ${d.how}</div><div class="ft-sec"><b>Perdu si :</b> ${d.lose}</div><div class="ft-sec">${where}</div></div>`;
}

const POWER_DONE: Record<string, string> = { guard: 'Garde détourné', camera: 'Caméra coupée', laser: 'Laser coupé', gate: 'Grille ouverte' };

function interp(buf: Remote['buf'], t: number) {
  if (!buf.length) return { x: 0, y: 0, a: 0, m: 0 };
  if (t <= buf[0].t) return buf[0];
  for (let i = buf.length - 1; i >= 0; i--) {
    if (buf[i].t <= t) {
      const a = buf[i],
        b = buf[i + 1];
      if (!b) return a;
      const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
      if (Math.hypot(b.x - a.x, b.y - a.y) > 2.5) return k < 0.5 ? a : b;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, a: lerpAngle(a.a, b.a, k), m: b.m };
    }
  }
  return buf[buf.length - 1];
}

type BoardTool = 'line' | 'arrow' | 'text' | 'erase';

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
