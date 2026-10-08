// Marché noir : le matériel qu'on achète avec son butin. Il part dans le sac du joueur et l'accompagne au casse
// suivant (un exemplaire de chaque objet par casse) ; ce qui n'a pas servi revient dans le sac. Comme les talents,
// chaque objet se définit ici, à un seul endroit : le jeu ne le teste que par son nom, la boutique et le wiki se
// construisent depuis cette liste.
import { EMP_DURATION, EMP_RADIUS, WHISTLE_RANGE } from './constants';
import type { Progress } from './progress';

/** Comment l'objet sert : à une touche pendant le casse, devant une porte à badge, ou dès le départ. */
export type GearUse = 'key' | 'door' | 'start';

export interface GearDef {
  icon: string;
  name: string;
  price: number;
  use: GearUse;
  /** effet, pour la boutique et le wiki ([touche], **gras**) */
  desc: string;
  /** réglages */
  v: Record<string, number>;
}

/** Exemplaires d'un même objet qu'on peut garder dans son sac. */
export const BAG_MAX = 3;

const smoke = { time: 6, radius: 2.2 };
const decoy = { delay: 2 };
const passkey = { pins: 1 };
const bribe = { time: 30 };
const lawyer = { respawn: 0.5 };

export const GEAR = {
  smoke: {
    icon: '💨',
    name: 'Fumigène',
    price: 150_000,
    use: 'key',
    v: smoke,
    desc: `[V] : un nuage de fumée à vos pieds pendant ${smoke.time} s ; ni les gardes ni les caméras ne voient qui est dedans (les lasers, si).`,
  },
  decoy: {
    icon: '📻',
    name: 'Leurre sonore',
    price: 120_000,
    use: 'key',
    v: decoy,
    desc: `[B] : posé à vos pieds, il sonne ${decoy.delay} s plus tard et attire les gardes à moins de ${WHISTLE_RANGE} cases de marche, comme un sifflet. Éloignez-vous !`,
  },
  passkey: { icon: '🗝', name: 'Passe-partout', price: 200_000, use: 'start', v: passkey, desc: `La porte de service s’ouvre avec ${passkey.pins} goupille de moins, pour toute l’équipe.` },
  badge: { icon: '🪪', name: 'Faux badge', price: 250_000, use: 'door', v: {}, desc: '[E] devant une porte à badge : elle s’ouvre, quelle que soit sa couleur (une fois).' },
  emp: { icon: '⚡', name: 'Brouilleur portable', price: 180_000, use: 'key', v: {}, desc: `[F] : coupe les caméras et les lasers à moins de ${EMP_RADIUS} cases pendant ${EMP_DURATION} s.` },
  intel: { icon: '🗺', name: 'Repérages', price: 300_000, use: 'start', v: {}, desc: 'Les caméras et les lasers sont notés sur le plan dès le départ, pour toute l’équipe (le Coureur compris).' },
  bribe: { icon: '💵', name: 'Pot-de-vin', price: 350_000, use: 'start', v: bribe, desc: `Un garde, tiré au hasard, regarde ailleurs pendant les ${bribe.time} premières secondes : il ne voit personne.` },
  lawyer: { icon: '⚖️', name: 'Bon avocat', price: 100_000, use: 'start', v: lawyer, desc: 'Votre première arrestation ne coûte pas de frais d’avocat, et vous repartez deux fois plus vite.' },
} satisfies Record<string, GearDef>;

export type GearId = keyof typeof GEAR;
export const GEAR_IDS = Object.keys(GEAR) as GearId[];

/** Sac d'un joueur : nombre d'exemplaires de chaque objet acheté, en attente d'un casse. */
export type Bag = Partial<Record<GearId, number>>;

/** Achat d'un objet : nouvelle progression, ou la raison du refus. Gratuit en mode développeur. */
export function buyGear(p: Progress, id: GearId, free = false): Progress | string {
  const g = GEAR[id];
  if (!g) return 'Objet inconnu';
  const have = p.bag[id] ?? 0;
  if (have >= BAG_MAX) return `Déjà ${BAG_MAX} dans votre sac`;
  const cost = free ? 0 : g.price;
  if (p.money < cost) return 'Pas assez d’argent';
  return { ...p, money: p.money - cost, bag: { ...p.bag, [id]: have + 1 } };
}

/** Ce qu'un joueur emporte au casse : un exemplaire de chaque objet de son sac. */
export function packFor(bag: Bag): GearId[] {
  return GEAR_IDS.filter((id) => (bag[id] ?? 0) > 0);
}

/** Le sac après le casse : chaque objet qui a servi en est retiré. */
export function unpack(bag: Bag, used: GearId[]): Bag {
  const out = { ...bag };
  for (const id of used) {
    const n = (out[id] ?? 0) - 1;
    if (n > 0) out[id] = n;
    else delete out[id];
  }
  return out;
}
