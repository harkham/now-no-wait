// Entraînement : un rôle après l'autre, chacun joué en scène sur un tout petit plan, avec Lulu (voir server/scene.ts).
// Les fiches (accueil, présentation, savoir-faire, bilan) forment le wiki.
import {
  ALARM_CUT,
  BARATIN_COOLDOWN,
  COUNT_COOLDOWN,
  BARATIN_MAX,
  BARATIN_TIME,
  CAM_DESTROY,
  CONSOLE_COOLDOWN,
  CUT_TIME,
  DIAL_ALARM,
  EMP_CHARGES,
  EMP_DURATION,
  ESCAPE_TIME,
  GAME_NAME,
  JAM_TIME,
  NEUTRALIZE_TIME,
  STUN_TIME_ROUGH,
  SEARCH_TIME,
  NEUTRALIZE_TIME_FRESH,
  NEUTRALIZE_FRESH,
  KO_NOISE_RANGE,
  PLAYER_SPEED,
  RESPAWN_TIME,
  SCORE,
  SPEED_WITH_BODY,
  SPEED_WITH_DIAMOND,
  SPEED_WITH_VALUABLE,
  STUN_TIME,
  TORCH_NEAR,
  TERMINAL_ACTIVE,
  VISION_NEAR,
  WEDGE_TIME,
  WHISTLE_RANGE,
  WHISTLE_WAIT,
} from './constants';
import { LOCK_PINS, PATROL_WARN } from './crew';
import { CAMPAIGN, CAMPAIGN_SEASONS, PRESET_SPECS, presetSeason, REQUIREMENTS, SEASON_SPAN } from './presets';
import { POST_INFO, POSTS, POWER_COOLDOWN, POWER_TIME, type Post } from './roles';
import { ARREST_FEE, fmtMoney, fmtNum, STAKE_BONUS, STAKES } from './scoring';
import { BAG_MAX, GEAR, GEAR_IDS } from './gear';
import { PAINT_IDS, PAINTS_VAN, VEHICLE_IDS, VEHICLES } from './cosmetics';
import { MAX_TALENT, TALENT_XP, TALENTS, talentsOf, XP } from './talents';
import { EVENING_IDS, EVENINGS } from './evenings';
import { RAIN_FEEL } from './season';
import { SEASON_IDS, SEASONS } from './season';
import { DEFAULT_WEATHER, WEATHER_IDS, WEATHERS } from './weather';
import {
  ALERT_CALL,
  ALERT_CAUSES,
  ALERT_POLICE,
  BLAST_RADIUS,
  CHARGE_DELAY,
  CHARGE_PLANT,
  DRILL_NOISE,
  DRILL_TIME,
  FEAT_BONUS,
  FEATS,
  GUARD_ROLES,
  RADIO_PERIOD,
  ROPE_TIME,
  WARY_TIME,
  type FeatId,
} from './rules';

/** Causes d'un palier d'alerte, en toutes lettres. */
function causes(lvl: 1 | 2): string {
  return Object.values(ALERT_CAUSES)
    .filter((c) => c.lvl === lvl)
    .map((c) => c.text)
    .join(', ');
}

/** Nombre à virgule, à la française. */
const fr = (n: number) => String(n).replace('.', ',');

/** Section « Vos talents » d'un poste (wiki) : tirée du registre des talents (shared/talents.ts). */
function talentSection(post: Post): { title: string; items: TutoText[]; wiki: boolean } {
  return {
    title: 'Vos talents',
    wiki: true,
    items: [
      'Gagnés avec l’XP du poste, ils ne servent qu’à ce poste (et pas à l’entraînement). Les **gadgets** 🧰 sont des outils : un seul emporté par casse, choisi au salon parmi ceux de votre niveau.',
      ...talentsOf(post).map(([, t]) => `${t.gadget ? '🧰 ' : ''}**${t.name}** (niveau ${t.level}) : ${t.desc}`),
    ],
  };
}

/** Détail réservé au wiki : l'entraînement ne montre que l'essentiel. */
export interface WikiOnly {
  wiki: string;
}
export type TutoText = string | WikiOnly;
const wiki = (text: string): WikiOnly => ({ wiki: text });

/** Fiche d'explication, affichée en fenêtre à valider (et gardée dans le carnet). [E] y devient une touche, **texte** du gras. */
export interface TutoCard {
  title: string;
  body: TutoText[];
  /** listes titrées (ce que l'on voit, ses capacités, conseils…) ; `wiki` : section absente de l'entraînement */
  sections?: { title: string; items: TutoText[]; risk?: boolean; wiki?: boolean }[];
  /** fiche d'accueil absente de l'entraînement */
  wiki?: boolean;
}

/** Savoir-faire d'un rôle : une fiche du wiki (l'entraînement, lui, se joue en scène). */
export interface TutoMission {
  text: string;
  /** marche à suivre détaillée */
  steps: TutoText[];
  /** à quoi ça sert en vrai casse, quand s'en servir */
  why: TutoText[];
  /** pièges, limites et risques */
  risk: TutoText[];
}

export interface TutoStage {
  post: Post;
  /** plan tout prêt (voir shared/presets.ts) */
  level: string;
  /** présentation du rôle (wiki, carnet) */
  intro: TutoCard;
  /** bilan du rôle, à la fin de sa scène */
  outro: TutoCard;
  /** savoir-faire du rôle (wiki) */
  missions: TutoMission[];
  /** la scène jouée à l'entraînement, avec des complices joués par le serveur (voir server/scene.ts) */
  scene: { title: string; chapters: string[] };
  /** seul au van, on change de poste en cours de casse ([Tab]), comme dans une partie à moins de quatre */
  swap?: boolean;
}

/** Accueil : fiches lues avant le premier rôle. */
export const TUTO_WELCOME: TutoCard[] = [
  {
    title: 'Bienvenue dans l’équipe !',
    body: [
      `${GAME_NAME} est un casse **en équipe et à la voix** : au van, l’écran du scanner montre toute la sécurité, mais sur le terrain, chacun n’en voit qu’une partie. Ceux du van la décrivent aux autres. Le but : ouvrir le coffre, prendre le **diamant** et le ramener au van sans se faire arrêter.`,
      'Cet entraînement se joue **seul**. Vous allez tenir les quatre postes l’un après l’autre, chacun sur un tout petit plan : 🔧 Technicien (c’est lui qui ouvre la porte), 👁 Guetteur, 📡 Hacker, puis 🏃 Coureur. Et pour finir, plusieurs à la fois, comme dans une partie à deux.',
    ],
    sections: [
      {
        title: 'Les quatre postes',
        items: [
          '🏃 **Coureur** : il vole le butin et ouvre le coffre. Il ne voit **ni les caméras ni les lasers** : il avance à la voix des autres.',
          '👁 **Guetteur** : il voit les gardes et s’en occupe. Il trouve **la clé du coffre**.',
          '📡 **Hacker** : il voit les caméras et les coupe. Il coupe **l’alarme du coffre**.',
          '🔧 **Technicien** : il voit les lasers et les grilles. Il **ouvre la porte de service** et **guide le Coureur au coffre**.',
        ],
      },
      {
        title: 'Moins de quatre joueurs ?',
        wiki: true,
        items: [
          'Un vrai casse se joue **de 2 à 4 joueurs**, un par poste.',
          'À moins de quatre, chacun n’a que les pouvoirs de son poste, mais peut **en changer** pendant le casse ([Tab]), au van comme sur le terrain, pour prendre celui qui manque au bon moment.',
        ],
      },
    ],
  },
  {
    title: 'Le déroulé d’un casse',
    wiki: true,
    body: ['Chaque poste a une tâche que lui seul peut faire, et elles s’enchaînent. Tant qu’une tâche n’est pas faite, l’équipe est bloquée : **le casse avance au rythme de chacun**.'],
    sections: [
      {
        title: 'Dans l’ordre',
        items: [
          `**1. Entrer** : le 🔧 Technicien crochète la porte de service, ${LOCK_PINS} goupilles. Il ne sent rien : **les autres écoutent la serrure** au stéthoscope et lui crient « Maintenant ! ». Avant, personne n’entre dans le bâtiment.`,
          '**2. Préparer le coffre** : le 📡 Hacker coupe l’alarme du coffre à la console ; le 👁 Guetteur fait tomber la clé du garde qui la porte, et le 🏃 Coureur la ramasse (n’importe qui le peut).',
          '**3. Le butin** : pendant ce temps, le 🏃 Coureur vole les objets de valeur et les sort du bâtiment, un par un.',
          '**4. Le coffre** : le 🏃 Coureur tourne le cadran ; au van, on lit les vibrations (c’est le travail du 🔧 Technicien, mais tout le van les voit) et on lui dit quand valider. Trois nombres, et le coffre s’ouvre.',
          `**5. La fuite** : la police est appelée, elle arrive dans ${ESCAPE_TIME} s. Le diamant doit sortir du bâtiment avant, et toute l’équipe avec lui.`,
          wiki('Le casse n’a **pas de chrono** : prenez le temps qu’il faut pour repérer et préparer. Seule la fuite est comptée.'),
        ],
      },
      {
        title: '⚠ Attention',
        risk: true,
        items: [
          'Ouvrez le coffre **en dernier** : une fois la police appelée, plus le temps de voler les objets de valeur.',
          'Un mauvais nombre au cadran déclenche l’alarme et remet la combinaison à zéro : on ne valide qu’au pic.',
          'Pendant le crochetage, une **ronde** de police passe dans la rue : seuls les coéquipiers du 🔧 Technicien voient sa voiture arriver, puis passer au pas devant la porte. S’il touche la serrure pendant qu’elle passe, toutes les goupilles retombent.',
        ],
      },
    ],
  },
  {
    title: 'Le van et le terrain',
    wiki: true,
    body: [
      'En vrai casse, **tout le monde part du van**. Au van, on regarde l’écran du scanner : on voit **toute la sécurité** (gardes, caméras, lasers) sur tout le plan, et on agit à distance d’un clic sur celle de son poste.',
      'Chacun peut aussi **descendre sur le terrain** pour les tâches que lui seul sait faire, puis remonter au van.',
    ],
    sections: [
      {
        title: 'Les commandes',
        items: [
          'Descendre du van : [E] ou le bouton « Sortir du van ». Y remonter : [E] sur le trottoir, les mains vides.',
          'Se déplacer : [Z][Q][S][D] (ou [W][A][S][D]) ou les flèches. Interagir : [E] (maintenir pour les actions longues). Lâcher ce qu’on porte : [G].',
          `Au van, un clic sur un dispositif de votre couche lance votre **pouvoir** (quelques secondes), puis ${POWER_COOLDOWN} s de recharge.`,
          '[M] maintenu : le **plan du bâtiment** déplié (la vue d’ensemble). Vous restez sur place le temps de le lire.',
          'La **barre des pouvoirs**, en bas de l’écran, montre vos pouvoirs, gadgets et matériel avec leur touche et leur état. [Espace] la replie (les icônes seules) pour dégager la vue.',
          `Dans le dos d’un garde, [E] l’**assomme** : ${STUN_TIME} s et sans bruit pour le 👁 Guetteur, ${STUN_TIME_ROUGH} s et bruyant pour les autres (les gardes à moins de ${KO_NOISE_RANGE} cases viennent voir). Seul le Guetteur neutralise et fouille un garde à terre. Un corps vu par un garde : le casse est raté.`,
          'Les touches se changent dans les **Options** (accueil ou menu pause), avec aussi des couleurs adaptées au daltonisme (caméras bleues, lasers ambre) et des effets allégés pour les petites machines.',
        ],
      },
      {
        title: 'Dans le bâtiment',
        items: [
          'La caméra **vous suit de près** : vous ne voyez plus tout le plan, seulement les alentours. Le plan d’ensemble, c’est l’affaire du van.',
          'Les coéquipiers et les signaux qui sortent du cadre sont indiqués par une **flèche au bord de l’écran**. Les tracés du tableau apparaissent au sol, à la craie.',
          `De nuit, avec la **lampe torche**, vous ne voyez bien que **devant vous**, plus ${fr(TORCH_NEAR)} cases tout autour. Les gardes dans votre dos, c’est l’équipe qui vous les annonce. De jour, on voit tout autour de soi.`,
          'Branché à la console, le 📡 Hacker retrouve la vue d’ensemble : il regarde les écrans.',
        ],
      },
      {
        title: 'Se parler',
        items: [
          'Le jeu se joue **en vocal** : annoncez ce que vous voyez, comptez à voix haute avant un pouvoir, dites où vous allez.',
          'Un clic ailleurs que sur un dispositif pose un **signal** sur le plan, visible par toute l’équipe. Un **clic droit** ouvre la roue des ordres : ✋ Stop, ➜ Fonce, ⚠ Danger ou 📍 Ici, à l’endroit visé.',
          `[T] lance un **compte à rebours** chez toute l’équipe : « 3, 2, 1… maintenant ! », pile au même instant. Idéal pour couper une caméra au moment où le Coureur passe (un toutes les ${COUNT_COOLDOWN} s au plus).`,
          'Si l’hôte l’a activé, le **tableau** permet à ceux qui sont au van de tracer sur le plan (chemins, zones à éviter).',
        ],
      },
      {
        title: '⚠ Attention',
        risk: true,
        items: [
          'Sur le terrain, on ne voit plus que ce qui est **autour de soi** : pendant ce temps, l’équipe perd vos yeux. Prévenez-la avant de sortir, et remontez vite.',
          'Seul le 👁 Guetteur est déguisé : les autres sont repérés par les gardes et les caméras comme le Coureur.',
        ],
      },
    ],
  },
  {
    title: 'Se faire prendre',
    wiki: true,
    body: ['Le danger vient de trois choses : **les gardes**, **les caméras** et **les lasers**. Sur le terrain, chacun n’en voit qu’une partie : c’est pour ça qu’il faut se parler.'],
    sections: [
      {
        title: 'Comment on est repéré',
        items: [
          'Un garde ou une caméra qui vous voit remplit une **jauge de soupçon**, d’autant plus vite que vous êtes proche. Pleine : arrêté. Hors de vue, elle redescend.',
          'Toucher un garde ou un laser allumé : **arrêté sur-le-champ**.',
          'Les murs et les portes fermées cachent de la vue.',
          'Dans le bâtiment, l’onde de chacun de vos pas montre jusqu’où un garde vous sent, même de dos ; celle du sifflet, jusqu’où il porte.',
        ],
      },
      {
        title: 'Et après',
        items: [
          `Arrêté, on lâche ce qu’on portait et on repart du van ${RESPAWN_TIME} s plus tard. Un coéquipier peut vous libérer avant : [E] maintenu près de vous.`,
          'Chaque arrestation coûte **50 000 € d’avocat** et déclenche l’alarme : les rondes des gardes accélèrent un moment.',
        ],
      },
      {
        title: '⚠ Ce qui fait rater le casse',
        risk: true,
        items: [
          'Un **garde à terre** (assommé ou neutralisé) vu par un autre garde : alerte générale.',
          `La **police** qui arrive avant que le diamant soit sorti (${ESCAPE_TIME} s après l’ouverture du coffre).`,
          'En mode **Expert** (réglage du salon) : la moindre faute, arrestation comprise. En échange, le butin est majoré de 50 %.',
        ],
      },
    ],
  },
  {
    title: 'Le butin',
    wiki: true,
    body: [
      'Chaque casse rapporte à toute l’équipe : chacun empoche tout le butin de la manche.',
      'L’argent ne débloque pas les talents (c’est l’XP) : il se dépense au **marché noir**, en matériel et en peintures du van, et sert de **mise** pour les gros coups.',
    ],
    sections: [
      {
        title: 'Ce qui rapporte',
        items: [
          '💎 Le diamant : **1 000 000 €**.',
          '🖼 Chaque objet de valeur sorti du bâtiment : **150 000 €**.',
          '📜 Chaque contrat rempli (faire les poches de gardes, couper un laser à la pince…) : **100 000 €**.',
          `Casse raté : le coffre percé rapporte quand même **${fmtMoney(SCORE.vaultOpened)}**, et le diamant pris en main **${fmtMoney(SCORE.diamondTouched)}** de plus.`,
        ],
      },
      {
        title: '⚠ Ce qui coûte',
        risk: true,
        items: [
          `Chaque arrestation : **−${fmtMoney(ARREST_FEE)}** (sauf la première de qui a pris un ${GEAR.lawyer.icon} ${GEAR.lawyer.name}).`,
          `Chaque complice encore dans le bâtiment quand le diamant sort : **−${fmtMoney(ARREST_FEE)}**.`,
        ],
      },
      {
        title: '💰 Les gros coups',
        items: [
          `Les ${Object.keys(STAKES).length} derniers bâtiments de la campagne demandent une **mise** à chaque cambrioleur : ${Object.values(STAKES).map((v) => `**${fmtMoney(v)}**`).join(', ')}. Elle s’affiche dans la liste des bâtiments du salon ; il faut l’avoir pour partir.`,
          `Casse réussi : le butin est majoré de **${STAKE_BONUS * 100} %**, puis la mise est déduite. Casse raté : la mise est perdue (votre argent ne descend pas sous zéro).`,
        ],
      },
    ],
  },
  {
    title: 'Le marché noir',
    wiki: true,
    body: [
      'Depuis l’accueil, le salon ou l’écran des résultats, dépensez votre butin. Le matériel va dans votre **sac** et part avec vous au casse suivant : **un exemplaire de chaque objet** par casse. Ce qui n’a pas servi revient dans le sac.',
    ],
    sections: [
      { title: 'Le matériel', items: GEAR_IDS.map((id) => `${GEAR[id].icon} **${GEAR[id].name}** (${fmtMoney(GEAR[id].price)}) : ${GEAR[id].desc}`) },
      {
        title: 'Les peintures du van',
        items: [
          'Sans effet sur le jeu. L’hôte choisit la peinture du van de l’équipe parmi les siennes.',
          PAINT_IDS.filter((id) => PAINTS_VAN[id].price > 0)
            .map((id) => `${PAINTS_VAN[id].name} (${fmtMoney(PAINTS_VAN[id].price)})`)
            .join(' · '),
        ],
      },
      {
        title: 'Les véhicules',
        items: [
          'Sans effet sur le jeu non plus : une autre carrosserie pour le van de l’équipe, qui garde la bande de la peinture et fait entendre son klaxon à l’arrivée et à la fuite. L’hôte choisit le véhicule de l’équipe parmi les siens.',
          ...VEHICLE_IDS.filter((id) => VEHICLES[id].price > 0).map((id) => `**${VEHICLES[id].name}** (${fmtMoney(VEHICLES[id].price)}) : ${VEHICLES[id].desc}`),
        ],
      },
      {
        title: '⚠ Attention',
        risk: true,
        items: [
          `Au plus **${BAG_MAX}** exemplaires d’un même objet dans le sac.`,
          'Ce qui agit dès le départ (Passe-partout, Repérages, Pot-de-vin) sert à toute l’équipe : si deux joueurs l’ont pris, un seul est utilisé.',
          'Pas de matériel à l’entraînement.',
        ],
      },
    ],
  },
  {
    title: 'L’expérience et les talents',
    wiki: true,
    body: [
      `Chaque mission rapporte de l’**XP** au poste que vous avez tenu. À chaque palier, le poste monte d’un niveau (jusqu’au niveau ${MAX_TALENT}) et débloque un **talent** : l’arbre de talents se consulte depuis l’accueil.`,
      'Deux sortes de talents : les **savoir-faire**, toujours actifs, et les **gadgets** 🧰, des outils qui changent la carte (un trou dans un mur, une vitre découpée, un faux appel radio…). **Un seul gadget par casse** : on le choisit au salon, sous son poste, parmi ceux de son niveau. Chaque gadget sert une fois par casse et se paie sur place : du temps immobile, du bruit, ou une trace qui reste.',
      'Certains bâtiments exigent des **spécialistes** : un joueur à tel poste, avec un niveau minimum.',
    ],
    sections: [
      {
        title: 'Ce qui rapporte de l’XP',
        items: [
          `Casse réussi : **${XP.win} XP**, plus **${XP.rank} XP** par rang du bâtiment dans la campagne au-delà du premier. Hors campagne (Casse d’initiation, plans de l’Atelier) : comme le premier.`,
          `Casse raté : **${XP.fail} XP**.`,
          `Contrat rempli : **${XP.contract} XP** de plus pour son poste, à celui qui l’a tenu le plus longtemps.`,
          `Mode **Expert** : **+${XP.expert * 100} %** d’XP.`,
          'Changé de poste en cours de casse ? L’XP se partage entre vos postes, selon le temps passé à chacun.',
        ],
      },
      {
        title: 'Les paliers',
        items: [`XP cumulée à un poste pour chaque niveau : ${TALENT_XP.map((x, i) => `niveau ${i + 1} à **${fmtNum(x)} XP**`).join(', ')}.`],
      },
      {
        title: '⚠ Ce qui ne rapporte rien',
        risk: true,
        items: ['L’entraînement et les tests de plan de l’Atelier : ni butin, ni XP.'],
      },
    ],
  },
  {
    title: 'Comment marche l’entraînement',
    body: [
      '**Lulu** monte une équipe pour un gros coup : chaque soir, elle vous essaie à un poste. Chaque rôle se joue comme une **scène** : elle vous parle en bulles et avance quand vous lui ouvrez la voie. Pas de fiche à lire en chemin : tout se découvre en jouant.',
      'L’**objectif du moment** reste affiché à gauche de l’écran. Si vous tardez, Lulu vous donne un coup de pouce.',
    ],
    sections: [
      {
        title: 'Pour vous y retrouver',
        items: [
          wiki('Les chapitres de la scène sont listés à droite de l’écran, et un repère signale sur le plan où aller.'),
          'Le **carnet** ([H]) garde la fiche de chaque rôle joué : relisez-la quand vous voulez, le jeu se met en pause.',
          wiki('Le bouton ⓘ à côté de votre rôle, en haut de l’écran, affiche la carte de votre rôle et toutes vos commandes. [Échap] ouvre le menu (pause, recommencer, quitter).'),
          'Arrêté ? Pas grave : vous repartez quelques secondes plus tard, un peu avant l’endroit où vous avez été pris.',
          'Ces fiches vont à l’essentiel : tout est détaillé dans le **Wiki**, depuis l’accueil ou le menu pause ([Échap]).',
        ],
      },
      {
        title: 'Différences avec un vrai casse',
        wiki: true,
        items: [
          'La police ne vient pas : prenez votre temps.',
          'Toujours de nuit, sans lampe torche : on voit tout autour de soi.',
          'Vous jouez seul, avec Lulu, jouée par l’ordinateur : là où une vraie équipe se parle à la voix, c’est elle qui vous guide.',
          'Au cadran, un mauvais nombre ne déclenche pas d’alarme : Lulu vous reprend, sans tout remettre à zéro.',
          'Un corps découvert ne fait pas rater : l’alarme sonne, et le corps retourne là où le garde est tombé.',
          'Vos talents ne comptent pas, et l’entraînement **ne rapporte rien** : ni butin, ni XP.',
        ],
      },
    ],
  },
];

/** « 🏃 2 · 📡 1 » : spécialistes exigés par un bâtiment de la campagne. */
function reqText(key: string): string {
  const req = REQUIREMENTS[key];
  return POSTS.filter((p) => req?.[p])
    .map((p) => `${POST_INFO[p].emoji} ${req![p]}`)
    .join(' · ');
}

/** Wiki seulement : ce que l'entraînement ne montre pas. */
export const WIKI_CARDS: TutoCard[] = [
  {
    title: 'La campagne',
    body: [
      `${CAMPAIGN.length} bâtiments, du plus simple au plus gardé. Au départ, seul le premier est ouvert : chaque casse réussi débloque le suivant, pour toute l’équipe (dans une partie, ce sont les bâtiments de l’hôte qui comptent : un bâtiment fermé ne se choisit pas au salon). En mode dev, tout est ouvert.`,
      'Chaque bâtiment ajoute une **mécanique** à celles d’avant, et se résout de plusieurs façons : un chemin par poste, des rondes qui se croisent, des recoins où attendre. Au salon, la liste des bâtiments montre le plan de chacun et dit ce qu’il apprend.',
      `La campagne traverse l’année : ${SEASON_SPAN} bâtiments par saison, ${CAMPAIGN_SEASONS.map((s) => `${SEASONS[s].icon} ${SEASONS[s].name.toLowerCase()}`).join(', ')}. Les derniers casses se font sous la neige.`,
    ],
    sections: [
      {
        title: 'Les bâtiments',
        items: CAMPAIGN.map((k, i) => {
          const spec = PRESET_SPECS[k];
          const req = reqText(k);
          const season = presetSeason(k);
          const wt = `${season ? ` ${SEASONS[season].icon}` : ''}${spec.weather && spec.weather !== DEFAULT_WEATHER ? ` ${WEATHERS[spec.weather].icon}` : ''}${spec.evening ? ` ${EVENINGS[spec.evening].icon}` : ''}`;
          const feats = (spec.rules?.feats ?? []).filter((f): f is FeatId => f in FEATS);
          return `${i + 1}. **${spec.name}**${wt}${spec.intro ? ` : ${spec.intro.replace(/^Nouveau : /, '')}` : ''}${req ? ` (exige ${req})` : ''}${feats.length ? ` · défis ${feats.map((f) => `${FEATS[f].icon} ${FEATS[f].name}`).join(', ')}` : ''}`;
        }),
      },
      {
        title: 'Les consignes',
        items: [
          'Dans un bâtiment de la campagne, une **consigne** s’affiche en haut de l’écran selon la pièce où se trouve le Coureur (ou vous-même, sur le terrain) et selon votre poste : ce qu’il y a à savoir dans cette pièce, et à qui revient le travail.',
          'Les rondes, caméras et lasers sont les mêmes à chaque casse, à la seconde près : une fenêtre repérée au scanner se retrouve au casse suivant.',
        ],
      },
      {
        title: '⚠ Attention',
        risk: true,
        items: ['Les gardes aussi appuient sur les plaques, voient à travers les vitres et ouvrent les portes en passant.', 'Un bâtiment qui exige des spécialistes ne se lance pas sans eux (sauf en mode dev).'],
      },
    ],
  },
  {
    title: 'Le banc d’essai : l’Hôtel des ventes Valmont',
    body: [
      'Un bâtiment hors campagne, sans exigence, qui réunit toutes les **mécaniques avancées** : à choisir au salon, en fin de liste. Les autres bâtiments se jouent comme toujours.',
      'Trois entrées, quatre façons d’ouvrir le coffre, des gardes qui ont chacun leurs règles, des paliers d’alerte au lieu d’un casse raté sur-le-champ, et des **défis** à réussir.',
    ],
    sections: [
      {
        title: 'Trois entrées',
        items: [
          '🚪 La **porte de service** : le Technicien la crochète (s’il est dans l’équipe).',
          '🪪 L’**entrée du personnel** : il faut le badge vert, dans la poche de l’employé de nuit (baratin complet, ou assommé : il tombe par terre).',
          `🪢 La **verrière** : par l’échelle de secours dehors, on monte sur le toit et on descend par la corde (E maintenu ${ROPE_TIME} s, les mains vides). On remonte de la même façon… mais on ne grimpe pas avec le diamant.`,
          'De la rue, chaque entrée se repère à sa lumière et aux chevrons qui y mènent : verts pour la porte de service, à la couleur du badge pour l’entrée du personnel, bleus pour l’échelle (des pas sur le toit montrent le chemin jusqu’à la verrière).',
        ],
      },
      {
        title: 'Quatre façons d’ouvrir le coffre',
        items: [
          '🔐 Le **cadran**, guidé par le Technicien : sans bruit.',
          '🗝 La **clé du chef** : elle tombe quand on maîtrise le chef de la sécurité ; qui la ramasse ouvre le coffre d’un coup (E), sans bruit.',
          `🔩 La **perceuse** (atelier) : portée jusqu’au coffre, E maintenu ${DRILL_TIME} s. Toutes les ${DRILL_NOISE} s, le bruit attire les gardes alentour.`,
          `🧨 La **charge explosive** (atelier) : posée contre le coffre (E maintenu ${CHARGE_PLANT} s), elle saute ${CHARGE_DELAY} s plus tard. Le coffre s’ouvre, c’est l’alerte, et qui est à moins de ${BLAST_RADIUS} cases est arrêté.`,
          `Perceuse et explosif déclenchent l’alarme du coffre : ${ESCAPE_TIME} s pour ramener le diamant au van.`,
        ],
      },
    ],
  },
  {
    title: 'Les gardes particuliers',
    body: ['Dans certains bâtiments (le banc d’essai), tous les gardes ne se ressemblent pas : une icône au-dessus d’eux dit qui ils sont.'],
    sections: [
      {
        title: 'Qui est qui',
        items: [
          ...(Object.keys(GUARD_ROLES) as (keyof typeof GUARD_ROLES)[]).map((r) => `${GUARD_ROLES[r].icon} **${GUARD_ROLES[r].name}** : ${GUARD_ROLES[r].desc}`),
          `📻 **Binôme** : deux gardes reliés par un pointillé s’appellent à la radio toutes les ${RADIO_PERIOD} s (le compte à rebours s’affiche au-dessus d’eux juste avant). Si l’un ne répond plus (assommé, endormi), l’autre donne l’alerte et va voir : prenez les deux entre deux appels, ou passez sans les toucher.`,
          '💤 **Renfort** : il dort dans la salle de pause et se lève à l’alerte. Endormi, on l’assomme de tous côtés ; il se rendort en se relevant.',
        ],
      },
      {
        title: 'Combinaisons',
        items: [
          'Un garde endormi (Somnifère, renfort) s’assomme de tous côtés, pas seulement de dos.',
          'L’opérateur vidéo attiré par un sifflet ou baratiné quitte ses écrans : les caméras ne servent plus à rien le temps qu’il revienne.',
          'Le chien remonte la piste : sifflez ou posez un leurre loin de votre chemin pour l’emmener ailleurs.',
        ],
      },
    ],
  },
  {
    title: 'Méfiance et alerte',
    body: [`Dans le banc d’essai, une faute ne fait pas rater le casse sur-le-champ : le bâtiment passe en **méfiance**, puis en **alerte**. Le palier s’affiche en haut de l’écran.`],
    sections: [
      {
        title: 'Les paliers',
        items: [
          `🟢 **Calme** : les rondes habituelles.`,
          `🟡 **Méfiance** (${WARY_TIME} s) : les gardes pressent le pas. Une autre faute pendant la méfiance, et c’est l’alerte. Causes : ${causes(1)}.`,
          `🔴 **Alerte** : la police est appelée (elle arrive au bout de ${ALERT_POLICE} s : le Hacker peut brouiller l’appel), les renforts se lèvent, et les gardes à moins de ${ALERT_CALL} cases accourent là où quelqu’un est repéré. Causes : ${causes(2)}.`,
        ],
      },
      { title: '⚠ Attention', risk: true, items: ['La perceuse et le chien donnent la méfiance, mais pas l’alerte à eux seuls.', 'La police arrivée avant que le diamant soit au van : le casse est raté.'] },
    ],
  },
  {
    title: 'Les défis',
    body: [
      `Certains bâtiments ont des **défis** : chacun rapporte **${fmtMoney(FEAT_BONUS)}** de plus à chaque casse où on le réussit, et reste acquis (🏅 dans la liste des bâtiments du salon). Pendant le casse, ils s’affichent sous les objectifs : en gris ceux qui sont déjà perdus, en vert ceux qui sont déjà faits (il reste à réussir le casse). Survolez-en un : il dit comment le réussir, ce qui le fait perdre et où vous en êtes.`,
      'Les premiers bâtiments de la campagne ont chacun un ou deux défis qui vont avec leur mécanique (voir « La campagne ») ; le banc d’essai les a tous.',
    ],
    sections: [{ title: 'Tous les défis', items: (Object.keys(FEATS) as (keyof typeof FEATS)[]).map((f) => `${FEATS[f].icon} **${FEATS[f].name}** : ${FEATS[f].desc}. ${FEATS[f].how} Perdu si : ${FEATS[f].lose[0].toLowerCase()}${FEATS[f].lose.slice(1)}`) }],
  },
  {
    title: 'Les soirées',
    body: [
      'En **soirée normale**, chaque bâtiment se joue exactement tel qu’il a été conçu : mêmes rondes, mêmes caméras, mêmes lasers, à la seconde près. Un plan peut fixer une **soirée** qui change la donne : elle est écrite dans le plan (bouton « Soirée » de l’Atelier), s’affiche dans la liste des bâtiments du salon et en haut de l’écran pendant le casse.',
      'La pluie n’est pas une soirée : elle vient des averses de la saison (voir « La météo et la saison »).',
    ],
    sections: [
      {
        title: 'Les soirées',
        items: EVENING_IDS.map((id) => `${EVENINGS[id].icon} **${EVENINGS[id].name}** : ${EVENINGS[id].desc}`),
      },
      {
        title: '⚠ Attention',
        risk: true,
        items: ['L’entraînement se joue toujours en soirée normale. En mode dev, l’hôte peut forcer la soirée au salon (normale ou l’une des soirées), comme la météo et la saison.'],
      },
    ],
  },
  {
    title: 'La météo et la saison',
    body: [
      'Chaque bâtiment a sa **météo**, fixée par son plan : de nuit, ou en plein jour. Elle s’affiche dans la liste des bâtiments du salon et en haut de l’écran quand ce n’est pas la nuit. Dans l’Atelier, le bouton « Météo » règle celle de votre plan. En mode dev, l’hôte peut forcer au salon la météo, la saison et la soirée du prochain casse.',
      'Dans la campagne, les quatre premiers bâtiments se cambriolent en plein jour ; l’Horlogerie Kessler est le premier casse de nuit, à la lampe torche.',
    ],
    sections: [
      {
        title: 'La saison',
        items: [
          'Chaque bâtiment a aussi sa **saison**, fixée par son plan (bouton « Saison » de l’Atelier) : elle change le décor (feuillage des arbres, sols, toits, ce qui tombe du ciel), pas les règles.',
          ...SEASON_IDS.map((id) => `${SEASONS[id].icon} **${SEASONS[id].name}** : ${SEASONS[id].desc}`),
        ],
      },
      {
        title: 'Les averses',
        items: [
          `Selon la saison, il pleut par moments : ${SEASON_IDS.filter((id) => SEASONS[id].rain.for > 0)
            .map((id) => `**${SEASONS[id].name.toLowerCase()}** ${fr(SEASONS[id].rain.for / 60)} min toutes les ${fr(SEASONS[id].rain.every / 60)} min`)
            .join(', ')}, jamais en ${SEASON_IDS.filter((id) => SEASONS[id].rain.for <= 0)
            .map((id) => SEASONS[id].name.toLowerCase())
            .join(' ni en ')}. L’heure de la première averse est tirée au sort à chaque casse ; elle s’affiche en haut de l’écran.`,
          `Pendant une averse, la pluie couvre vos pas : un garde qui vous tourne le dos ne vous sent plus qu’à ${fr(RAIN_FEEL * 100)} % de la distance habituelle.`,
        ],
      },
      {
        title: 'Les météos',
        items: WEATHER_IDS.map((id) => `${WEATHERS[id].icon} **${WEATHERS[id].name}** : ${WEATHERS[id].desc}`),
      },
      {
        title: '⚠ Attention',
        risk: true,
        items: [
          'De nuit, la lampe torche est de rigueur : dans le bâtiment, chacun ne voit bien que devant soi. De jour, on voit tout autour de soi. Les gardes, les caméras et les lasers, eux, ne changent pas.',
          'L’entraînement et le Casse d’initiation se jouent de nuit.',
        ],
      },
    ],
  },
  {
    title: 'Les mécanismes',
    body: ['Les bâtiments cachent des mécanismes reliés par des **circuits** (▲ ● ■) : un déclencheur agit sur tous les appareils de son circuit.'],
    sections: [
      {
        title: 'Les déclencheurs',
        items: [
          '**Plaque** : active tant que quelqu’un se tient dessus. **Les gardes aussi** appuient sur les plaques en passant !',
          '**Levier** : un interrupteur, [E] pour le basculer. N’importe qui peut le tirer.',
          `**Terminal** : actif ${TERMINAL_ACTIVE} s après un piratage, par le 📡 Hacker.`,
        ],
      },
      {
        title: 'Les appareils',
        items: ['**Grille** : elle s’ouvre.', '**Laser** et **caméra** : ils s’éteignent.', 'En mode **inversé**, c’est l’inverse : la grille se ferme, le laser ou la caméra s’allume.'],
      },
      {
        title: 'Portes et local technique',
        items: [
          'Les **badges** de couleur ouvrent les portes de la même couleur, pour toute l’équipe.',
          'Sur la plupart des bâtiments, les caméras ne se coupent que depuis la **console du local technique**, où seul le 📡 Hacker peut se brancher.',
        ],
      },
      {
        title: '⚠ Attention',
        risk: true,
        items: [
          'Une plaque relâchée, un terminal qui s’éteint : la grille se referme. Si l’équipe doit repasser, le 🔧 Technicien peut la caler.',
          'Un garde qui passe sur une plaque peut ouvrir ou fermer un passage sans prévenir.',
        ],
      },
    ],
  },
  {
    title: 'L’Atelier de plans',
    body: [
      'Depuis l’accueil, l’**Atelier** permet de dessiner vos propres bâtiments, seul.',
      'Pour sauvegarder un plan, il faut d’abord **réussir un test** : il apparaît alors dans la liste des bâtiments des parties.',
    ],
    sections: [
      {
        title: 'Les commandes de l’éditeur',
        items: [
          'Clic ou glisser : poser un élément, peindre des murs. Clic droit : effacer.',
          '[Maj] + glisser : ligne droite. [R] : pivoter (caméra, laser, décor).',
          '[Ctrl] + [Z] : annuler. [Suppr] : supprimer la sélection.',
          '[Espace] : aperçu de nuit.',
          'Boutons « Météo », « Saison » et « Soirée » : le moment du casse (nuit ou jour), le décor, et l’imprévu de la soirée (aucun, panne de courant, garde zélé, relève de la garde). Les trois sont enregistrés dans le plan.',
        ],
      },
      {
        title: 'Le test du plan',
        items: [
          `**Le brouilleur (IEM)** : [F], il coupe caméras et lasers alentour pendant ${EMP_DURATION} s (${EMP_CHARGES} fois par test).`,
          'Il n’existe qu’au test d’un plan : en partie, ce sont les opérateurs qui neutralisent les dispositifs.',
        ],
      },
    ],
  },
];

export const TUTO_STAGES: TutoStage[] = [
  {
    post: 'tech',
    level: 'tuto_technicien',
    scene: { title: 'Le passe-muraille', chapters: ['La porte', 'Le laser du hall', 'La grille', 'Le laser du coffre', 'Le cadran', 'La sortie'] },
    intro: {
      title: 'Vous êtes le Technicien',
      body: [
        'Le 🔧 Technicien **tient les lasers et les grilles**. Les lasers sont invisibles pour le 🏃 Coureur, et un seul contact le fait arrêter : c’est vous qui lui dites où ils sont.',
        wiki('C’est aussi l’homme des deux bouts du casse : il **ouvre le bâtiment** en crochetant la porte de service, et au van il lit les **vibrations du cadran** pour guider le Coureur jusqu’à la combinaison du coffre.'),
      ],
      sections: [
        {
          title: 'Votre tâche : la porte de service',
          items: [
            'En équipe, l’entrée du bâtiment est **fermée par une porte de service** : tant qu’elle n’est pas crochetée, **personne n’entre**, ni le 🏃 Coureur ni les autres opérateurs.',
            `Vous seul savez la crocheter, mais **vous ne sentez rien** : maintenez [E] devant la porte pour soulever une goupille, et relâchez au « Maintenant ! » de l’équipe. ${LOCK_PINS} goupilles à caler.`,
            wiki('Relâchée trop tôt, la goupille retombe. Trop tard, elle saute, et celle d’avant aussi. Chaque essai raté change le bon moment : seul, impossible de le trouver.'),
            wiki(`Une **ronde** passe dans la rue de temps en temps : vos coéquipiers la voient venir ${PATROL_WARN} s avant. À leur « Stop ! », lâchez tout : vu la main sur la serrure, toutes les goupilles retombent.`),
            wiki('Toute l’équipe vous attend : c’est **la toute première tâche du casse**. Sortez le premier, puis remontez vite au van.'),
          ],
        },
        {
          title: 'Votre tâche : le coffre',
          items: [
            'Le coffre s’ouvre au **cadran** : trois nombres à trouver. Le 🏃 Coureur tourne le cadran, mais il ne sent rien : c’est **vous, au van**, qui voyez les vibrations sur le capteur.',
            wiki('Tous ceux qui sont au van voient le capteur, quel que soit leur poste : à plusieurs, on se partage la lecture.'),
            'Guidez-le à la voix : plus la courbe monte, plus il est proche ; au **pic**, c’est le bon nombre, il valide.',
            wiki(`Un mauvais nombre déclenche l’alarme ${DIAL_ALARM} s et remet toute la combinaison à zéro. Sur le terrain, vous ne voyez plus le capteur : soyez au van quand le Coureur arrive au coffre.`),
          ],
        },
        {
          title: 'Ce que vous voyez',
          wiki: true,
          items: [
            'Au van : tous les lasers du plan (allumés, éteints) et toutes les grilles (ouvertes, fermées). Pas les gardes ni les caméras.',
            'Le capteur de vibrations, dès que quelqu’un est installé au cadran du coffre.',
            'Sur le terrain : seulement les lasers à portée de vue, autour de vous.',
          ],
        },
        {
          title: 'Au van',
          wiki: true,
          items: [
            `**Couper un laser** : clic dessus, coupé ${POWER_TIME.laser} s.`,
            `**Ouvrir une grille** : clic dessus, ouverte ${POWER_TIME.gate} s.`,
            `Une seule recharge pour les deux : ${POWER_COOLDOWN} s. Elle continue de tourner quand vous êtes sur le terrain.`,
          ],
        },
        {
          title: 'Sur le terrain',
          wiki: true,
          items: [
            `**Pince** : [E] maintenu ${CUT_TIME} s au bout d’un laser, contre le mur : coupé pour tout le casse. **Une fois par casse**. Elle remplit aussi votre contrat (100 000 € pour l’équipe).`,
            `**Cale** : [E] maintenu ${WEDGE_TIME} s devant une grille ouverte : elle reste ouverte pour tout le casse. Pas de limite, mais il faut d’abord l’ouvrir (levier, plaque, terminal ou votre pouvoir).`,
            '**Vous n’êtes pas déguisé** : gardes, caméras et lasers vous repèrent comme n’importe qui. Ne touchez jamais un laser.',
          ],
        },
        talentSection('tech'),
      ],
    },
    outro: {
      title: 'Technicien : le bilan',
      body: ['Vous maîtrisez lasers et grilles. En vrai casse, vous êtes là au début et à la fin : vous ouvrez le bâtiment, et vous ouvrez le coffre.'],
      sections: [
        {
          title: 'Vos commandes',
          wiki: true,
          items: [
            `Au van : **clic sur un laser** (coupé ${POWER_TIME.laser} s) ou **une grille** (ouverte ${POWER_TIME.gate} s), recharge ${POWER_COOLDOWN} s commune.`,
            `Sur le terrain, [E] maintenu : porte de service (une goupille à la fois, relâchez au « Maintenant ! »), **pince** au bout d’un laser (${CUT_TIME} s), **cale** sur une grille ouverte (${WEDGE_TIME} s).`,
            'Levier : [E]. Retour au van : [E] sur le trottoir.',
          ],
        },
        {
          title: 'Votre casse, étape par étape',
          wiki: true,
          items: [
            '**Au départ**, sortez le premier : crochetez la porte de service, personne n’entre avant vous.',
            'Sur place, coupez à la pince le laser **le plus gênant** : celui qu’il faudra franchir plusieurs fois, ou pendant la fuite. Calez la grille par laquelle **l’équipe devra fuir**.',
            '**Remontez au van** : annoncez chaque laser au 🏃 Coureur avant qu’il n’y arrive, et coupez-les à distance au bon moment.',
            '**Le coffre** : au van, lisez les vibrations du cadran et guidez le Coureur à la voix : « encore à droite… doucement… stop, valide ! ».',
          ],
        },
        {
          title: 'Travailler avec l’équipe',
          wiki: true,
          items: [
            'À la porte, vous ne voyez pas les goupilles : **les autres vous disent quand relâcher**. Et à leur « Stop ! », lâchez tout, la ronde passe.',
            'Au cadran, le Coureur ne sent rien : **c’est votre voix qui ouvre le coffre**. Soyez au van à ce moment-là.',
          ],
        },
        {
          title: '⚠ Les erreurs à éviter',
          wiki: true,
          risk: true,
          items: [
            'Toucher un laser : même vous, vous êtes arrêté.',
            'Toucher la serrure pendant que la ronde passe : toutes les goupilles retombent.',
            'Couper à la pince le premier laser venu : une seule coupe par casse.',
            `Faire valider trop tôt : un mauvais nombre déclenche l’alarme ${DIAL_ALARM} s et remet toute la combinaison à zéro.`,
            'Couper un laser, puis vouloir ouvrir une grille dans la foulée : la recharge est commune.',
          ],
        },
      ],
    },
    missions: [
      {
        text: 'Couper le laser depuis le van',
        steps: ['Sur l’écran du van, repérez le **laser rouge** qui barre le hall.', `Cliquez dessus : il est coupé ${POWER_TIME.laser} s.`],
        why: [
          `${POWER_TIME.laser} s, c’est le temps de franchir un laser. Prévenez le 🏃 Coureur **avant** de cliquer, et comptez pour qu’il passe pile au bon moment.`,
          wiki('Annoncez aussi chaque laser au Coureur avant qu’il n’y arrive : il ne les voit pas.'),
        ],
        risk: [`Votre pouvoir se recharge ensuite ${POWER_COOLDOWN} s, **le même pour les lasers et les grilles** : pas question de couper un laser puis d’ouvrir une grille dans la foulée.`],
      },
      {
        text: 'Ouvrir la grille depuis le van',
        steps: [`Attendez que le pouvoir soit rechargé (${POWER_COOLDOWN} s, jauge en bas).`, `Cliquez sur la **grille**, en haut du hall : elle s’ouvre ${POWER_TIME.gate} s.`],
        why: [wiki('Pratique pour un passage rapide.'), 'Pour une grille qu’on franchira souvent, ou pendant la fuite, mieux vaut un levier, un terminal, ou la **caler** sur le terrain.'],
        risk: [wiki(`Au bout de ${POWER_TIME.gate} s, la grille se referme : que personne ne reste coincé du mauvais côté.`)],
      },
      {
        text: 'Descendre du van',
        steps: ['Appuyez sur [E] (ou « Sortir du van »), puis déplacez-vous avec [Z][Q][S][D] ou les flèches.'],
        why: ['Sur le terrain, vous faites ce que personne d’autre ne sait faire : crocheter la porte de service, couper un laser à la pince, caler une grille.'],
        risk: [
          '**Vous n’êtes pas déguisé** : gardes et caméras vous repèrent comme n’importe qui.',
          wiki('Sur le terrain, vous ne voyez les lasers **que de près** : avancez prudemment, un contact et vous êtes arrêté.'),
          wiki('Pendant ce temps, personne ne lit le capteur du coffre : soyez au van quand le 🏃 Coureur arrive au cadran.'),
        ],
      },
      {
        text: 'Crocheter la porte de service',
        steps: ['Placez-vous devant la **porte d’entrée**, fermée, et maintenez [E] : une goupille monte.', 'Relâchez au « Maintenant ! » de l’équipe, qui écoute la serrure.'],
        why: ['En vrai casse, **personne n’entre** tant que la porte de service n’est pas crochetée, et vous seul savez le faire. Toute l’équipe vous attend : sortez le premier, puis remontez au van.'],
        risk: [wiki('Trop tôt, la goupille retombe ; trop tard, celle d’avant aussi. Et pendant que la ronde passe, ne touchez à rien.')],
      },
      {
        text: 'Couper le laser à la pince',
        steps: [`Approchez-vous d’un de ses bouts, contre le mur, sans le toucher, et maintenez [E] ${CUT_TIME} s.`, 'Il est coupé **pour tout le casse**.'],
        why: [
          'Choisissez le laser que l’équipe devra franchir **le plus souvent**, ou celui qui barre la fuite.',
          wiki('Couper un laser à la pince remplit aussi votre **contrat** (100 000 € pour l’équipe).'),
        ],
        risk: ['**Une seule coupe par casse.**', wiki('**Ne touchez pas le laser** : un contact, et vous êtes arrêté.')],
      },
      {
        text: 'Tirer le levier',
        steps: ['Rejoignez le **levier**, contre un mur, près de sa grille.', 'Appuyez sur [E] : la grille voisine s’ouvre, tant que le levier reste baissé.'],
        why: ['Les leviers sont des interrupteurs : n’importe qui peut les tirer, sans recharge.'],
        risk: [wiki('Un levier se remet aussi facilement qu’il se tire : si quelqu’un le relève, la grille se referme.'), wiki('Il se trouve rarement du bon côté de la grille : pensez au retour.')],
      },
      {
        text: 'Caler la grille ouverte',
        steps: [`La grille ouverte, placez-vous devant elle et maintenez [E] ${WEDGE_TIME} s.`, 'Elle restera ouverte **pour tout le casse**, quoi qu’il arrive au levier.'],
        why: ['Pas de limite : calez chaque grille qui servira à **la fuite**. Pendant les 30 s avant l’arrivée de la police, chaque seconde compte.'],
        risk: [wiki('Il faut d’abord **ouvrir** la grille (levier, plaque, terminal ou votre pouvoir), puis la caler pendant qu’elle est ouverte.')],
      },
    ],
  },
  {
    post: 'guard',
    level: 'tuto_guetteur',
    scene: { title: 'L’Œil', chapters: ['Le guet', 'La clé', 'La sentinelle', 'Le corps', 'La sortie'] },
    intro: {
      title: 'Vous êtes le Guetteur',
      body: [
        'Le 👁 Guetteur est **les yeux de l’équipe sur les gardes**. Au van, il est le seul à les voir sur tout le plan : il annonce au 🏃 Coureur où ils sont, où ils regardent et quand passer.',
        'C’est aussi le seul à pouvoir **mettre un garde hors d’état de nuire**. Sur le terrain, il entre déguisé : les gardes et les caméras le laissent circuler tant qu’il reste crédible.',
      ],
      sections: [
        {
          title: 'Votre tâche : la clé du coffre',
          items: [
            'En vrai casse, **un des gardes porte la clé du coffre**, sans qu’on sache lequel. Sans elle, personne n’ouvre le coffre : la trouver est votre travail.',
            wiki('La clé tombe quand vous faites les poches du garde qui la porte (baratin mené au bout), ou quand vous l’assommez ou le neutralisez. Le fil d’actualité annonce où elle est tombée.'),
            'Vous ne pouvez pas la ramasser : c’est le 🏃 Coureur qui la prend. Dites-lui où elle est.',
          ],
        },
        {
          title: 'Ce que vous voyez',
          wiki: true,
          items: [
            'Au van : les gardes sont des **échos rouges** sur l’écran du scanner. Ils sont posés au passage du faisceau, qui fait un tour toutes les 2,6 s, puis pâlissent : un garde qui marche a déjà un peu bougé.',
            'Vos coéquipiers apparaissent en direct, grâce à leur balise. Vous ne voyez ni les caméras ni les lasers.',
            'Sur le terrain : seulement ce qui est autour de vous. Pendant ce temps, l’équipe perd vos yeux sur les gardes.',
          ],
        },
        {
          title: 'Au van',
          wiki: true,
          items: [
            `**Retourner un garde** : clic sur son écho, il regarde derrière lui ${POWER_TIME.guard} s. Recharge ${POWER_COOLDOWN} s, qui continue de tourner quand vous êtes sur le terrain.`,
            'Sans effet sur un garde à terre ou en train d’être baratiné.',
          ],
        },
        {
          title: 'Sur le terrain, déguisé',
          wiki: true,
          items: [
            `**Baratiner** (face au garde, tout près) : [E] maintenu ${BARATIN_TIME} s. Il s’arrête et ne regarde que vous. Mené au bout, vous lui faites les poches. Ensuite, il se méfie ${BARATIN_COOLDOWN} s. **${BARATIN_MAX} baratins par casse.**`,
            `**Assommer** (dans son dos) : [E], il tombe aussitôt, sans bruit, et se relève ${STUN_TIME} s plus tard. Illimité. Son corps ne se porte pas. Les autres postes assomment aussi, mais pour ${STUN_TIME_ROUGH} s et le coup fait du bruit : les gardes à moins de ${KO_NOISE_RANGE} cases viennent voir.`,
            `**Fouiller** un garde à terre : [E] maintenu ${SEARCH_TIME} s, vous seul : la clé du coffre ou son badge tombent par terre. Inutile après votre propre assommage : vous l’avez déjà fait.`,
            `**Neutraliser** (dans son dos, ou un garde déjà assommé) : [R] maintenu ${NEUTRALIZE_TIME} s (${NEUTRALIZE_TIME_FRESH} s sur un garde assommé il y a moins de ${NEUTRALIZE_FRESH} s : le coup à deux, un coéquipier frappe, vous finissez), il ne se relève plus. Un garde debout reste maîtrisé sur place pendant ce temps ; relâcher [R] le libère. **Une fois par casse.** Portez le corps ([E]) et cachez-le ([G] pour le poser).`,
            'Faire les poches de deux gardes remplit votre **contrat** (100 000 € pour l’équipe).',
          ],
        },
        {
          title: 'Le danger',
          wiki: true,
          items: [
            '**Crédibilité** : chaque baratin en coûte 20 %. Vu dans une situation louche (porter un objet ou un corps, s’affairer, rôder près du coffre), elle fond vite. À zéro, vous êtes **démasqué pour tout le casse** et l’alarme sonne.',
            '**Le coffre est interdit** : même déguisé, vu près de lui par un garde ou une caméra, vous êtes arrêté sur-le-champ.',
            '**Les corps** : tout garde à terre (assommé ou neutralisé) vu par un autre garde donne l’alerte générale et **fait rater le casse**.',
            'Les lasers vous arrêtent comme n’importe qui.',
          ],
        },
        talentSection('guard'),
      ],
    },
    outro: {
      title: 'Guetteur : le bilan',
      body: ['Vous savez tout faire en 👁 Guetteur. En vrai casse, tout l’enjeu est de choisir **quand rester au van et quand sortir**.'],
      sections: [
        {
          title: 'Vos commandes',
          wiki: true,
          items: [
            `Au van : **clic sur l’écho** d’un garde, il se retourne ${POWER_TIME.guard} s (recharge ${POWER_COOLDOWN} s). [E] ou « Sortir du van » pour descendre.`,
            `Sur le terrain : face au garde, [E] maintenu = **baratin** (${BARATIN_TIME} s) ; dans son dos, [E] = **assommer**, [R] maintenu = **neutraliser** (${NEUTRALIZE_TIME} s).`,
            'Corps : [E] pour le porter, [G] pour le poser. Retour au van : [E] sur le trottoir, les mains vides.',
          ],
        },
        {
          title: 'Votre casse, étape par étape',
          wiki: true,
          items: [
            '**Au départ**, restez au van : annoncez les gardes au 🔧 Technicien et au 📡 Hacker, qui sortent les premiers (porte de service, console).',
            `**La clé** : descendez déguisé et faites les poches des gardes (${BARATIN_MAX} baratins par casse) ou assommez-les, jusqu’à trouver celui qui la porte. Dites au 🏃 Coureur où elle est tombée.`,
            '**Remontez au van** : pendant que le Coureur vole les objets de valeur puis va au coffre, **annoncez les gardes en continu** (« garde à droite, il tourne le dos, vas-y »).',
            '**Un garde bloque le chemin** ? Retournez-le depuis le van, ou sortez l’assommer. Gardez la neutralisation pour une sentinelle qui ne bouge jamais.',
          ],
        },
        {
          title: 'Travailler avec l’équipe',
          wiki: true,
          items: [
            'Vous êtes le seul à voir les gardes sur tout le plan : **les autres avancent avec vos yeux**. Prévenez avant de sortir.',
            'Au départ, le 🔧 Technicien crochète la porte **sans rien sentir** : vous voyez la goupille monter au stéthoscope, criez-lui « Maintenant ! » dans la zone verte, et « Stop ! » quand la ronde arrive.',
            'Quand le 🏃 Coureur siffle, les gardes proches viennent voir : attendez-les sur leur chemin pour les assommer par derrière.',
            'Le 📡 Hacker branché voit aussi les gardes filmés par les caméras : quand il est à la console, vous pouvez sortir plus sereinement.',
          ],
        },
        {
          title: '⚠ Les erreurs à éviter',
          wiki: true,
          risk: true,
          items: [
            'Laisser un **corps en vue** d’un garde, même assommé : le casse est raté.',
            '**S’approcher du coffre** déguisé : vu près de lui, vous êtes arrêté sur-le-champ.',
            `Gaspiller ses baratins : ${BARATIN_MAX} par casse seulement, et chacun entame votre crédibilité (à zéro, démasqué pour tout le casse).`,
            'Rester sur le terrain sans raison : l’équipe avance à l’aveugle.',
          ],
        },
      ],
    },
    missions: [
      {
        text: 'Retourner un garde depuis le van',
        steps: [
          'Repérez sur l’écran les **échos rouges** : ce sont les gardes.',
          `Cliquez sur l’un d’eux : il se retourne et regarde derrière lui pendant ${POWER_TIME.guard} s.`,
          wiki(`Votre pouvoir se recharge ensuite ${POWER_COOLDOWN} s : sa jauge est visible dans la barre du bas.`),
        ],
        why: [
          `C’est votre outil principal au van : ${POWER_TIME.guard} s, c’est juste le temps pour le 🏃 Coureur de traverser le champ de vision d’un garde. **Prévenez-le avant** (« je le retourne dans 3, 2, 1 ») pour qu’il soit prêt à passer.`,
          wiki('Parfait aussi pour un garde posté devant une porte : il tourne le dos à ce qu’il surveillait.'),
        ],
        risk: [
          'L’écho montre où le garde était au **dernier passage du faisceau** : visez un peu en avant d’un garde qui marche.',
          wiki(`Raté, et c’est ${POWER_COOLDOWN} s sans pouvoir : gardez-le pour le passage qui en a vraiment besoin.`),
          wiki('Sans effet sur un garde à terre ou en train d’être baratiné.'),
        ],
      },
      {
        text: 'Descendre du van',
        steps: [
          'Appuyez sur [E] (ou cliquez sur « Sortir du van », en bas de l’écran).',
          'Déplacez-vous avec [Z][Q][S][D] ou les flèches.',
          'Vous entrez **déguisé** 🎭 : votre jauge de crédibilité apparaît dans le panneau de l’équipe.',
        ],
        why: [
          'Tant que votre crédibilité n’est pas à zéro, **les gardes et les caméras vous laissent passer**, et toucher un garde ne vous fait pas arrêter : vous pouvez aller où le 🏃 Coureur ne peut pas.',
          wiki('Sortez pour une tâche précise (la clé, une sentinelle), puis remontez : votre pouvoir au van continue de se recharger pendant ce temps.'),
        ],
        risk: [
          'Sur le terrain, vous ne voyez plus que ce qui vous entoure : **prévenez l’équipe** qu’elle perd vos yeux sur les gardes.',
          wiki('Votre déguisement s’use : chaque baratin coûte 20 %, et être vu dans une situation louche (porter un objet ou un corps, s’affairer, rôder près du coffre) le vide vite. À zéro : démasqué pour tout le casse, et l’alarme sonne.'),
          wiki('Les lasers vous arrêtent comme n’importe qui, et vu près du coffre, vous êtes arrêté sur-le-champ.'),
        ],
      },
      {
        text: 'Baratiner un garde jusqu’au bout',
        steps: [
          'Entrez dans la **salle de gauche** : son garde regarde la porte, donc vous arrivez face à lui.',
          `Approchez-vous tout près et **maintenez [E]** : il s’arrête et vous fixe. Tenez ${BARATIN_TIME} s sans relâcher la touche ni vous éloigner.`,
          'Au bout, vous lui faites les poches. Ce garde portait **la clé du coffre** : elle tombe par terre, et le fil d’actualité l’annonce.',
        ],
        why: [
          'Un garde baratiné **reste immobile et ne regarde que vous** : c’est le moment pour le 🏃 Coureur de passer dans son dos.',
          wiki(`C’est la façon **sans violence** de trouver la clé du coffre, et aucun corps à cacher. Mais avec ${BARATIN_MAX} baratins par casse, choisissez bien vos gardes.`),
          wiki('Faire les poches de deux gardes remplit votre **contrat** (100 000 € pour l’équipe).'),
        ],
        risk: [
          `**${BARATIN_MAX} baratins par casse**, et chacun coûte 20 % de crédibilité dès le début. Ici, ils sont illimités pour que vous puissiez réessayer.`,
          'Relâcher [E] ou vous éloigner interrompt le baratin, sans remboursement. Ensuite, le garde se méfie ' + `${BARATIN_COOLDOWN} s.`,
          wiki('Impossible sur un garde attiré par un coup de sifflet.'),
        ],
      },
      {
        text: 'Assommer un garde',
        steps: [
          'Approchez-vous d’un garde qui vous tourne le dos, sans passer dans son champ de vision.',
          'Arrivez **dans son dos**, tout près, et appuyez sur [E] : il tombe aussitôt.',
          `Il se relève au bout de ${STUN_TIME} s, là où il est tombé.`,
        ],
        why: [
          wiki(`Assommer libère un passage pendant ${STUN_TIME} s : de quoi laisser passer le 🏃 Coureur.`),
          wiki('Si ce garde porte la clé du coffre, elle tombe aussi : c’est plus rapide que le baratin, mais plus risqué.'),
          'C’est **illimité** : votre outil de tous les jours, bien plus que la neutralisation.',
        ],
        risk: [
          'Un garde assommé est **un corps à terre** pendant 20 s : si un autre garde le voit, l’alerte générale est donnée et le casse est **raté**. Assommez là où aucun garde ne passe.',
          wiki('Ce corps ne se porte pas : il va se relever, éloignez-vous.'),
          wiki('Il faut être **dans son dos** : de face, [E] lance un baratin.'),
        ],
      },
      {
        text: 'Neutraliser un garde',
        steps: [
          'Allez dans le dos d’un garde, ou sur un garde que vous venez d’assommer.',
          `Maintenez [R] ${NEUTRALIZE_TIME} s : il tombe et **ne se relèvera pas**. Un garde debout ne bouge plus pendant ce temps ; relâcher [R] le libère.`,
          wiki('Vous pouvez aussi neutraliser un garde déjà assommé, sans passer dans son dos.'),
        ],
        why: [
          'Gardez-la pour le garde qui bloque vraiment le chemin : une **sentinelle immobile** devant le coffre, par exemple, qu’aucune autre solution ne fait bouger.',
          wiki('Assommer puis neutraliser : pratique si vous avez assommé un garde là où son corps sera vu, pour pouvoir ensuite le déplacer.'),
        ],
        risk: [
          '**Une seule neutralisation par casse.**',
          wiki('Le corps reste **pour tout le casse** : il faut le cacher, sinon un autre garde finira par le voir et le casse sera raté.'),
        ],
      },
      {
        text: 'Cacher le corps',
        steps: [
          'Placez-vous sur le corps du garde neutralisé et appuyez sur [E] pour le porter.',
          'Portez-le jusqu’au **recoin** signalé sur le plan, en bas à droite du hall.',
          'Dans le recoin, appuyez sur [G] pour le déposer.',
        ],
        why: [
          'Cachez les corps dans un recoin où aucune ronde ne passe, ou derrière une **porte fermée** : les portes bloquent la vue des gardes.',
          wiki('Les caméras, elles, ne signalent pas les corps.'),
        ],
        risk: [
          wiki('Un corps vu par un garde **fait rater le casse**, même pendant que vous le portez.'),
          'Ne passez pas devant la **porte de la salle de gauche** : son garde la surveille et verrait le corps.',
          wiki(`Vous avancez lentement (${fr(SPEED_WITH_BODY)} cases/s au lieu de ${fr(PLAYER_SPEED)}), et porter un corps est louche : vu ainsi, votre crédibilité fond.`),
        ],
      },
      {
        text: 'Remonter dans le van',
        steps: ['Sortez du bâtiment par l’entrée, en bas.', 'Sur le trottoir, les mains vides, appuyez sur [E] : vous remontez au van.'],
        why: [
          'Remonter vite, c’est **rendre ses yeux à l’équipe**.',
          wiki('Votre crédibilité est conservée d’une sortie à l’autre, et votre pouvoir a continué de se recharger pendant que vous étiez dehors.'),
        ],
        risk: ['On ne remonte pas avec un objet ou un corps dans les mains : lâchez-le d’abord ([G]).', wiki('Démasqué, vous le restez pour tout le casse, même après être remonté.')],
      },
    ],
  },
  {
    post: 'hacker',
    level: 'tuto_hacker',
    scene: { title: 'Écran total', chapters: ['Le local technique', 'L’alarme du coffre', 'La caméra', 'Pour de bon', 'Le terminal', 'La sortie'] },
    intro: {
      title: 'Vous êtes le Hacker',
      body: [
        'Le 📡 Hacker **tient les caméras**. Au van, il voit leur cône de vision et prévient le 🏃 Coureur, qui ne les voit pas : une caméra qui le filme trop longtemps le fait arrêter.',
        wiki('C’est aussi l’homme de la **console du local technique** : c’est de là qu’il coupe l’alarme du coffre et pilote le réseau vidéo. Et il est le seul à savoir **pirater les terminaux**.'),
      ],
      sections: [
        {
          title: 'Votre tâche : l’alarme du coffre',
          items: [
            'Sur un bâtiment qui a un local technique, **le coffre est verrouillé par une alarme**. Tant qu’elle n’est pas coupée, personne ne peut l’ouvrir, même avec la clé.',
            wiki(`Vous seul pouvez la couper : rejoignez la console, branchez-vous ([E]) et lancez « Couper l’alarme du coffre ». Restez branché ${ALARM_CUT} s.`),
            'C’est souvent la **première tâche de l’équipe** : le 🏃 Coureur ne sert à rien devant un coffre verrouillé.',
          ],
        },
        {
          title: 'Ce que vous voyez',
          wiki: true,
          items: [
            'Au van : toutes les caméras du plan, leur cône, allumées ou coupées. Pas les gardes ni les lasers.',
            'Branché à la console : **ce que filment les caméras**, en direct, gardes compris (mais pas les lasers). Une caméra coupée ou détruite ne montre plus rien. Idéal pour guider le 🏃 Coureur à la voix.',
            'Sur le terrain, débranché : seulement ce qui est autour de vous, comme les autres.',
          ],
        },
        {
          title: 'Au van',
          wiki: true,
          items: [
            `**Sans local technique**, cliquez sur une caméra depuis le van : elle est coupée ${POWER_TIME.camera} s. Recharge ${POWER_COOLDOWN} s.`,
            '**Avec un local technique** (la plupart des bâtiments), le réseau vidéo est **isolé** : le clic ne marche pas depuis le van, il faut aller à la console.',
          ],
        },
        {
          title: 'À la console',
          wiki: true,
          items: [
            `**Couper une caméra** : touche [1] puis clic sur la caméra, éteinte ${POWER_TIME.camera} s. Illimité, recharge ${CONSOLE_COOLDOWN} s.`,
            `**Détruire une caméra** : touche [2] puis clic, éteinte pour tout le casse. ${CAM_DESTROY} fois par casse ; même recharge.`,
            `**Couper l’alarme du coffre** : ${ALARM_CUT} s branché.`,
            `**Brouiller l’appel à la police** : une fois le coffre ouvert, +${JAM_TIME} s avant l’arrivée de la police. Une seule fois par casse.`,
            'On se débranche avec [E], ou en s’éloignant de la console.',
          ],
        },
        {
          title: 'Sur le terrain',
          wiki: true,
          items: [
            `**Pirater un terminal** : [E] maintenu devant lui. Son circuit (▲ ● ■) s’active ${TERMINAL_ACTIVE} s : selon le bâtiment, une grille s’ouvre, un laser ou une caméra s’éteint. En équipe, vous seul savez le faire.`,
            '**Vous n’êtes pas déguisé** : gardes, caméras et lasers vous repèrent comme n’importe qui. Faites-vous guider par le 👁 Guetteur et le 🔧 Technicien.',
          ],
        },
        talentSection('hacker'),
      ],
    },
    outro: {
      title: 'Hacker : le bilan',
      body: ['Vous maîtrisez la console et les terminaux. En vrai casse, le 📡 Hacker est souvent l’un des premiers à sortir du van.'],
      sections: [
        {
          title: 'Vos commandes',
          wiki: true,
          items: [
            '[E] ou « Sortir du van » pour descendre. À la console : [E] pour se brancher ou se débrancher.',
            `Branché : [1] puis clic = **couper** une caméra ${POWER_TIME.camera} s ; [2] puis clic = la **détruire** (recharge ${CONSOLE_COOLDOWN} s pour les deux).`,
            'Panneau de la console : « Couper l’alarme du coffre », puis « Brouiller l’appel à la police » pendant la fuite.',
            'Devant un terminal : [E] maintenu pour le **pirater**.',
          ],
        },
        {
          title: 'Votre casse, étape par étape',
          wiki: true,
          items: [
            '**Au départ**, repérez depuis le van les caméras entre l’entrée et le local technique, puis descendez, guidé par le 👁 Guetteur.',
            `**L’alarme du coffre** : branchez-vous et coupez-la tout de suite (${ALARM_CUT} s). Sans elle, personne n’ouvre le coffre.`,
            '**Restez branché** : vous voyez ce que filment les caméras, gardes compris. Coupez-les au passage du 🏃 Coureur, et comptez à voix haute.',
            '**Les terminaux** : si l’un d’eux ouvre un passage utile, sortez le pirater au moment où le Coureur est prêt, puis revenez à la console.',
            `**La fuite** : quand le coffre s’ouvre, soyez branché pour « Brouiller l’appel à la police » (+${JAM_TIME} s), puis sortez à temps.`,
          ],
        },
        {
          title: 'Travailler avec l’équipe',
          wiki: true,
          items: [
            'Branché, vous voyez par les caméras : relayez le 👁 Guetteur quand il est sur le terrain. Mais une caméra coupée, c’est aussi un œil de moins pour vous.',
            'Prévenez avant de couper : « caméra du couloir coupée dans 3, 2, 1… ». Une coupure que personne n’utilise est perdue.',
            'Au départ, le 🔧 Technicien crochète la porte **sans rien sentir** : vous voyez la goupille monter au stéthoscope, criez-lui « Maintenant ! » dans la zone verte, et « Stop ! » quand la ronde arrive.',
          ],
        },
        {
          title: '⚠ Les erreurs à éviter',
          wiki: true,
          risk: true,
          items: [
            'Traverser le cône d’une caméra : vous n’êtes pas déguisé.',
            'Vous éloigner de la console pendant une tâche : elle est interrompue.',
            'Détruire trop tôt : il n’y a qu’une destruction par casse, gardez-la pour la caméra qui gêne vraiment.',
            'Oublier de sortir : quand le diamant quitte le bâtiment, chaque complice resté à l’intérieur coûte 50 000 €.',
          ],
        },
      ],
    },
    missions: [
      {
        text: 'Descendre du van',
        steps: [
          'Regardez d’abord l’écran : une **caméra** surveille le terminal, au fond du hall à droite. Remarquez son cône.',
          'Appuyez sur [E] (ou « Sortir du van ») puis déplacez-vous avec [Z][Q][S][D] ou les flèches.',
        ],
        why: [
          'Sur ce plan, comme sur la plupart des bâtiments, il y a un local technique : **depuis le van, vous ne pouvez pas couper les caméras** (« réseau vidéo isolé »). Il faut aller à la console.',
          wiki('Avant de sortir, repérez les caméras sur votre chemin : une fois dehors, vous ne les voyez plus que de près.'),
        ],
        risk: [
          '**Vous n’êtes pas déguisé** : gardes et caméras vous repèrent comme n’importe qui. N’entrez pas dans le cône de la caméra.',
          wiki('En vrai casse, faites-vous guider par le 👁 Guetteur (les gardes) et le 🔧 Technicien (les lasers).'),
        ],
      },
      {
        text: 'Se brancher à la console',
        steps: [
          'Entrez dans le **local technique**, à gauche du hall.',
          'Approchez-vous de la console et appuyez sur [E] : vous êtes branché. Le panneau de la console s’ouvre.',
          wiki('Pour vous débrancher : [E] à nouveau.'),
        ],
        why: [
          'Branché, vous voyez **ce que filment les caméras**, en direct, gardes compris (mais pas les lasers) : vous devenez les yeux de l’équipe.',
          wiki('C’est d’ici que vous coupez l’alarme du coffre, pilotez les caméras et, pendant la fuite, brouillez l’appel à la police.'),
        ],
        risk: [
          'Vous éloigner de la console vous **débranche**, et interrompt ce que vous faisiez.',
          wiki('Vous êtes immobile, loin du van : si une ronde passe par le local technique, vous serez repéré. Surveillez les gardes sur votre écran.'),
        ],
      },
      {
        text: 'Couper l’alarme du coffre',
        steps: ['Dans le panneau de la console, cliquez sur « Couper l’alarme du coffre ».', `Restez branché ${ALARM_CUT} s, jusqu’à la fin de la barre.`],
        why: [
          'En vrai casse, **le coffre reste verrouillé** tant que l’alarme n’est pas coupée : même avec la clé, le 🏃 Coureur ne peut rien faire.',
          wiki('C’est souvent **la première tâche de l’équipe** : faites-la dès que possible, pendant que les autres préparent le chemin.'),
        ],
        risk: [wiki('Vous débrancher avant la fin interrompt la coupure : il faut la relancer.'), wiki('Vous seul pouvez la couper : si vous êtes arrêté en route, toute l’équipe attend.')],
      },
      {
        text: 'Couper une caméra',
        steps: [
          'Toujours branché, appuyez sur [1] (ou cliquez sur sa case, en bas) : le pouvoir « Couper » est choisi.',
          `Cliquez sur la caméra du terminal : elle s’éteint ${POWER_TIME.camera} s.`,
          'Regardez la distance jusqu’au terminal : c’est **trop court** pour y courir depuis la console.',
        ],
        why: [
          `Couper est **illimité** : parfait pour ouvrir une fenêtre au 🏃 Coureur au bon moment. Comptez à voix haute pour qu’il parte au top.`,
          wiki('Une caméra coupée au bon moment vaut mieux qu’une caméra détruite trop tôt.'),
        ],
        risk: [`Après chaque coupure, la console se recharge ${CONSOLE_COOLDOWN} s, pour couper comme pour détruire.`, wiki(`${POWER_TIME.camera} s passent vite : le Coureur doit être prêt avant que vous cliquiez.`)],
      },
      {
        text: 'Détruire une caméra',
        steps: [
          wiki(`Attendez que la console soit rechargée (${CONSOLE_COOLDOWN} s après la coupure).`),
          'Appuyez sur [2] (ou cliquez sur sa case), puis cliquez sur la caméra du terminal.',
          'Elle est éteinte **pour tout le casse**.',
        ],
        why: [
          'Gardez-la pour une caméra qui surveille un endroit où l’on doit **rester** : le coffre pendant le cadran, un terminal, ou un passage obligé qu’on franchira plusieurs fois.',
        ],
        risk: [`${CAM_DESTROY === 1 ? '**Une seule destruction par casse**' : `**${CAM_DESTROY} destructions par casse**`} : une fois utilisée, il ne reste que les coupures de ${POWER_TIME.camera} s.`],
      },
      {
        text: 'Pirater un terminal',
        steps: [
          'Débranchez-vous et rejoignez le **terminal**, au fond du hall à droite : sa caméra est détruite, la voie est libre.',
          'Maintenez [E] devant lui : piraté, il ouvre la **grille** de la salle du coffre.',
        ],
        why: [
          `Un terminal active son circuit (▲ ● ■) pendant ${TERMINAL_ACTIVE} s : selon le bâtiment, il ouvre une grille, éteint un laser ou une caméra. Ensuite, on peut le pirater à nouveau.`,
          wiki('En équipe, **vous seul** savez pirater les terminaux.'),
        ],
        risk: [
          `Seulement ${TERMINAL_ACTIVE} s : synchronisez-vous avec le 🏃 Coureur, il doit être prêt à passer au moment où vous piratez.`,
          wiki('Les terminaux sont souvent sous l’œil d’une caméra : coupez-la ou détruisez-la avant d’y aller.'),
        ],
      },
    ],
  },
  {
    post: 'runner',
    level: 'entrainement',
    scene: { title: 'À l’aveugle', chapters: ['Le tableau', 'Au van', 'La sentinelle', 'Le couloir du haut', 'Le cadran', 'La fuite'] },
    intro: {
      title: 'Vous êtes le Coureur',
      body: [
        'Le 🏃 Coureur est **celui qui prend le diamant**. Il entre dans le bâtiment, ramasse la clé du coffre, vole les objets de valeur, ouvre le coffre et ramène le diamant au van.',
        'En vrai casse, il est **presque aveugle** : il ne voit que les gardes autour de lui, et **jamais les caméras ni les lasers**. Il avance à la voix de ses opérateurs.',
      ],
      sections: [
        {
          title: 'Votre tâche : le diamant',
          wiki: true,
          items: [
            '**La clé du coffre** : si l’équipe a un 👁 Guetteur, un des gardes la porte. Le Guetteur la fait tomber ; vous seul pouvez la ramasser ([E] dessus). Elle ne prend pas les mains.',
            '**Le coffre** : il ne s’ouvre qu’une fois la clé ramassée et, s’il y a un local technique, l’alarme coupée par le 📡 Hacker. [E] pour vous installer au cadran, ← → pour tourner, [E] pour valider. Au van, l’équipe lit les vibrations et vous dit quand valider.',
            `**La fuite** : dès que le coffre s’ouvre, la police est appelée et arrive dans ${ESCAPE_TIME} s. Prenez le diamant ([E]) et sortez : il est à l’abri dès que vous posez le pied dehors.`,
          ],
        },
        {
          title: 'Ce que vous voyez',
          items: [
            wiki(
              `Dans le bâtiment, la caméra vous suit de près : les gardes à portée de vue (environ ${fr(VISION_NEAR)} cases), tant qu’aucun mur ne les cache, tout autour de vous ou, avec la lampe torche (réglage du salon), seulement devant vous. Le reste du plan reste dans l’ombre : [M] maintenu pour le déplier, sans bouger.`,
            ),
            wiki('**Jamais les caméras ni les lasers** : ils sont là quand même. Ne franchissez pas une zone sans l’accord du 📡 Hacker et du 🔧 Technicien.'),
            wiki('Au van (en vrai casse, tout le monde part du van) : les échos des gardes, comme le 👁 Guetteur. Vous sortez quand l’équipe est prête.'),
            'À l’entraînement, Lulu est au van : elle voit la caméra et le laser pour vous, et les coupe. Quand elle dit « stop », arrêtez-vous.',
          ],
        },
        {
          title: 'Vos capacités',
          wiki: true,
          items: [
            '**Voler les objets de valeur** : [E] devant eux, 150 000 € chacun. Un seul objet à la fois ; il vous ralentit.',
            '**Ramasser les badges** : [E] dessus. Ils ouvrent les portes de leur couleur, pour toute l’équipe.',
            `**Siffler** : [C]. Les gardes à moins de ${WHISTLE_RANGE} cases de marche viennent voir, fouillent ${WHISTLE_WAIT} s, puis repartent. En équipe, vous seul sifflez, **une fois par casse**.`,
            '**Lâcher** ce que vous portez : [G].',
            wiki('Tout le monde peut ramasser la clé du coffre, les badges et n’importe quel objet. La clé ne prend pas les mains : [G], les mains vides, la pose au sol pour un coéquipier.'),
          ],
        },
        {
          title: 'Le danger',
          wiki: true,
          items: [
            'Un garde qui vous voit **devant lui** remplit sa jauge de soupçon, d’autant plus vite que vous êtes proche ; une caméra aussi. Pleine : arrêté. Dans le dos d’un garde, il ne vous sent que si vous le frôlez.',
            'Toucher un garde ou un laser allumé : **arrêté sur-le-champ**.',
            `Arrêté, vous lâchez ce que vous portiez et repartez du van ${RESPAWN_TIME} s plus tard (50 000 € d’avocat). Un coéquipier peut vous libérer avant : [E] maintenu près de vous.`,
          ],
        },
        talentSection('runner'),
      ],
    },
    outro: {
      title: 'Coureur : le bilan',
      body: ['Vous savez courir à l’aveugle : écouter, attendre le feu vert, filer. Il reste une leçon, la plus utile pour jouer à deux ou trois.'],
      sections: [
        {
          title: 'Vos commandes de Coureur',
          wiki: true,
          items: [
            '[Z][Q][S][D] ou les flèches pour vous déplacer, [E] pour ramasser, voler, ouvrir une porte ou vous installer au cadran, [G] pour lâcher.',
            'Au cadran : ← → pour tourner, [E] pour valider, [Échap] pour vous relever. [C] pour siffler.',
            '[M] maintenu : le plan du bâtiment, le temps de le lire (vous ne bougez plus).',
          ],
        },
        {
          title: 'Votre casse, étape par étape',
          items: [
            '**Au départ**, attendez au van que le 🔧 Technicien ouvre la porte de service.',
            '**Les objets de valeur** : volez-les et sortez-les un par un, **avant d’ouvrir le coffre**.',
            '**La clé** : ramassez-la là où le 👁 Guetteur l’a fait tomber.',
            '**Le coffre** : une fois l’alarme coupée par le 📡 Hacker, installez-vous au cadran et écoutez le 🔧 Technicien.',
            `**La fuite** : ${ESCAPE_TIME} s pour sortir le diamant, par le chemin préparé par l’équipe.`,
          ],
        },
        {
          title: 'Travailler avec l’équipe',
          wiki: true,
          items: [
            'Caméras et lasers vous sont **invisibles** : n’avancez pas sans l’accord de vos opérateurs. Demandez : « la voie est libre ? ».',
            'Dites toujours où vous êtes et où vous allez : vos opérateurs vous suivent sur leur écran.',
            'Au départ, le 🔧 Technicien crochète la porte **sans rien sentir** : vous voyez la goupille monter au stéthoscope, criez-lui « Maintenant ! » dans la zone verte, et « Stop ! » quand la ronde arrive.',
            'Gardez le sifflet pour une sentinelle qui vous barre la route, et prévenez le 👁 Guetteur : il peut attendre les gardes attirés.',
          ],
        },
        {
          title: '⚠ Les erreurs à éviter',
          wiki: true,
          risk: true,
          items: [
            'Foncer sans demander : une caméra ou un laser que vous ne voyez pas, et c’est l’arrestation.',
            'Ouvrir le coffre trop tôt : la police arrive, et les objets de valeur restent dans le bâtiment.',
            'Valider au cadran sans l’accord du Technicien : alarme, et combinaison à refaire.',
          ],
        },
      ],
    },
    missions: [
      {
        text: 'Ramasser le badge',
        steps: [
          wiki('Déplacez-vous avec [Z][Q][S][D] ou les flèches.'),
          'Restez loin du champ de vision des gardes en ronde.',
          'Placez-vous sur le badge et appuyez sur [E].',
        ],
        why: [wiki('Les badges ouvrent les portes **de leur couleur**, pour toute l’équipe.'), wiki('En vrai casse, c’est aussi vous qui ramassez la clé du coffre, une fois que le 👁 Guetteur l’a fait tomber.')],
        risk: [
          'Un garde vous repère s’il vous voit **devant lui** : sa jauge de soupçon monte, d’autant plus vite que vous êtes proche. Pleine : arrêté.',
          'Dans son dos, il ne vous sent que si vous le frôlez. Le **toucher**, c’est l’arrestation immédiate.',
        ],
      },
      {
        text: 'Voler un objet de valeur',
        steps: ['Placez-vous devant l’**objet de valeur** (un tableau, des lingots, un vase) et appuyez sur [E].'],
        why: ['Les objets de valeur rapportent 150 000 € chacun, jusqu’à trois par bâtiment. C’est votre travail, mais n’importe qui peut les voler.'],
        risk: [
          `Vous ne portez **qu’un objet à la fois**, et il vous ralentit (${fr(SPEED_WITH_VALUABLE)} cases/s au lieu de ${fr(PLAYER_SPEED)}).`,
          wiki('Arrêté, vous lâchez l’objet sur place : il faudra revenir le chercher.'),
        ],
      },
      {
        text: 'Mettre le tableau au van',
        steps: ['Sortez par l’entrée du bâtiment.', 'Dès que vous posez le pied dehors, le tableau est **à l’abri** au van. Revenez ensuite à l’intérieur.'],
        why: ['Chaque objet demande un aller-retour : faites-les **avant d’ouvrir le coffre**, car la fuite est chronométrée.'],
        risk: [wiki('Un objet lâché dans le bâtiment ne compte pas : il doit sortir.')],
      },
      {
        text: 'Ouvrir la porte à badge',
        steps: ['Trouvez la **porte de la couleur** de votre badge.', 'Appuyez sur [E] devant elle : votre badge l’ouvre.'],
        why: [wiki('Une porte déverrouillée le reste pour tout le casse, pour toute l’équipe.')],
        risk: [wiki('Les gardes, eux, passent partout : une porte à badge ne vous protège pas d’une ronde.')],
      },
      {
        text: 'Attirer la sentinelle au sifflet',
        steps: [
          'Derrière la porte, un mur coupe la salle en **deux couloirs**. Au bout, à droite, une **sentinelle** garde la porte de la salle du coffre : impossible de passer sous son nez.',
          'Longez le **couloir du bas** vers la droite, caché par le mur. N’allez pas au-delà du bout du mur : elle vous verrait.',
          'Appuyez sur [C] : un coup de sifflet. Si le fil dit « personne n’a entendu », rapprochez-vous un peu et resifflez.',
        ],
        why: [
          `Les gardes à moins de ${WHISTLE_RANGE} cases **de marche** viennent voir d’où vient le bruit, à leur vitesse normale. Ils fouillent ${WHISTLE_WAIT} s, puis retournent à leur poste.`,
          'Sifflez **caché**, puis passez par un autre chemin pendant qu’ils viennent voir.',
          wiki('Un garde attiré marche face au sifflet : le 👁 Guetteur peut l’attendre sur son chemin pour l’assommer par derrière.'),
        ],
        risk: [
          'En vrai casse, **un seul coup par casse**. Ici, il est illimité pour que vous puissiez réessayer.',
          wiki('Les gardes viennent vers vous : ne restez pas là où vous avez sifflé.'),
        ],
      },
      {
        text: 'Se glisser jusqu’au coffre et l’ouvrir',
        steps: [
          'La sentinelle arrive par le couloir du bas : **faites demi-tour tout de suite**, remontez par la gauche et filez par le couloir du haut, caché derrière le mur.',
          `Son poste est libre : entrez dans la salle du coffre. Elle ne fouille que ${WHISTLE_WAIT} s avant de revenir.`,
          'Au coffre, [E] pour vous installer au cadran. Tournez avec ← → (maintenez pour aller plus vite).',
          'Regardez les **vibrations** : au pic, c’est le bon nombre. Validez avec [E]. Il y a trois nombres ; au troisième, le coffre s’ouvre. [Échap] pour vous relever.',
        ],
        why: [
          'En équipe, **vous ne voyez pas les vibrations** : c’est l’équipe au van qui les lit et vous guide à la voix (« encore à droite… stop, valide ! »). Seul, vous les voyez vous-même.',
          wiki('Le coffre ne s’ouvre qu’une fois la clé ramassée et, s’il y a un local technique, l’alarme coupée par le 📡 Hacker.'),
        ],
        risk: [
          `Un mauvais nombre déclenche l’alarme ${DIAL_ALARM} s (les gardes accélèrent) et **remet toute la combinaison à zéro**.`,
          wiki(`Dès que le coffre s’ouvre, la police est appelée : ${ESCAPE_TIME} s pour sortir le diamant. Ici, pas de police : prenez votre temps.`),
          wiki('Au cadran, vous ne bougez plus : assurez-vous qu’aucune ronde ne passe par là.'),
        ],
      },
      {
        text: 'Prendre le diamant',
        steps: ['Appuyez sur [E] devant le coffre ouvert : le diamant est à vous.'],
        why: [wiki('En vrai casse, n’importe quel coéquipier peut aussi le porter s’il est mieux placé.')],
        risk: [wiki(`Avec le diamant, vous allez un peu moins vite (${fr(SPEED_WITH_DIAMOND)} cases/s au lieu de ${fr(PLAYER_SPEED)}).`), wiki('Arrêté, vous le lâchez sur place : un coéquipier devra le reprendre.')],
      },
      {
        text: 'Ramener le diamant au van',
        steps: [
          'Prenez le diamant ([E]) : il vous ralentit, comme tout ce que vous portez.',
          'Ressortez par un chemin sûr : dans le dos des gardes, et au feu vert de vos opérateurs pour les caméras et les lasers. Une sentinelle revenue à son poste ? Cherchez une autre sortie (une grille, un levier).',
          'Dès que vous êtes dehors, le diamant est à l’abri.',
        ],
        why: ['En vrai casse, préparez la fuite **avant** d’ouvrir le coffre : grilles calées, lasers coupés, chemin connu de tous.'],
        risk: [
          `Pas plus de ${ESCAPE_TIME} s avant la police : si elle arrive, le casse est raté.`,
          wiki('Que tout le monde soit **sorti** quand le diamant quitte le bâtiment : 50 000 € par complice abandonné.'),
        ],
      },
    ],
  },
  {
    post: 'tech',
    level: 'tuto_duo',
    swap: true,
    scene: { title: 'Le chef d’orchestre', chapters: ['La caméra', 'Le laser', 'Le cadran', 'La sortie'] },
    intro: {
      title: 'Plusieurs postes à la fois',
      body: [
        'Un vrai casse se joue **de 2 à 4 joueurs**. À moins de quatre, il manque des postes : chacun **en change** pendant le casse, au van comme sur le terrain, pour prendre celui qu’il faut au bon moment.',
        'Au van, on voit toute la sécurité, mais chaque poste n’agit que sur sa couche : en 🔧 Technicien, pas de pouvoir sur les caméras ; en 📡 Hacker, pas sur les lasers. On change, on agit, on rechange.',
      ],
      sections: [
        {
          title: 'Changer de poste',
          items: [
            'Au van, [Tab] passe au poste libre suivant ; ou cliquez sur son jeton, en bas à gauche.',
            wiki('Un poste tenu par un autre joueur est grisé : on ne peut pas le prendre.'),
            wiki('Sur le terrain aussi, [Tab] change de personnage, sans remonter au van : celui que vous quittez **reste sur place**, immobile, avec ce qu’il porte. Les gardes, les caméras et les lasers peuvent l’arrêter : laissez-le dans un recoin. N’importe quel joueur le reprend par son jeton.'),
            `**La recharge est commune** à tous vos postes : ${POWER_COOLDOWN} s entre deux pouvoirs, quel que soit le poste.`,
          ],
        },
      ],
    },
    outro: {
      title: 'Entraînement terminé !',
      body: [
        'Vous avez tenu les quatre postes, puis tous à la fois : place au vrai casse, **en équipe et à la voix**. Tout ce que vous avez vu, et bien plus, est dans le **Wiki**, depuis l’accueil ou le menu pause.',
        wiki('L’entraînement ne rapporte rien : le butin et l’XP se gagnent en vrai casse. L’XP fait monter de niveau le poste que vous avez tenu, et débloque ses talents.'),
      ],
      sections: [
        {
          title: 'Et maintenant ?',
          items: [
            'Créez une partie depuis l’accueil et envoyez le lien à vos amis : un vrai casse se joue **de 2 à 4 joueurs**.',
            'Pour débuter en équipe, choisissez le **Casse d’initiation** dans la liste des bâtiments : un grand tutoriel à quatre, hors campagne.',
            wiki('Ensuite, la campagne : chaque casse réussi débloque le suivant.'),
          ],
        },
      ],
    },
    missions: [
      {
        text: 'Changer de poste au van',
        steps: [
          'Au van, appuyez sur [Tab] : vous passez au poste libre suivant. Ou cliquez sur le jeton du poste, en bas à gauche.',
          'Vous avez aussitôt le pouvoir du nouveau poste (et, sur le terrain, sa vue).',
        ],
        why: [
          'À deux ou trois, c’est **la** compétence clé : le Hacker coupe une caméra, puis passe Technicien pour le laser suivant.',
          wiki('Au cadran, quelqu’un doit être au van pour lire les vibrations, quel que soit son poste : prévoyez-le avant que le Coureur n’y arrive.'),
        ],
        risk: [
          `La recharge est **commune à tous vos postes** : ${POWER_COOLDOWN} s entre deux pouvoirs. Changer de poste ne la remet pas à zéro.`,
                  ],
      },
    ],
  },
];
