# 🦊 Now! No WAIT! 🦉

**Jeu de braquage coopératif dans le navigateur, à jouer en vocal.**
Le **Coureur** entre dans le bâtiment : il voit les gardes qui sont devant lui, mais **ni les caméras ni les lasers**. Les autres commencent au van, devant l'écran du scanner : chacun y voit une partie de la sécurité (le Guetteur les gardes, en échos, le Hacker les caméras, le Technicien les lasers), guide le Coureur à la voix et peut neutraliser un dispositif quelques secondes.

- 2 à 4 joueurs dans une seule équipe
- Le Coureur change à chaque manche, l'hôte choisit le bâtiment
- **Entraînement** en solo depuis l'accueil, puis une **campagne** de 13 bâtiments de difficulté croissante : chaque casse réussi débloque le suivant
- **Atelier** : dessinez vos propres bâtiments en solo, puis sauvegardez-les sur le serveur pour y jouer
- Vision partagée façon *Monaco* : ce que votre équipe ne voit pas reste un plan d'architecte
- Dans le bâtiment, la caméra suit de près (à la lampe torche, la nuit) : le plan d'ensemble, c'est l'affaire du van
- Chaque bâtiment a sa météo (casse de nuit, ou en plein jour) et sa saison (été, automne aux feuilles mortes, hiver sous la neige, printemps en fleurs), réglées dans l'Atelier pour vos propres plans ; selon la saison, des averses tombent par moments et couvrent les pas
- Rediffusion de chaque casse et distinctions à la fin de la manche
- Aucune image ni aucun son externe : tout est dessiné et synthétisé dans le code

---

## Lancer le jeu

Prérequis : [Node.js](https://nodejs.org) 20 ou plus récent.

```bash
npm install
npm run play        # compile le client puis démarre le serveur
```

Ouvrez ensuite **http://localhost:3000**, créez une partie et envoyez le lien d'invitation (bouton « Copier le lien d'invitation » dans le salon).

## Jouer avec des amis

### Sur le même réseau (Wi-Fi de la maison, LAN)

Au démarrage, le serveur affiche ses adresses réseau :

```
  Local :   http://localhost:3000
  Réseau :  http://192.168.1.94:3000
```

Vos amis ouvrent l'adresse « Réseau » dans leur navigateur.

### À distance, sans rien installer côté amis : `npm run share`

```bash
npm run share
```

La commande lance le jeu, ouvre un tunnel public et affiche **le lien à envoyer à vos amis**. Elle utilise [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) s'il est installé (gratuit, sans compte : `brew install cloudflared`), sinon [ngrok](https://ngrok.com) (compte gratuit requis). Ouvrez vous-même le jeu via ce lien : le bouton « Copier le lien d'invitation » donnera alors directement la bonne adresse.

Vous pouvez aussi lancer le tunnel à la main : laissez `npm run play` tourner, puis dans un autre terminal :

```bash
# Cloudflare (gratuit, sans compte) : https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
cloudflared tunnel --url http://localhost:3000
# ou ngrok : https://ngrok.com
ngrok http 3000
```

Partagez l'adresse `https://….trycloudflare.com` (ou `https://….ngrok-free.app`). Les WebSockets passent sans réglage particulier.

### Héberger le jeu en ligne

Le projet contient un `Dockerfile`. Il fonctionne tel quel sur Render, Railway, Fly.io ou tout hébergeur Docker. Sans Docker, la commande de build est `npm install && npm run build` et la commande de démarrage `npm start`. Le port est lu dans la variable d'environnement `PORT`.

> Le serveur garde les parties en mémoire : une seule instance suffit, et un redémarrage efface les parties en cours.

---

## Comment jouer

1. **Salon** : choisissez votre nom de code et votre dégaine. L'hôte choisit le bâtiment (bâtiments de la campagne qu'il a débloqués ou plans de l'Atelier, chacun avec la vignette de son plan), la difficulté (Normal ou Expert) et le tableau. La **soirée** d'un bâtiment (panne de courant, garde zélé, relève de la garde) est fixée par son plan, dans l'Atelier, et s'affiche dans la liste des bâtiments ; sans soirée, le bâtiment se joue exactement tel qu'il a été conçu. L'hôte peut aussi nommer l'équipe : le nom est retenu d'une partie à l'autre.
2. **Le casse** : le Coureur ouvre le coffre au cadran, prend le diamant et le ramène au van, guidé par les opérateurs. Détecté, il est arrêté et repart du van quelques secondes plus tard. En mode **Expert** (réglage du salon), aucune erreur n'est permise : une arrestation (de n'importe quel joueur) ou un Guetteur démasqué, et le casse est raté ; en échange, le butin est majoré de 50 %. L'Entraînement et le Casse d'initiation se jouent toujours en Normal.
3. **Le butin** : diamant 1 M€ (le casse n'a pas de chrono : seule la fuite, une fois le coffre ouvert, est comptée), objets de valeur 150 000 € chacun (tout le monde peut les voler, la clé du coffre et les badges aussi se ramassent par n'importe qui ; `G` lâche l'objet porté, puis pose la clé), frais d'avocat −50 000 € par arrestation. Les trois derniers bâtiments sont des **gros coups** : chacun doit miser 300 000 €, 500 000 € ou 800 000 € pour partir ; réussi, le butin est majoré de 50 % avant de rendre la mise, raté, la mise est perdue. Après chaque mission, l'hôte choisit le prochain bâtiment et on enchaîne, jusqu'à ce qu'il termine la partie (bilan, avec une carte de la soirée à partager : butin, moments forts, distinctions).

Si l'hôte quitte la partie (bouton « Quitter » ou `Échap` dans le salon), elle est annulée : tout le monde revient à l'accueil. Une simple déconnexion (page rechargée, réseau coupé) ne l'annule pas.

### Le travail d'équipe

Sur tous les bâtiments, les opérateurs ne se contentent pas de guider :

- **Coffre à cadran** : le Coureur tourne le cadran du coffre ; au van, tout le monde voit les vibrations du mécanisme (le Technicien en tête) et le guide jusqu'aux 3 bons nombres. Au 3e, le coffre s'ouvre : pas de perçage. Un mauvais nombre déclenche l'alarme.
- **Radio** : repéré par un garde, le Coureur lit son insigne ; le Guetteur a quelques secondes pour bluffer la centrale avec le bon code.
- **Au van** : on regarde l'écran du scanner. Tout le monde y voit toute la sécurité : le faisceau capte les gardes à son passage, les caméras et les lasers sont tracés sur tout le plan. Chacun n'agit que sur la couche de son poste (son pouvoir), et il n'y a pas d'image en direct : les coéquipiers ne sont que des échos sur le radar.
- **Van ou terrain** : un opérateur peut entrer dans le bâtiment, mais il perd la vue du van. Le Guetteur entre déguisé (mamie, femme de ménage, touriste, livreur) et baratine les gardes ; le Technicien coupe les lasers à la pince. Le Coureur aussi peut remonter au van depuis le trottoir : il y surveille les gardes et peut les retourner.
- **Assommer** : dans le dos d'un garde, n'importe qui l'assomme ; le corps se porte et se cache, et si un autre garde le voit, le casse est raté. Le Guetteur frappe proprement (20 s, sans bruit) et lui seul fouille un garde à terre (clé du coffre, badge) et le neutralise pour de bon. Les autres postes assomment pour 12 s et le coup fait du bruit : les gardes tout près viennent voir. Un garde assommé à l'instant se neutralise en 2 s au lieu de 5 : un coéquipier frappe, le Guetteur finit.
- **Local technique** : les caméras ne se coupent et ne s'orientent que depuis la console, et seul le Hacker peut s'y brancher.
- **Moins de 4 joueurs** : chacun peut changer de personnage en plein casse, au van comme sur le terrain, avec la touche `Tab` (personnage libre suivant) ou les boutons en bas à gauche (un poste tenu par un autre joueur n'est pas disponible). Le personnage quitté sur le terrain reste sur place, immobile, avec ce qu'il porte : le serveur le surveille (gardes, caméras, lasers) et n'importe quel joueur peut le reprendre. Pour remonter au van, il faut être sur le trottoir, les mains vides. Sur le terrain, chacun ne voit que ce que surveille son poste, et ne neutralise que cela, et toutes les étapes du casse en chaîne sont au programme.

### Le casse en chaîne

Chaque étape a son responsable, et lui seul peut la faire. Une étape n'existe que si son poste est dans l'équipe :

1. **Porte de service** (🔧 Technicien) : l'entrée est verrouillée, il la crochète en 4 s.
2. **Alarme du coffre** (📡 Hacker) : elle se coupe depuis la console du local technique (5 s).
3. **Clé du coffre** (👁 Guetteur) : un garde l'a sur lui 🔑. Le Guetteur déguisé le baratine jusqu'au bout pour lui faire les poches… ou l'assomme : la clé tombe, n'importe qui la ramasse.
4. **Cadran** (🏃 Coureur et 🔧 Technicien), puis la **fuite** : branché à la console, le Hacker peut brouiller une fois l'appel à la police (+10 s).

Pendant ce temps, les autres couvrent. Au départ du van, tout le monde doit être dehors : chaque complice abandonné coûte 50 000 €.

**Contrats** : le Guetteur et le Technicien ont chacun un objectif personnel payé 100 000 € : faire les poches de 2 gardes (Guetteur), couper 2 lasers à la pince (Technicien).

### Progression

L'**Entraînement** se lance depuis l'accueil et se joue seul, hors campagne : on y essaie chaque rôle à tour de rôle, sur un tout petit plan, avec une liste de missions et une consigne pour la mission en cours. Toutes les missions faites, on passe au rôle suivant ; un rôle raté se recommence.

1. **👁 Guetteur** (au van) : retourner un garde, descendre déguisé, baratiner un garde jusqu'à ses poches, en assommer un autre, cacher le corps, remonter au van.
2. **📡 Hacker** : entrer, se brancher à la console du local technique, couper l'alarme du coffre, couper et orienter une caméra, pirater un terminal.
3. **🔧 Technicien** : couper un laser et ouvrir une grille depuis le van, entrer, crocheter la porte de service, couper le laser à la pince, tirer le levier et caler la grille.
4. **🏃 Coureur** : le couloir avec un piège de chaque sorte (caméra, laser, garde, badge, terminal, plaques piégées, levier), une consigne à l'approche de chacun, le cadran, le coffre et le diamant à ramener au van.

Le **Casse d’initiation**, en fin de liste dans le salon, est un grand tuto à quatre (Coureur, Guetteur, Hacker, Technicien), hors campagne : toutes les mécaniques d’équipe, peu gardées, et une consigne propre à chaque poste selon l’avancée du Coureur.

La campagne compte 13 bâtiments, de la Boutique Souvenirs à la Forteresse Helvétique (5 gardes, badges, levier, terminal), chacun avec sa propre silhouette (en L, en U, en croix, en H, octogone, fort à bastions…). Les premiers ajoutent chacun une mécanique, et se résolvent de plusieurs façons (un chemin par poste, des rondes qui se croisent, des recoins où attendre) :

1. **Boutique Souvenirs** : les bases. Un vigile fait le tour des rayonnages, une caméra, un laser, et trois portes vers le coffre : une par poste. Défis : Rafle, Sans violence.
2. **Pharmacie du Port** : les vitres (on voit à travers, les gardes aussi) et deux rondes qui se croisent dans le couloir. Défis : Sans violence, Éclair.
3. **Bureau de Poste** : la plaque et la grille ▲. Le facteur de nuit s'arrête sur la plaque à chaque tour, la grille du coffre s'ouvre dans son dos. Défi : Fantômes.
4. **Bijouterie Lumière** : le terminal ▲ (le Hacker ouvre la grille 12 s) et le levier ●, qui coupe le laser de l'atelier… et allume sa caméra. Défis : Rafle, Fantômes.
5. **Horlogerie Kessler** : les badges. Deux portes à badge ferment le coffre : le badge rouge est sur un bureau sous une caméra, le vert dans la poche du chef d'atelier. Soirée « Relève de la garde » : une fois par casse, les rondes accélèrent. Défis : Éclair, Sans violence.

Les quatre premiers se cambriolent en plein jour (on voit tout autour de soi) ; l'Horlogerie est le premier casse de nuit, à la lampe torche. La campagne traverse l'année : cinq bâtiments par saison, printemps, été, automne puis hiver pour les derniers casses. Dans ces bâtiments, une **consigne** s'affiche selon la pièce où se trouve le Coureur et selon son poste ; au salon, la liste des bâtiments dit ce que chacun apprend. Chacun a son butin (souvenirs, sirops, timbres, bijoux, montres) et un ou deux **défis** (50 000 € de plus chacun, 🏅 au salon) qui vont avec sa mécanique. Au départ, seul le premier est ouvert ; un casse réussi débloque le suivant pour **toute l'équipe**. Dans une partie, ce sont les bâtiments débloqués par l'hôte qui comptent. Les plans de l'Atelier sont toujours jouables.

Toutes les dégaines sont disponibles dès le départ.

**XP et talents** : chaque mission rapporte de l'XP au poste que l'on a tenu (100 XP pour un casse réussi, plus 15 par rang du bâtiment dans la campagne ; 30 XP pour un casse raté ; 50 XP de plus par contrat rempli ; +50 % en Expert), partagée au prorata du temps passé à chaque poste. Paliers de 100, 300, 600, 1 000 et 1 500 XP : chaque niveau débloque un talent de l'arbre du poste, et certains bâtiments exigent un spécialiste d'un niveau minimum. Deux sortes de talents : les **savoir-faire**, toujours actifs (Pas feutré, Diversion longue, Prévision, Boucle vidéo, Dérivation…), et les **gadgets** 🧰, des outils qui changent la carte : la Perceuse de poche (un trou dans un mur intérieur, bruyant, que tout le monde traverse), le Coupe-verre (une vitre découpée sans bruit), le Passe-muraille (ramper sous les lasers), l'Uniforme volé (pris sur un garde à terre : on passe même près du coffre), le Faux appel radio (envoyer un garde fouiller un point depuis le van), la Prise pirate (une caméra coupée malgré la console), la Boîte de dérivation (inverser un circuit 10 s), le Badge cloné (une porte à badge ouverte depuis la console), plus le Sprint, le Fantôme, le Crochetage, le Somnifère, le Court-circuit et la Panne de secteur. **Un seul gadget par casse**, choisi au salon sous son poste ; chaque gadget sert une fois par casse et se paie sur place (du temps immobile, du bruit, ou une trace qui reste). L'entraînement ne rapporte ni butin ni XP.

**Banc d'essai : l'Hôtel des ventes Valmont** (en fin de liste au salon, hors campagne, sans exigence) : un bâtiment qui réunit toutes les **mécaniques avancées**, pour les essayer. Les autres bâtiments ne changent pas.

- Des gardes particuliers : le **chef** de la sécurité (voit à travers les déguisements, ne se laisse pas baratiner, se maîtrise à deux, a la clé du coffre), le **chien** (vous sent tout autour de lui, même dans la fumée, et remonte votre piste ; on ne l'assomme pas), l'**employé de nuit** (n'arrête personne mais donne l'alerte ; il a le badge de l'entrée du personnel), l'**opérateur vidéo** (tant qu'il regarde ses écrans, une caméra qui vous filme donne l'alerte), un **binôme** qui s'appelle à la radio toutes les 15 s et un **renfort** qui dort jusqu'à l'alerte.
- Des **paliers d'alerte** au lieu d'un casse raté sur-le-champ : méfiance (les gardes pressent le pas), puis alerte (la police arrive en 60 s, les renforts se lèvent).
- Trois entrées (porte de service, entrée du personnel, verrière par l'échelle de secours) et quatre façons d'ouvrir le coffre : le cadran ou la clé du chef sans bruit, la perceuse ou la charge explosive bruyamment.
- Des **défis** (Fantômes, Sans violence, Par le toit, La clé du chef, Feu d'artifice, Éclair, Rafle) : 50 000 € chacun à chaque casse réussi ainsi, et ils restent acquis.

**Marché noir** (accueil, salon, résultats) : l'argent ne débloque pas les talents, il se dépense. Du **matériel** pour le casse suivant (fumigène, leurre sonore, passe-partout, faux badge, brouilleur portable, repérages, pot-de-vin, bon avocat), à usage unique : chacun en emporte un de chaque, ce qui n'a pas servi revient dans le sac. Des **peintures du van** et des **véhicules** (camion de glaces, camion à pizzas, corbillard, limousine…), sans effet sur le jeu : l'hôte choisit ceux du van de l'équipe.

La progression est enregistrée sur le serveur dans `data/progress.json`, sans compte : elle est liée à l'identifiant anonyme du navigateur. Changer de navigateur ou effacer ses données repart de zéro.

**Mode dev** (bouton en haut à droite de l'accueil) : tous les bâtiments sont débloqués, le marché noir est gratuit et la mise des gros coups n'est pas exigée pour partir, et l'hôte peut forcer au salon la météo et la saison du prochain casse (pour essayer un bâtiment autrement), sans toucher à la progression enregistrée. Une partie se joue toujours à deux au moins : seul au salon, le bouton « Lancer à deux (dev) » ouvre un second onglet qui rejoint la partie au poste suivant, et le casse se lance dès qu'il est là (chaque onglet est un joueur ; pour tester une mécanique d'équipe, passez de l'un à l'autre). Il est mémorisé dans le navigateur et signalé par un badge « DEV » dans le salon.

### L'Atelier

Depuis l'accueil, « Atelier de plans » ouvre l'éditeur, sans chrono, en solo. L'entrée, le coffre et les 3 objets de valeur se déplacent avec l'outil Sélection ; ils doivent rester accessibles. Le bouton « Météo » choisit si le bâtiment se cambriole de nuit ou en plein jour, le bouton « Saison » son décor (été, automne, hiver, printemps : arbres, sols, toits et ce qui tombe du ciel, sans effet sur les règles). « Tester le plan » lance un casse de votre bâtiment : une fois réussi, le plan peut être **sauvegardé**. Il rejoint alors la liste des bâtiments de toutes les parties du serveur.

Les plans sont enregistrés dans `data/plans.json` (dossier modifiable avec la variable d'environnement `CT_DATA`). Sur un hébergeur sans disque persistant, ils disparaissent au redémarrage.

### Rôles « Oreillette »

| Rôle | Sur le terrain, voit | Pouvoir au van (recharge 12 s) |
|---|---|---|
| 🏃 Coureur | les gardes devant lui | — |
| 👁 Guetteur | les gardes | clic sur l'écho d'un garde : il se retourne 3 s |
| 📡 Hacker | les caméras | clic sur une caméra : coupée 5 s |
| 🔧 Technicien | les lasers | clic sur un laser ou une grille : coupé ou ouverte 5 s |

Au van, l'écran du scanner montre toute la sécurité à chacun (les gardes en échos, les caméras et les lasers sur tout le plan) ; seuls les pouvoirs et les talents restent ceux du poste. À moins de 4, pour agir sur ce qui manque, on change de poste. Le Coureur change à chaque manche. Les tests de plan de l'Atelier se jouent seul et sans rôles : on y voit tout et on garde un brouilleur IEM.

### Commandes

| Casse | |
|---|---|
| `ZQSD` / `WASD` / flèches | se déplacer |
| `E` (maintenir) | interagir : percer, pirater, libérer, ramasser… |
| `Espace` | replier ou déplier la barre des pouvoirs, en bas de l'écran |
| `G` | lâcher l'objet porté (les mains vides : poser la clé du coffre) |
| `M` (maintenir) | plan du bâtiment, la vue d'ensemble (on reste sur place) |
| `T` | compte à rebours pour toute l'équipe : « 3, 2, 1… maintenant ! » |
| clic droit | roue des ordres : Stop, Fonce, Danger, Ici |

Les touches du casse se changent dans les **Options** (accueil ou menu pause), qui proposent aussi des couleurs adaptées au daltonisme (caméras bleues, lasers ambre) et des effets allégés pour les petites machines.
| `F` | brouilleur IEM (coupe caméras et lasers alentour pendant 8 s, 1 par casse, au test d'un plan de l'Atelier) |
| clic | signaler un point à l'équipe |

| Éditeur | |
|---|---|
| clic / glisser | poser, tracer des murs |
| clic droit | effacer |
| `Maj` + glisser | ligne droite |
| `R` | pivoter (caméra, laser, meuble) |
| `Ctrl` + `Z` | annuler |
| `Suppr` | supprimer la sélection |
| `Espace` | aperçu de nuit |
| `1`–`4`, `G`, `C`, `L`, `B`, `P`, `K`, `T`, `O`, `I`, `M`, `X`, `V` | changer d'outil |

### Mécanismes

Les circuits **▲ ● ■** relient des *déclencheurs* à des *appareils* :

- une **plaque** reste active tant que quelqu'un se tient dessus (les gardes aussi !) ;
- un **levier** fonctionne comme un interrupteur ;
- un **terminal** piraté reste actif 12 secondes.

Quand le circuit est actif, une **grille** s'ouvre, un **laser** ou une **caméra** s'éteint. L'option « inversé » donne l'effet contraire. Les **badges** de couleur ouvrent les **portes à badge** de la même couleur.

---

## Développement

```bash
npm run dev         # serveur (port 3000, rechargement auto) + client Vite (http://localhost:5173)
npm test            # tests : logique partagée + intégration serveur (horloge simulée)
npm run typecheck   # vérification TypeScript
npm run level -- poste   # level design : carte, rondes, exposition aux gardes et caméras, fenêtres sûres d'un plan tout prêt
```

Tests de bout en bout dans un vrai navigateur (Chrome, trouvé tout seul ou indiqué par la variable `CHROME`), avec captures d'écran dans `shots/` :

```bash
npm run smoke                          # tout d'un coup : le serveur est lancé, l'Atelier puis une partie en équipe sur chaque bâtiment de la campagne
N=4 LEVELS=boutique,poste npm run smoke   # à 4 navigateurs, sur quelques bâtiments seulement
```

Chaque partie affiche la durée moyenne d'une image, mesurée par le jeu (⚠ au-delà de 20 ms). Les scénarios se lancent aussi un par un, contre un serveur déjà démarré :

```bash
CT_DEBUG=1 PORT=3100 npm start         # CT_DEBUG autorise des durées très courtes
node scripts/smoke.mjs                 # 2 joueurs : salon → conception → test → casse → résultats
node scripts/atelier.mjs               # Atelier : plan construit, testé (coffre, diamant), sauvegardé puis supprimé
N=4 node scripts/team.mjs              # casse complet à 2, 3 ou 4 navigateurs
```

L'intégration continue (`.github/workflows/ci.yml`) enchaîne typage, tests, build et `npm run smoke` à chaque poussée.

### Architecture

```
shared/     règles communes au client et au serveur
  constants.ts   équilibrage (vitesses, portées, coûts, butin)
  level.ts       format des plans, accessibilité, validation
  edit.ts        opérations d'édition → patchs
  world.ts       monde dérivé : collisions, vision, caméras, lasers, gardes
  patrol.ts      rondes des gardes (A*, lissage, chronologie déterministe)
  geometry.ts    polygones de visibilité, ligne de vue
  presets.ts     plans prêts à jouer et ordre de la campagne
  progress.ts    règles de progression (butin, XP, sac, peintures, véhicules)
  talents.ts     registre des talents (un par niveau et par poste)
  gear.ts        registre du matériel du marché noir
  cosmetics.ts   registre des peintures et des véhicules du van
  evenings.ts    registre des soirées
  weather.ts     registre des météos (nuit, jour)
  season.ts      registre des saisons (été, automne, hiver, printemps : le décor)
  rules.ts       règles avancées d'un bâtiment (rôles de gardes, binômes, alerte, coffre, défis)
server/     Node + ws : salles, phases, arbitrage des casses
client/     TypeScript + Canvas 2D, sans framework
  render/        scène éclairée, plan d'architecte, sprites procéduraux
  game/          éditeur, vue de casse, rediffusion
  screens/       accueil, salon, conception, casse, résultats, podium
  audio/         effets et musique synthétisés (Web Audio)
```

Les dispositifs de sécurité (rondes, caméras, lasers) sont des fonctions déterministes du temps, donc le serveur et les clients les calculent à l'identique. Chaque client détecte sa propre exposition, ce qui la rend fidèle à ce qu'il voit malgré la latence. Le serveur arbitre les objets, les mécanismes, les arrestations et le score.
