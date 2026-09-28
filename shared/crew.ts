// Mécaniques d'équipe : « van ou terrain », Leurre déguisé, local technique, pince,
// coffre à combinaison, assommer. Données partagées client / serveur.
import { GUARD_FOV, LASER_CUTS } from './constants';
import { ALL_LAYERS, LAYER, POST_LAYER, postLayers, RUNNER, type Post } from './roles';

/** Mécaniques actives sur un bâtiment (introduites progressivement dans la campagne). */
export interface Features {
  /** coffre à cadran : le Coureur tourne le cadran, le van voit les vibrations du mécanisme */
  dial: boolean;
  /** les opérateurs peuvent quitter le van et entrer dans le bâtiment */
  field: boolean;
  /** local technique : les caméras ne se coupent plus depuis le van, mais depuis la console */
  console: boolean;
  /** casse en chaîne : des étapes tenues chacune par un poste, et un contrat par opérateur */
  chain: boolean;
}

export const NO_FEATURES: Features = { dial: false, field: false, console: false, chain: false };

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
export type ContractPost = 'guard' | 'tech';
export const CONTRACT_TEXT: Record<ContractPost, (need: number) => string> = {
  guard: (n) => `Faire les poches de ${n} garde${n > 1 ? 's' : ''} (baratin complet)`,
  tech: (n) => `Couper ${n} laser${n > 1 ? 's' : ''} à la pince`,
};

export const CONTRACT_LABEL: Record<ContractPost, string> = { guard: 'du Guetteur', tech: 'du Technicien' };

/** Contrats de l'équipe et objectif de chacun, d'après les postes présents et le bâtiment. */
export function crewContracts(posts: (Post | undefined)[], level: { guards: number; consoles: number; lasers: number }): Partial<Record<ContractPost, number>> {
  const out: Partial<Record<ContractPost, number>> = {};
  if (posts.includes('guard') && level.guards > 0) out.guard = Math.min(2, level.guards);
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

// ── Serrure de la porte de service ──────────────────────────
// Le Technicien soulève les goupilles une à une ([E] maintenu) sans rien sentir : ses coéquipiers, au
// stéthoscope, voient la goupille monter et lui disent quand relâcher. Seul, on ne peut pas y arriver.

/** Goupilles à caler, temps pour qu'une goupille monte de bas en haut (s), hauteur de la zone de calage (0 à 1). */
export const LOCK_PINS = 4;
export const PIN_RISE = 4;
export const PIN_ZONE = 0.18;

/** Bas de la zone de calage d'une goupille, tiré à chaque essai (on ne la retrouve pas par tâtonnement). */
export function pinZone(rnd: () => number = Math.random): number {
  return 0.3 + rnd() * (0.92 - PIN_ZONE - 0.3);
}

/** Goupille relâchée à la hauteur `h` : calée, trop tôt (elle retombe) ou trop tard (elle saute, et celle d'avant aussi). */
export function pinRelease(h: number, zone: number): 'set' | 'low' | 'high' {
  return h < zone ? 'low' : h <= zone + PIN_ZONE ? 'set' : 'high';
}

/**
 * Ronde dans la rue, tant que la porte est fermée : premier passage après le début du crochetage, puis
 * régulièrement (s). Seuls les coéquipiers la voient venir (`PATROL_WARN`) ; pendant qu'elle passe
 * (`PATROL_PASS`), un Technicien qui touche la serrure est vu et toutes les goupilles retombent.
 */
export const PATROL_FIRST = 7;
export const PATROL_GAP: [number, number] = [12, 20];
export const PATROL_WARN = 3;
export const PATROL_PASS = 3.5;

// ── Boîtier du laser (pince du Technicien) ──────────────────
// Le Technicien ouvre le boîtier de l'émetteur et voit les fils ; ses coéquipiers ont le schéma du modèle
// (tiré à chaque casse) et lui disent lequel couper. Seul, on n'a jamais les deux moitiés.

export type WireColor = 'rouge' | 'bleu' | 'jaune' | 'blanc' | 'noir';
export const WIRE_COLORS: WireColor[] = ['rouge', 'bleu', 'jaune', 'blanc', 'noir'];
/** Un fil du boîtier : sa couleur, rayé ou non (du haut vers le bas). */
export interface Wire {
  c: WireColor;
  s: boolean;
}
type WireCond = { k: 'many' | 'none' | 'top' | 'bottom'; c: WireColor } | { k: 'striped' } | { k: 'count'; n: number };
type WireCut = { k: 'nth'; n: number } | { k: 'lastOf'; c: WireColor } | { k: 'striped' } | { k: 'last' };
/** Ligne du schéma : si la condition est remplie (null : « sinon »), le fil à couper. */
export interface WireRule {
  if: WireCond | null;
  cut: WireCut;
}

/** Mauvais fil coupé : alarme (s), et le boîtier est à refaire. */
export const WIRE_ALARM = 6;

const pick = <T>(a: readonly T[], rnd: () => number): T => a[Math.floor(rnd() * a.length)];

/** Boîtier : 4 ou 5 fils, dont quelques-uns rayés. */
export function makeWires(rnd: () => number = Math.random): Wire[] {
  return Array.from({ length: 4 + Math.floor(rnd() * 2) }, () => ({ c: pick(WIRE_COLORS, rnd), s: rnd() < 0.25 }));
}

/** Schéma du modèle : trois règles, lues dans l'ordre, puis « sinon ». Chaque fil désigné existe forcément. */
export function makeWireRules(rnd: () => number = Math.random): WireRule[] {
  const nth = (): WireCut => ({ k: 'nth', n: 1 + Math.floor(rnd() * 4) });
  const rules: WireRule[] = [];
  const kinds = ['many', 'none', 'top', 'bottom', 'striped', 'count'] as const;
  const used = new Set<string>();
  while (rules.length < 3) {
    const k = pick(kinds, rnd);
    const c = pick(WIRE_COLORS, rnd);
    const cond: WireCond = k === 'striped' ? { k } : k === 'count' ? { k, n: 4 + Math.floor(rnd() * 2) } : { k, c };
    const tag = JSON.stringify(cond);
    if (used.has(tag)) continue;
    used.add(tag);
    // La couleur de la condition existe (plusieurs, en haut, en bas) : « le dernier fil de cette couleur » a un sens.
    const own: WireCut | null = cond.k === 'many' || cond.k === 'top' || cond.k === 'bottom' ? { k: 'lastOf', c: cond.c } : cond.k === 'striped' ? { k: 'striped' } : null;
    rules.push({ if: cond, cut: own && rnd() < 0.6 ? own : rnd() < 0.2 ? { k: 'last' } : nth() });
  }
  rules.push({ if: null, cut: rnd() < 0.25 ? { k: 'last' } : nth() });
  return rules;
}

function wireCond(w: Wire[], c: WireCond): boolean {
  if (c.k === 'striped') return w.some((x) => x.s);
  if (c.k === 'count') return w.length === c.n;
  const n = w.filter((x) => x.c === c.c).length;
  if (c.k === 'many') return n > 1;
  if (c.k === 'none') return n === 0;
  return (c.k === 'top' ? w[0] : w[w.length - 1]).c === c.c;
}

/** Le bon fil (indice, du haut) : la première règle remplie. */
export function wireToCut(w: Wire[], rules: WireRule[]): number {
  const r = rules.find((x) => !x.if || wireCond(w, x.if))!;
  const c = r.cut;
  if (c.k === 'nth') return c.n - 1;
  if (c.k === 'last') return w.length - 1;
  if (c.k === 'striped') return w.findIndex((x) => x.s);
  return w.map((x) => x.c).lastIndexOf(c.c);
}

const ORD = ['premier', 'deuxième', 'troisième', 'quatrième', 'cinquième'];

/** Une ligne du schéma, en français. */
export function wireRuleText(r: WireRule): string {
  const c = r.cut;
  const cut = c.k === 'nth' ? `coupez le ${ORD[c.n - 1]} fil` : c.k === 'last' ? 'coupez le dernier fil' : c.k === 'striped' ? 'coupez le premier fil rayé' : `coupez le dernier fil ${c.c}`;
  const f = r.if;
  if (!f) return `Sinon, ${cut}.`;
  const cond =
    f.k === 'striped'
      ? 'Si un fil est rayé'
      : f.k === 'count'
        ? `S’il y a ${f.n} fils`
        : { many: `S’il y a plusieurs fils ${f.c}s`, none: `S’il n’y a aucun fil ${f.c}`, top: `Si le fil du haut est ${f.c}`, bottom: `Si le fil du bas est ${f.c}` }[f.k];
  return `${cond}, ${cut}.`;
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
