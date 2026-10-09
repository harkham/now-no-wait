// Cosmétiques : les peintures et les véhicules du van, achetés avec le butin. Sans effet sur le jeu. L'hôte choisit
// ceux du van de l'équipe parmi les siens. Chaque peinture et chaque véhicule se définit ici, à un seul endroit.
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

// ── Véhicules ──────────────────────────────────────────────

/** Ce que le véhicule fait entendre en arrivant et en démarrant (client/audio/sound.ts). */
export type Horn = 'none' | 'horn' | 'chime' | 'dixie' | 'bell' | 'reverse' | 'airhorn' | 'toll' | 'jazz';

export interface VehicleDef {
  name: string;
  price: number;
  /** une ligne pour la boutique et le wiki */
  desc: string;
  horn: Horn;
}

/** Les véhicules de l'équipe : une carrosserie, dessinée par le client (drawVan), qui garde la bande de la peinture. */
export const VEHICLES = {
  van: { name: 'Fourgon', price: 0, desc: 'Le fourgon de toujours, sobre et sans histoire.', horn: 'none' },
  plombier: { name: 'Camionnette de plombier', price: 400_000, desc: 'Échelle sur le toit, enseigne sur le flanc : personne ne se demande ce qu’elle fait là à 3 h du matin.', horn: 'horn' },
  pizza: { name: 'Camion à pizzas', price: 600_000, desc: 'Four à bord, grosse pizza sur le toit et klaxon qui chante : livraison en moins de trente minutes.', horn: 'dixie' },
  glace: { name: 'Camion de glaces', price: 600_000, desc: 'Cornet géant sur le toit et carillon à l’arrivée, pour que tout le quartier sache que vous êtes là.', horn: 'chime' },
  foodtruck: { name: 'Food truck', price: 700_000, desc: 'Auvent déplié, enseigne lumineuse : la file d’attente fait un parfait guet.', horn: 'bell' },
  camping: { name: 'Camping-car', price: 800_000, desc: 'Des touristes garés en double file, rien de plus normal. Un lit pour le Coureur après le coup.', horn: 'horn' },
  demenagement: { name: 'Camion de déménagement', price: 900_000, desc: 'Le seul véhicule où personne ne trouve bizarre qu’on charge un coffre-fort. Bip de recul inclus.', horn: 'reverse' },
  bus: { name: 'Bus scolaire', price: 1_000_000, desc: 'Jaune, long, bruyant. Les gardes cherchent les enfants, pas les cambrioleurs.', horn: 'airhorn' },
  corbillard: { name: 'Corbillard', price: 1_200_000, desc: 'Noir, long, silencieux. On se découvre sur son passage, on ne le fouille jamais.', horn: 'toll' },
  limousine: { name: 'Limousine', price: 2_000_000, desc: 'Vitres teintées, chauffeur, champagne : la fuite avec classe.', horn: 'jazz' },
} satisfies Record<string, VehicleDef>;

export type VehicleId = keyof typeof VEHICLES;
export const VEHICLE_IDS = Object.keys(VEHICLES) as VehicleId[];
/** Véhicule de départ, offert. */
export const DEFAULT_VEHICLE: VehicleId = 'van';

export function isVehicle(v: unknown): v is VehicleId {
  return typeof v === 'string' && v in VEHICLES;
}

/** Véhicules d'un joueur (celui de départ compris). */
export function ownedVehicles(p: Progress): VehicleId[] {
  return VEHICLE_IDS.filter((id) => id === DEFAULT_VEHICLE || p.vehicles.includes(id));
}

/** Achat d'un véhicule : nouvelle progression, ou la raison du refus. Gratuit en mode développeur. */
export function buyVehicle(p: Progress, id: VehicleId, free = false): Progress | string {
  const d = VEHICLES[id];
  if (!d) return 'Véhicule inconnu';
  if (ownedVehicles(p).includes(id)) return 'Vous l’avez déjà';
  const cost = free ? 0 : d.price;
  if (p.money < cost) return 'Pas assez d’argent';
  return { ...p, money: p.money - cost, vehicles: [...p.vehicles, id] };
}
