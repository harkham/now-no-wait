// Messages échangés entre clients et serveur (JSON sur WebSocket).
import type { ContractPost, Features, StageKey } from './crew';
import type { VehicleId } from './cosmetics';
import type { EveningId, EveningPick } from './evenings';
import type { SeasonId } from './season';
import type { WeatherId } from './weather';
import type { GearId } from './gear';
import type { AlertCause, AlertLevel, FeatId, VaultWay } from './rules';
import type { EditOp, Patch } from './edit';
import type { Post } from './roles';
import type { Requirement, Skill, TalentId } from './talents';
import type { Dyn, Emp, Level } from './types';

export type Phase = 'lobby' | 'design' | 'heist' | 'results' | 'final';

/** Signal posé sur le plan : un point (ici), ou un ordre (stop, fonce, danger). */
export type PingKind = 'here' | 'stop' | 'go' | 'danger';
export const PING_KINDS: PingKind[] = ['here', 'stop', 'go', 'danger'];

/** « game » : partie en équipe sur un niveau tout prêt ; « atelier » : création de plans. */
export type RoomKind = 'game' | 'atelier';

export interface Settings {
  designTime: number;
  /** durée du casse en secondes ; 0 : sans chrono (seule valeur hors dev) */
  heistTime: number;
  budget: number;
  /** 1 : mode Expert (toute faute fait rater le casse), 0 : Normal */
  expert: number;
  /** 1 : tableau (tracés sur le plan pendant le casse), 0 : sans tableau */
  board: number;
}

export interface PlayerInfo {
  id: string;
  name: string;
  look: number;
  /** couleur choisie (indice dans PLAYER_COLORS), unique dans la salle */
  color: number;
  host: boolean;
  online: boolean;
  ready: boolean;
  /** dégaines débloquées (les `looks` premières) */
  looks: number;
  /** mode développeur : tout est débloqué */
  dev: boolean;
  /** poste choisi au salon */
  post: Post;
  /** niveau de chaque poste (d'après son XP) */
  talents: Record<Post, number>;
  /** gadget emporté au prochain casse (un talent `gadget` de son poste) ; absent : le plus haut débloqué */
  gadget?: TalentId;
}

/** Plan en cours d'édition dans l'Atelier. */
export interface PlanPub {
  name: string;
  /** version validée par un test réussi (-1 si aucune) */
  validated: number;
  version: number;
  testers: string[];
}

/** Niveau jouable : « preset:<clé> » (plan tout prêt) ou « plan:<id> » (sauvegardé depuis l'Atelier). */
export interface CatalogEntry {
  key: string;
  name: string;
  author?: string;
  /** rang dans la campagne (1 = premier bâtiment) */
  n?: number;
  /** spécialistes exigés */
  req?: Requirement;
  /** gros coup : mise de chaque cambrioleur */
  stake?: number;
  /** campagne : ce que ce bâtiment apprend */
  intro?: string;
  /** hors campagne : ce qu'est ce bâtiment (casse d'initiation, banc d'essai) */
  note?: string;
  /** défis du bâtiment (shared/rules.ts) */
  feats?: FeatId[];
  /** météo du bâtiment (shared/weather.ts) ; absente : la nuit */
  weather?: WeatherId;
  /** saison du bâtiment (shared/season.ts) ; absente : l'été */
  season?: SeasonId;
  /** soirée du bâtiment (shared/evenings.ts) ; absente : soirée normale */
  evening?: EveningId;
  /** exigences non remplies par l'équipe actuelle */
  locked?: boolean;
  /** campagne : pas encore débloqué par l'hôte (réussir le précédent l'ouvre) ; il ne se choisit pas */
  closed?: boolean;
  /** plan de l'Atelier que ce joueur peut supprimer (son auteur, ou le mode développeur) */
  mine?: boolean;
}

export interface RoomState {
  code: string;
  kind: RoomKind;
  /** entraînement guidé, joué seul */
  tutorial: boolean;
  phase: Phase;
  round: number;
  settings: Settings;
  players: PlayerInfo[];
  phaseEndsAt: number;
  /** niveau choisi par l'hôte pour la prochaine manche */
  levelKey: string;
  levelName: string;
  /** butin cumulé de l'équipe */
  score: number;
  /** nom de l'équipe, choisi par l'hôte (vide : « L'équipe ») */
  crew: string;
  /** peinture du van de l'équipe (shared/cosmetics.ts) */
  van: string;
  /** véhicule de l'équipe (shared/cosmetics.ts) */
  vehicle: VehicleId;
  /** mode développeur : météo, saison et soirée forcées par l'hôte pour le prochain casse (absentes : celles du plan) */
  override?: { weather?: WeatherId; season?: SeasonId; evening?: EveningPick };
  plan: PlanPub;
  catalog: CatalogEntry[];
  history: RoundResult[];
}

export interface HeistPlayerInfo {
  id: string;
  name: string;
  look: number;
  color: number;
  post?: Post;
  /** niveau du joueur à son poste (talents actifs) */
  lvl?: number;
  /** gadget emporté (un seul par casse, voir shared/talents.ts) */
  gadget?: TalentId;
  /** matériel du marché noir qu'il emporte (un de chaque) */
  gear?: GearId[];
}

export interface HeistInfo {
  id: string;
  mode: 'real' | 'test';
  level: Level;
  /** nom du bâtiment cambriolé */
  levelName: string;
  startAt: number;
  duration: number;
  /** cambrioleurs dans le bâtiment (le Coureur) */
  players: HeistPlayerInfo[];
  /** opérateurs restés au van */
  operators: HeistPlayerInfo[];
  role: 'robber' | 'operator' | 'spectator';
  version: number;
  /** couches de sécurité visibles par joueur (voir shared/roles.ts) */
  layers: Record<string, number>;
  /** consignes d'entraînement : zone [x0, y0, x1, y1] (cases, bornes incluses), texte et poste visé (tous si absent) */
  hints?: [number, number, number, number, string, Post?][];
  /** mécaniques d'équipe actives sur ce bâtiment */
  features?: Features;
  /** révision de la composition (qui est au van, qui est sur le terrain) */
  rev?: number;
  /** casse en chaîne : toutes les étapes du bâtiment, dans l'ordre (les restantes sont dans le snapshot) */
  stages?: StageKey[];
  /** partie en équipe (un Coureur et des opérateurs, ou un opérateur seul à l'entraînement) : les règles des postes s'appliquent */
  crew?: boolean;
  /** entraînement : rôle en cours (indice dans TUTO_STAGES, voir shared/tutorial.ts) */
  tuto?: number;
  /** entraînement : casse en pause depuis cette heure serveur (ms), le temps de lire une fiche */
  pz?: number;
  /** moins de 4 joueurs : chacun peut changer de poste en cours de casse */
  swap?: boolean;
  /** mode Expert : toute faute fait rater le casse */
  expert?: boolean;
  /** tableau : tracés sur le plan, pour toute l'équipe (absent : pas de tableau dans cette partie) */
  board?: Stroke[];
  /** lampe torche (de nuit) : à l'intérieur, chacun ne voit bien que devant lui */
  torch?: boolean;
  /** météo du casse, fixée par le plan (shared/weather.ts) ; absente : la nuit */
  weather?: WeatherId;
  /** soirée de ce casse (pluie, panne de courant, garde zélé) */
  evening?: EveningId;
  /** averses de ce casse, selon la saison : fenêtres [début, fin] en secondes (voir shared/season.ts) */
  showers?: [number, number][];
  /** couleur du van de l'équipe */
  van?: string;
  /** véhicule de l'équipe (shared/cosmetics.ts) ; absent : le fourgon */
  vehicle?: VehicleId;
}

/** Tableau : un tracé sur le plan (coordonnées en cases, à plat : x0, y0, x1, y1…). */
export interface Stroke {
  id: string;
  /** auteur */
  by: string;
  /** trait à main levée, flèche (deux points), texte (un point) */
  k: 'line' | 'arrow' | 'text';
  pts: number[];
  text?: string;
}

export type DrawOp = { k: 'add'; s: Stroke } | { k: 'del'; id: string } | { k: 'clear' };

export interface PSnap {
  id: string;
  x: number;
  y: number;
  a: number;
  m: number;
  s: number;
  st: number;
  c: string | null;
  e: number;
  act: { target: string; p: number } | null;
  rt: number;
  on: boolean;
  /** fin du Sprint et du Fantôme (0 : pas encore utilisé) */
  /** fin du Sprint, du Fantôme et du Passe-muraille (0 : pas encore utilisé) */
  sk: [number, number, number];
  /** Leurre : crédibilité du déguisement (0 à 1), -1 sans déguisement */
  dg: number;
  /** Uniforme volé : déguisé en garde */
  un?: boolean;
  /** console du local technique à laquelle le joueur est branché ('' sinon) */
  pl: string;
  /** travail en cours à la console : couper l'alarme du coffre */
  jb?: { k: ConsoleJob; p: number } | null;
}

/** Travaux à la console du local technique. */
export type ConsoleJob = 'alarm';

export interface ISnap {
  id: string;
  /** « body » : garde assommé, qu'on peut porter (identifiant « body:<garde> ») */
  /** « vaultkey » : clé du coffre tombée d'un garde assommé, à ramasser */
  /** « drill », « charge » : outils (perceuse, charge explosive) ; « card » : badge tombé d'un garde (type : sa couleur) */
  k: 'diamond' | 'valuable' | 'body' | 'vaultkey' | 'drill' | 'charge' | 'card';
  type: number;
  x: number;
  y: number;
  c: string | null;
  sec: boolean;
}

export interface HeistSnap {
  t: number;
  p: PSnap[];
  items: ISnap[];
  ch: boolean[];
  lev: Record<string, boolean>;
  term: Record<string, number>;
  vault: number;
  vo: boolean;
  keys: number[];
  kc: string[];
  unl: string[];
  emps: Emp[];
  alarms: [number, number][];
  loot: { d: boolean; v: number };
  /** arrivée de la police (coffre percé, ou alerte), 0 avant */
  esc: number;
  /** paliers d'alerte (règles avancées) : palier, fin de la méfiance */
  al?: [AlertLevel, number];
  /** charge explosive posée : où, et quand elle saute */
  bomb?: { x: number; y: number; at: number };
  /** qui a la clé du chef (règles avancées) */
  vk?: string;
  done: number;
  /** pouvoirs actifs : dispositif → fin de l'effet */
  pw: Record<string, number>;
  /** recharge des opérateurs : joueur → instant où le pouvoir est de nouveau prêt */
  cd: Record<string, number>;
  /** opérateurs au van */
  van: string[];
  /** couches de sécurité visibles par joueur (elles changent quand on entre ou qu'on se branche) */
  ly: Record<string, number>;
  /** gardes arrêtés */
  stops: Dyn['stops'];
  /** détours des gardes attirés par un sifflet */
  lures?: Dyn['lures'];
  /** caméras que le Hacker peut encore détruire */
  kill: number;
  /** lasers que le Technicien peut encore couper à la pince */
  pince: number;
  /** coffre à cadran : nombres trouvés, position du cadran, quelqu'un devant le cadran, vibration captée ; null sans cadran */
  dial: { n: number; v: number; at: boolean; sig: number } | null;
  /** gardes à terre (assommés ou neutralisés) */
  ko: string[];
  /** gardes assommés : garde → heure du réveil */
  stun: Record<string, number>;
  /** gardes dont les poches sont vides (fouillés, baratinés jusqu'au bout, ou assommés par le Guetteur) */
  pk?: string[];
  /** heure du dernier assommage de chaque garde à terre (le coup à deux : neutraliser vite) */
  sa?: Record<string, number>;
  /** gardes neutralisés pour de bon par le Guetteur */
  nz: number;
  /** baratins lancés par le Guetteur */
  bz?: number;
  /** coups de sifflet donnés par le Coureur */
  wh?: number;
  /** casse en chaîne : étapes restantes, brouillages de la police restants (le porteur de la clé reste secret) */
  todo?: StageKey[];
  jam?: number;
  /** gardes endormis (talent Somnifère) : garde → heure du réveil */
  zz?: Record<string, number>;
  /** relève de la garde : fenêtres où les rondes accélèrent */
  rush?: [number, number][];
  /** fumigènes, gardes soudoyés, matériel qui reste à chacun, leurres posés (marché noir) */
  smk?: Dyn['smokes'];
  brb?: Record<string, number>;
  kit?: Record<string, GearId[]>;
  dco?: { x: number; y: number; at: number }[];
  /** talents à usage unique déjà utilisés dans ce casse */
  once?: TalentId[];
  /** trous percés et vitres découpées (gadgets) */
  holes?: [number, number][];
  /** Boîte de dérivation : circuit inversé jusqu'à cette heure */
  jct?: [number, number];
  /** porte de service verrouillée */
  sealed?: boolean;
  /**
   * serrure de la porte de service, tant qu'elle est fermée : goupilles calées, hauteur et bas de la zone de calage
   * de la goupille en cours (0 à 1), Technicien en train de la soulever, ronde (0 : aucune, 1 : en approche, 2 : elle passe)
   */
  lock?: { n: number; h: number; z: number; on: boolean; pat: 0 | 1 | 2; need: number };
  /** contrats des opérateurs : [fait, objectif] */
  ct?: Partial<Record<ContractPost, [number, number]>>;
  /** entraînement en scène */
  sc?: SceneSnap;
}

export type HeistEvent =
  | { k: 'arrest'; id: string; by: string; x: number; y: number }
  | { k: 'free'; id: string; by: string }
  | { k: 'respawn'; id: string; x: number; y: number }
  | { k: 'pick'; id: string; item: string; kind: string }
  | { k: 'dropped'; id: string; item: string; x: number; y: number }
  | { k: 'vault'; by: string; how?: VaultWay; silent?: boolean }
  | { k: 'secure'; id: string; item: string; kind: string }
  | { k: 'key'; id: string; color: number }
  | { k: 'unlock'; id: string; door: string }
  | { k: 'lever'; id: string; lever: string; on: boolean }
  | { k: 'hack'; id: string; terminal: string }
  | { k: 'emp'; id: string; x: number; y: number }
  | { k: 'whistle'; id: string; x: number; y: number; guards: string[] }
  | { k: 'power'; id: string; target: string; kind: string; until: number }
  | { k: 'skill'; id: string; skill: Skill; until: number }
  | { k: 'switch'; id: string; field: boolean }
  | { k: 'post'; id: string; post: Post }
  | { k: 'plug'; id: string; on: boolean }
  | { k: 'baratin'; id: string; guard: string }
  | { k: 'unmask'; id: string }
  | { k: 'cut'; id: string; laser: string }
  | { k: 'wedge'; id: string; gate: string }
  | { k: 'destroy'; id: string; target: string }
  | { k: 'crack'; id: string; ok: boolean; done: boolean }
  | { k: 'takedown'; id: string; guard: string; key: boolean; kill: boolean; card?: number; guards?: string[] }
  | { k: 'wake'; guard: string }
  | { k: 'body'; guard: string; body: string }
  | { k: 'stage'; id: string; stage: StageKey }
  /** goupille relâchée : calée, trop tôt (retombée) ou trop tard (sautée, avec celle d'avant) ; `n` : goupilles calées */
  | { k: 'pin'; id: string; r: 'set' | 'low' | 'high'; n: number }
  /** ronde dans la rue : en approche (1), elle passe (2), partie (0) */
  | { k: 'patrol'; ph: 0 | 1 | 2 }
  /** le Technicien a été vu à la serrure par la ronde : toutes les goupilles retombent */
  | { k: 'spotted'; id: string }
  | { k: 'pocket'; id: string; guard: string; key: boolean; card?: number }
  /** fouille d'un garde à terre par le Guetteur (même forme que les poches faites au baratin) */
  /** règles avancées : palier d'alerte franchi (0 : retour au calme) et sa cause */
  | { k: 'alert'; lvl: AlertLevel; cause?: AlertCause }
  /** un garde du binôme ne répond plus à la radio : son partenaire part voir */
  | { k: 'radio'; guard: string; partner: string }
  /** le chien a flairé une piste et la remonte */
  | { k: 'bark'; guard: string; x: number; y: number }
  /** un employé ou l'opérateur vidéo (par une caméra) a repéré quelqu'un : les gardes alentour viennent voir */
  | { k: 'spot'; id: string; by: string; guards: string[] }
  /** par l'échelle et la verrière : descendu dans le bâtiment, ou remonté dehors */
  | { k: 'rope'; id: string; down: boolean; x: number; y: number }
  /** perceuse : un bruit, les gardes alentour viennent voir */
  | { k: 'noise'; x: number; y: number; guards: string[] }
  /** charge explosive posée, puis l'explosion (ceux qui sont trop près sont arrêtés) */
  | { k: 'plant'; id: string; at: number }
  | { k: 'boom'; x: number; y: number; hit: string[] }
  /** à l'alerte, les renforts se lèvent */
  | { k: 'reinforce'; guards: string[] }
  | { k: 'contract'; post: ContractPost }
  | { k: 'jam'; id: string; until: number }
  | { k: 'blackout'; id: string; until: number }
  | { k: 'short'; id: string; ch: number; until: number }
  | { k: 'sleep'; id: string; guard: string; until: number }
  /** gadgets : faux appel radio (le garde envoyé, ou aucun), prise pirate, boîte de dérivation, badge cloné, trou percé ou vitre découpée */
  | { k: 'dispatch'; id: string; x: number; y: number; guard: string | null }
  | { k: 'tap'; id: string; target: string }
  | { k: 'junction'; id: string; ch: number; until: number }
  | { k: 'clone'; id: string; door: string }
  | { k: 'hole'; id: string; x: number; y: number; glass: boolean; guards: string[] }
  | { k: 'uniform'; id: string; guard: string }
  /** matériel du marché noir : utilisé (là où est le joueur), le leurre qui sonne, l'effet du départ */
  | { k: 'gear'; id: string; g: GearId; x: number; y: number }
  | { k: 'decoy'; id: string; x: number; y: number; guards: string[] }
  | { k: 'end'; success: boolean }
  | { k: 'deny'; id: string; msg: string }
  /** entraînement en scène : réplique d'un complice joué par le serveur */
  | { k: 'say'; id: string; text: string };

/** Entraînement en scène : ce que le joueur dit au complice installé au cadran. */
export type SceneCall = 'stop' | 'left' | 'right' | 'ok';

/** Entraînement en scène : chapitre en cours, objectif du moment et coup de pouce. */
export interface SceneSnap {
  /** chapitre (indice dans `scene.chapters` du rôle) */
  ch: number;
  goal: string;
  how: string;
  /** coup de pouce, donné quand le joueur tarde */
  hint?: string;
  /** complice au cadran : il tourne, ou il attend un cran ou « Valide ! » */
  dial?: 'sweep' | 'hold';
  /** endroit à signaler sur le plan, en coordonnées du monde */
  spot?: [number, number];
}

export interface PlayerStats {
  arrests: number;
  frees: number;
  secured: number;
  emps: number;
  dist: number;
  hacks: number;
  /** arrestations par une menace que le joueur ne pouvait pas voir */
  blind: number;
  /** pouvoirs d'opérateur utilisés */
  powers: number;
  /** temps passé à chaque poste (s) : l'XP de la mission se partage d'après lui */
  posts: Partial<Record<Post, number>>;
}

export interface Replay {
  dt: number;
  ids: string[];
  /** frames[f] = [x, y, st, carry(0/1/2)] × joueurs */
  frames: number[][];
  events: [number, HeistEvent][];
}

export interface HeistResult {
  success: boolean;
  time: number;
  diamond: boolean;
  valuables: number;
  vaultOpened: boolean;
  /** un garde a découvert un corps : casse raté */
  body?: boolean;
  /** mode Expert : faute qui a fait rater le casse (arrestation, Leurre démasqué) */
  cause?: 'arrest' | 'unmask';
  /** casse joué en mode Expert (butin majoré) */
  expert?: boolean;
  diamondTouched: boolean;
  /** la police est arrivée avant que le diamant soit au van */
  police?: boolean;
  /** contrats d'opérateurs remplis */
  contracts?: ContractPost[];
  /** complices encore dans le bâtiment quand le van démarre */
  left?: number;
  /** arrestations prises en charge par le Bon avocat (sans frais) */
  lawyered?: number;
  /** règles avancées : palier d'alerte le plus haut atteint, façon d'ouvrir le coffre, défis réussis */
  alert?: AlertLevel;
  vaultHow?: VaultWay;
  feats?: FeatId[];
  arrests: number;
  stats: Record<string, PlayerStats>;
  replay: Replay;
  /** soirée de ce casse (shared/evenings.ts), pour la rediffusion */
  evening?: EveningId;
}

export interface ScoreLine {
  label: string;
  amount: number;
  detail?: string;
}

export interface RoundResult {
  round: number;
  levelName: string;
  heist: HeistResult;
  lines: ScoreLine[];
  total: number;
  /** rôles de la manche (voir shared/roles.ts) */
  layers: Record<string, number>;
  /** niveau joué, pour la rediffusion (vide dans l'historique du salon) */
  level: Level | null;
  names: Record<string, { name: string; look: number; color: number; post?: Post }>;
  /** XP gagnée par chaque joueur (absent à l'entraînement) */
  xp?: Record<string, XpGain[]>;
}

/** XP gagnée à un poste pendant la manche, et celle qu'il avait avant. */
export interface XpGain {
  post: Post;
  xp: number;
  before: number;
}

export type C2S =
  | { t: 'hello'; session: string; profile?: string; name: string; look: number; color?: number; room?: string; create?: boolean; atelier?: boolean; tutorial?: boolean; dev?: boolean }
  | { t: 'name'; name: string }
  /** l'hôte nomme l'équipe */
  | { t: 'crew'; name: string }
  /** l'hôte choisit la peinture du van (parmi les siennes) */
  | { t: 'van'; id: string }
  /** l'hôte choisit le véhicule de l'équipe (parmi les siens) */
  | { t: 'vehicle'; id: string }
  | { t: 'look'; look: number }
  | { t: 'color'; color: number }
  | { t: 'post'; post: Post }
  | { t: 'skill'; skill: Skill }
  | { t: 'settings'; settings: Partial<Settings> }
  | { t: 'start' }
  | { t: 'edit'; op: EditOp; opId: number }
  | { t: 'preset'; key: string }
  | { t: 'pick'; key: string }
  | { t: 'save'; name: string }
  | { t: 'delplan'; key: string }
  | { t: 'cursor'; x: number; y: number; tool: string }
  | { t: 'ready'; ready: boolean }
  | { t: 'test'; action: 'start' | 'join' | 'leave' }
  | { t: 'pos'; x: number; y: number; a: number; m: number; s: number; d?: number }
  | { t: 'switch' }
  | { t: 'dial'; v: number }
  | { t: 'crack' }
  | { t: 'destroy'; target: string }
  | { t: 'console'; k: ConsoleJob | 'jam' | 'blackout' }
  /** talents à usage unique, depuis le van : court-circuit (un dispositif et tout son circuit), somnifère (un garde) */
  | { t: 'short'; target: string }
  | { t: 'sleep'; target: string }
  /** gadgets du van et de la console ; au salon, le gadget emporté (null : le plus haut débloqué) */
  | { t: 'dispatch'; x: number; y: number }
  | { t: 'tap'; target: string }
  | { t: 'junction'; target: string }
  | { t: 'clone'; target: string }
  | { t: 'gadget'; id: TalentId | null }
  /** mode développeur (hôte) : forcer la météo, la saison ou la soirée du prochain casse (null : celle du plan) */
  | { t: 'override'; weather?: WeatherId | null; season?: SeasonId | null; evening?: EveningPick | null }
  /** matériel du marché noir à déclencher (fumigène, leurre sonore) */
  | { t: 'gear'; id: GearId }
  | { t: 'act'; target: string | null }
  | { t: 'drop' }
  | { t: 'emp' }
  | { t: 'whistle' }
  | { t: 'power'; target: string }
  | { t: 'caught'; by: string }
  /** repéré par un employé ou une caméra (règles avancées) : pas d'arrestation, l'alerte */
  | { t: 'spot'; by: string }
  | { t: 'ping'; c: number }
  | { t: 'mark'; x: number; y: number; k?: PingKind }
  /** compte à rebours partagé : « 3, 2, 1, maintenant ! » chez toute l'équipe */
  | { t: 'count' }
  | { t: 'draw'; op: DrawOp }
  | { t: 'next' }
  | { t: 'finish' }
  | { t: 'restart' }
  | { t: 'tpause'; on: boolean }
  | { t: 'call'; k: SceneCall }
  /** entraînement, mode développeur : aller directement à un rôle (indice dans TUTO_STAGES) */
  | { t: 'tstage'; stage: number }
  | { t: 'lobby' }
  | { t: 'leave' };

export type S2C =
  | { t: 'welcome'; you: string; room: RoomState }
  | { t: 'room'; room: RoomState }
  | { t: 'error'; msg: string; fatal?: boolean }
  | { t: 'toast'; msg: string; kind?: 'info' | 'warn' | 'good' | 'bad' }
  | { t: 'level'; level: Level; version: number }
  | { t: 'patch'; patch: Patch; version: number; by: string; opId?: number }
  | { t: 'reject'; opId: number; msg: string }
  | { t: 'cursor'; id: string; x: number; y: number; tool: string }
  | { t: 'heist'; info: HeistInfo }
  | { t: 'snap'; h: string; s: HeistSnap }
  | { t: 'hev'; h: string; ev: HeistEvent }
  | { t: 'hend'; h: string; result: HeistResult; mode: 'real' | 'test'; validated: boolean }
  | { t: 'hpause'; h: string; startAt: number; pz?: number }
  | { t: 'pong'; c: number; s: number }
  | { t: 'mark'; id: string; x: number; y: number; k?: PingKind }
  /** compte à rebours lancé par `id` : « maintenant ! » à l'heure serveur `at` (ms) */
  | { t: 'count'; id: string; at: number }
  | { t: 'draw'; h: string; op: DrawOp }
  | { t: 'round'; result: RoundResult };
