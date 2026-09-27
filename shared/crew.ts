// Mécaniques d'équipe : « van ou terrain », Leurre déguisé, local technique, pince,
// coffre à combinaison et radio des gardes. Données partagées client / serveur.
import { GUARD_FOV, LASER_CUTS } from './constants';
import { ALL_LAYERS, LAYER, POST_LAYER, postLayers, RUNNER, type Post } from './roles';

/** Mécaniques actives sur un bâtiment (introduites progressivement dans la campagne). */
export interface Features {
  /** coffre à cadran : le Coureur tourne le cadran, le van voit les vibrations du mécanisme */
  dial: boolean;
  /** radio : repéré par un garde, un bluff de la centrale peut vous sauver */
  radio: boolean;
  /** les opérateurs peuvent quitter le van et entrer dans le bâtiment */
  field: boolean;
  /** local technique : les caméras ne se coupent plus depuis le van, mais depuis la console */
  console: boolean;
  /** casse en chaîne : des étapes tenues chacune par un poste, et un contrat par opérateur */
  chain: boolean;
}

export const NO_FEATURES: Features = { dial: false, radio: false, field: false, console: false, chain: false };

// ── Casse en chaîne ─────────────────────────────────────────

/**
 * Étapes qui verrouillent le casse, chacune confiée à un poste : la porte de service (Technicien),
 * l'alarme du coffre coupée depuis la console (Hacker), la clé du coffre dans la poche d'un garde (Guetteur).
 */
export type StageKey = 'service' | 'alarm' | 'key';
export const STAGE_OWNER: Record<StageKey, Post> = { service: 'tech', alarm: 'hacker', key: 'guard' };
export const STAGE_TEXT: Record<StageKey, string> = {
  service: 'Crocheter la porte de service',
  alarm: 'Couper l’alarme du coffre (console)',
  key: 'Subtiliser la clé du coffre 🔑',
};

/**
 * Étapes d'un casse : seulement celles dont le responsable est dans l'équipe (et qui ont un sens sur ce
 * bâtiment). Seul le responsable peut la faire.
 */
export function chainStages(posts: (Post | undefined)[], level: { guards: number; consoles: number }): StageKey[] {
  const out: StageKey[] = [];
  if (posts.includes('tech')) out.push('service');
  if (posts.includes('hacker') && level.consoles > 0) out.push('alarm');
  if (posts.includes('guard') && level.guards > 0) out.push('key');
  return out;
}

/** Porteur de la clé du coffre : le garde désigné par le plan, sinon un garde tiré au hasard (personne ne sait lequel). */
export function keyGuardOf(guards: { id: string; key?: boolean }[], rnd: () => number = Math.random): string {
  return (guards.find((g) => g.key) ?? guards[Math.floor(rnd() * guards.length)])?.id ?? '';
}

/** Contrats personnels des opérateurs : un objectif secondaire payé, pour remplir les temps morts. */
export type ContractPost = 'guard' | 'hacker' | 'tech';
export const CONTRACT_TEXT: Record<ContractPost, (need: number) => string> = {
  guard: (n) => `Faire les poches de ${n} garde${n > 1 ? 's' : ''} (baratin complet)`,
  hacker: () => 'Copier les fichiers du serveur (console)',
  tech: (n) => `Couper ${n} laser${n > 1 ? 's' : ''} à la pince`,
};

export const CONTRACT_LABEL: Record<ContractPost, string> = { guard: 'du Guetteur', hacker: 'du Hacker', tech: 'du Technicien' };

/** Contrats de l'équipe et objectif de chacun, d'après les postes présents et le bâtiment. */
export function crewContracts(posts: (Post | undefined)[], level: { guards: number; consoles: number; lasers: number }): Partial<Record<ContractPost, number>> {
  const out: Partial<Record<ContractPost, number>> = {};
  if (posts.includes('guard') && level.guards > 0) out.guard = Math.min(2, level.guards);
  if (posts.includes('hacker') && level.consoles > 0) out.hacker = 1;
  if (posts.includes('tech') && level.lasers > 0) out.tech = Math.min(LASER_CUTS, level.lasers);
  return out;
}

// ── Terrain ─────────────────────────────────────────────────

export interface CrewMember {
  id: string;
  post?: Post;
  /** au van (opérateur) ou dans le bâtiment */
  field: boolean;
  /** branché à la console du local technique */
  plugged?: boolean;
}

/**
 * Couches de sécurité visibles par chacun. Au van : la couche de son poste (plus celles qu'aucun
 * autre opérateur au van ne couvre). Sur le terrain, chacun voit les gardes qui sont devant lui (un
 * spécialiste voit aussi sa couche dans son champ de vision) ; branché à la console, toutes les caméras.
 */
export function crewLayers(crew: CrewMember[], share = true): Record<string, number> {
  if (crew.length <= 1 && share) return Object.fromEntries(crew.map((c) => [c.id, ALL_LAYERS]));
  const van = crew.filter((c) => !c.field).map((c) => ({ id: c.id, post: c.post ?? 'guard' }));
  const out = postLayers(van, share);
  for (const c of crew) {
    if (!c.field) continue;
    const own = RUNNER | (!c.post || c.post === 'runner' ? 0 : POST_LAYER[c.post]);
    out[c.id] = own | (c.plugged ? LAYER.CAMERAS : 0);
  }
  return out;
}

// ── Coffre à cadran ─────────────────────────────────────────

/** Graduations du cadran (0 à 99) et nombres de la combinaison. */
export const DIAL_SIZE = 100;
export const DIAL_STEPS = 3;

/** Combinaison : trois nombres bien espacés sur le cadran. */
export function makeCombination(rnd: () => number = Math.random): number[] {
  for (;;) {
    const c = Array.from({ length: DIAL_STEPS }, () => Math.floor(rnd() * DIAL_SIZE));
    if (c.every((a, i) => c.every((b, k) => i === k || dialDistance(a, b) >= 15))) return c;
  }
}

/** Écart entre deux graduations, en faisant le tour du cadran. */
export function dialDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % DIAL_SIZE;
  return Math.min(d, DIAL_SIZE - d);
}

/** Vibration captée (0 à 1) : un pic net sur le bon nombre, qui s'élargit en approchant. */
export function dialSignal(value: number, target: number): number {
  const d = dialDistance(value, target);
  if (d === 0) return 1;
  return Math.max(0, 1 - d / 14) ** 2 * 0.75;
}

// ── Radio des gardes ────────────────────────────────────────

export const CALLSIGNS = ['Faucon', 'Castor', 'Blaireau', 'Loutre', 'Sanglier', 'Mouflon', 'Chamois', 'Lynx', 'Héron', 'Belette'];
const RESPONSES = [
  'Les mouettes volent bas',
  'Tonton est à la pêche',
  'Le café est froid',
  'La marée monte à minuit',
  'Mamie a perdu son dentier',
  'Le poulet est dans le four',
  'Il pleut sur Brest',
  'La chèvre a mangé la clé',
  'Le facteur sonne deux fois',
  'Les carottes sont cuites',
];

export interface RadioBook {
  /** indicatif de chaque garde (id → indicatif) */
  calls: Record<string, string>;
  /** carnet de codes : indicatif → réponse attendue (tous les indicatifs, pas seulement ceux du bâtiment) */
  book: [string, string][];
}

export function makeRadio(guardIds: string[], rnd: () => number = Math.random): RadioBook {
  const signs = shuffle([...CALLSIGNS], rnd);
  const answers = shuffle([...RESPONSES], rnd);
  const calls: Record<string, string> = {};
  guardIds.forEach((id, i) => (calls[id] = `${signs[i % signs.length]} ${1 + Math.floor(rnd() * 9)}`));
  const book: [string, string][] = signs.map((s, i) => [s, answers[i]]);
  return { calls, book: book.sort((a, b) => a[0].localeCompare(b[0])) };
}

/** Réponse attendue pour l'indicatif d'un garde (« Faucon 3 » → réponse de « Faucon »). */
export function radioAnswer(radio: RadioBook, guardId: string): string {
  const sign = (radio.calls[guardId] ?? '').split(' ')[0];
  return radio.book.find(([s]) => s === sign)?.[1] ?? '';
}

// ── Assommer ────────────────────────────────────────────────

/** Le point (x, y) est-il dans le dos du garde (hors de son champ de vision) ? */
export function behindGuard(pose: { x: number; y: number; a: number }, x: number, y: number): boolean {
  let d = Math.atan2(y - pose.y, x - pose.x) - pose.a;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.abs(d) > GUARD_FOV / 2 + 0.25;
}

// ── Leurre ──────────────────────────────────────────────────

export const DISGUISES = [
  { name: 'Mamie Josette', dress: '#d86aa8', hair: '#e8e2da' },
  { name: 'Femme de ménage', dress: '#5a8fd8', hair: '#6b4a2a' },
  { name: 'Touriste égaré', dress: '#f2a93b', hair: '#2b2118' },
  { name: 'Livreur de pizza', dress: '#d8453a', hair: '#1c1c1c' },
] as const;

/** Déguisement d'un joueur : tiré de son identifiant, stable pendant la partie. */
export function disguiseOf(id: string): number {
  let hsh = 7;
  for (let i = 0; i < id.length; i++) hsh = (hsh * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(hsh) % DISGUISES.length;
}

/** Répliques du Leurre pendant qu'il baratine, par déguisement. */
export const BARATIN_LINES: string[][] = [
  ['Jeune homme, les toilettes ?', 'Vous avez de beaux yeux, vous savez…', 'De mon temps, les gardiens portaient la moustache !', 'Vous connaissez mon petit-fils Kévin ?'],
  ['Pardon, je passe la serpillière…', 'Levez les pieds, monsieur !', 'Qui a encore renversé du café ici ?', 'Vous avez vu mon seau bleu ?'],
  ['Where is ze Joconde, please ?', 'Photo ? Photo avec vous ?', 'C’est ici, le musée du fromage ?', 'Very nice uniform, very nice !'],
  ['Une quatre fromages pour Gérard ?', 'C’est bien le 3e étage ?', 'Le client a dit « porte du fond »…', 'Elle est encore chaude, hein !'],
];

/** Répliques des gardes baratinés. */
export const GUARD_REPLIES = ['Euh… madame ?', 'Je… je suis en service…', 'Ah bon ? Vraiment ?', 'Hmm hmm…', 'Vous ne devriez pas être là…'];

function shuffle<T>(a: T[], rnd: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
