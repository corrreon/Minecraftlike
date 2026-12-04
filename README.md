# VoxelCraft

Un bac à sable voxel façon Minecraft, entièrement jouable dans le navigateur.
Monde infini généré procéduralement, villages, mines, **Nether** et **End**,
survie, artisanat, créatures, cycle jour/nuit, météo et rendu avancé — le tout
sans aucun asset externe : textures, icônes et sons sont **synthétisés au
démarrage**.

Pile technique : **TypeScript + Vite + Three.js (WebGL 2 / GLSL ES 3.0)**,
avec un pool de **Web Workers** pour la génération de terrain et le maillage.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # bundle de production dans dist/
npm run preview  # sert le bundle construit
```

WebGL 2 est requis (tableau de textures, shaders GLSL 3).

---

## Ce que le jeu contient

### Monde

- **Terrain infini** en colonnes de 16 × 128 × 16, streamé autour du joueur.
- Génération pilotée par un **climat à cinq bruits** (continentalité, érosion,
  relief, température, humidité) combinés par courbes splines : océans, plages,
  plaines, forêts, taïgas, jungles, marais, savanes, déserts, mesas, alpages et
  sommets rocheux — **17 biomes** aux teintes, brumes et végétations propres.
- **Grottes** creusées par intersection de bruits *ridged* (tunnels) et de
  poches volumineuses en profondeur, échantillonnées sur grille grossière puis
  interpolées ; lacs de lave au fond.
- **Filons de minerai** par marche aléatoire (charbon, fer, or, redstone,
  lapis, diamant, émeraude) avec plages d'altitude distinctes.
- **Végétation** : 8 formes d'arbres (chêne, grand chêne, bouleau, sapin,
  grand sapin, acajou, acacia, chêne de marais), cactus, cannes à sucre,
  fleurs, fougères, champignons, citrouilles. Les structures qui débordent d'un
  chunk sont reportées sur les chunks voisins.
- **Structures** ancrées sur une grille de régions : **villages** tous les
  100 blocs (puits, cinq à huit maisons meublées, sentiers, lampadaires et un
  **champ de citrouilles** clôturé, palette selon le biome), **mines
  abandonnées** sur deux niveaux, **épaves** échouées, **portails engloutis**
  et **coffres au trésor** enfouis sous les plages. Chaque chunk reconstruit
  intégralement la structure qui le touche et découpe ce qui dépasse : aucune
  couture quand on arrive par le bord.
- **~254 blocs** : roches et variantes polies, minerais, quatre essences de
  bois, verre, glace, blocs décoratifs, établi, four, coffre, TNT, sources de
  lumière, matériaux du Nether et de l'End, et une palette de construction
  complète — laine, **béton**, **terre cuite** et **verre teinté** dans les
  16 teintes, plus **10 familles de dalles** et **6 familles d'escaliers**
  orientés selon le regard à la pose.
- **Menuiserie** : **porte** sur deux blocs qui s'ouvre et se ferme d'un bloc,
  **portillon** qu'on franchit une fois ouvert, **lit** qui passe la nuit et
  fixe le point de réapparition, **échelle** qui se plaque contre un mur, et
  **trappe** qui bascule du plancher à la cloison. Tous s'orientent selon le
  regard.
- **Barrière** : sa silhouette est recalculée à chaque maillage d'après ses
  voisins — poteau central et lisses vers les côtés raccordés — si bien qu'elle
  ne coûte qu'un seul identifiant de bloc au lieu des seize qu'auraient demandés
  toutes les combinaisons. Elle et le portillon fermé montent plus haut que leur
  voxel : un enclos ne s'enjambe pas d'un saut.
- **Avion** : un engin pilotable, fabriqué puis posé au sol. On monte à bord au
  clic droit, et on vole là où l'on regarde — la caméra tient lieu de manche,
  le joystick au doigt. `Espace` met les gaz, `Maj` freine, et un badinier
  affiche la vitesse. Toute
  la difficulté tient dans ce seul chiffre : au-dessus de la vitesse de
  décrochage l'avion tient sa trajectoire, en dessous la portance s'effondre au
  carré et il tombe. On n'en descend qu'une fois posé et à l'arrêt, et le
  frapper le replie en objet.
- **Voitures et tank** : une **Lamborghini** (la plus rapide), une **Tesla**
  (l'accélération la plus franche), une **Porsche** (la plus maniable) et un
  **tank** lent mais tout-terrain. On les fabrique, on les pose au sol, et clic
  droit pour prendre le volant : `Z`/`S` accélèrent et reculent, `Q`/`D`
  braquent — une voiture doit rouler pour tourner, le tank pivote sur ses
  chenilles. Les véhicules franchissent une marche d'un bloc, patinent dans
  l'eau, et une créature percutée à pleine vitesse est blessée et projetée. Un
  compteur affiche la vitesse en km/h ; `Espace` klaxonne, `Maj` freine puis,
  à l'arrêt, fait descendre. La **tourelle du tank suit le regard**, et le clic
  gauche tire un **obus** qui explose à l'impact.
- **Aéronefs** : un **avion de chasse** (le plus rapide, clic gauche pour tirer
  des missiles — il faut des roquettes), un **hélicoptère** qui tient en l'air
  tout seul (Z/Q/S/D pour se déplacer, le regard pour tourner, saut pour
  monter, accroupi pour descendre et se poser) et un **Airbus**, lent mais
  majestueux, avec huit places.
- **Bateaux** : une **barque** et un **hors-bord**, qui flottent et filent sur
  l'eau mais se traînent sur la terre ferme. On les pose sur un plan d'eau.
- **Deux-roues et compagnie** : **moto**, **vélo**, **tandem** (deux places),
  **trottinette** et **quad** tout-terrain. Ils se conduisent comme les
  voitures ; vélo, tandem et trottinette ont une sonnette au lieu d'un klaxon.
- **Chiens et chats** : on les croise dans la nature. Un **os** apprivoise un
  chien, du **poulet cru** un chat (une chance sur trois par friandise, à
  coup sûr en créatif). Apprivoisé, l'animal porte un collier, suit son maître
  et le rejoint s'il s'éloigne ; clic droit pour le faire s'asseoir ou se
  relever. Le chien défend son maître contre les monstres.
- **Passagers** : quand quelqu'un pilote, clic droit sur l'engin pour monter à
  bord comme passager (Airbus, hélicoptère, avion, bateaux, voitures, moto,
  tandem, quad). Accroupi pour descendre.
- **Zombie mutant** : un colosse de trois blocs à **100 points de vie**, qui
  frappe fort et projette loin. Il naît d'un **œuf d'apparition** (huit chairs
  putréfiées autour d'un diamant), et une barre de vie s'affiche à son approche.
- **Visages** : les joueurs ont des yeux, une bouche et des cheveux.
- **Armes à feu** : **pistolet** (coup par coup), **mitraillette** (tir
  automatique tant qu'on tient le bouton) et **lance-roquettes** (explosion à
  l'impact). Le clic gauche tire au lieu de frapper, chaque tir consomme une
  munition de l'inventaire (illimitées en créatif) et le cadran affiche ce
  qu'il en reste. Les balles brisent le verre ; une traçante montre le trajet.
- **Coin gamer** : **PC gamer** aux ventilateurs lumineux, **écran gamer** et
  clavier rétroéclairé, **console Switch 2**, **siège gamer** dans lequel on
  s'assoit, **bureau gamer** et **lampe RGB**. Les meubles tournent leur façade
  vers celui qui les pose, et s'allument au clic droit.
- **Djembé** : clic droit pour en jouer — grave au centre de la peau, claquant
  au bord, aussi vite qu'on tape.
- **Bases secrètes** : **faux blocs** (pierre, bibliothèque, herbe) qui ont l'air
  pleins mais qu'on traverse — une pelouse qui cache un puits —, **murs et
  bibliothèques secrets** qui s'escamotent dans le sol au clic droit avec toutes
  leurs voisines, et un **levier** qui ouvre ou referme toutes les portes
  secrètes à huit blocs à la ronde.
- **Lucky bloc** : ce qu'il rend est tiré au sort à la casse — magot, équipement,
  vivres, matériaux, une créature amicale, une volée de monstres, ou une
  explosion. On en trouve dans les coffres au trésor et les portails engloutis.
- **Trois types de monde** au choix à la création : normal, **superplat** pour
  bâtir sans terrain qui gêne, et **oneblock**.

### Mode « Vole un œuf »

Un type de monde à choisir à la création, sur le modèle du jeu Roblox
« Steal an Egg » : explorer, prendre, fuir, faire éclore, gagner, s'améliorer.
- **Les zones** : au nord des bases, un long couloir traverse neuf zones —
  forêt, lac, désert, jungle, neige, volcan, donjon océan, préhistorique,
  cosmique. Une **porte dorée** ouvre chaque zone : il faut assez de
  **vitesse** pour la passer (forêt 0, lac 30, désert 100… cosmique 16 000).
- **Les nids** : chaque zone a cinq nids et **ses neuf œufs** : commun, peu
  commun, rare, épique, légendaire, mythique, secret, éternel, divin. Plus la
  zone est loin, plus les œufs rares sortent souvent et plus ils valent. Un œuf
  peut aussi être **moyen ou gros**, **doré** ou **cristal** (rapporte plus).
  Un nid vidé se remplit au bout de 15 à 35 secondes.
- **Prendre et fuir** : clic droit sur un œuf, un seul à la fois, s'il reste
  une place dans sa base. Le **gardien** de la zone (poule géante, cygne,
  scorpion, gorille, yéti, Cerbère, crabe géant, T-Rex, extraterrestre) se
  lance à la poursuite du voleur : s'il le touche, l'œuf retourne au nid. Il
  abandonne au bout de 18 secondes ou quand on entre dans une base. Porter un
  œuf ralentit, et au bout de 90 secondes il rentre au nid.
- **Retrouver sa base** : un panneau vert « TA BASE » et une colonne de
  lumière verte la signalent de loin ; les autres bases affichent le nom de
  leur propriétaire. Avec un œuf en main, le bandeau montre une flèche et la
  distance jusqu'à l'entrée de sa base.
- **Le coup de batte** : clic gauche sur l'œuf qu'un autre joueur porte (une
  fois toutes les 8 secondes) : il tombe par terre, et le premier qui le
  ramasse l'emporte. Pas de coup dans les bases.
- **Éclore et gagner** : dans sa base, l'œuf se pose tout seul sur un
  emplacement libre et éclot (de 12 secondes pour un commun à 20 minutes pour
  un divin) en un **familier** — renard, canard, lézard, singe, pingouin,
  dragonnet, axolotl, mini-dino ou alien selon la zone — qui rapporte des
  pièces chaque seconde. Les œufs et familiers d'une base sont intouchables.
  Accroupi + clic droit sur un familier pour le vendre. Le bandeau compte les
  espèces découvertes (81 en tout).
- **S'améliorer** : courir sur le **tapis roulant** de sa base fait monter la
  vitesse ; accroupi + clic droit sur le tapis pour l'améliorer (neuf
  niveaux). Accroupi + clic droit sur le **totem** pour agrandir la base (4, 6
  puis 8 emplacements). Plus de vitesse : on court plus vite et on ouvre de
  nouvelles zones.
- **Admin Abuse** : tous les **dimanches de 16 h à 18 h** (heure de l'appareil),
  ou quand l'administrateur — l'hôte de la partie — tape `/adminabuse
  [minutes]` : ×2 chance (œufs rares), ×2 vitesse, ×2 argent, ×2 gros œuf,
  ×2 croissance, et le **tapis roulant administratif** de la place du départ,
  qui fait gagner la vitesse à toute allure. `/adminabuse off` l'arrête,
  `/pieces <n>` donne des pièces (administrateur seulement).

### Armure ultime arc-en-ciel

Dans les mondes Minecraft (pas dans le mode « Vole un œuf »). Un lingot
arc-en-ciel (un lingot de netherite entouré de huit laines de couleur), puis
les quatre pièces d'armure. Portée en entier, elle donne :
**vol** (double saut, même en survie), **super vitesse**, **super force**
(coups ×4, minage ×5), **invincibilité** avec une **bulle anti-dégâts**
visible, **souffle de feu** (`R`) qui enflamme les créatures et fait fondre la
glace, **souffle de glace** (`G`) qui les fige et gèle l'eau, et
**invisibilité** (`V`) : les monstres ne vous voient plus, les autres joueurs
non plus. Sur tablette, trois boutons 🔥 ❄ 👻 apparaissent.

### Multijoueur

- **Partie partagée sur invitation** : depuis la pause, *Multijoueur → Ouvrir la
  partie* transforme le monde en partie en ligne et copie un **lien secret**.
  Les amis l'ouvrent (ou passent par *Rejoindre une partie* au menu), donnent
  un pseudo, et arrivent dans le même monde : même graine, mêmes
  constructions.
- **Synchronisé** : blocs posés et cassés dans les trois dimensions (Overworld,
  Nether, End), positions et avatars des joueurs avec leur pseudo, arrivées et
  départs, discussion (`/dire bonjour` dans la console, `/tp <pseudo>` pour
  rejoindre un ami), contenu des coffres, et victoire contre le dragon.
- **Créatures et engins partagés** : chaque créature est « confiée » à un
  joueur, dont le navigateur la fait vivre (IA, physique) ; les autres en
  voient une copie qui suit ses mouvements. Frapper la bête d'un autre lui
  transmet le coup, et le butin revient à celui qui l'abat. Monter un cheval,
  prendre le volant d'une voiture ou tenir une bête en laisse fait passer
  celle-ci au joueur concerné, pour qu'elle réponde sans délai. Les monstres
  s'en prennent au joueur le plus proche, quel qu'il soit. Quand un joueur part
  ou change de dimension, le serveur confie ses créatures à un autre, ou les
  garde jusqu'au prochain venu.
- **Le monde partagé vit sur le serveur** : il reste jouable quand l'hôte est
  déconnecté, et chacun le retrouve dans sa liste de mondes, qui se reconnecte
  toute seule à la partie.
- **Sécurité** : code de partie de 132 bits impossible à deviner, mot de passe
  facultatif (vérifié par le serveur, jamais stocké en clair), connexions
  acceptées uniquement depuis la page du jeu, et contrôles côté serveur — bloc
  modifié hors de portée, débit excessif, coordonnées absurdes : refusés.
- **Hébergement gratuit** : un Durable Object Cloudflare par partie
  (`server/`), mis en veille quand personne ne joue. Il est déployé par la même
  action GitHub que le jeu, à condition que les secrets `CLOUDFLARE_API_TOKEN`
  et `CLOUDFLARE_ACCOUNT_ID` soient définis dans le dépôt.

### Dimensions

- **Nether** : une caverne close entre deux couches de bedrock, sculptée dans du
  plein par un bruit 3D seuillé — d'où les voûtes, les surplombs et les puits
  verticaux. Mers de lave, sable des âmes sur leurs rives, pierre lumineuse
  accrochée aux plafonds, quartz partout et **débris antiques** en profondeur.
  On y trouve des **forteresses** en briques du Nether : pont à arches, tours,
  salle des braises, et la salle du portail.
- **End** : une île de pierre de l'End hérissée de colonnes d'obsidienne, puis
  un archipel dispersé au-dessus du vide. Le **dragon** y attend : il tourne en
  orbite au-dessus de l'île, pique sur le joueur, et **se régénère tant qu'un
  cristal reste debout** au sommet d'une colonne. Barre de boss à l'écran,
  décompte des cristaux, et à sa mort un piédestal d'obsidienne surmonté de
  l'**œuf de dragon**. Il ne réapparaît pas.
- **Portails** : un cadre d'obsidienne allumé au **briquet** ouvre le passage
  vers le Nether (les coordonnées y sont divisées par huit, le raccourci est
  donc bien réel). Le **portail de l'End** attend dans la forteresse : douze
  cadres en anneau, à garnir d'**yeux de l'Ender**.
- Chaque dimension a son propre relief, sa propre ambiance — pas de soleil,
  donc pas d'ombres portées ni de rayons crépusculaires — et ses propres
  modifications sauvegardées.

### Modes de jeu particuliers

- **Oneblock** : le monde est entièrement vide, à l'exception d'un unique bloc
  qui repousse à chaque fois qu'on le casse. Six phases — Prairie, Forêt,
  Désert, Océan, Cavernes, Abysse — avec leurs tables de blocs, leurs créatures
  et leurs coffres. Tomber dans le vide ramène sur l'île au lieu de tuer.

### Rendu

- **Greedy meshing** dans des workers, avec **occlusion ambiante par sommet** et
  **éclairage lissé** ; les attributs sont compactés dans un seul flottant
  (index de texture, AO, lumière du ciel, lumière de bloc, mode d'animation,
  profondeur d'eau).
- **Ombres portées du soleil** : carte d'ombre orthographique suivant le joueur,
  centre aligné sur la grille de texels, PCF 3×3, biais dépendant de
  l'inclinaison, feuillages alpha-testés dans la passe de profondeur, intensité
  fondue au crépuscule.
- **Propagation de lumière** incrémentale, budgétée par image : lumière du ciel
  en colonne puis diffusion, lumière de bloc (torches, lave, pierre lumineuse),
  avec algorithmes d'ajout **et** de retrait corrects lorsqu'on casse ou pose.
- **Atlas procédural** : chaque tuile 32×32 est peinte au démarrage dans un
  `DataArrayTexture` (fissures en marche aléatoire, motifs cellulaires, briques,
  cernes et nœuds du bois, strates, trame tissée, silhouettes de plantes), ce
  qui supprime tout saignement d'atlas et donne des mipmaps propres.
- **Relief par pixel** : chaque peintre produit un champ de hauteur d'où l'on
  dérive une carte de normales tangentes, plus une rugosité par matériau. Le
  repère tangent est reconstruit depuis les dérivées d'écran, et un spéculaire
  solaire distingue les métaux et la glace de la laine et de la terre.
- **Ciel volumétrique** : dégradé atmosphérique, halo de diffusion solaire,
  disque solaire, lune avec phase, champ d'étoiles scintillantes et couche
  nuageuse projetée en perspective à altitude constante.
- **Post-traitement maison** (sans addons Three) : extraction des hautes
  lumières, flou gaussien séparable sur trois échelles, **bloom**, **rayons
  crépusculaires** échantillonnés radialement, effet **sous-marin** (ondulation
  et teinte), vignette, étalonnage, tonemap **ACES** et **FXAA**.
- **Eau** : surface abaissée et animée, normales ondulées, scintillement à deux
  lobes, Fresnel, transparence triée. La **profondeur de la colonne d'eau est
  calculée par le mailleur**, ce qui donne l'absorption (turquoise sur les
  hauts-fonds, bleu profond au large) sans passe de profondeur supplémentaire,
  ainsi que l'**écume** sur les rives et les **caustiques** animées projetées
  sur les fonds immergés.
- Feuillages et herbes qui **ondulent au vent** (amplifié par la pluie),
  brouillard atmosphérique teinté par le biome, particules de blocs cassés,
  gerbes d'eau, étincelles d'explosion, pluie et neige.

### Jeu

- **Trois modes** : survie, créatif (vol par double appui sur Espace),
  spectateur.
- **Minage** dépendant du bloc et de l'outil : durée, niveau requis, butin
  conditionnel, usure des outils, particules et sons par matériau.
- **Récupération des matériaux** : chaque bloc cassé laisse son butin au sol,
  attiré puis ramassé quand on s'approche. Les piles identiques proches
  **fusionnent** — une veine entière ou un arbre abattu ne saturent donc plus la
  liste d'objets, où le butin le plus ancien finissait par disparaître avant
  d'être vu — et un objet oublié s'efface au bout de cinq minutes.
- **Inventaire complet** : 36 emplacements + barre rapide, 4 emplacements
  d'armure, glisser-déposer (clic gauche/droit, `Maj`+clic pour le transfert
  rapide), infobulles détaillées, sélecteur d'objets filtrable en créatif.
- **Artisanat** : grille 2×2 dans l'inventaire, 3×3 sur un établi, plus de
  **204 recettes** (outils et armures des 6 matériaux, blocs compacts, teinture
  de la laine, dalles et escaliers — dessinés dans un sens ou dans l'autre —,
  porte, portillon, barrière, lit, échelle, trappe, seau, lucky bloc, avion,
  laisse, véhicules, armes et munitions, meubles gamer, blocs secrets,
  TNT, papier, livres, briquet, œil de l'Ender…), avec ingrédients
  alternatifs. La progression **fer → or → diamant → netherite** va jusqu'au
  bout : les débris antiques se fondent en éclats, quatre éclats et quatre
  lingots d'or donnent un lingot, et l'équipement en diamant s'améliore.
- **Créatures et engins sauvegardés** : le cheptel, les villageois, les avions et les véhicules
  sont écrits par dimension et retrouvés à l'identique au rechargement —
  position, cap, points de vie, mouton déjà tondu, vitesse de l'appareil. Les
  entités reviennent une fois le terrain chargé, sans quoi elles naîtraient dans
  du vide et tomberaient à travers le monde. Le dragon fait exception : c'est la
  logique de l'End qui décide de sa présence, le restaurer en ferait deux.
- **Coffres de structures** : leur contenu est tiré depuis leur position, sans
  jamais être stocké — le même coffre rend donc toujours le même butin, même
  après un rechargement du monde.
- **Four** fonctionnel : combustion, progression de cuisson, table de fusion
  (minerais, verre, briques, cuisson des viandes) ; **coffres** de 27 cases.
- **Seaux** : le seau se remplit d'eau ou de lave et se vide où l'on vise. Le
  rayon d'interaction ordinaire ignore les fluides — c'est ce qui évite de
  cliquer sur de l'eau en construisant —, le seau a donc sa propre visée.
- **L'eau coule** : versée, elle cherche le bas d'abord, tombe de rebord en
  rebord, s'étale jusqu'à quatre blocs de sa source et remplit les creux.
  Creuser une tranchée au bord d'une mare y fait entrer l'eau. Toute lave
  touchée par la coulée se **fige en obsidienne**, ce qui rend le portail du
  Nether constructible sans dépendre d'un coffre de structure — il ne reste
  qu'à l'allumer au briquet.
- **Créatures** : cochon, vache, mouton (tondable), poule, **cheval**, **piglin**, zombie, squelette, creeper,
  araignée, **villageois**, **idiot du village**, **golem de fer**, **kraken**,
  **bloop**, **braise**, **enderman** et le **dragon de l'End** — modèles
  articulés animés (ailes battantes et queue ondulante pour le dragon), IA
  d'errance et de poursuite, apparition selon la lumière, l'heure et la
  dimension, butins, expérience. Les creepers **explosent** et creusent le
  terrain, le golem prend pour cible la créature hostile la plus proche et
  riposte si on le frappe, le kraken nage et s'échoue hors de l'eau, le bloop
  n'avance que par bonds, la braise ne se pose jamais et l'enderman se dérobe
  d'un pas de côté dès qu'on le touche, et le **piglin** garde le Nether, épée
  d'or au poing. Le **cheval se monte** d'un clic droit :
  il obéit alors au clavier comme à la manette tactile, court plus vite qu'un
  sprint, saute sur commande, et on en descend en s'accroupissant.
- **Survie** : vie, faim et saturation, souffle sous l'eau, dégâts de chute, de
  lave, de cactus et de famine, régénération, armure et réduction de dégâts,
  écran de mort et réapparition.
- **Le feu et la lave** : une créature tombée dans la lave prend feu, brûle
  encore un moment après en être sortie, et n'est éteinte que par l'eau. Morte
  dans les flammes, elle rend sa **viande déjà cuite**. Toute mort — brûlée,
  noyée, tombée dans le vide — laisse désormais son butin, et pas seulement
  celles qu'on abat soi-même.
- **Laisses** : on attache une bête paisible, elle suit à cinq blocs et la corde
  la rappelle si elle traîne ; un clic droit sur une **barrière** l'y noue, et
  elle y reste à brouter. Casser le piquet la libère et rend la laisse. La corde
  est visible entre la bête et son point d'attache.
- **Cueillette et élevage** : les feuillages de chêne lâchent parfois une
  **pomme**, les **carottes** poussent dans les champs des villages, et les
  **cisailles** tondent un mouton pour sa laine sans avoir à l'abattre. La
  **pomme dorée** et la **carotte dorée** se mangent même le ventre plein : ce
  sont des soins, pas des repas.
- **Physique** : collisions AABB par axe avec résolution dichotomique, nage,
  vol, accroupissement (qui empêche de tomber d'un rebord), saut automatique
  optionnel, sable et gravier qui tombent. Sur une **échelle**, la verticale
  devient pilotée : on monte en poussant vers elle ou en sautant, on tient sa
  position en s'accroupissant, et lâcher les commandes fait glisser lentement
  au lieu de tomber — sans dégâts de chute.
- **Sauvegarde IndexedDB** : plusieurs mondes, seuls les blocs modifiés sont
  stockés (le terrain est reproductible depuis la graine), position, inventaire,
  armure, heure, temps de jeu, plus les **créatures et les engins**, rangés par
  dimension ; sauvegarde automatique. L'espèce d'une créature est écrite par son
  nom et non par un indice : la liste a beaucoup bougé, et un indice aurait fait
  ressortir des chevaux en guise de zombies au moindre réordonnancement.
- **Outils de construction** (console) : `/pos1` et `/pos2` marquent une zone
  depuis le bloc visé, puis `/remplir`, `/coque`, `/remplacer`, `/copier`,
  `/coller` et `/annuler`. Les opérations en masse écrivent les blocs
  directement et ne recalculent la lumière qu'une fois par chunk touché — une
  zone de 160 000 blocs se remplit d'un coup.
- **Sélecteur créatif par onglets** : Construction, Couleurs, Nature,
  Mécanismes, Équipement, Ressources, Nourriture, avec recherche transversale.
- **Règles du monde** : `/figer` bloque le cycle jour/nuit, `/mobs off` coupe
  l'apparition des créatures.
- **Console de commandes** : `/gamemode`, `/tp`, `/time`, `/give`, `/meteo`,
  `/seed`, `/tuer`, `/dimension`, `/aide`.
- **Audio 100 % procédural** (Web Audio) : impacts filtrés par matériau, pas,
  cris de créatures, explosions, nappe d'ambiance jour/nuit.
- **Options** : distance de rendu, FOV, échelle de résolution et d'interface,
  bloom, rayons crépusculaires, FXAA, nuages, météo, particules, oscillation de
  caméra, sensibilité, volumes, nombre de créatures.
- **Contrôles tactiles** détectés automatiquement, et **complets** : joystick
  virtuel, zone de visée, amas d'action, bascule de course, **barre rapide
  touchable**, et une colonne de menus donnant accès à l'inventaire, à la
  pause, à la **console de commandes**, au changement de vue, au débogage, au
  lâcher d'objet et à la prise du bloc visé. La console remonte au-dessus du
  clavier virtuel et s'accompagne de ses boutons « envoyer » et « fermer », qui
  remplacent `Entrée` et `Échap`.
- **En avion, le joystick devient le manche.** Au doigt, le pouce droit tient
  les gaz et ne peut plus balayer l'écran pour viser ; le joystick, inutile en
  vol, prend donc la commande de pilotage. Pousser vers le haut lève le nez.
  Un **badinier** affiche la vitesse au-dessus de la barre rapide, et vire au
  rouge sous la vitesse de décrochage.

---

## Contrôles

Chaque raccourci a son équivalent au doigt : rien n'est réservé au clavier.

| Action | Clavier / souris | Tactile |
| --- | --- | --- |
| Se déplacer | `Z Q S D` / `W A S D` | joystick, en bas à gauche |
| Sauter | `Espace` | `⤒` |
| Voler (créatif) | double appui sur `Espace` | double appui sur `⤒` |
| S'accroupir / descendre en vol | `Maj` | `⤓` |
| Courir | `Ctrl` | `»` (bascule) |
| Casser un bloc / attaquer | clic gauche | `⛏` |
| Poser / utiliser / ouvrir | clic droit | `▣` |
| Allumer un cadre d'obsidienne | clic droit avec un briquet | `▣` avec un briquet |
| Monter à cheval / à bord | clic droit sur l'animal ou l'engin | `▣` en le visant |
| Attacher une bête / la nouer | clic droit avec une laisse, puis sur une barrière | `▣` avec une laisse |
| Descendre | `Maj` (posé et à l'arrêt pour un avion) | `⤓` |
| Piloter un avion | regard souris | **joystick** — le pouce droit tient les gaz |
| Mettre les gaz / freiner | `Espace` / `Maj` | `⤒` / `⤓` |
| Conduire une voiture ou le tank | `Z Q S D` | joystick |
| Klaxonner / freiner, puis descendre à l'arrêt | `Espace` / `Maj` | `⤒` / `⤓` |
| Tirer (arme en main, ou canon du tank) | clic gauche | `⛏` |
| S'asseoir / se lever | clic droit sur le siège / `Maj` | `▣` / `⤓` |
| Grimper à une échelle | avancer vers elle, ou `Espace` | joystick vers elle, ou `⤒` |
| Changer d'objet | molette, `1`-`9` | appui sur une case de la barre rapide |
| Prendre le bloc visé | clic milieu | `⊕` |
| Inventaire | `E` | `☰` |
| Jeter l'objet tenu | `Q` | `⤵` |
| Vue à la troisième personne | `F` / `F5` | `👁` |
| Informations de débogage | `F3` | `ⓘ` |
| Console de commandes | `T` ou `/` | `>_` |
| Pause | `Échap` | `❚❚` |

Vue, débogage, lâcher d'objet et prise du bloc visé se rangent dans un tiroir
qu'ouvre le bouton `⋯` :
sur l'écran d'un téléphone, mieux vaut ne pas tout afficher d'un coup. Le
tiroir s'ouvre vers la gauche, et la colonne de menus se couche à l'horizontale
en mode paysage — vérifié de 320 × 568 à 863 × 360 sans qu'un bouton sorte de
l'écran.

---

## Architecture

```
src/
  core/        constantes, entrées (clavier/souris/tactile), réglages, boucle de jeu
  world/       registre des blocs, bruits, biomes, générateur, structures, mailleur, monde, pool de workers
  workers/     worker polyvalent (génération + maillage)
  render/      atlas procédural, matériaux GLSL 3, ciel, post-traitement, particules, streaming
  player/      physique AABB, lancer de rayon DDA, état et vitalité du joueur
  items/       registre d'objets, recettes, tables de butin, inventaire et conteneurs
  entities/    créatures (modèles, IA) et objets au sol
  ui/          HUD, écrans, icônes générées, feuille de style
  audio/       synthèse sonore Web Audio
  save/        persistance IndexedDB
```

Quelques points de conception :

- **Rien n'est calculé deux fois entre les threads.** Le registre de blocs est
  importé aussi bien par le thread principal que par les workers ; les index de
  textures découlent de l'ordre d'enregistrement, ce qui garantit des valeurs
  identiques des deux côtés sans échange de message.
- **Le maillage reçoit un volume étendu** de 18 × 128 × 18 (le chunk plus une
  marge d'un voxel copiée depuis les huit voisins), transféré en zéro-copie et
  recyclé dans un pool de tampons.
- **La lumière n'est amorcée que là où elle peut changer** : au-dessus de la
  crête locale, la lumière du ciel vaut 15 partout et la diffusion latérale
  serait inutile. Cette borne fait passer la file d'attente de ~10⁶ à ~10⁴
  opérations sur une distance de rendu de 8 chunks.
- **Le rendu est linéaire de bout en bout** : les textures sRGB sont converties
  par le GPU, les teintes de sommets sont linéarisées dans le shader, et
  l'encodage sRGB n'a lieu qu'à la toute dernière passe.

## Limites connues

- Les contenus de fours et de coffres vivent en mémoire pour la session : ils
  ne sont pas encore écrits dans IndexedDB (les blocs, eux, le sont). En
  partie partagée, les coffres sont gardés par le serveur ; les fours restent
  propres à chaque joueur.
- En partie partagée, les objets tombés au sol restent chez le joueur qui les
  a fait tomber.
- Les objets tombés au sol ne sont pas sauvegardés : ce qui traîne encore à la
  fermeture est perdu. Ils s'effacent de toute façon au bout de cinq minutes.
- La coulée d'eau n'a pas de niveaux : Minecraft en compte sept, ce qui donne
  la lame qui s'amincit au bord d'une nappe. Les identifiants le permettent
  désormais, mais la coulée reste à réécrire : les bords sont donc francs.
- Une nappe ne se retire pas quand on récupère sa source : sans niveaux, rien
  ne dit à une case d'eau d'où elle vient. Il faut la repuiser au seau.
- **La lave, elle, ne coule pas** : elle reste statique. C'est délibéré — une
  lave qui s'étale brûlerait maisons et bêtes sans prévenir.
- Les formes non cubiques se limitent à quatre boîtes par bloc : de quoi bâtir
  un siège ou un écran, pas une sculpture.
- Les identifiants de bloc sont sur **16 bits** (65 536 possibles) : les
  anciennes sauvegardes, écrites sur 8 bits, se relisent telles quelles.
- Les balles sont instantanées (pas de projectile qui vole) et ne traversent
  rien : la première créature ou le premier bloc rencontré arrête le tir.
- Une explosion d'obus ou de roquette trop proche blesse aussi le tireur.
- Une trappe fermée oublie son orientation, qu'on ne voit plus de toute façon.
- Les escaliers ne se posent qu'à l'endroit et les portes n'ont qu'un sens de
  battant : les variantes retournées ou à gonds inversés doubleraient le nombre
  d'identifiants pour un usage bien plus rare.
- Le lancer de rayon vise le voxel entier : on peut cibler une dalle ou la
  moitié creuse d'un escalier en visant du vide.
- Une seule cascade d'ombre : au-delà du rayon couvert (48 à 110 blocs selon la
  distance de rendu), les ombres s'estompent au lieu de se prolonger.
- La lumière de bloc est monochrome : une torche et une lanterne aquatique
  éclairent de la même teinte.
