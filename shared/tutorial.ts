// Entraînement : un rôle après l'autre, chacun sur un tout petit plan, avec sa liste de missions.
// Seul au van, on est opérateur (règles du poste comprises) ; le Coureur termine par un vrai casse.
import { CHECKIN_DELAY } from './constants';
import type { HeistEvent } from './protocol';
import type { Post } from './roles';

export interface TutoMission {
  text: string;
  /** comment s'y prendre, affiché tant que la mission n'est pas faite */
  how: string;
  /** événement du casse qui accomplit la mission */
  done: (ev: HeistEvent) => boolean;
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
    'Cet entraînement vous fait jouer chaque rôle, l’un après l’autre, seul et sans pression, sur un tout petit plan. On commence par le 👁 Guetteur, puis le 📡 Hacker, le 🔧 Technicien, et on finit en 🏃 Coureur par un vrai casse.',
    'Vous voilà au van, devant l’écran du scanner. Le 👁 Guetteur y voit les gardes : ce sont les points jaunes. D’un clic, vous pouvez agir sur eux à distance ; vous pouvez aussi sortir du van pour agir sur place, déguisé.',
    'Vos missions s’affichent en haut à droite, une par une, avec la marche à suivre. Tab pour revoir vos commandes à tout moment.',
  ],
};

export const TUTO_STAGES: TutoStage[] = [
  {
    post: 'guard',
    level: 'tuto_guetteur',
    outro: 'En vrai casse, restez au van tant que le 🏃 Coureur a besoin de vos yeux : la radio n’attend pas !',
    missions: [
      { text: 'Retourner un garde depuis le van', how: 'Cliquez sur l’écho d’un garde (point jaune du scanner) : il se retourne 3 s. Parfait pour laisser passer le 🏃 Coureur.', done: (e) => e.k === 'power' && e.kind === 'guard' },
      { text: 'Descendre du van', how: 'E (ou le bouton « Sortir du van », en bas de l’écran), puis ZQSD ou les flèches pour vous déplacer. Vous entrez déguisé 🎭.', done: (e) => e.k === 'switch' && e.field },
      { text: 'Baratiner un garde jusqu’au bout', how: 'Salle de gauche : ce garde regarde la porte. Face à lui, maintenez E sans bouger : vous lui faites les poches.', done: (e) => e.k === 'pocket' },
      { text: 'Assommer un garde', how: 'Salles du milieu ou de droite : ces gardes tournent le dos à la porte. Dans leur dos, maintenez E.', done: (e) => e.k === 'takedown' },
      { text: 'Cacher le corps', how: 'E sur le corps pour le porter, G pour le lâcher. Ici, aucun autre garde ne peut le voir.', done: (e) => e.k === 'dropped' && e.item.startsWith('body:') },
      { text: 'Remonter dans le van', how: 'Sortez sur le trottoir, les mains vides, et appuyez sur E.', done: (e) => e.k === 'switch' && !e.field },
      { text: 'Répondre au pointage de la centrale', how: `Un garde assommé ne répond plus : ${CHECKIN_DELAY} s après l’assommage, la centrale l’appelle. Attendez au van ; à l’appel, cherchez son nom dans le carnet de codes et cliquez sa phrase.`, done: (e) => e.k === 'checkinend' && e.ok },
    ],
  },
  {
    post: 'hacker',
    level: 'tuto_hacker',
    outro: 'En vrai casse, gardez un œil sur la fuite : branché, « Brouiller » retarde la police de 10 s.',
    missions: [
      { text: 'Descendre du van', how: 'E (ou le bouton « Sortir du van », en bas de l’écran), puis ZQSD ou les flèches pour vous déplacer. Une caméra surveille le terminal, au fond du hall à droite : n’en approchez pas pour l’instant.', done: (e) => e.k === 'switch' && e.field },
      { text: 'Se brancher à la console', how: 'Local technique à gauche du hall : face à la console, appuyez sur E.', done: (e) => e.k === 'plug' && e.on },
      { text: 'Couper l’alarme du coffre', how: 'Panneau de la console : « Couper l’alarme du coffre ». Restez branché jusqu’au bout.', done: (e) => e.k === 'stage' && e.stage === 'alarm' },
      { text: 'Couper une caméra', how: 'Toujours branché : touche 1 (ou sa case en bas), puis clic sur la caméra du terminal. Elle s’éteint 5 s… trop peu pour courir jusqu’au terminal.', done: (e) => (e.k === 'power' && e.kind === 'camera') || e.k === 'destroy' },
      { text: 'Détruire une caméra', how: 'Touche 2 (ou sa case en bas), puis clic sur la caméra du terminal : éteinte pour tout le casse. Une seule fois par casse : gardez-la pour une caméra qui surveille un endroit où l’on doit rester.', done: (e) => e.k === 'destroy' },
      { text: 'Copier les fichiers du serveur', how: 'Panneau de la console : « Copier les fichiers ». C’est votre contrat : 10 s branché.', done: (e) => e.k === 'contract' && e.post === 'hacker' },
      { text: 'Pirater un terminal', how: 'Au fond du hall, maintenez E devant le terminal : la grille de la salle du coffre s’ouvre. Vous piratez deux fois plus vite que les autres.', done: (e) => e.k === 'hack' },
    ],
  },
  {
    post: 'tech',
    level: 'tuto_technicien',
    outro: 'En vrai casse, revenez au van pour le coffre : vous seul y voyez les vibrations du cadran et guidez le 🏃 Coureur jusqu’au bon nombre.',
    missions: [
      { text: 'Couper le laser depuis le van', how: 'Cliquez sur le laser rouge qui barre le hall : coupé 5 s.', done: (e) => e.k === 'power' && e.kind === 'laser' },
      { text: 'Ouvrir la grille depuis le van', how: 'Pouvoir rechargé ? Cliquez sur la grille, en haut : ouverte 5 s.', done: (e) => e.k === 'power' && e.kind === 'gate' },
      { text: 'Descendre du van', how: 'E (ou le bouton « Sortir du van », en bas de l’écran), puis ZQSD ou les flèches pour vous déplacer.', done: (e) => e.k === 'switch' && e.field },
      { text: 'Crocheter la porte de service', how: 'Devant la porte d’entrée, maintenez E (4 s). Vous seul pouvez l’ouvrir.', done: (e) => e.k === 'stage' && e.stage === 'service' },
      { text: 'Couper le laser à la pince', how: 'Ne le touchez pas ! Approchez-vous d’un bout du laser, contre le mur, et maintenez E. Coupé pour de bon… mais une seule fois par casse : choisissez bien votre laser.', done: (e) => e.k === 'cut' },
      { text: 'Tirer le levier', how: 'En haut à gauche du hall, contre le mur : E. La grille s’ouvre tant que le levier est baissé.', done: (e) => e.k === 'lever' },
      { text: 'Caler la grille ouverte', how: 'Grille ouverte, maintenez E devant elle : elle le reste pour tout le casse.', done: (e) => e.k === 'wedge' },
    ],
  },
  {
    post: 'runner',
    level: 'entrainement',
    outro: 'Vous connaissez tous les rôles : place au vrai casse, en équipe !',
    missions: [
      { text: 'Ramasser le badge', how: 'ZQSD ou les flèches pour vous déplacer. Suivez le couloir : passez sur le badge pour le prendre.', done: (e) => e.k === 'key' },
      { text: 'Pirater le terminal', how: 'Maintenez E devant le terminal : la grille s’ouvre 12 s.', done: (e) => e.k === 'hack' },
      { text: 'Ouvrir le coffre au cadran', how: 'Au coffre, E pour le cadran : ← → pour tourner, Espace au pic de vibration. Au 3e nombre, le coffre s’ouvre… et l’alarme sonne : la police arrive !', done: (e) => e.k === 'vault' },
      { text: 'Prendre le diamant', how: 'E devant le coffre ouvert.', done: (e) => e.k === 'pick' && e.kind === 'diamond' },
      { text: 'Ramener le diamant au van', how: 'Vite ! Le levier du haut ouvre un raccourci vers la sortie.', done: (e) => e.k === 'secure' && e.kind === 'diamond' },
    ],
  },
];
