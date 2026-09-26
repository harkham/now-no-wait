// Rôles « Oreillette » : un seul cambrioleur (le Coureur) entre dans le bâtiment et ne voit aucune menace.
// Les autres joueurs restent au van comme opérateurs : chacun voit une partie de la sécurité sur tout
// le plan, guide le Coureur à la voix et dispose d'un pouvoir sur les dispositifs de sa couche.

/** Couches de sécurité (masque de bits). */
export const LAYER = { GUARDS: 1, CAMERAS: 2, LASERS: 4 } as const;
export const ALL_LAYERS = LAYER.GUARDS | LAYER.CAMERAS | LAYER.LASERS;
/** Masque du Coureur quand il a des opérateurs : il ne voit aucune menace. */
export const RUNNER = 0;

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

const ROLE_INFO: Record<number, RoleInfo> = {
  [RUNNER]: { name: 'Coureur', emoji: '🏃', color: '#ffffff', sees: 'aucune menace', perk: 'Seul dans le bâtiment : écoutez vos opérateurs.' },
  [LAYER.GUARDS]: { name: 'Guetteur', emoji: '👁', color: '#ffd166', sees: 'les gardes', perk: `Clic sur un garde : il se retourne ${POWER_TIME.guard} s.` },
  [LAYER.CAMERAS]: { name: 'Hacker', emoji: '📡', color: '#ff5c8a', sees: 'les caméras', perk: `Clic sur une caméra : coupée ${POWER_TIME.camera} s.` },
  [LAYER.LASERS]: { name: 'Technicien', emoji: '🔧', color: '#5cf0c8', sees: 'les lasers', perk: `Clic sur un laser ou une grille : coupé ou ouverte ${POWER_TIME.laser} s.` },
  [LAYER.CAMERAS | LAYER.LASERS]: {
    name: 'Hacker',
    emoji: '📡',
    color: '#ff5c8a',
    sees: 'les caméras et les lasers',
    perk: `Clic sur une caméra, un laser ou une grille : coupé ou ouverte ${POWER_TIME.camera} s.`,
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
export const RUNNER_INFO = ROLE_INFO[RUNNER];

/** Rôle d'un joueur, ou null pour un cambrioleur seul (il voit tout). */
export function roleInfo(layers: number, operator: boolean): RoleInfo | null {
  if (!operator && layers === ALL_LAYERS) return null;
  return ROLE_INFO[layers] ?? null;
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
 * Répartit les couches entre les opérateurs, dans l'ordre donné : un seul voit tout ; à deux,
 * gardes / électronique ; à trois ou plus, une menace chacun (les postes se répètent au-delà).
 * `shift` fait tourner les postes d'une manche à l'autre.
 */
export function assignRoles(ids: string[], shift = 0): Record<string, number> {
  const out: Record<string, number> = {};
  if (ids.length < 2) {
    for (const id of ids) out[id] = ALL_LAYERS;
    return out;
  }
  const cycle = ids.length === 2 ? [LAYER.GUARDS, LAYER.CAMERAS | LAYER.LASERS] : [LAYER.GUARDS, LAYER.CAMERAS, LAYER.LASERS];
  ids.forEach((id, i) => (out[id] = cycle[(i + shift) % cycle.length]));
  return out;
}

/** Couche à laquelle appartient un dispositif (les grilles relèvent du Technicien) ; 0 sinon. */
export function deviceLayer(kind: string | undefined): number {
  if (kind === 'guard') return LAYER.GUARDS;
  if (kind === 'camera') return LAYER.CAMERAS;
  if (kind === 'laser' || kind === 'gate') return LAYER.LASERS;
  return 0;
}
