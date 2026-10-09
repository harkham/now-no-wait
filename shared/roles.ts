// Rôles « Oreillette » : le Coureur entre dans le bâtiment ; il voit les gardes qui sont devant lui, mais
// ni les caméras dissimulées ni les lasers infrarouges. Les autres joueurs commencent au van comme
// opérateurs : chacun voit une partie de la sécurité sur l'écran du scanner, guide le Coureur à la voix et
// dispose d'un pouvoir sur les dispositifs de sa couche.

import { STUN_TIME, STUN_TIME_ROUGH } from './constants';

/** Couches de sécurité (masque de bits). */
export const LAYER = { GUARDS: 1, CAMERAS: 2, LASERS: 4 } as const;
export const ALL_LAYERS = LAYER.GUARDS | LAYER.CAMERAS | LAYER.LASERS;
/**
 * Masque du Coureur quand il a des opérateurs : les gardes, seulement dans son champ de vision (le plan
 * reste dans l'ombre au-delà) ; caméras et lasers lui sont invisibles.
 */
export const RUNNER = LAYER.GUARDS;

/** Durée d'effet des pouvoirs, par type de dispositif ciblé (s). */
export const POWER_TIME: Record<string, number> = { guard: 3, camera: 5, laser: 5, gate: 5 };
/** Recharge d'un opérateur après un pouvoir (s). */
export const POWER_COOLDOWN = 12;

export interface RoleInfo {
  name: string;
  emoji: string;
  color: string;
  sees: string;
  perk: string;
}

export const RUNNER_INFO: RoleInfo = {
  name: 'Coureur',
  emoji: '🏃',
  color: '#ffffff',
  sees: 'les gardes qui sont devant lui',
  perk: 'Caméras et lasers vous sont invisibles : écoutez vos opérateurs.',
};

/** Ce que fait un opérateur entré dans le bâtiment. */
const FIELD_PERK: Record<Post, string> = {
  runner: `${RUNNER_INFO.perk} Dans le dos d’un garde, E l’assomme (${STUN_TIME_ROUGH} s, bruyant).`,
  guard: `Déguisé : maintenez E face à un garde pour le baratiner, E dans son dos pour l’assommer (${STUN_TIME} s, sans bruit), R maintenu pour le neutraliser ; E sur un garde à terre pour le fouiller.`,
  hacker: `Branchez-vous à la console du local technique pour piloter les caméras. Dans le dos d’un garde, E l’assomme (${STUN_TIME_ROUGH} s, bruyant).`,
  tech: `Maintenez E près d’un laser pour le couper à la pince. Dans le dos d’un garde, E l’assomme (${STUN_TIME_ROUGH} s, bruyant).`,
};

const ROLE_INFO: Record<number, RoleInfo> = {
  [LAYER.GUARDS]: { name: 'Assassin', emoji: '🗡', color: '#ffd166', sees: 'les gardes', perk: `Clic sur un garde : il se retourne ${POWER_TIME.guard} s.` },
  [LAYER.CAMERAS]: { name: 'Hacker', emoji: '📡', color: '#ff5c8a', sees: 'les caméras', perk: `Clic sur une caméra : coupée ${POWER_TIME.camera} s (avec un local technique, seulement depuis sa console).` },
  [LAYER.LASERS]: { name: 'Technicien', emoji: '🔧', color: '#5cf0c8', sees: 'les lasers', perk: `Clic sur un laser ou une grille : coupé ou ouverte ${POWER_TIME.laser} s.` },
  [LAYER.CAMERAS | LAYER.LASERS]: {
    name: 'Hacker',
    emoji: '📡',
    color: '#ff5c8a',
    sees: 'les caméras et les lasers',
    perk: `Clic sur une caméra, un laser ou une grille : coupé ou ouverte ${POWER_TIME.camera} s (caméras : avec un local technique, seulement depuis sa console).`,
  },
  [ALL_LAYERS]: {
    name: 'Opérateur',
    emoji: '🎧',
    color: '#5cc8ff',
    sees: 'toute la sécurité',
    perk: 'Clic sur un garde, une caméra, un laser ou une grille pour le neutraliser quelques secondes.',
  },
};

/** Les trois postes d'opérateur, pour les explications. */
export const ROLE_LIST: RoleInfo[] = [ROLE_INFO[LAYER.GUARDS], ROLE_INFO[LAYER.CAMERAS], ROLE_INFO[LAYER.LASERS]];

/** Poste choisi au salon : le Coureur entre, les autres restent au van. */
export type Post = 'runner' | 'guard' | 'hacker' | 'tech';
export const POSTS: Post[] = ['runner', 'guard', 'hacker', 'tech'];
/** Couche surveillée par chaque poste. */
export const POST_LAYER: Record<Post, number> = { runner: RUNNER, guard: LAYER.GUARDS, hacker: LAYER.CAMERAS, tech: LAYER.LASERS };
export const POST_INFO: Record<Post, RoleInfo> = { runner: RUNNER_INFO, guard: ROLE_LIST[0], hacker: ROLE_LIST[1], tech: ROLE_LIST[2] };

/**
 * Rôle d'un joueur, ou null pour un cambrioleur seul (il voit tout). Avec son poste, l'opérateur
 * garde le nom de son poste même s'il surveille d'autres menaces.
 */
export function roleInfo(layers: number, operator: boolean, post?: Post): RoleInfo | null {
  if (!operator && layers === ALL_LAYERS) return null;
  // Le Coureur remonté au van : il surveille les gardes, comme un opérateur.
  if (post === 'runner' && operator) return { ...RUNNER_INFO, sees: seesText(layers), perk: ROLE_INFO[layers]?.perk ?? ROLE_INFO[ALL_LAYERS].perk };
  // Dans le bâtiment : on ne voit que ce qui est devant soi.
  if (post === 'runner' || (!operator && !post)) return layers === RUNNER ? RUNNER_INFO : { ...RUNNER_INFO, sees: `${seesText(layers)} devant lui` };
  if (!operator) return { ...POST_INFO[post!], sees: `${seesText(layers)} devant lui`, perk: FIELD_PERK[post!] };
  const base = ROLE_INFO[layers];
  if (!post) return base ?? null;
  return { ...POST_INFO[post], sees: seesText(layers), perk: base?.perk ?? ROLE_INFO[ALL_LAYERS].perk };
}

function seesText(layers: number): string {
  if (layers === ALL_LAYERS) return 'toute la sécurité';
  const out: string[] = [];
  if (layers & LAYER.GUARDS) out.push('les gardes');
  if (layers & LAYER.CAMERAS) out.push('les caméras');
  if (layers & LAYER.LASERS) out.push('les lasers');
  return out.join(' et ');
}

/** Ce que le joueur ne voit pas, en toutes lettres. */
export function blindTo(layers: number): string[] {
  const out: string[] = [];
  if (!(layers & LAYER.GUARDS)) out.push('les gardes');
  if (!(layers & LAYER.CAMERAS)) out.push('les caméras');
  if (!(layers & LAYER.LASERS)) out.push('les lasers');
  return out;
}

/** Brouilleurs du cambrioleur : seulement quand il joue seul (sinon, les opérateurs ont leurs pouvoirs). */
export function empCharges(layers: number, base: number): number {
  return layers === ALL_LAYERS ? base : 0;
}

/**
 * Couches des opérateurs d'après leur poste. Une menace qu'aucun poste ne couvre est vue par tous
 * les opérateurs : un opérateur seul voit donc tout. Sauf si l'on peut changer de poste (`share`
 * faux) : chacun ne voit que la sienne, il suffit de prendre le poste qui manque.
 */
export function postLayers(ops: { id: string; post: Post }[], share = true): Record<string, number> {
  const covered = ops.reduce((m, o) => m | POST_LAYER[o.post], 0);
  const extra = share ? ALL_LAYERS & ~covered : 0;
  const out: Record<string, number> = {};
  for (const o of ops) out[o.id] = POST_LAYER[o.post] | extra;
  return out;
}

/** Couche à laquelle appartient un dispositif (les grilles relèvent du Technicien) ; 0 sinon. */
export function deviceLayer(kind: string | undefined): number {
  if (kind === 'guard') return LAYER.GUARDS;
  if (kind === 'camera') return LAYER.CAMERAS;
  if (kind === 'laser' || kind === 'gate') return LAYER.LASERS;
  return 0;
}
