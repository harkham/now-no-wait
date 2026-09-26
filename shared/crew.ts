// Mécaniques d'équipe : « van ou terrain », Leurre déguisé, local technique, pince,
// coffre à combinaison et radio des gardes. Données partagées client / serveur.
import { ALL_LAYERS, LAYER, POST_LAYER, postLayers, RUNNER, type Post } from './roles';

/** Mécaniques actives sur un bâtiment (introduites progressivement dans la campagne). */
export interface Features {
  /** coffre à combinaison : le Coureur décrit les symboles, la notice est au van */
  keypad: boolean;
  /** radio : repéré par un garde, un bluff de la centrale peut vous sauver */
  radio: boolean;
  /** les opérateurs peuvent quitter le van et entrer dans le bâtiment */
  field: boolean;
  /** local technique : les caméras ne se coupent plus depuis le van, mais depuis la console */
  console: boolean;
}

export const NO_FEATURES: Features = { keypad: false, radio: false, field: false, console: false };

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
 * autre opérateur au van ne couvre). Sur le terrain : le Coureur ne voit rien, un spécialiste voit sa
 * couche dans son champ de vision ; branché à la console, on voit toutes les caméras.
 */
export function crewLayers(crew: CrewMember[]): Record<string, number> {
  if (crew.length <= 1) return Object.fromEntries(crew.map((c) => [c.id, ALL_LAYERS]));
  const van = crew.filter((c) => !c.field).map((c) => ({ id: c.id, post: c.post ?? 'guard' }));
  const out = postLayers(van);
  for (const c of crew) {
    if (!c.field) continue;
    const own = !c.post || c.post === 'runner' ? RUNNER : POST_LAYER[c.post];
    out[c.id] = own | (c.plugged ? LAYER.CAMERAS : 0);
  }
  return out;
}

// ── Coffre à combinaison ────────────────────────────────────

/** Symboles gravés sur les claviers de coffre. */
export const KEYPAD_SYMBOLS = ['Ϙ', 'Ѧ', 'ƛ', 'Ϟ', 'Ѭ', 'ϗ', 'Ͽ', 'Ӭ', 'Ҩ', '☆', '¿', '©', 'Ѽ', 'Җ', 'Ԇ', 'б', '¶', 'ѣ', 'ټ', 'ψ', 'Ͼ', 'Ѯ', '★', '҂', 'æ', 'Ҋ', 'Ω'];

/** Notice du fabricant : six colonnes ; les quatre symboles du clavier sont tous dans une seule colonne. */
export const KEYPAD_COLUMNS: number[][] = [
  ['Ϙ', 'Ѧ', 'ƛ', 'Ϟ', 'Ѭ', 'ϗ', 'Ͽ'],
  ['Ӭ', 'Ϙ', 'Ͽ', 'Ҩ', '☆', 'ϗ', '¿'],
  ['©', 'Ѽ', 'Ҩ', 'Җ', 'Ԇ', 'ƛ', '☆'],
  ['б', '¶', 'ѣ', 'Ѭ', 'Җ', '¿', 'ټ'],
  ['ψ', 'ټ', 'ѣ', 'Ͼ', '¶', 'Ѯ', '★'],
  ['б', 'Ӭ', '҂', 'æ', 'ψ', 'Ҋ', 'Ω'],
].map((col) => col.map((s) => KEYPAD_SYMBOLS.indexOf(s)));

export interface Keypad {
  /** symboles sur le clavier, dans l'ordre d'affichage */
  shown: number[];
  /** ordre à composer (celui de la colonne de la notice) */
  solution: number[];
}

/** Tire un clavier : quatre symboles d'une colonne, qu'aucune autre colonne ne contient tous. */
export function makeKeypad(rnd: () => number = Math.random): Keypad {
  for (;;) {
    const col = KEYPAD_COLUMNS[Math.floor(rnd() * KEYPAD_COLUMNS.length)];
    const pick = shuffle([...col], rnd).slice(0, 4);
    const others = KEYPAD_COLUMNS.filter((c) => c !== col && pick.every((s) => c.includes(s)));
    if (others.length) continue;
    return { shown: pick, solution: col.filter((s) => pick.includes(s)) };
  }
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
