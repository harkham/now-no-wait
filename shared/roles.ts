// Rôles « Oreillette » : pendant un vrai casse à plusieurs, chaque cambrioleur ne voit qu'une partie
// de la sécurité. Les autres menaces restent actives mais invisibles pour lui : il faut se guider à la voix.

/** Couches de sécurité (masque de bits). */
export const LAYER = { GUARDS: 1, CAMERAS: 2, LASERS: 4 } as const;
export const ALL_LAYERS = LAYER.GUARDS | LAYER.CAMERAS | LAYER.LASERS;

/** Brouilleurs IEM du Hacker (les autres rôles n'en ont pas). */
export const HACKER_EMP = 2;
/** Multiplicateur de vitesse du Technicien pour percer et pirater. */
export const TECH_SPEED = 2;

export interface RoleInfo {
  name: string;
  emoji: string;
  color: string;
  sees: string;
  perk: string;
}

const ROLE_INFO: Record<number, RoleInfo> = {
  [LAYER.GUARDS]: { name: 'Guetteur', emoji: '👁', color: '#ffd166', sees: 'les gardes', perk: 'Vous repérez les gardes même à travers les murs.' },
  [LAYER.CAMERAS]: { name: 'Hacker', emoji: '📡', color: '#ff5c8a', sees: 'les caméras', perk: `Seul à porter des brouilleurs IEM (×${HACKER_EMP}).` },
  [LAYER.LASERS]: { name: 'Technicien', emoji: '🔧', color: '#5cf0c8', sees: 'les lasers', perk: `Perce le coffre et pirate les terminaux ${TECH_SPEED}× plus vite.` },
  [LAYER.CAMERAS | LAYER.LASERS]: {
    name: 'Hacker',
    emoji: '📡',
    color: '#ff5c8a',
    sees: 'les caméras et les lasers',
    perk: `Seul à porter des brouilleurs IEM (×${HACKER_EMP}), perce et pirate ${TECH_SPEED}× plus vite.`,
  },
};

/** Les trois rôles de base, pour les explications. */
export const ROLE_LIST: RoleInfo[] = [ROLE_INFO[LAYER.GUARDS], ROLE_INFO[LAYER.CAMERAS], ROLE_INFO[LAYER.LASERS]];

/** Rôle correspondant à un masque, ou null si le joueur voit tout (casse en solo, test). */
export function roleInfo(layers: number): RoleInfo | null {
  return layers === ALL_LAYERS ? null : (ROLE_INFO[layers] ?? null);
}

/** Ce que le joueur ne voit pas, en toutes lettres. */
export function blindTo(layers: number): string[] {
  const out: string[] = [];
  if (!(layers & LAYER.GUARDS)) out.push('les gardes');
  if (!(layers & LAYER.CAMERAS)) out.push('les caméras');
  if (!(layers & LAYER.LASERS)) out.push('les lasers');
  return out;
}

export function hasRole(layers: number): boolean {
  return layers !== ALL_LAYERS;
}

export function empCharges(layers: number, base: number): number {
  if (!hasRole(layers)) return base;
  return layers & LAYER.CAMERAS ? HACKER_EMP : 0;
}

export function workSpeed(layers: number): number {
  return hasRole(layers) && layers & LAYER.LASERS ? TECH_SPEED : 1;
}

/**
 * Répartit les couches entre les cambrioleurs, dans l'ordre donné : seul, on voit tout ; à deux,
 * gardes / électronique ; à trois ou plus, une menace chacun (les rôles se répètent au-delà).
 * `shift` fait tourner les rôles d'une manche à l'autre.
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

/** Couche à laquelle appartient un dispositif de sécurité (0 si ce n'en est pas un). */
export function deviceLayer(kind: string | undefined): number {
  if (kind === 'guard') return LAYER.GUARDS;
  if (kind === 'camera') return LAYER.CAMERAS;
  if (kind === 'laser') return LAYER.LASERS;
  return 0;
}
