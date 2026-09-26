// Entraînement : un rôle après l'autre, chacun sur un tout petit plan, avec sa liste de missions.
// Seul au van, on est opérateur (règles du poste comprises) ; le Coureur termine par un vrai casse.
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
  /** présentation du rôle, au briefing */
  intro: string;
  /** mot de la fin, quand toutes les missions sont faites */
  outro: string;
  missions: TutoMission[];
}

export const TUTO_STAGES: TutoStage[] = [
  {
    post: 'guard',
    level: 'tuto_guetteur',
    intro: 'Le Guetteur voit tous les gardes depuis le van. Il peut en faire se retourner un d’un clic, descendre du van déguisé pour les baratiner ou les assommer… et répondre à la radio à leur place.',
    outro: 'En vrai casse, restez au van tant que le Coureur a besoin de vos yeux : la radio n’attend pas !',
    missions: [
      { text: 'Retourner un garde depuis le van', how: 'Cliquez sur un garde : il se retourne 3 s. Parfait pour laisser passer le Coureur.', done: (e) => e.k === 'power' && e.kind === 'guard' },
      { text: 'Descendre du van', how: 'Bouton « Entrer dans le bâtiment », en bas de l’écran. Vous entrez déguisé 🎭.', done: (e) => e.k === 'switch' && e.field },
      { text: 'Baratiner un garde jusqu’au bout', how: 'Salle de gauche : ce garde regarde la porte. Face à lui, maintenez E sans bouger : vous lui faites les poches.', done: (e) => e.k === 'pocket' },
      { text: 'Assommer un garde', how: 'Salles du milieu ou de droite : ces gardes tournent le dos à la porte. Dans leur dos, maintenez E.', done: (e) => e.k === 'takedown' },
      { text: 'Cacher le corps', how: 'E sur le corps pour le porter, G pour le lâcher. Ici, aucun autre garde ne peut le voir.', done: (e) => e.k === 'dropped' && e.item.startsWith('body:') },
      { text: 'Remonter dans le van', how: 'Sortez sur le trottoir, les mains vides, et appuyez sur E.', done: (e) => e.k === 'switch' && !e.field },
      { text: 'Répondre au pointage de la centrale', how: 'Un garde assommé ne répond plus : la centrale l’appelle. Cherchez son nom dans le carnet de codes et cliquez sa phrase.', done: (e) => e.k === 'checkinend' && e.ok },
    ],
  },
  {
    post: 'hacker',
    level: 'tuto_hacker',
    intro: 'Le Hacker voit toutes les caméras. Ici, le réseau vidéo est isolé : impossible de les couper depuis le van. Il faut descendre et se brancher à la console du local technique.',
    outro: 'En vrai casse, gardez un œil sur la fuite : branché, « Brouiller » retarde la police de 10 s.',
    missions: [
      { text: 'Descendre du van', how: 'Bouton « Entrer dans le bâtiment », en bas de l’écran. Les caméras sont toutes dans la salle du coffre, en haut : le hall est sûr.', done: (e) => e.k === 'switch' && e.field },
      { text: 'Se brancher à la console', how: 'Local technique à gauche du hall : face à la console, appuyez sur E.', done: (e) => e.k === 'plug' && e.on },
      { text: 'Couper l’alarme du coffre', how: 'Panneau de la console : « Couper l’alarme du coffre ». Restez branché jusqu’au bout.', done: (e) => e.k === 'stage' && e.stage === 'alarm' },
      { text: 'Couper une caméra', how: 'Toujours branché : cliquez sur une caméra, elle s’éteint 5 s.', done: (e) => e.k === 'power' && e.kind === 'camera' },
      { text: 'Orienter une caméra', how: 'Clic droit sur une caméra, puis clic là où elle doit regarder.', done: (e) => e.k === 'aim' },
      { text: 'Copier les fichiers du serveur', how: 'Panneau de la console : « Copier les fichiers ». C’est votre contrat : 10 s branché.', done: (e) => e.k === 'contract' && e.post === 'hacker' },
      { text: 'Pirater un terminal', how: 'Dans le hall, maintenez E devant le terminal : la grille de la salle du coffre s’ouvre. Vous piratez deux fois plus vite que les autres.', done: (e) => e.k === 'hack' },
    ],
  },
  {
    post: 'tech',
    level: 'tuto_technicien',
    intro: 'Le Technicien voit tous les lasers et les grilles. Depuis le van, il les coupe quelques secondes d’un clic ; sur le terrain, il crochète la porte de service et coupe les lasers à la pince, pour de bon.',
    outro: 'En vrai casse, revenez au van pour le coffre : vous seul y voyez les vibrations du cadran et guidez le Coureur jusqu’au bon nombre.',
    missions: [
      { text: 'Couper le laser depuis le van', how: 'Cliquez sur le laser rouge qui barre le hall : coupé 5 s.', done: (e) => e.k === 'power' && e.kind === 'laser' },
      { text: 'Ouvrir la grille depuis le van', how: 'Pouvoir rechargé ? Cliquez sur la grille, en haut : ouverte 5 s.', done: (e) => e.k === 'power' && e.kind === 'gate' },
      { text: 'Descendre du van', how: 'Bouton « Entrer dans le bâtiment », en bas de l’écran.', done: (e) => e.k === 'switch' && e.field },
      { text: 'Crocheter la porte de service', how: 'Devant la porte d’entrée, maintenez E (4 s). Vous seul pouvez l’ouvrir.', done: (e) => e.k === 'stage' && e.stage === 'service' },
      { text: 'Couper le laser à la pince', how: 'Ne le touchez pas ! Approchez-vous d’un bout du laser, contre le mur, et maintenez E.', done: (e) => e.k === 'cut' },
      { text: 'Tirer le levier', how: 'En haut à gauche du hall, contre le mur : E. La grille s’ouvre tant que le levier est baissé.', done: (e) => e.k === 'lever' },
      { text: 'Caler la grille ouverte', how: 'Grille ouverte, maintenez E devant elle : elle le reste pour tout le casse.', done: (e) => e.k === 'wedge' },
    ],
  },
  {
    post: 'runner',
    level: 'entrainement',
    intro: 'Le Coureur entre dans le bâtiment et vole le diamant. En équipe, il ne voit ni les caméras ni les lasers : ses opérateurs le guident. Ici, seul, vous voyez tout. Suivez les consignes, piège après piège.',
    outro: 'Vous connaissez tous les rôles : place au vrai casse, en équipe !',
    missions: [
      { text: 'Ramasser le badge', how: 'Suivez le couloir : passez sur le badge pour le prendre.', done: (e) => e.k === 'key' },
      { text: 'Pirater le terminal', how: 'Maintenez E devant le terminal : la grille s’ouvre 12 s.', done: (e) => e.k === 'hack' },
      { text: 'Trouver la combinaison du coffre', how: 'Au coffre, E pour le cadran : ← → pour tourner, Espace au pic de vibration. 3 nombres.', done: (e) => e.k === 'crack' && e.done },
      { text: 'Percer le coffre', how: 'Maintenez E devant le coffre. L’alarme sonne : la police arrive !', done: (e) => e.k === 'vault' },
      { text: 'Prendre le diamant', how: 'E devant le coffre ouvert.', done: (e) => e.k === 'pick' && e.kind === 'diamond' },
      { text: 'Ramener le diamant au van', how: 'Vite ! Le levier du haut ouvre un raccourci vers la sortie.', done: (e) => e.k === 'secure' && e.kind === 'diamond' },
    ],
  },
];
