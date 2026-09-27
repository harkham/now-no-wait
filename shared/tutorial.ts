// Entraînement : un rôle après l'autre, chacun sur un tout petit plan, avec sa liste de missions.
// Seul au van, on est opérateur (règles du poste comprises) ; le Coureur termine, avec sa vue du vrai casse.
import { STUN_TIME } from './constants';
import type { HeistEvent } from './protocol';
import type { Post } from './roles';

/** Action du joueur, telle que le serveur la reçoit (le déplacement est toujours permis). */
export type TutoAction =
  | 'switch'
  | 'power:guard'
  | 'power:camera'
  | 'power:laser'
  | 'power:gate'
  | 'destroy'
  | 'plug'
  | 'console:alarm'
  | 'console:files'
  | 'baratin'
  | 'takedown'
  | 'neutralize'
  | 'whistle'
  | 'pick'
  | 'drop'
  | 'key'
  | 'unlock'
  | 'hack'
  | 'vault'
  | 'lever'
  | 'service'
  | 'cut'
  | 'wedge';

export interface TutoMission {
  text: string;
  /** comment s'y prendre, affiché tant que la mission n'est pas faite */
  how: string;
  /** événement du casse qui accomplit la mission */
  done: (ev: HeistEvent) => boolean;
  /** seules actions permises tant que la mission est en cours */
  allow: TutoAction[];
}

export interface TutoStage {
  post: Post;
  /** plan tout prêt (voir shared/presets.ts) */
  level: string;
  /** mot de la fin, quand toutes les missions sont faites */
  outro: string;
  missions: TutoMission[];
}

/** mot d'accueil, au départ du premier rôle */
export const TUTO_WELCOME = {
  title: 'Bienvenue dans l’équipe !',
  text: [
    'Un casse se joue à quatre, chacun à son poste : 👁 Guetteur, 📡 Hacker, 🔧 Technicien et 🏃 Coureur. Le 🏃 Coureur entre dans le bâtiment et ne voit presque rien. Les trois autres commencent au van : de là, ils voient le plan et le guident. Mais chacun doit aussi sortir sur le terrain pour les actions que lui seul sait faire, puis revenir au van.',
    'Cet entraînement vous fait jouer chaque rôle, l’un après l’autre, seul et sans pression, sur un tout petit plan. On commence par le 👁 Guetteur, puis le 📡 Hacker, le 🔧 Technicien, et on finit en 🏃 Coureur, jusqu’au coffre.',
    'Vous voilà au van, devant l’écran du scanner. Le 👁 Guetteur y voit les gardes : ce sont les points jaunes. D’un clic, vous pouvez agir sur eux à distance ; vous pouvez aussi sortir du van pour agir sur place, déguisé.',
    'Vos missions s’affichent en haut à droite, une par une, avec la marche à suivre. Tab pour revoir vos commandes à tout moment.',
  ],
};

export const TUTO_STAGES: TutoStage[] = [
  {
    post: 'guard',
    level: 'tuto_guetteur',
    outro: 'En vrai casse, restez au van tant que le 🏃 Coureur a besoin de vos yeux : sans vous, il avance à l’aveugle ! Et quand il siffle 📣, les gardes proches accourent vers lui : attendez-les sur leur chemin pour les assommer par derrière.',
    missions: [
      { text: 'Retourner un garde depuis le van', how: 'Cliquez sur l’écho d’un garde (point jaune du scanner) : il se retourne 3 s. Parfait pour laisser passer le 🏃 Coureur.', done: (e) => e.k === 'power' && e.kind === 'guard', allow: ['power:guard'] },
      { text: 'Descendre du van', how: 'E (ou le bouton « Sortir du van », en bas de l’écran), puis ZQSD ou les flèches pour vous déplacer. Vous entrez déguisé 🎭.', done: (e) => e.k === 'switch' && e.field, allow: ['switch'] },
      { text: 'Baratiner un garde jusqu’au bout', how: 'Salle de gauche : ce garde regarde la porte. Face à lui, maintenez E sans bouger : vous lui faites les poches.', done: (e) => e.k === 'pocket', allow: ['baratin'] },
      { text: 'Assommer un garde', how: `Salles du milieu ou de droite : ces gardes tournent le dos à la porte. Dans leur dos, maintenez E. Il se relève au bout de ${STUN_TIME} s : de quoi laisser passer le 🏃 Coureur.`, done: (e) => e.k === 'takedown' && !e.kill, allow: ['takedown'] },
      { text: 'Neutraliser un garde', how: 'Dans le dos de l’autre garde, maintenez R : il ne se relèvera pas. Une seule fois par casse : gardez-la pour le garde qui vous gêne vraiment.', done: (e) => e.k === 'takedown' && e.kill, allow: ['neutralize'] },
      { text: 'Cacher le corps', how: 'E sur le corps du garde neutralisé pour le porter, G pour le lâcher. Ici, aucun autre garde ne peut le voir.', done: (e) => e.k === 'dropped' && e.item.startsWith('body:'), allow: ['pick', 'drop'] },
      { text: 'Remonter dans le van', how: 'Sortez sur le trottoir, les mains vides, et appuyez sur E.', done: (e) => e.k === 'switch' && !e.field, allow: ['switch'] },
    ],
  },
  {
    post: 'hacker',
    level: 'tuto_hacker',
    outro: 'En vrai casse, gardez un œil sur la fuite : branché, « Brouiller » retarde la police de 10 s.',
    missions: [
      { text: 'Descendre du van', how: 'E (ou le bouton « Sortir du van », en bas de l’écran), puis ZQSD ou les flèches pour vous déplacer. Une caméra surveille le terminal, au fond du hall à droite : n’en approchez pas pour l’instant.', done: (e) => e.k === 'switch' && e.field, allow: ['switch'] },
      { text: 'Se brancher à la console', how: 'Local technique à gauche du hall : face à la console, appuyez sur E.', done: (e) => e.k === 'plug' && e.on, allow: ['plug'] },
      { text: 'Couper l’alarme du coffre', how: 'Panneau de la console : « Couper l’alarme du coffre ». Restez branché jusqu’au bout.', done: (e) => e.k === 'stage' && e.stage === 'alarm', allow: ['plug', 'console:alarm'] },
      { text: 'Couper une caméra', how: 'Toujours branché : touche 1 (ou sa case en bas), puis clic sur la caméra du terminal. Elle s’éteint 5 s… trop peu pour courir jusqu’au terminal.', done: (e) => (e.k === 'power' && e.kind === 'camera') || e.k === 'destroy', allow: ['plug', 'power:camera'] },
      { text: 'Détruire une caméra', how: 'Touche 2 (ou sa case en bas), puis clic sur la caméra du terminal : éteinte pour tout le casse. Une seule fois par casse : gardez-la pour une caméra qui surveille un endroit où l’on doit rester.', done: (e) => e.k === 'destroy', allow: ['plug', 'destroy'] },
      { text: 'Copier les fichiers du serveur', how: 'Panneau de la console : « Copier les fichiers ». C’est votre contrat : 10 s branché.', done: (e) => e.k === 'contract' && e.post === 'hacker', allow: ['plug', 'console:files'] },
      { text: 'Pirater un terminal', how: 'Au fond du hall, maintenez E devant le terminal : la grille de la salle du coffre s’ouvre. En équipe, vous seul savez pirater les terminaux.', done: (e) => e.k === 'hack', allow: ['plug', 'hack'] },
    ],
  },
  {
    post: 'tech',
    level: 'tuto_technicien',
    outro: 'En vrai casse, revenez au van pour le coffre : vous seul y voyez les vibrations du cadran et guidez le 🏃 Coureur jusqu’au bon nombre.',
    missions: [
      { text: 'Couper le laser depuis le van', how: 'Cliquez sur le laser rouge qui barre le hall : coupé 5 s.', done: (e) => e.k === 'power' && e.kind === 'laser', allow: ['power:laser'] },
      { text: 'Ouvrir la grille depuis le van', how: 'Pouvoir rechargé ? Cliquez sur la grille, en haut : ouverte 5 s.', done: (e) => e.k === 'power' && e.kind === 'gate', allow: ['power:gate'] },
      { text: 'Descendre du van', how: 'E (ou le bouton « Sortir du van », en bas de l’écran), puis ZQSD ou les flèches pour vous déplacer.', done: (e) => e.k === 'switch' && e.field, allow: ['switch'] },
      { text: 'Crocheter la porte de service', how: 'Devant la porte d’entrée, maintenez E (4 s). Vous seul pouvez l’ouvrir.', done: (e) => e.k === 'stage' && e.stage === 'service', allow: ['service'] },
      { text: 'Couper le laser à la pince', how: 'Ne le touchez pas ! Approchez-vous d’un bout du laser, contre le mur, et maintenez E. Coupé pour de bon… mais une seule fois par casse : choisissez bien votre laser.', done: (e) => e.k === 'cut', allow: ['cut'] },
      { text: 'Tirer le levier', how: 'En haut à gauche du hall, contre le mur : E. La grille s’ouvre tant que le levier est baissé.', done: (e) => e.k === 'lever', allow: ['lever'] },
      { text: 'Caler la grille ouverte', how: 'Grille ouverte, maintenez E devant elle : elle le reste pour tout le casse.', done: (e) => e.k === 'wedge', allow: ['lever', 'wedge'] },
    ],
  },
  {
    post: 'runner',
    level: 'entrainement',
    outro: 'En vrai casse, caméras et lasers vous sont invisibles : écoutez vos opérateurs. Et votre sifflet ne sert qu’une fois : gardez-le pour le garde qui vous barre la route. Vous connaissez tous les rôles : place au vrai casse, en équipe !',
    missions: [
      { text: 'Ramasser le badge', how: 'ZQSD ou les flèches pour vous déplacer. Comme en vrai casse, vous ne voyez que les gardes devant vous : l’un fait sa ronde à droite du hall, gardez vos distances. Le badge est dans la salle de gauche : passez dessus.', done: (e) => e.k === 'key', allow: ['key'] },
      { text: 'Voler un objet de valeur', how: 'Le tableau, dans la salle du badge : E devant lui. En équipe, vous seul pouvez voler les objets de valeur, et chacun rapporte gros.', done: (e) => e.k === 'pick' && e.kind === 'valuable', allow: ['pick'] },
      { text: 'Mettre le tableau au van', how: 'Vous ne portez qu’un objet à la fois : sortez le déposer au van, dehors, puis revenez.', done: (e) => e.k === 'secure' && e.kind === 'valuable', allow: ['pick'] },
      { text: 'Ouvrir la porte à badge', how: 'Dans le hall, juste à droite de la salle du badge : E devant la porte de sa couleur.', done: (e) => e.k === 'unlock', allow: ['unlock'] },
      { text: 'Attirer la sentinelle au sifflet', how: 'Derrière la porte, un mur coupe la salle en deux couloirs. Tout au fond du couloir du haut, un garde monte la garde devant la salle du coffre : impossible de passer sous son nez. Longez le couloir du bas vers la droite, sans atteindre le bout du mur (au-delà, il vous voit), puis C : un coup de sifflet, il descend voir ce qui se passe.', done: (e) => e.k === 'whistle' && e.guards.length > 0, allow: ['whistle'] },
      { text: 'Se glisser jusqu’au coffre et l’ouvrir', how: 'Il arrive par le couloir du bas : faites demi-tour, remontez par la gauche et filez par le couloir du haut, caché derrière le mur. Son poste est libre : entrez dans la salle du coffre, il ne fouille que quelques secondes. Au coffre, E pour le cadran : ← → pour tourner, Espace au pic de vibration. En équipe, c’est le 🔧 Technicien qui voit les vibrations au van et vous guide à la voix ; seul, vous les voyez vous-même. Au 3e nombre, le coffre s’ouvre… et la police arrive !', done: (e) => e.k === 'vault', allow: ['whistle', 'vault'] },
      { text: 'Prendre le diamant', how: 'E devant le coffre ouvert.', done: (e) => e.k === 'pick' && e.kind === 'diamond', allow: ['pick'] },
      { text: 'Ramener le diamant au van', how: 'Vite ! La sentinelle est revenue devant la porte : sortez par la grille de gauche. Tirez le levier juste à côté (E), puis filez par la salle du badge jusqu’au van.', done: (e) => e.k === 'secure' && e.kind === 'diamond', allow: ['pick', 'lever'] },
    ],
  },
];
