// Talents : chaque mission rapporte de l'expérience (XP) au poste tenu ; l'XP d'un poste le fait monter de niveau
// (1 à 5), et chaque niveau débloque un talent. Certains bâtiments exigent des spécialistes d'un niveau minimum.
import { ALARM_CUT, BARATIN_COST, BARATIN_TIME, CAM_DESTROY, GUARD_FEEL, LASER_CUTS, NEUTRALIZE, SPEED_WITH_VALUABLE, WHISTLE } from './constants';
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
// Un talent marqué `soon` reste affiché dans l'arbre, sans effet en jeu.

export interface TalentDef {
  post: Post;
  /** niveau du poste qui le débloque (1 à MAX_TALENT) */
  level: number;
  name: string;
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
const ghost = { time: 5 };
const whistle = { extra: 1 };
const pockets = { speed: 3.1 };
const divert = { bonus: 2 };
const gab = { time: 0.7, cost: 0.12 };
const neutralize = { extra: 1 };
const foresight = { time: 4 };
const sleep = { time: 25 };
const loop = { bonus: 3 };
const sabotage = { extra: 1 };
const transfer = { speed: 1.6 };
const blackout = { time: 8 };
const bypass = { bonus: 2 };
const spare = { extra: 1 };
const lockpick = { time: 6 };
const detector = { range: 2.5 };
const short = { time: 6, range: 5 };

export const TALENTS = {
  // 🏃 Coureur
  soft: { post: 'runner', level: 1, name: 'Pas feutré', v: soft, desc: `Un garde qui vous tourne le dos ne vous sent plus qu’à ${fr(soft.feel)} case (au lieu de ${fr(GUARD_FEEL)}).` },
  sprint: { post: 'runner', level: 2, name: 'Sprint', v: sprint, desc: `[Maj] : vitesse ×${fr(sprint.mult)} pendant ${sprint.time} s, une fois par casse.` },
  ghost: {
    post: 'runner',
    level: 3,
    name: 'Fantôme',
    v: ghost,
    desc: `[R] : invisible pour les gardes et les caméras pendant ${ghost.time} s, une fois par casse. Les lasers et le contact d’un garde vous arrêtent toujours.`,
  },
  whistle: { post: 'runner', level: 4, name: 'Double sifflet', v: whistle, desc: `[C] : ${WHISTLE + whistle.extra} coups de sifflet par casse au lieu de ${WHISTLE}.` },
  pockets: { post: 'runner', level: 5, name: 'Poches profondes', v: pockets, desc: `Un objet de valeur ne vous ralentit presque plus (vitesse ${fr(pockets.speed)} au lieu de ${fr(SPEED_WITH_VALUABLE)}).` },
  // 👁 Guetteur
  divert: { post: 'guard', level: 1, name: 'Diversion longue', v: divert, desc: `Au van : un garde retourné le reste ${POWER_TIME.guard + divert.bonus} s au lieu de ${POWER_TIME.guard}.` },
  gab: {
    post: 'guard',
    level: 2,
    name: 'Bagou',
    v: gab,
    desc: `Déguisé : le baratin dure ${fr(BARATIN_TIME * gab.time)} s au lieu de ${BARATIN_TIME} et ne coûte que ${Math.round(gab.cost * 100)} % de crédibilité (au lieu de ${Math.round(BARATIN_COST * 100)}).`,
  },
  neutralize: { post: 'guard', level: 3, name: 'Coup double', v: neutralize, desc: `${NEUTRALIZE + neutralize.extra} neutralisations par casse au lieu de ${NEUTRALIZE}.` },
  foresight: { post: 'guard', level: 4, name: 'Prévision', v: foresight, desc: `Au van : le scanner montre où va chaque garde dans les ${foresight.time} prochaines secondes.` },
  sleep: {
    post: 'guard',
    level: 5,
    name: 'Somnifère',
    v: sleep,
    desc: `Une fois par casse, depuis le van : un clic sur un garde l’endort sur place ${sleep.time} s. Il ne voit plus rien, et ce n’est pas un corps : personne ne donne l’alerte.`,
  },
  // 📡 Hacker
  loop: { post: 'hacker', level: 1, name: 'Boucle vidéo', v: loop, desc: `Caméras coupées ${POWER_TIME.camera + loop.bonus} s au lieu de ${POWER_TIME.camera}, au van comme à la console.` },
  sabotage: { post: 'hacker', level: 2, name: 'Sabotage', v: sabotage, desc: `Branché à la console : ${CAM_DESTROY + sabotage.extra} caméras à détruire par casse au lieu de ${CAM_DESTROY}.` },
  transfer: { post: 'hacker', level: 3, name: 'Transfert rapide', v: transfer, desc: `Branché à la console : l’alarme du coffre se coupe en ${fr(ALARM_CUT / transfer.speed)} s au lieu de ${ALARM_CUT}.` },
  remote: { post: 'hacker', level: 4, name: 'Accès distant', v: {}, desc: 'Branché à la console : un clic sur un terminal le pirate à distance.' },
  blackout: { post: 'hacker', level: 5, name: 'Panne de secteur', v: blackout, desc: `Une fois par casse, depuis la console : toutes les caméras du bâtiment s’éteignent ${blackout.time} s.` },
  // 🔧 Technicien
  bypass: { post: 'tech', level: 1, name: 'Dérivation', v: bypass, desc: `Au van : lasers coupés et grilles ouvertes ${POWER_TIME.laser + bypass.bonus} s au lieu de ${POWER_TIME.laser}.` },
  spare: { post: 'tech', level: 2, name: 'Pince de rechange', v: spare, desc: `${LASER_CUTS + spare.extra} lasers à couper pour de bon à la pince par casse au lieu de ${LASER_CUTS}.` },
  lockpick: { post: 'tech', level: 3, name: 'Crochetage', v: lockpick, desc: `[E] maintenu ${lockpick.time} s : ouvrir une porte à badge sans le badge.` },
  detector: { post: 'tech', level: 4, name: 'Détecteur', v: detector, desc: `Tant que vous tenez le poste, le Coureur aperçoit les lasers à moins de ${fr(detector.range)} cases de lui.` },
  short: {
    post: 'tech',
    level: 5,
    name: 'Court-circuit',
    v: short,
    desc: `Une fois par casse, depuis le van : un clic sur un laser ou une grille coupe tout son circuit ▲ ● ■ (lasers, caméras et grilles reliés) ${short.time} s. Hors circuit : tout ce qui est à moins de ${short.range} cases.`,
  },
} satisfies Record<string, TalentDef>;

export type TalentId = keyof typeof TALENTS;
/** Talents du Coureur à usage unique, déclenchés au clavier. */
export type Skill = 'sprint' | 'ghost';

/** Qui peut avoir des talents : son poste et son niveau à ce poste. */
export interface TalentHolder {
  post?: Post;
  lvl?: number;
}

/** Ce joueur a-t-il ce talent ? En équipe, il faut tenir son poste au niveau requis ; seul, on a ceux de son niveau. */
export function hasTalent(id: TalentId, who: TalentHolder | undefined, crew = true): boolean {
  const t: TalentDef = TALENTS[id];
  return !!who && !t.soon && (!crew || who.post === t.post) && (who.lvl ?? 0) >= t.level;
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
