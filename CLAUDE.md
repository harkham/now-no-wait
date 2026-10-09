# Now! No WAIT!

Le nom du jeu est la constante `GAME_NAME` (`shared/constants.ts`) : le changer là suffit pour le jeu (logo, titre de la page, textes). Le README et ce fichier l’écrivent en dur.

Jeu de braquage coopératif en navigateur (2 à 4 joueurs, en vocal). Voir README.md.

## Commandes

- `npm run typecheck` : vérification des types
- `npm test` : tests (`tests/*.test.ts`)
- `npm run dev` : serveur + client Vite (http://localhost:5173)
- `npm run level -- <clé> [s]` : analyse d'un plan tout prêt (carte, rondes et périodes, exposition de chaque case aux gardes et caméras, plus longue fenêtre sûre, lasers) : à passer sur tout plan de la campagne modifié
- `npm run smoke:atelier` : Atelier de bout en bout, en solo (plan construit, testé, sauvegardé puis supprimé)
- `npm run smoke` : tous les scénarios de bout en bout (le serveur est lancé par le script) : Atelier, puis une partie en équipe sur chaque bâtiment de la campagne, avec la durée moyenne d'une image. `LEVELS=boutique,poste` pour quelques bâtiments, `N=4` pour quatre navigateurs. La CI (`.github/workflows/ci.yml`) le lance.
- `N=4 npm run smoke:team`, `npm run smoke:atelier`, `npm run smoke:round` : un scénario seul, contre un serveur déjà lancé (`CT_DEBUG=1 PORT=3100 npm start`)
- Pas de partie en solo, même en mode dev (les mécaniques d'équipe n'y sont pas jouables) : au salon, « Lancer à deux (dev) » ouvre un second onglet qui rejoint la partie et lance le casse. Seuls l'entraînement et le test d'un plan de l'Atelier se jouent seul.

## Architecture

- `shared/` : règles du jeu, constantes, simulation, fiches de l'entraînement (`tutorial.ts`)
- `server/` : salons et casses (WebSocket)
- `client/` : écrans (`screens/`), rendu, interface (`ui/`)
- Talents : un seul registre, `TALENTS` dans `shared/talents.ts` (poste, niveau, nom, effet, réglages). Le jeu les teste par leur nom (`hasTalent`), l'arbre et le wiki se construisent depuis le registre : modifier ou retirer un talent se fait là. Un talent marqué `gadget` est un outil : un seul emporté par casse, choisi au salon (`gadget` du joueur, `canCarry`, `defaultGadget`), et `hasTalent` ne l'accorde en équipe qu'à qui l'a emporté. Un gadget sert une fois par casse (`once` du casse) et se paie sur place (temps, bruit ou trace) : c'est ce qui le garde équilibré.
- Marché noir : matériel `GEAR` (`shared/gear.ts`), peintures du van `PAINTS_VAN` et véhicules `VEHICLES` (`shared/cosmetics.ts`), sur le même principe : la boutique et le wiki se construisent depuis les registres. Un véhicule est cosmétique : une carrosserie (`drawVan`, `VEHICLE_SIZE` dans `client/render/sprites.ts`) qui garde la bande de la peinture, et un klaxon (`horn`, joué par `client/audio/sound.ts` à l'arrivée et à la fuite). Mises des gros coups : `STAKES` (`shared/scoring.ts`).
- Règles avancées d'un bâtiment (`Level.rules`) : `shared/rules.ts` (rôles de gardes, binômes, paliers d'alerte, verrière, façons d'ouvrir le coffre, défis `FEATS`). Seul le banc d'essai (`TESTBED`, l'Hôtel des ventes Valmont) se sert des règles qui changent le jeu : les autres bâtiments se jouent comme toujours. Les défis (`rules.feats`) peuvent aller sur n'importe quel bâtiment : les cinq premiers de la campagne en ont un ou deux (affichés 🏅 au salon).
- Météo (nuit ou jour) : propriété du plan (`Level.weather`, réglée dans l'Atelier par l'opération `weather`, et `weather` d'un `PresetSpec`), registre `shared/weather.ts` sur le même principe ; de jour, la lampe torche est sans objet (`torchAllowed`) et la scène est rendue avec la palette de jour (`client/render/light.ts` : `setAmbient` avant chaque calque statique, `Scene.day` pour les lumières vivantes).
- Saison (été, automne, hiver, printemps) : propriété du plan (`Level.season`, opération d'édition `season`, `season` d'un `PresetSpec`), registre `shared/season.ts` ; dans la campagne, la saison suit le rang (`campaignSeason` : cinq bâtiments par saison, printemps → hiver) sauf saison fixée par le `PresetSpec` ; décor seulement (`client/render/season.ts` : arbres, sols, toits, particules), aucune règle n'en dépend.
- Soirée (panne de courant, garde zélé, relève de la garde) : propriété du plan (`Level.evening`, opération d'édition `evening`, `evening` d'un `PresetSpec`), registre `shared/evenings.ts` sur le même principe ; affichée dans la liste des bâtiments du salon. En mode dev, l'hôte peut la forcer au salon (`override`, comme la météo et la saison). Sans soirée, un bâtiment n'est jamais modifié : les plans sont réglés au dixième de seconde près (rondes, caméras, lasers). La pluie n'est pas une soirée : ce sont les averses de la saison (`RAIN_FEEL`, `shared/season.ts`).
- Campagne (`PRESET_SPECS`, `CAMPAIGN` dans `shared/presets.ts`) : chaque bâtiment ajoute une mécanique à celles d'avant (`intro`, affiché au salon et dans le wiki) et se résout de plusieurs façons (un chemin par poste, rondes qui se croisent, recoins). Un bâtiment peut nommer ses objets de valeur (`loot`, repris dans `Level.loot` et affiché par `valuableName`) ; sinon ce sont `VALUABLE_TYPES`. Les `hints` (consignes par pièce et par poste) présentent la mécanique du bâtiment. Gardes, caméras et lasers prennent leurs réglages dans l'ordre de lecture du plan.

## Règles

- **Tenir le wiki à jour à chaque changement de gameplay.** Le wiki (bouton « Wiki » à l'accueil et dans le menu pause) affiche les fiches de `shared/tutorial.ts` : celles de l'entraînement (`TUTO_WELCOME`, `TUTO_STAGES`) et celles du wiki seul (`WIKI_CARDS` : mécanismes, Atelier). C'est la seule aide du jeu. Toute nouvelle mécanique, commande, valeur, règle de butin ou modification d'un rôle doit y être reportée dans la ou les fiches concernées, dans le même commit.
- L'entraînement ne montre que l'essentiel ; le wiki montre tout. Dans `shared/tutorial.ts`, le détail secondaire est marqué `wiki('…')` (ligne), `wiki: true` (section, ou fiche d'accueil). Une nouvelle info va au wiki par défaut : ne l'afficher à l'entraînement que si elle est indispensable pour jouer. L'entraînement doit rester court (partie de soirée).
- Dans les fiches, préférer les constantes (`shared/constants.ts`, `roles.ts`, `talents.ts`) aux valeurs écrites en dur : elles suivent les réglages. Quand une valeur est écrite en dur (20 % de crédibilité, montants du butin…), la corriger si la règle change.
- Textes du jeu en français, typographie française (’, « », espace avant « : »). Le Guetteur déguisé reste « le Guetteur » dans les textes (pas « le Leurre »). Une consigne de bâtiment (`hints`) fait 240 caractères au plus (test).
- Commits : ajouter seulement les fichiers modifiés pendant la session, jamais `git add -A` (le dépôt est modifié en parallèle).
