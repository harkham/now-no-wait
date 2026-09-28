// Entraînement en scène : des complices joués par le serveur (PNJ) attendent le joueur, lui parlent
// et avancent quand il leur ouvre la voie. Pas de fiche à valider ni de mission imposée : chaque étape
// attend un état du casse (porte ouverte, laser éteint…), quel que soit le moyen pris pour y arriver.
import { ALARM_CUT, BARATIN_TIME, BX0, BY0, CONSOLE_COOLDOWN, FOREVER, NEUTRALIZE_TIME, PLAYER_SPEED, STUN_TIME } from '../shared/constants';
import { DIAL_SIZE, DIAL_STEPS, dialSignal, LOCK_PINS } from '../shared/crew';
import { distToSegment } from '../shared/geometry';
import { LAYER, POWER_COOLDOWN, POWER_TIME } from '../shared/roles';
import type { HeistEvent, SceneCall, SceneSnap } from '../shared/protocol';
import type { HeistInstance } from './heist';

/** Condition attendue par le script, vérifiée à chaque tick. */
type Wait = () => boolean;
type Script = Generator<Wait, void, void>;
type Pt = [number, number];

/** Point du plan, en cases (comme dans shared/presets.ts), vers les coordonnées du monde. */
const P = (x: number, y: number): Pt => [BX0 + x, BY0 + y];

/** Coup de pouce du complice quand le joueur tarde sur un objectif (s). */
const HINT_DELAY = 20;
/** Allure des complices : un peu moins vite qu'un joueur, pour qu'on les suive des yeux. */
const NPC_SPEED = PLAYER_SPEED * 0.9;
/** Au sprint (passer pendant qu'un garde a le dos tourné). */
const NPC_SPRINT = PLAYER_SPEED * 1.4;
/** Au cadran, le complice tourne de tant de crans par seconde. */
const SWEEP = 5;
/** Arrêté pendant une scène : on repart au bout de ce délai (s), du point de reprise du chapitre. */
export const SCENE_RESPAWN = 3;

interface Goal extends SceneSnap {
  since: number;
  said: boolean;
}

export class Scene {
  private script: Script;
  private wait: Wait | null = null;
  private route: Pt[] = [];
  private speed = NPC_SPEED;
  private goal: Goal | null = null;
  private dial: 'sweep' | 'hold' | null = null;
  private dialAcc = 0;
  private lastT = 0;
  /** point de reprise du joueur arrêté (coordonnées du monde) ; sinon, le trottoir */
  checkpoint: Pt | null = null;
  /** surveillances du complice (au van : couper un piège quand le joueur s'en approche), à chaque tick */
  private watchers: (() => void)[] = [];
  done = false;

  constructor(
    readonly h: HeistInstance,
    key: string,
  ) {
    const script = SCRIPTS[key];
    this.script = script(this);
  }

  /** Le joueur (seul humain de l'entraînement). */
  get me(): string {
    return [...this.h.operators.keys(), ...this.h.players.keys()].find((id) => !id.startsWith('npc:')) ?? '';
  }

  get inVan(): boolean {
    return this.h.operators.has(this.me);
  }

  /** Le joueur lit le capteur du coffre : au van, à un poste qui voit les lasers (Technicien). */
  get reads(): boolean {
    return this.inVan && !!((this.h.layers[this.me] ?? 0) & LAYER.LASERS);
  }

  tick(t: number) {
    const dt = Math.max(0, Math.min(0.2, t - this.lastT));
    this.lastT = t;
    this.walkStep(dt);
    this.sweepStep(dt);
    if (!this.done) for (const w of this.watchers) w();
    const g = this.goal;
    if (g?.hint && !g.said && t - g.since >= HINT_DELAY) {
      g.said = true;
      this.line(NPC, g.hint);
    }
    while (!this.done && (!this.wait || this.wait())) {
      const r = this.script.next();
      if (r.done) {
        this.done = true;
        this.goal = null;
        return;
      }
      this.wait = r.value;
    }
  }

  snap(): SceneSnap | undefined {
    const g = this.goal;
    if (!g) return undefined;
    return { ch: g.ch, goal: g.goal, how: g.how, hint: g.said ? g.hint : undefined, dial: this.dial ?? undefined, spot: g.spot };
  }

  onEvent(ev: HeistEvent) {
    if (ev.k === 'arrest' && ev.id === this.me) this.line(NPC, this.checkpoint ? 'Aïe. Ça arrive aux meilleurs. Je te remets juste avant, on reprend.' : 'Aïe. Ça arrive aux meilleurs. Retour au trottoir, on reprend.');
    // Au stéthoscope : ce que Lulu entend quand le joueur relâche une goupille.
    if (ev.k === 'pin' && ev.id === this.me) {
      const left = LOCK_PINS - ev.n;
      if (ev.r === 'set' && left > 0) this.line(NPC, left === 1 ? 'Clic ! Plus qu’une.' : `Clic ! Encore ${left}.`);
      // Lâchée à cause de la ronde : c'est ce qu'on lui a demandé, pas de reproche.
      if (ev.r === 'low' && !this.h.patrol.ph) this.line(NPC, 'Trop tôt, elle retombe. Remonte-la, j’te dis quand.');
      if (ev.r === 'high') this.line(NPC, 'Non, attends ! Trop tard… elle a sauté, et celle d’avant avec.');
    }
    if (ev.k === 'wire' && ev.id === this.me) this.line(NPC, 'Pas celui-là ! Le boîtier s’est recâblé : regarde bien tes nouveaux fils, et reprends le schéma du début.');
    if (ev.k === 'spotted' && ev.id === this.me) this.line(NPC, 'Il t’a vu la main sur la serrure ! Tout est retombé… Quand je dis stop, tu lâches.');
  }

  /** Un garde a vu un corps : à l'entraînement, pas d'échec, le corps est retourné là où il était tombé. */
  bodySeen() {
    this.line(NPC, 'Alerte ! Il a vu le corps… Je fais diversion. Le corps est retourné où il était : recommence, loin des regards.');
  }

  /** Point de reprise du joueur arrêté, en cases du plan. */
  setCheckpoint(x: number, y: number) {
    this.checkpoint = P(x, y);
  }

  /** Le joueur parle au complice installé au cadran. */
  call(id: string, k: SceneCall) {
    if (id !== this.me || !this.dial || !this.reads) return;
    const h = this.h;
    if (k === 'stop') {
      if (this.dial === 'sweep') this.line(NPC, 'Je bouge plus.');
      this.dial = 'hold';
    } else if (k === 'left' || k === 'right') {
      if (this.dial !== 'hold') return;
      h.onDial(NPC, h.dialV + (k === 'left' ? -1 : 1));
    } else if (k === 'ok') {
      if (h.combo && h.dialV === h.combo[h.cracked]) {
        h.onCrack(NPC);
        if (h.cracked < DIAL_STEPS) this.line(NPC, h.cracked === 1 ? 'Clic ! Un.' : 'Clic ! Deux. T’as l’oreille, toi.');
      } else this.line(NPC, 'Ça sonne creux… Je reprends, dis-moi stop.');
      this.dial = h.cracked < DIAL_STEPS ? 'sweep' : null;
    }
  }

  /** Mauvais nombre au cadran (le joueur tourne lui-même) : pas d'alarme, le complice le reprend. */
  miss(id: string) {
    if (id === this.me) this.line(NPC, 'Pas là ! Écoute-moi : je te dis quand valider.');
  }

  // ── Outils des scripts ────────────────────────────────────
  /** Surveillance permanente du complice (jusqu'à la fin de la scène). */
  watch(fn: () => void) {
    this.watchers.push(fn);
  }

  /** Réplique : bulle au-dessus du complice et ligne dans le fil. */
  line(id: string, text: string) {
    this.h.emit({ k: 'say', id, text });
  }

  /** Dire une réplique et laisser le temps de la lire (avant une action du joueur, préférer `line` : le complice réagit tout de suite). */
  *say(text: string): Script {
    this.line(NPC, text);
    const until = this.h.t + Math.min(5, 1.6 + text.length * 0.04);
    yield () => this.h.t >= until;
  }

  /** Marcher jusqu'au dernier point, en passant par les autres (points du plan, en cases). */
  *walk(...pts: Pt[]): Script {
    yield* this.go(pts.map(([x, y]) => P(x, y)));
  }

  /** Filer au sprint (points du plan, en cases). */
  *run(...pts: Pt[]): Script {
    yield* this.go(pts.map(([x, y]) => P(x, y)), true);
  }

  /** Aller jusqu'à des points en coordonnées du monde (un objet tombé par terre, par exemple), au sprint si `fast`. */
  *go(pts: Pt[], fast = false): Script {
    this.route = pts;
    this.speed = fast ? NPC_SPRINT : NPC_SPEED;
    yield () => !this.route.length;
  }

  /** Attendre quelques secondes (temps du casse). */
  *pause(secs: number): Script {
    const until = this.h.t + secs;
    yield () => this.h.t >= until;
  }

  /** Nouvel objectif affiché au joueur ; le coup de pouce vient s'il tarde. */
  setGoal(ch: number, goal: string, how: string, hint?: string, spot?: Pt) {
    this.goal = { ch, goal, how, hint, spot, since: this.h.t, said: false };
  }

  /** Attendre une condition (l'objectif du moment reste affiché). */
  *until(cond: Wait): Script {
    yield cond;
  }

  /**
   * Au stéthoscope, à la porte de service : le complice regarde la goupille monter et dit au joueur quand relâcher ;
   * il voit venir la ronde et lui dit de tout lâcher.
   */
  listenLock() {
    const h = this.h;
    let call: '' | 'soon' | 'now' = '';
    let patrol = 0;
    this.watch(() => {
      if (!h.todo.has('service')) return;
      const ph = h.patrol.ph;
      if (ph !== patrol) {
        patrol = ph;
        if (ph === 1) this.line(NPC, 'Stop ! Une voiture de ronde. Lâche tout, fais comme si de rien n’était.');
        if (ph === 0) this.line(NPC, 'Elle est passée. Vas-y, reprends.');
      }
      if (h.players.get(this.me)?.act?.target !== '@service') {
        call = '';
        return;
      }
      if (ph) return;
      if (h.lock.h >= h.lock.z && call !== 'now') {
        call = 'now';
        this.line(NPC, 'MAINTENANT !');
      } else if (h.lock.h >= h.lock.z - 0.15 && !call) {
        call = 'soon';
        this.line(NPC, 'Doucement… doucement…');
      }
    });
  }

  /** Au cadran : tourner jusqu'à ce que le joueur, au van, ait fait trouver les trois nombres. */
  *crack(): Script {
    const h = this.h;
    while (h.cracked < DIAL_STEPS) {
      if (!this.reads) {
        this.dial = null;
        yield () => this.reads;
        continue;
      }
      this.dial ??= 'sweep';
      yield () => h.cracked >= DIAL_STEPS || !this.reads;
    }
    this.dial = null;
  }

  private walkStep(dt: number) {
    const p = this.h.players.get(NPC);
    if (!p) return;
    const next = this.route[0];
    if (!next) {
      if (p.m) this.h.onPos(NPC, p.x, p.y, p.a, 0, 0);
      return;
    }
    const dx = next[0] - p.x,
      dy = next[1] - p.y;
    const d = Math.hypot(dx, dy);
    const step = this.speed * dt;
    const a = d > 0.001 ? Math.atan2(dy, dx) : p.a;
    if (d <= step) {
      this.route.shift();
      this.h.onPos(NPC, next[0], next[1], a, this.route.length ? 1 : 0, 0);
    } else this.h.onPos(NPC, p.x + (dx / d) * step, p.y + (dy / d) * step, a, 1, 0);
  }

  private sweepStep(dt: number) {
    if (this.dial !== 'sweep' || !this.reads) return;
    this.dialAcc += dt * SWEEP;
    while (this.dialAcc >= 1) {
      this.dialAcc--;
      this.h.onDial(NPC, (this.h.dialV + 1) % DIAL_SIZE);
    }
  }
}

/** Identifiant du complice (un seul par scène pour l'instant). */
export const NPC = 'npc:lulu';

/** Scènes, par plan d'entraînement (TUTO_STAGES[…].level). */
const SCRIPTS: Record<string, (s: Scene) => Script> = {
  tuto_technicien: techScene,
  tuto_guetteur: guardScene,
  tuto_hacker: hackerScene,
  entrainement: runnerScene,
  tuto_duo: duoScene,
};

/**
 * Complices ajoutés au casse au lancement de la scène : Lulu, la Coureuse, de rôle en rôle ; quand le joueur
 * est le Coureur, elle passe au van (`van`), sans poste : elle voit toute la sécurité.
 */
export function sceneCast(key: string): { id: string; name: string; look: number; color: number; post?: 'runner'; van?: boolean }[] {
  if (!SCRIPTS[key]) return [];
  return key === 'entrainement' ? [{ id: NPC, name: 'Lulu', look: 2, color: 5, van: true }] : [{ id: NPC, name: 'Lulu', look: 2, color: 5, post: 'runner' }];
}

// ── Technicien : « Le passe-muraille » ─────────────────────
// Plan tuto_technicien : entrée (13, 15), laser du hall rangée 11, grille (7, 7) sans levier (elle s'ouvre
// depuis le van), laser du coffre rangée 5, coffre (12-13, 2-3).
function* techScene(s: Scene): Script {
  const h = s.h;
  const w = h.world;
  const hall = w.lasers.find((l) => l.y1 > BY0 + 8)!;
  const front = w.lasers.find((l) => l.y1 < BY0 + 8)!;
  const gate = w.gates[0];
  const off = (l: typeof hall) => !w.laserState(l, h.t, h.dyn).on;
  const powered = (l: typeof hall) => (h.powers[l.o.id] ?? 0) > h.t;
  const end = (l: typeof hall): Pt => [l.x1 + 0.6, l.y1];

  // La porte de service
  yield* s.say('Ce soir, t’es mon Technicien. Moi je cours, je vole… mais les lasers, je les vois pas.');
  s.setGoal(
    0,
    'Ouvrir la porte de service',
    'Descendez du van [E]. Devant la porte, maintenez [E] : une goupille monte. Relâchez au « Maintenant ! » de Lulu.',
    'Tu sens rien, c’est normal : maintiens E, et lâche quand je crie « maintenant ». Et si je dis stop, tu lâches tout.',
  );
  s.listenLock();
  yield* s.say('Au programme : un coffre, un diamant, et toi. La porte est verrouillée… c’est ton rayon.');
  yield* s.until(() => !s.inVan || !h.todo.has('service'));
  if (h.todo.has('service')) {
    s.line(NPC, 'Enfin l’air frais ! La serrure, là. Toi tu soulèves les goupilles, moi j’écoute : tu lâches quand je crie « maintenant ».');
    yield* s.until(() => !h.todo.has('service'));
  }
  yield* s.say('Joli. Après toi… Non, après moi.');

  // Le laser du hall
  s.setCheckpoint(13.5, 13.5);
  yield* s.walk([13.5, 14.5], [13.5, 12.8]);
  if (!off(hall)) {
    s.setGoal(
      1,
      'Couper le laser du hall',
      'À la pince : au bout du laser, contre le mur, [E] ouvre le boîtier ; coupez le fil que désigne le schéma de Lulu. Ou au van : clic dessus.',
      'Le laser part du mur, à gauche ou à droite. Colle-toi au mur, E pour ouvrir le boîtier… et touche pas le rayon !',
      end(hall),
    );
    s.line(NPC, 'Wow, stop. Mon petit doigt me dit qu’il y a un laser, là. Je vois rien, moi.');
    // Boîtier ouvert : Lulu lit son schéma à la radio (il s'affiche dans le panneau du joueur).
    let opened = false;
    s.watch(() => {
      const open = h.box?.by === s.me;
      if (open && !opened) s.line(NPC, 'Ouvert ? Je te lis mon schéma à la radio. Prends les règles dans l’ordre : la première qui colle à tes fils te dit lequel couper.');
      opened = open;
    });
    yield* s.until(() => off(hall));
    s.line(NPC, powered(hall) ? 'Il s’éteint ! J’y vais !' : 'Coupé pour de bon ? T’es un artiste.');
  }

  // La grille : pas de levier, elle s'ouvre avec le pouvoir du van.
  yield* s.walk([7.5, 9.2]);
  if (!w.gateOpen(gate, h.dyn)) {
    s.setGoal(
      2,
      'Ouvrir la grille depuis le van',
      `Remontez au van ([E] sur le trottoir), puis clic sur la grille : ouverte ${POWER_TIME.gate} s, le temps que Lulu passe.`,
      'Le van, c’est sur le trottoir : E pour remonter. Après, un clic sur la grille et je me faufile.',
    );
    s.line(NPC, s.inVan ? 'Une grille. Fermée, évidemment. Un petit clic de ta part ?' : 'Une grille. Fermée, évidemment. Ça, ça s’ouvre d’un clic depuis le van, non ?');
    yield* s.until(() => w.gateOpen(gate, h.dyn));
    s.line(NPC, 'Sésame !');
  }
  yield* s.walk([7.5, 6.4]);

  // Le laser du coffre
  if (!off(front)) {
    const pince = h.laserCuts > 0;
    s.setGoal(
      3,
      'Couper le laser du coffre',
      pince ? 'Au van : clic sur le laser, dès que votre pouvoir est rechargé. Ou la pince, sur le terrain.' : 'Plus de pince : au van, clic sur le laser dès que votre pouvoir est rechargé.',
      'Ton pouvoir se recharge : regarde la jauge en bas. Dès qu’il est prêt, un clic sur le laser et je fonce.',
    );
    s.line(NPC, pince ? 'Encore un laser ! Ils les collectionnent, ici.' : 'Encore un laser ! Et ta pince, c’est une coupe par casse. Un clic dessus quand ton pouvoir est prêt.');
    yield* s.until(() => off(front));
    s.line(NPC, 'Go, go, go !');
  }
  yield* s.walk([7.5, 4.5], [13, 4.5]);

  // Le cadran
  yield* s.say('Le cadran. Moi je tourne, toi tu écoutes : je sens rien, t’es mes oreilles.');
  s.setGoal(4, 'Remonter au van', 'Seul le van lit les vibrations du coffre : [E] sur le trottoir.');
  yield* s.until(() => s.inVan);
  s.setGoal(
    4,
    'Guider Lulu au cadran',
    'La courbe monte près du bon nombre. [Espace] : « Stop ! », [←] [→] : un cran, [Espace] : « Valide ! »',
    'Attends que la courbe touche le plafond, « C’est ici ! ». Là, tu me dis stop. Et un cran de trop, tu me le dis aussi.',
  );
  yield* s.say('Je tourne… Dis-moi stop quand ça vibre fort.');
  yield* s.crack();
  yield* s.say('Ouvert ! Le Tech, je t’adore.');

  // La sortie : chaque obstacle a sa consigne (le pouvoir se recharge entre deux).
  h.onAct(NPC, 'diamond');
  const ready = 'dès que votre pouvoir est rechargé (jauge en bas).';
  const wait = 'Pas de panique, je t’attends. Un clic dès que ton pouvoir est prêt.';
  s.setGoal(5, 'Faire sortir Lulu', 'Elle revient vers le van : ouvrez-lui la voie depuis le van.');
  yield* s.say('Le caillou est à nous. On rentre !');
  yield* s.walk([7.5, 4.5]);
  if (!off(front)) {
    s.setGoal(5, 'Couper le laser du coffre pour Lulu', `Au van : clic sur le laser, ${ready}`, wait);
    s.line(NPC, 'Le laser, encore, s’il te plaît !');
    yield* s.until(() => off(front));
  }
  yield* s.walk([7.5, 6.4]);
  if (!w.gateOpen(gate, h.dyn)) {
    s.setGoal(5, 'Rouvrir la grille pour Lulu', `Au van : clic sur la grille, ${ready}`, wait);
    s.line(NPC, 'La grille s’est refermée ! Tu me la rouvres ?');
    yield* s.until(() => w.gateOpen(gate, h.dyn));
  }
  yield* s.walk([7.5, 9.2]);
  if (!off(hall)) {
    yield* s.walk([13.5, 10.2]);
    s.setGoal(5, 'Couper le laser du hall pour Lulu', `Au van : clic sur le laser, ${ready}`, wait);
    s.line(NPC, 'Et celui du hall, tant qu’on y est ?');
    yield* s.until(() => off(hall));
  }
  s.setGoal(5, 'Faire sortir Lulu', 'La voie est libre : elle file au van.');
  yield* s.walk([13.5, 14.5]);
  s.line(NPC, 'Le Tech… t’es embauché. Demain soir, je t’essaie à un autre poste.');
  // Sur le trottoir, le diamant est à l'abri : le casse est réussi.
  yield* s.walk([13.5, 16.5]);
}

// ── Guetteur : « L'Œil » ────────────────────────────────────
// Plan tuto_guetteur : entrée (13, 15) gardée par un garde qui la regarde (13, 12) ; salle de gauche, le garde
// qui a la clé du coffre, face à sa porte (4, 6) ; salle de droite, le coffre et une sentinelle qui lui fait face,
// dos à sa porte (23, 6) ; recoin en bas à droite du hall (24-26, 12-14), hors de vue de tous les gardes.
function* guardScene(s: Scene): Script {
  const h = s.h;
  const w = h.world;
  const [keyGuard, sentinel, door] = w.guards.map((g) => g.o.id);
  const turned = (gid: string) => (h.powers[gid] ?? 0) > h.t || !!h.dyn.ko[gid];
  const at = (gid: string): Pt => {
    const g = w.guards.find((x) => x.o.id === gid)!;
    const p = w.guardPose(g, h.t, h.dyn);
    return [p.x, p.y];
  };
  const body = () => h.items.find((i) => i.id === 'body:' + sentinel);
  const [nx, ny] = P(25.5, 13.5);
  const hidden = () => {
    const b = body();
    return !!b && !b.c && b.x >= nx - 1.5 && b.x <= nx + 1.5 && b.y >= ny - 1.5 && b.y <= ny + 1.5;
  };

  // Le guet : le garde de l'entrée regarde la porte, Lulu passe quand il a le dos tourné.
  yield* s.say('Deuxième soir ! Ce coup-ci, t’es l’Œil : toi, tu vois les gardes ; moi, je les évite… avec ton aide.');
  s.setGoal(
    0,
    'Faire tourner le garde de l’entrée',
    `Au van : clic sur son écho rouge, il regarde derrière lui ${POWER_TIME.guard} s. Lulu file à ce moment-là.`,
    'Clique sur le garde de l’entrée, l’écho rouge juste derrière la porte. Trois secondes de dos, c’est tout ce qu’il me faut.',
    at(door),
  );
  s.line(NPC, 'Le garde de l’entrée regarde pile la porte. Tu le fais tourner ? Je file dès qu’il a le dos tourné.');
  yield* s.until(() => turned(door));
  s.line(NPC, 'Go !');
  yield* s.run([13.5, 14.2], [10, 11], [8, 9]);
  yield* s.say('Personne ne m’a vue. Merci, l’Œil.');

  // La clé : le garde de la salle de gauche l'a dans sa poche.
  s.setCheckpoint(6.5, 9);
  s.setGoal(
    1,
    'Faire les poches du garde de gauche',
    `Descendez du van [E] : vous êtes déguisé. Face au garde, tout près, maintenez [E] ${BARATIN_TIME} s.`,
    'Déguisé, tu peux lui parler en face. E maintenu, et pendant qu’il cause, tu lui fais les poches.',
    at(keyGuard),
  );
  yield* s.say('Le coffre est fermé à clé. Et la clé est dans la poche du garde de la salle de gauche.');
  s.line(NPC, 'Descends, t’es déguisé : va lui faire la causette.');
  yield* s.walk([6.5, 8.2]);
  const key = () => h.items.find((i) => i.k === 'vaultkey');
  yield* s.until(() => !!key() || !h.todo.has('key'));
  if (h.todo.has('key')) {
    // Pas sous le nez du garde : le Guetteur le retourne depuis le van, Lulu se glisse dans son dos.
    if (!h.dyn.ko[keyGuard]) {
      s.setGoal(
        1,
        'Faire tourner le garde de gauche',
        'Remontez au van ([E] sur le trottoir), puis clic sur son écho : Lulu se glisse dans son dos pour prendre la clé.',
        'Remonte au van et clique sur le garde de gauche. Trois secondes de dos, et la clé est à nous.',
        at(keyGuard),
      );
      s.line(NPC, 'La clé est par terre ! Mais je vais pas la ramasser sous son nez. Remonte au van et fais-le tourner : je me glisse dans son dos.');
      yield* s.until(() => turned(keyGuard));
      s.line(NPC, 'J’y vais !');
    }
    const k = key()!;
    yield* s.go([P(4.5, 6.5), [k.x, k.y]], true);
    h.onAct(NPC, 'vaultkey');
    yield* s.go([P(4.5, 6.5), P(6.5, 8.2)], true);
    yield* s.say('Dans la poche. La mienne, cette fois.');
  }

  // La sentinelle : assommée, puis neutralisée avant qu'elle ne se relève.
  s.setCheckpoint(19, 9);
  yield* s.walk([20, 8.5]);
  yield* s.say('Le coffre est dans la salle de droite… avec un garde planté devant, qui lui tourne autour.');
  let first = true;
  while (h.neutralized === 0) {
    if (!h.dyn.ko[sentinel]) {
      s.setGoal(
        2,
        'Assommer la sentinelle',
        'Salle de droite (descendez du van si besoin) : dans son dos, tout près, [E]. Il tombe aussitôt.',
        'Il tourne le dos à la porte : approche-toi par derrière, et E. Sans bruit.',
        at(sentinel),
      );
      s.line(NPC, first ? 'Passe dans son dos : un petit coup sur la nuque, et il fait dodo.' : 'Il se réveille ! Recommence, par derrière.');
      first = false;
      yield* s.until(() => !!h.dyn.ko[sentinel] || h.neutralized > 0);
    }
    if (h.neutralized > 0) break;
    s.setGoal(
      2,
      'Neutraliser la sentinelle',
      `Il se relève dans ${STUN_TIME} s : sur lui, maintenez [R] ${NEUTRALIZE_TIME} s, et il ne se relève plus. Une seule fois par casse.`,
      'Vite, maintiens R sur lui, avant qu’il se réveille !',
      at(sentinel),
    );
    s.line(NPC, 'Il dort ! Mais pas longtemps : R maintenu, et il fait sa nuit complète.');
    yield* s.until(() => !h.dyn.ko[sentinel] || h.neutralized > 0);
  }
  yield* s.say('Pour de bon. Paix à son képi.');

  // Le corps : un garde qui le voit, c'est l'alerte générale.
  s.setGoal(3, 'Cacher le corps dans le recoin', '[E] sur le corps pour le porter, puis [G] dans le recoin, en bas à droite du hall.', 'Le recoin, en bas à droite du hall : personne n’y passe. E pour porter, G pour poser.', [nx, ny]);
  s.line(NPC, 'Un garde qui voit un corps, c’est l’alerte générale. Planque-le dans le recoin, en bas à droite.');
  yield* s.until(hidden);
  yield* s.say('Nickel. Personne ne le trouvera avant lundi.');

  // Le retour : l'équipe a besoin de ses yeux ; Lulu ouvre le coffre et prend le diamant.
  s.setGoal(4, 'Remonter au van', 'Sortez sur le trottoir, les mains vides, puis [E].', 'Le van, c’est dehors : sur le trottoir, E. Il me faut tes yeux pour sortir.');
  s.line(NPC, 'Remonte au van : il me faut tes yeux pour sortir. Moi, je m’occupe du coffre.');
  yield* s.walk([23.5, 7.5], [23.5, 6.5], [23, 4.6]);
  while (h.combo && h.cracked < DIAL_STEPS) {
    yield* s.pause(1.2);
    h.onDial(NPC, h.combo[h.cracked]);
    h.onCrack(NPC);
  }
  h.onAct(NPC, 'diamond');
  yield* s.say('Clic, clic… clic ! Le caillou est à nous.');
  yield* s.walk([23.5, 6.5], [20, 9], [16, 10]);
  yield* s.until(() => s.inVan);

  // La sortie : le garde de l'entrée, encore (même chapitre que le retour au van).
  s.setGoal(4, 'Faire tourner le garde de l’entrée', 'Au van : clic sur son écho, et Lulu file avec le diamant.', 'Comme tout à l’heure : clic sur le garde de l’entrée, et je file.', at(door));
  s.line(NPC, 'Dernier obstacle : le garde de l’entrée. Tu me refais le coup ?');
  yield* s.until(() => turned(door));
  s.line(NPC, 'L’Œil… t’es un chef. Demain soir : les caméras.');
  // Sur le trottoir, le diamant est à l'abri : le casse est réussi.
  yield* s.run([13.5, 13.8], [13.5, 16.5]);
}

// ── Hacker : « Écran total » ────────────────────────────────
// Plan tuto_hacker : local technique à gauche (console (3, 8), porte (7, 8)) ; grille de la salle du coffre (22, 5)
// et son terminal (24, 6) sous une caméra fixe (27, 6) qui regarde vers l'ouest ; angle mort juste sous elle.
function* hackerScene(s: Scene): Script {
  const h = s.h;
  const w = h.world;
  const cam = w.cams[0].o.id;
  const gate = w.gates[0];
  const term = w.terminals[0];
  const plugged = () => !!h.players.get(s.me)?.plug;
  const camOff = () => (h.powers[cam] ?? 0) > h.t;
  const open = () => w.gateOpen(gate, h.dyn);
  const con = w.consoles[0];

  // Le local technique : au van, le réseau vidéo est isolé.
  yield* s.say('Troisième soir. Lulu, pour vous servir : ce soir, les caméras, c’est toi.');
  s.setGoal(
    0,
    'Se brancher à la console',
    'Descendez du van [E] et entrez dans le local technique, à gauche du hall : [E] devant la console.',
    'Le réseau vidéo est isolé : depuis le van, tu ne peux rien couper. Local technique, à gauche, E sur la console.',
    [con.x + 0.5, con.y + 0.5],
  );
  s.line(NPC, 'Mauvaise nouvelle : ici, le réseau vidéo est isolé. Depuis le van, tu ne coupes rien. Faut aller te brancher au local technique.');
  yield* s.until(plugged);
  s.setCheckpoint(4.5, 9.5);
  yield* s.say('Branché ! Maintenant tu vois tout ce que voient les caméras.');

  // L'alarme du coffre : c'est le travail du Hacker, à la console.
  if (h.todo.has('alarm')) {
    s.setGoal(1, 'Couper l’alarme du coffre', `Panneau de la console : « Couper l’alarme du coffre », puis restez branché ${ALARM_CUT} s.`, 'Le panneau de la console, à gauche de l’écran : « Couper l’alarme du coffre ». Et tu bouges plus.');
    s.line(NPC, 'D’abord, l’alarme du coffre. Tant qu’elle est armée, j’y touche pas.');
    yield* s.until(() => !h.todo.has('alarm'));
    yield* s.say('Alarme coupée. Le coffre est tout à nous… enfin presque.');
  }

  // La caméra : Lulu file dans son angle mort pendant qu'elle est coupée.
  yield* s.walk([13.5, 14.5], [16, 10]);
  if (!camOff()) {
    s.setGoal(2, 'Couper la caméra pour Lulu', 'Branché : touche [1], puis clic sur la caméra, en haut à droite. Éteinte 5 s.', 'Touche 1, puis un clic sur la caméra. Cinq secondes de noir, et je suis passée.', [w.cams[0].ox, w.cams[0].oy]);
    s.line(NPC, 'La caméra du fond filme la grille du coffre. Coupe-la : je file me planquer juste en dessous, c’est son angle mort.');
    yield* s.until(camOff);
    s.line(NPC, 'Go !');
  }
  yield* s.run([22, 9.5], [26.2, 8.6]);
  yield* s.say('Sous la caméra, elle me voit pas. Magique.');

  // Pour de bon : le Hacker doit aller au terminal, en plein dans son champ.
  const destroyed = () => (h.powers[cam] ?? 0) >= FOREVER;
  if (!destroyed() && h.camKills > 0) {
    s.setGoal(
      3,
      'Détruire la caméra',
      `Attendez la recharge (${CONSOLE_COOLDOWN} s), touche [2], puis clic sur la caméra : éteinte pour tout le casse.`,
      'Toujours branché : touche 2, puis clic sur la caméra. Une seule destruction par casse, c’est le moment.',
      [w.cams[0].ox, w.cams[0].oy],
    );
    s.line(NPC, 'Toi, tu vas devoir pirater le terminal, pile sous son nez. Détruis-la pour de bon : touche 2.');
    yield* s.until(destroyed);
    yield* s.say('Plus de caméra. Rideau.');
  }

  // Le terminal : il ouvre la grille de la salle du coffre.
  s.setGoal(4, 'Pirater le terminal', 'Débranchez-vous (éloignez-vous de la console), puis maintenez [E] devant le terminal, en haut à droite du hall.', 'Le terminal, à côté de la grille. E maintenu, et elle s’ouvre.', [term.x + 0.5, term.y + 0.5]);
  s.line(NPC, 'Maintenant, le terminal, à côté de la grille. Pirate-le, elle s’ouvre.');
  yield* s.until(open);
  s.line(NPC, 'Sésame ! J’y vais.');
  yield* s.run([22.5, 5.5], [22.5, 4.5], [13, 4.6]);
  while (h.combo && h.cracked < DIAL_STEPS) {
    yield* s.pause(1.2);
    h.onDial(NPC, h.combo[h.cracked]);
    h.onCrack(NPC);
  }
  h.onAct(NPC, 'diamond');
  yield* s.say('Clic, clic… clic ! Le caillou est à nous.');
  yield* s.walk([22.5, 4.4]);

  // La sortie : la grille s'est refermée entre-temps ?
  if (!open()) {
    s.setGoal(5, 'Rouvrir la grille pour Lulu', 'Pirater le terminal à nouveau : maintenez [E] devant lui.', 'Le terminal, encore : E maintenu, et je sors.', [term.x + 0.5, term.y + 0.5]);
    s.line(NPC, 'La grille s’est refermée ! Tu me refais le coup du terminal ?');
    yield* s.until(open);
  } else s.setGoal(5, 'Faire sortir Lulu', 'La voie est libre : elle file au van.');
  s.line(NPC, 'Le Hacker… t’es un génie. Demain soir, on inverse les rôles.');
  // Sur le trottoir, le diamant est à l'abri : le casse est réussi.
  yield* s.run([22.5, 6.5], [16, 10], [13.5, 14.5], [13.5, 16.5]);
}

// ── Coureur : « À l'aveugle » ───────────────────────────────
// Plan entrainement : salle de gauche (porte (4, 11)), le tableau (5, 9) sous une caméra (5, 5) qui regarde vers
// le sud ; au-delà de la porte (9, 11), deux couloirs séparés par un mur ; laser vertical (15, 6-7) dans le couloir
// du haut ; sentinelle (21, 6) devant la porte de la salle du coffre (21, 5). Lulu est au van : le joueur ne voit
// ni la caméra ni le laser, elle les coupe quand il s'en approche. Sortie par la grille (10, 5), levier (8, 4) à l'intérieur.
function* runnerScene(s: Scene): Script {
  const h = s.h;
  const w = h.world;
  const cam = w.cams[0];
  const laser = w.lasers[0];
  const sentinel = w.guards[0].o.id;
  const painting = h.items.find((i) => i.k === 'valuable')!;
  const me = () => h.players.get(s.me);
  const ready = () => (h.operators.get(NPC)?.cd ?? 0) <= h.t;

  /** Lulu surveille un piège : « stop » quand le joueur arrive dessus, puis elle le coupe et donne le feu vert. */
  const guard = (id: string, isOn: () => boolean, near: (x: number, y: number) => boolean, stop: string) => {
    let warnAt = -1;
    let waitSaid = false;
    s.watch(() => {
      const p = me();
      if (!p || p.st !== 0 || !isOn() || !near(p.x, p.y)) {
        warnAt = -1;
        waitSaid = false;
        return;
      }
      if (warnAt < 0) {
        warnAt = h.t;
        s.line(NPC, stop);
        return;
      }
      if (h.t - warnAt < 1) return;
      if (!ready()) {
        if (!waitSaid) s.line(NPC, 'Attends… mon pouvoir se recharge. Toujours pas bouger !');
        waitSaid = true;
        return;
      }
      h.onPower(NPC, id);
      s.line(NPC, 'Coupé ! Go, go, go !');
      warnAt = -1;
    });
  };
  // La caméra du tableau : quand le joueur arrive à la porte de la salle, depuis le hall.
  const door = P(4.5, 11.5);
  guard(
    cam.o.id,
    () => w.camState(cam, h.t, h.dyn).on,
    (x, y) => y >= BY0 + 11 && Math.hypot(x - door[0], y - door[1]) < 2.2,
    'Stop ! Une caméra filme le tableau, juste derrière cette porte. Bouge pas, je la coupe…',
  );
  // Le laser du couloir du haut (seulement dans ce couloir : pas à travers les murs).
  guard(
    laser.o.id,
    () => w.laserState(laser, h.t, h.dyn).on,
    (x, y) => y >= BY0 + 6 && y < BY0 + 8 && distToSegment(x, y, laser.x1, laser.y1, laser.x2, laser.y2) < 3.5,
    'Stop ! Laser juste devant toi. Tu le vois pas, moi si. Bouge pas…',
  );

  // Le tableau
  s.setCheckpoint(6.5, 13.5);
  yield* s.say('Quatrième soir : on inverse. C’est toi qui cours, moi je suis au van. Je vois tout ce que tu vois pas.');
  s.setGoal(
    0,
    'Voler le tableau',
    'Salle de gauche : attendez le feu vert de Lulu à la porte, puis [E] devant le tableau.',
    'La salle de gauche, en bas. Arrête-toi à la porte : je coupe la caméra, et tu prends le tableau.',
    [painting.x, painting.y],
  );
  yield* s.say('Caméras, lasers : pour toi, ils n’existent pas. Pour moi, si. Alors quand je dis stop, tu stoppes.');
  yield* s.until(() => me()?.carry === painting.id || painting.sec);
  // Au van
  if (!painting.sec) {
    s.setGoal(1, 'Mettre le tableau au van', 'Sortez du bâtiment avec le tableau : il est à l’abri dès que vous êtes dehors.', 'Dehors, par l’entrée du bas. Dès que t’es sur le trottoir, il est à nous.');
    s.line(NPC, 'Joli coup. Maintenant, dehors : le tableau n’est à nous qu’une fois sur le trottoir.');
    yield* s.until(() => painting.sec);
  }
  yield* s.say('Cent cinquante mille. On continue ? Le vrai morceau, c’est le coffre.');

  // La sentinelle : le sifflet l'attire, le joueur passe par le couloir du haut.
  const lured = () => (h.dyn.lures[sentinel] ?? []).some((l) => l[1] > h.t);
  s.setCheckpoint(10.5, 9.5);
  s.setGoal(
    2,
    'Attirer la sentinelle au sifflet',
    'Porte de droite du hall, puis le couloir du bas vers la droite, caché par le mur : [C] pour siffler.',
    'Une sentinelle garde la salle du coffre. Couloir du bas, cache-toi derrière le mur, et siffle : C.',
    P(15.5, 9.5),
  );
  s.line(NPC, 'Une sentinelle garde la porte du coffre. Va dans le couloir du bas, caché par le mur, et siffle : elle viendra voir.');
  yield* s.until(lured);
  s.line(NPC, 'Elle arrive ! File par le couloir du haut, maintenant !');

  // Le laser : Lulu le coupe (voir la surveillance), le joueur file jusqu'à la salle du coffre.
  s.setGoal(3, 'Passer par le couloir du haut', 'Remontez par la gauche, puis le couloir du haut jusqu’à la porte du coffre. Au « stop » de Lulu, arrêtez-vous.', 'Elle est revenue ? Resiffle, et file plus vite par le haut.', P(21.5, 5.5));
  yield* s.until(() => (me()?.y ?? 99) < BY0 + 5);
  s.setCheckpoint(9.5, 3.5);
  yield* s.say('T’es dans la salle du coffre. Personne ne t’a vu. La classe.');

  // Le cadran : le joueur tourne, Lulu lit les vibrations au van.
  s.setGoal(4, 'Ouvrir le coffre au cadran', '[E] au coffre, ← → pour tourner, [Espace] pour valider quand Lulu le dit.', 'Tourne doucement et écoute-moi : plus je dis chaud, plus t’es près. Au « valide », Espace.', [w.vault.x + 1, w.vault.y + 1]);
  s.line(NPC, 'Le cadran. Toi tu tournes, moi je lis les vibrations. Je te dis quand valider.');
  const WORDS = ['Froid…', 'Tiède…', 'Chaud !', 'Brûlant !', 'STOP ! Valide !'];
  let last = -1;
  let lastV = h.dialV;
  let saidAt = 0;
  let cracked = h.cracked;
  s.watch(() => {
    if (!h.combo || h.cracked >= DIAL_STEPS) return;
    if (h.cracked !== cracked) {
      cracked = h.cracked;
      last = -1;
      s.line(NPC, 'Clic ! Un de plus. Continue, pareil.');
      saidAt = h.t;
      return;
    }
    if (h.dialV === lastV) return;
    lastV = h.dialV;
    const sig = dialSignal(h.dialV, h.combo[h.cracked]);
    const lvl = sig >= 1 ? 4 : sig >= 0.6 ? 3 : sig >= 0.3 ? 2 : sig >= 0.05 ? 1 : 0;
    // Au pic, tout de suite ; sinon, pas plus d'une réplique par seconde.
    if (lvl === last || (lvl < 4 && h.t - saidAt < 1)) return;
    s.line(NPC, lvl < last && last >= 2 ? 'Tu t’éloignes ! Reviens en arrière.' : WORDS[lvl]);
    last = lvl;
    saidAt = h.t;
  });
  yield* s.until(() => h.dyn.vaultOpen);
  yield* s.say('Ouvert ! Prends le caillou, et on se casse.');

  // La fuite : la sentinelle est revenue devant la porte ; on sort par la grille de gauche, ouverte de l'intérieur.
  const lever = w.levers[0];
  s.setGoal(
    5,
    'Ramener le diamant au van',
    '[E] sur le diamant. La sentinelle garde la porte : tirez le levier ([E]) à gauche dans la salle, sortez par la grille, puis redescendez par la gauche jusqu’au trottoir.',
    'Pas par la porte, elle t’attend ! Le levier, à gauche dans la salle du coffre : E, et la grille s’ouvre.',
    [lever.ix, lever.iy],
  );
  s.line(NPC, 'La sentinelle est revenue devant la porte. Sors par la grille de gauche : le levier est juste à côté, dans la salle.');
  yield* s.until(() => h.done !== 0);
}

// ── Dernier rôle : « Le chef d'orchestre » ─────────────────
// Plan tuto_duo : seul au van (on change de poste avec Tab), Lulu sur le terrain. Caméra au-dessus de la porte
// (13, 7) qui regarde l'entrée (13, 15) ; salle du coffre par la porte (8, 7), laser rangée 5 devant le coffre.
function* duoScene(s: Scene): Script {
  const h = s.h;
  const w = h.world;
  const cam = w.cams[0];
  const laser = w.lasers[0];
  const post = () => h.operators.get(s.me)?.info.post;
  const camOff = () => !w.camState(cam, h.t, h.dyn).on;
  const off = () => !w.laserState(laser, h.t, h.dyn).on;
  const laserSpot: Pt = [BX0 + 8.5, laser.y1];
  const patience = `Ta recharge est la même pour tous tes postes : ${POWER_COOLDOWN} s entre deux pouvoirs. Patience, et clic dès qu’elle est prête.`;

  // La caméra : en Technicien, on ne la voit même pas ; il faut passer Hacker.
  yield* s.say('Dernier soir. On n’est que deux : toi au van, moi dedans. Alors tu vas tenir tous les postes.');
  s.setGoal(
    0,
    'Passer Hacker et couper la caméra',
    'Au van, [Tab] jusqu’au Hacker (ou son jeton 📡, en bas à gauche), puis clic sur la caméra, au-dessus de la porte.',
    'Tab jusqu’au Hacker, ou clique sur son jeton, en bas à gauche. Ensuite, clic sur la caméra.',
    [cam.ox, cam.oy],
  );
  s.line(NPC, 'Une caméra filme l’entrée. En Technicien, tu la vois même pas : passe Hacker, avec Tab.');
  yield* s.until(() => post() === 'hacker' || camOff());
  if (!camOff()) {
    s.line(NPC, 'Te voilà Hacker. Tu la vois, maintenant ? Coupe-la, et je file.');
    yield* s.until(camOff);
  }
  s.line(NPC, 'Go !');
  yield* s.run([13.5, 14], [13.5, 10.5], [8.5, 8.6], [8.5, 6.4]);

  // Le laser : repasser Technicien (et attendre la recharge, commune à tous les postes).
  if (!off()) {
    s.setGoal(1, 'Repasser Technicien et couper le laser', 'Au van, [Tab] jusqu’au Technicien, puis clic sur le laser, devant le coffre.', patience, laserSpot);
    s.line(NPC, 'Un laser devant le coffre. Là, c’est le Technicien qu’il me faut : Tab, et clic dessus.');
    yield* s.until(off);
    s.line(NPC, 'Coupé ! J’y vais.');
  }
  yield* s.run([8.5, 4.5], [13, 4.5]);

  // Le cadran : seul le Technicien lit les vibrations.
  s.setGoal(
    2,
    'Guider Lulu au cadran',
    'Restez Technicien : lui seul lit les vibrations. [Espace] « Stop ! », [←] [→] un cran, [Espace] « Valide ! »',
    'Si le capteur a disparu, c’est que t’es plus Technicien : Tab. Au plafond de la courbe, stop.',
  );
  yield* s.say('Le cadran. Reste Technicien : c’est le seul qui voit les vibrations.');
  yield* s.crack();
  h.onAct(NPC, 'diamond');
  yield* s.say('Ouvert ! Le caillou est à nous. Plus qu’à sortir.');

  // La sortie : le laser (Technicien), puis la caméra (Hacker).
  yield* s.walk([8.5, 4.4]);
  if (!off()) {
    s.setGoal(3, 'Couper le laser pour Lulu', 'En Technicien : clic sur le laser, dès que votre pouvoir est prêt.', patience, laserSpot);
    s.line(NPC, 'Le laser, encore. Technicien, clic.');
    yield* s.until(off);
  }
  yield* s.walk([8.5, 6.4], [8.5, 8.6]);
  if (!camOff()) {
    s.setGoal(3, 'Couper la caméra pour Lulu', 'Repassez Hacker ([Tab]), puis clic sur la caméra, dès que votre pouvoir est prêt.', patience, [cam.ox, cam.oy]);
    s.line(NPC, 'Et la caméra. Repasse Hacker, et coupe-la quand tu peux.');
    yield* s.until(camOff);
  }
  s.line(NPC, 'Le chef d’orchestre… Bienvenue dans l’équipe. Le gros coup, on le fera avec tes amis.');
  // Sur le trottoir, le diamant est à l'abri : le casse est réussi.
  yield* s.run([13.5, 10.5], [13.5, 14], [13.5, 16.5]);
}
