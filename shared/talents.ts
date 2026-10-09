// Talents : chaque mission rapporte de l'expérience (XP) au poste tenu ; l'XP d'un poste le fait monter de niveau
// (1 à 5), et chaque niveau débloque un talent. Certains bâtiments exigent des spécialistes d'un niveau minimum.
import { ALARM_CUT, GUARD_FEEL } from './constants';
import { POST_INFO, POSTS, POWER_TIME, type Post } from './roles';
import type { Progress } from './progress';

export const MAX_TALENT = 5;
/** XP cumulée d'un poste pour atteindre chaque niveau (index = niveau visé − 1). */
export const TALENT_XP = [100, 300, 600, 1000, 1500];
/**
 * XP d'une mission : casse réussi (`win`, plus `rank` par rang du bâtiment dans la campagne au-delà du premier) ou
 * raté (`fail`) ; contrat rempli : `contract` de plus pour son poste ; mode Expert : `expert` de plus (fraction).
 */
export const XP = { win: 100, rank: 15, fail: 30, contract: 50, expert: 0.5 };

// ── Les talents ─────────────────────────────────────────────
// Tout est ici : pour chaque talent, son poste, le niveau qui le débloque, son nom, son effet (texte de l'arbre et du
// wiki) et ses réglages (`v`). Le jeu ne les teste que par leur nom (hasTalent, crewHas) et lit leurs réglages ici :
// modifier un talent se fait à un seul endroit, et en retirer un fait signaler par TypeScript chaque usage restant.
// Un talent marqué `soon` reste affiché dans l'arbre, sans effet en jeu. Un talent marqué `gadget` est un outil : un seul
// gadget par casse, choisi au salon (`canCarry`, `defaultGadget`).

export interface TalentDef {
  post: Post;
  /** niveau du poste qui le débloque (1 à MAX_TALENT) */
  level: number;
  name: string;
  /** gadget : un outil parmi lesquels on en choisit un seul par casse, au salon (sinon, toujours actif) */
  gadget?: boolean;
  /** effet, pour l'arbre et le wiki ([touche], **gras**) */
  desc: string;
  /** réglages (durées, bonus, portées) */
  v: Record<string, number>;
  /** affiché dans l'arbre, mais sans effet en jeu pour l'instant */
  soon?: boolean;
}

const fr = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

// Réglages, à côté de chaque talent (ils servent aussi au texte de son effet)
const soft = { feel: 0.7 };
const sprint = { time: 3, mult: 1.6 };
const glass = { time: 3 };
const crawl = { time: 2, mult: 0.5 };
const ghost = { time: 5 };
const divert = { bonus: 2 };
const uniform = { time: 3 };
const dispatch = { range: 14, wait: 4 };
const foresight = { time: 4 };
const sleep = { time: 25 };
const loop = { bonus: 3 };
const tap = { uses: 1 };
const transfer = { speed: 1.6 };
const clone = { uses: 1 };
const blackout = { time: 8 };
const bypass = { bonus: 2 };
const drill = { time: 6, noise: 2 };
const lockpick = { time: 6 };
const junction = { time: 10 };
const short = { time: 6, range: 5 };

/**
 * Les talents : des savoir-faire toujours actifs (sans marque), et des **gadgets** (`gadget`) : des outils qui changent
 * la carte, un seul emporté par casse, choisi au salon parmi ceux de son niveau. Chaque gadget sert une fois par casse
 * et se paie sur place : du temps immobile, du bruit, ou une trace qui reste.
 */
export const TALENTS = {
  // 🏃 Coureur
  soft: { post: 'runner', level: 1, name: 'Pas feutré', v: soft, desc: `Un garde qui vous tourne le dos ne vous sent plus qu’à ${fr(soft.feel)} case (au lieu de ${fr(GUARD_FEEL)}).` },
  sprint: { post: 'runner', level: 2, name: 'Sprint', gadget: true, v: sprint, desc: `[Maj] : vitesse ×${fr(sprint.mult)} pendant ${sprint.time} s, une fois par casse.` },
  glass: {
    post: 'runner',
    level: 3,
    name: 'Coupe-verre',
    gadget: true,
    v: glass,
    desc: `[E] maintenu ${glass.time} s contre une vitre : elle est découpée sans bruit, et le passage reste ouvert pour tout le monde. Une fois par casse. Derrière une vitre, on est vu de partout.`,
  },
  crawl: {
    post: 'runner',
    level: 4,
    name: 'Passe-muraille',
    gadget: true,
    v: crawl,
    desc: `[X] : vous rampez ${crawl.time} s, à vitesse ×${fr(crawl.mult)} : les lasers passent au-dessus de vous. Une fois par casse. Gardes et caméras, eux, vous voient toujours.`,
  },
  ghost: {
    post: 'runner',
    level: 5,
    name: 'Fantôme',
    gadget: true,
    v: ghost,
    desc: `[R] : invisible pour les gardes et les caméras pendant ${ghost.time} s, une fois par casse. Les lasers et le contact d’un garde vous arrêtent toujours.`,
  },
  // 👁 Guetteur
  divert: { post: 'guard', level: 1, name: 'Diversion longue', v: divert, desc: `Au van : un garde retourné le reste ${POWER_TIME.guard + divert.bonus} s au lieu de ${POWER_TIME.guard}.` },
  uniform: {
    post: 'guard',
    level: 2,
    name: 'Uniforme volé',
    gadget: true,
    v: uniform,
    desc: `Déguisé, [E] maintenu ${uniform.time} s sur un garde à terre : vous prenez son uniforme. En garde, vous passez même près du coffre et rien de ce que vous faites ne paraît louche. Une fois par casse ; perdu si l’on vous arrête. Le chef de la sécurité et le chien ne s’y trompent pas.`,
  },
  dispatch: {
    post: 'guard',
    level: 3,
    name: 'Faux appel radio',
    gadget: true,
    v: dispatch,
    desc: `Au van, une fois par casse : un clic sur le plan, et le garde le plus proche (à moins de ${dispatch.range} cases de marche) va fouiller ce point ${dispatch.wait} s avant de reprendre sa ronde.`,
  },
  foresight: { post: 'guard', level: 4, name: 'Prévision', v: foresight, desc: `Au van : le scanner montre où va chaque garde dans les ${foresight.time} prochaines secondes.` },
  sleep: {
    post: 'guard',
    level: 5,
    name: 'Somnifère',
    gadget: true,
    v: sleep,
    desc: `Une fois par casse, depuis le van : un clic sur un garde l’endort sur place ${sleep.time} s. Il ne voit plus rien, et ce n’est pas un corps : personne ne donne l’alerte.`,
  },
  // 📡 Hacker
  loop: { post: 'hacker', level: 1, name: 'Boucle vidéo', v: loop, desc: `Caméras coupées ${POWER_TIME.camera + loop.bonus} s au lieu de ${POWER_TIME.camera}, au van comme à la console.` },
  tap: {
    post: 'hacker',
    level: 2,
    name: 'Prise pirate',
    gadget: true,
    v: tap,
    desc: `Au van, une fois par casse : une caméra coupée ${POWER_TIME.camera} s même quand le réseau vidéo est isolé par une console.`,
  },
  transfer: { post: 'hacker', level: 3, name: 'Transfert rapide', v: transfer, desc: `Branché à la console : l’alarme du coffre se coupe en ${fr(ALARM_CUT / transfer.speed)} s au lieu de ${ALARM_CUT}.` },
  clone: {
    post: 'hacker',
    level: 4,
    name: 'Badge cloné',
    gadget: true,
    v: clone,
    desc: 'Branché à la console, une fois par casse : un clic sur une porte à badge la déverrouille pour toute l’équipe, quelle que soit sa couleur.',
  },
  blackout: { post: 'hacker', level: 5, name: 'Panne de secteur', gadget: true, v: blackout, desc: `Une fois par casse, depuis la console : toutes les caméras du bâtiment s’éteignent ${blackout.time} s.` },
  // 🔧 Technicien
  bypass: { post: 'tech', level: 1, name: 'Dérivation', v: bypass, desc: `Au van : lasers coupés et grilles ouvertes ${POWER_TIME.laser + bypass.bonus} s au lieu de ${POWER_TIME.laser}.` },
  drill: {
    post: 'tech',
    level: 2,
    name: 'Perceuse de poche',
    gadget: true,
    v: drill,
    desc: `[E] maintenu ${drill.time} s contre un mur intérieur : un trou, que tout le monde traverse… et par lequel tout le monde voit. Bruyant : toutes les ${drill.noise} s, les gardes alentour viennent voir. Une fois par casse.`,
  },
  lockpick: { post: 'tech', level: 3, name: 'Crochetage', gadget: true, v: lockpick, desc: `[E] maintenu ${lockpick.time} s : ouvrir une porte à badge sans le badge.` },
  junction: {
    post: 'tech',
    level: 4,
    name: 'Boîte de dérivation',
    gadget: true,
    v: junction,
    desc: `Au van, une fois par casse : un clic sur un dispositif relié à un circuit ▲ ● ■, et tout le circuit s’inverse ${junction.time} s (grille ouverte, laser éteint… caméra inversée allumée).`,
  },
  short: {
    post: 'tech',
    level: 5,
    name: 'Court-circuit',
    gadget: true,
    v: short,
    desc: `Une fois par casse, depuis le van : un clic sur un laser ou une grille coupe tout son circuit ▲ ● ■ (lasers, caméras et grilles reliés) ${short.time} s. Hors circuit : tout ce qui est à moins de ${short.range} cases.`,
  },
} satisfies Record<string, TalentDef>;

export type TalentId = keyof typeof TALENTS;
/** Talents du Coureur à usage unique, déclenchés au clavier. */
export type Skill = 'sprint' | 'ghost' | 'crawl';
export const SKILLS: Skill[] = ['sprint', 'ghost', 'crawl'];

/** Ce talent est-il un gadget (un seul emporté par casse) ? */
export function isGadget(id: TalentId): boolean {
  return !!(TALENTS[id] as TalentDef).gadget;
}

/** Gadgets d'un poste, dans l'ordre des niveaux. */
export function gadgetsOf(post: Post): [TalentId, TalentDef][] {
  return talentsOf(post).filter(([, t]) => t.gadget);
}

/** Gadget emporté faute de choix : le plus haut de ceux débloqués à ce niveau (aucun s'il n'y en a pas encore). */
export function defaultGadget(post: Post, lvl: number): TalentId | undefined {
  const own = gadgetsOf(post).filter(([, t]) => t.level <= lvl);
  return own.length ? own[own.length - 1][0] : undefined;
}

/** Ce joueur peut-il emporter ce gadget (un gadget de son poste, à son niveau) ? */
export function canCarry(id: TalentId, post: Post, lvl: number): boolean {
  const t: TalentDef = TALENTS[id];
  return !!t.gadget && t.post === post && lvl >= t.level;
}

/** Qui peut avoir des talents : son poste, son niveau à ce poste, et le gadget qu'il a emporté. */
export interface TalentHolder {
  post?: Post;
  lvl?: number;
  gadget?: TalentId;
}

/** Ce joueur a-t-il ce talent ? En équipe, il faut tenir son poste au niveau requis ; seul, on a ceux de son niveau. */
export function hasTalent(id: TalentId, who: TalentHolder | undefined, crew = true): boolean {
  const t: TalentDef = TALENTS[id];
  if (!who || t.soon || (crew && who.post !== t.post) || (who.lvl ?? 0) < t.level) return false;
  // En équipe, un gadget ne sert que si c'est celui qu'on a emporté.
  return !crew || !t.gadget || who.gadget === id;
}

/** Un membre de l'équipe a-t-il ce talent (à son poste) ? */
export function crewHas(id: TalentId, crew: TalentHolder[]): boolean {
  return crew.some((c) => hasTalent(id, c));
}

/** Talents d'un poste, dans l'ordre de leur niveau. */
export function talentsOf(post: Post): [TalentId, TalentDef][] {
  return (Object.entries(TALENTS) as [TalentId, TalentDef][]).filter(([, t]) => t.post === post).sort((a, b) => a[1].level - b[1].level);
}

/** Niveau minimum exigé par poste. */
export type Requirement = Partial<Record<Post, number>>;

export function emptyTalents(): Record<Post, number> {
  return { runner: 0, guard: 0, hacker: 0, tech: 0 };
}

/** Niveau atteint avec cette XP (0 à MAX_TALENT). */
export function levelOf(xp: number): number {
  let lvl = 0;
  while (lvl < MAX_TALENT && xp >= TALENT_XP[lvl]) lvl++;
  return lvl;
}

/** Niveau de chaque poste d'après son XP. */
export function levels(xp: Record<Post, number>): Record<Post, number> {
  const out = emptyTalents();
  for (const post of POSTS) out[post] = levelOf(xp[post]);
  return out;
}

/** XP d'une mission, avant partage entre les postes tenus (`rank` : rang du bâtiment dans la campagne, 0 hors campagne). */
export function missionXp(success: boolean, rank: number, expert: boolean): number {
  const base = success ? XP.win + XP.rank * Math.max(0, rank - 1) : XP.fail;
  return Math.round(base * (expert ? 1 + XP.expert : 1));
}

/**
 * XP gagnée par chaque joueur, poste par poste : l'XP de la mission est partagée au prorata du temps passé à chaque
 * poste (`posts`, en secondes ; sans temps, tout va au poste `post`). Un contrat rempli rapporte en plus à celui qui a
 * tenu son poste le plus longtemps.
 */
export function crewXp(
  crew: { id: string; post: Post; posts?: Partial<Record<Post, number>> }[],
  o: { success: boolean; rank: number; expert: boolean; contracts?: Post[] },
): Record<string, Partial<Record<Post, number>>> {
  const base = missionXp(o.success, o.rank, o.expert);
  const out: Record<string, Partial<Record<Post, number>>> = {};
  const time = (c: (typeof crew)[number], post: Post) => c.posts?.[post] ?? 0;
  for (const c of crew) {
    const total = POSTS.reduce((a, post) => a + time(c, post), 0);
    const gain: Partial<Record<Post, number>> = {};
    if (total <= 0) gain[c.post] = base;
    else for (const post of POSTS) if (time(c, post) > 0) gain[post] = Math.round((base * time(c, post)) / total);
    out[c.id] = gain;
  }
  for (const post of o.contracts ?? []) {
    let best = crew.find((c) => c.post === post);
    for (const c of crew) if (time(c, post) > (best ? time(best, post) : 0)) best = c;
    if (best) out[best.id][post] = (out[best.id][post] ?? 0) + Math.round(XP.contract * (o.expert ? 1 + XP.expert : 1));
  }
  for (const gain of Object.values(out)) for (const post of POSTS) if (gain[post] === 0) delete gain[post];
  return out;
}

/** Mode développeur : l'XP qui manque pour passer le niveau suivant d'un poste, offerte. */
export function devLevelUp(p: Progress, post: Post): Progress | string {
  const lvl = levelOf(p.xp[post]);
  if (lvl >= MAX_TALENT) return 'Niveau maximum atteint';
  return { ...p, xp: { ...p.xp, [post]: TALENT_XP[lvl] } };
}

/** Exigences non remplies par l'équipe (poste tenu par un joueur du niveau requis). */
export function missing(req: Requirement | undefined, crew: { post: Post; talents: Record<Post, number> }[]): [Post, number][] {
  const out: [Post, number][] = [];
  for (const post of POSTS) {
    const need = req?.[post];
    if (need && !crew.some((c) => c.post === post && c.talents[post] >= need)) out.push([post, need]);
  }
  return out;
}

/** « Coureur niv. 3, Guetteur niv. 4 ». */
export function reqText(req: [Post, number][]): string {
  return req.map(([post, n]) => `${POST_INFO[post].name} niv. ${n}`).join(', ');
}
