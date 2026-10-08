// Cosmétiques : les peintures du van, achetées avec le butin. Sans effet sur le jeu. L'hôte choisit celle du van de
// l'équipe parmi les siennes. Chaque peinture se définit ici, à un seul endroit.
import type { Progress } from './progress';

export interface PaintDef {
  name: string;
  /** couleur de la bande du van */
  color: string;
  price: number;
}

export const PAINTS_VAN = {
  orange: { name: 'Orange de chantier', color: '#ff7847', price: 0 },
  nuit: { name: 'Noir de nuit', color: '#3a3f4c', price: 250_000 },
  bordeaux: { name: 'Bordeaux', color: '#a8304a', price: 250_000 },
  sapin: { name: 'Vert sapin', color: '#2f8a57', price: 300_000 },
  marine: { name: 'Bleu marine', color: '#2f62c0', price: 300_000 },
  livreur: { name: 'Blanc livreur', color: '#e8e6df', price: 350_000 },
  flamant: { name: 'Rose flamant', color: '#ff6ad5', price: 500_000 },
  or: { name: 'Or massif', color: '#e0b04a', price: 1_500_000 },
} satisfies Record<string, PaintDef>;

export type PaintId = keyof typeof PAINTS_VAN;
export const PAINT_IDS = Object.keys(PAINTS_VAN) as PaintId[];
/** Peinture de départ, offerte. */
export const DEFAULT_PAINT: PaintId = 'orange';

/** Peintures d'un joueur (celle de départ comprise). */
export function ownedPaints(p: Progress): PaintId[] {
  return PAINT_IDS.filter((id) => id === DEFAULT_PAINT || p.paints.includes(id));
}

/** Achat d'une peinture : nouvelle progression, ou la raison du refus. Gratuit en mode développeur. */
export function buyPaint(p: Progress, id: PaintId, free = false): Progress | string {
  const d = PAINTS_VAN[id];
  if (!d) return 'Peinture inconnue';
  if (ownedPaints(p).includes(id)) return 'Vous l’avez déjà';
  const cost = free ? 0 : d.price;
  if (p.money < cost) return 'Pas assez d’argent';
  return { ...p, money: p.money - cost, paints: [...p.paints, id] };
}
