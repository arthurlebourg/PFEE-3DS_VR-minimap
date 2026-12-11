/**
 * Interface language (French / English): every text shown to the user goes through t().
 * The choice is remembered per browser; without one, the browser's language picks it (French by default).
 * Panels drawn once on a canvas compare getLangVersion() with the one they were drawn at, or listen to onLangChange()
 */

export type Lang = 'fr' | 'en';

export const LANGS: { lang: Lang; label: string; short: string }[] = [
    { lang: 'fr', label: 'Français', short: 'FR' },
    { lang: 'en', label: 'English', short: 'EN' },
];

type Vars = Record<string, string | number>;
type Entry = string | ((v: Vars) => string);

const plural = (n: string | number, one: string, other: string) => (Number(n) > 1 ? other : one);

const fr = {
    // Language switch
    'lang.switchTo': 'Switch to English',
    'lang.menu': 'Langue : Français',
    'lang.changed': 'Langue : Français',

    // Common
    'floor': ({ id }) => `Étage ${id}`,
    'noMap': 'Aucune carte',
    'mapBuilding': 'Carte en cours de calcul…',
    'axis.vertical': 'Axe : Vertical (Y)',
    'axis.horizontal': 'Axe : Horizontal (X/Z)',
    'axis.verticalShort': 'Axe : vertical',
    'axis.horizontalShort': 'Axe : horizontal',
    'noFloorAbove': 'Pas d\'étage au-dessus',
    'noFloorBelow': 'Pas d\'étage en dessous',
    'size.mb': ({ n }) => `${n} Mo`,
    'size.kb': ({ n }) => `${n} Ko`,

    // Start screen
    'start.subtitle': 'Choisis un modèle et la carte à charger. Sans carte, elle est calculée une fois dans la scène, pendant que tu peux déjà te déplacer et régler ses paramètres.',
    'start.catalogError': 'Impossible de lister les modèles : le catalogue n\'est servi que par le serveur de dev (npm run dev).',
    'start.scanning': 'Analyse des modèles… (les gros fichiers prennent quelques secondes la première fois)',
    'start.modelTitle': '1. Modèle',
    'start.refresh': '↻ Actualiser',
    'start.noModel.before': 'Aucun modèle trouvé : ajoute des fichiers ',
    'start.noModel.middle': ' dans le dossier ',
    'start.noModel.after': '.',
    'start.mapCount': ({ n }) => Number(n) === 0 ? 'aucune carte' : `${n} ${plural(n, 'carte', 'cartes')}`,
    'start.mapTitle': '2. Carte',
    'start.noMap.name': 'Aucune — calculer la carte dans la scène',
    'start.noMap.meta': 'Le calcul tourne en arrière-plan, les paramètres restent modifiables (mode édition : E / bouton A)',
    'start.mapFloors': ({ n }) => `${n} ${plural(n, 'étage', 'étages')}`,
    'start.mapGrid': ({ size }) => `grille ${size} m`,
    'start.autoBuild': 'Lancer le calcul dès l\'arrivée dans la scène',
    'start.autoBuildHint': 'Décoché : la scène s\'ouvre en mode édition pour régler les paramètres avant le premier calcul (utile quand il est long).',
    'start.saveHint.before': 'Les cartes sauvegardées (💾 Sauvegarder la carte, en mode édition) sont téléchargées sous le nom ',
    'start.saveHint.middle': ' : place-les dans ',
    'start.saveHint.after': ' pour les retrouver ici.',
    'start.unitTitle': '3. Unité du modèle',
    'start.unitHint': 'Auto : l\'échelle est devinée à partir de la taille du modèle, puis de la hauteur de ses étages (modèles en pouces ou en pieds). Force l\'unité si les étages paraissent trop hauts ou trop bas.',
    'start.launch': 'Lancer ▶',
    'start.loading': 'Chargement',
    'unit.auto': 'Auto',
    'unit.in': 'pouces',
    'unit.ft': 'pieds',

    // Model loading (main.ts)
    'load.detectUnit': 'Détection de l\'unité du modèle…',
    'load.download': 'Téléchargement du modèle…',
    'load.downloadSize': ({ loaded }) => `Téléchargement du modèle… ${loaded} Mo`,
    'load.downloadProgress': ({ loaded, total }) => `Téléchargement du modèle… ${loaded} / ${total} Mo`,
    'load.prepare': 'Préparation du modèle…',
    'load.map': 'Chargement de la carte…',
    'load.failed': ({ file, error }) => `Échec du chargement de ${file} : ${error}`,

    // Map build steps (minimapBuilder.ts)
    'build.bvh': 'Construction du BVH…',
    'build.raycast': 'Lancer de rayons sur les sols…',
    'build.floors': 'Détection des étages…',
    'build.grids': 'Calcul des grilles praticables…',
    'build.walls': ({ n, total }) => `Détection des murs (étage ${n}/${total})…`,
    'build.rooms': 'Segmentation des pièces…',
    'build.stairs': 'Détection des escaliers…',

    // Loading bar
    'loadingBar.hint': 'E : mode édition (modifier les paramètres)',

    // Desktop edit panel
    'panel.title': '⚙ Mode édition (E pour fermer)',
    'panel.tab.config': 'Config',
    'panel.tab.floors': 'Étages',
    'panel.tab.minimap': 'Minimap 3D',
    'panel.save': '💾 Sauvegarder la carte',
    'panel.stopBuild': '■ Arrêter le calcul',
    'panel.defaults': '↺ Défauts',
    'panel.confirm': '✓ Confirmer',
    'panel.cancel': '✕ Annuler',
    'panel.rebuild': 'Recalculer la minimap',
    'panel.build': 'Calculer la carte',
    'panel.restart': '↻ Relancer avec ces paramètres',
    'panel.status.building': ({ percent, label }) => `Calcul ${percent} % — ${label}`,
    'panel.status.buildingDirty': ' (modifié : relance pour appliquer)',
    'panel.status.dirty': 'Modifié — pense à recalculer',
    'panel.status.noMap': 'Aucune carte — lance le calcul',
    'mm.title': 'Minimap 3D — Réglages en direct',
    'mm.display': 'Affichage (V / gâchette gauche) :',
    'mm.display.solid': 'Plein',
    'mm.display.room': 'Pièce',
    'mm.display.roomAndNeighbours': 'Pièce + voisines',
    'mm.mapType': 'Carte (B / gâchette gauche maintenue) :',
    'mm.mapType.classic': 'Classique',
    'mm.mapType.building': 'Bâtiment entier',
    'mm.posX': 'Position X (Gauche / Droite)',
    'mm.posY': 'Position Y (Hauteur)',
    'mm.posZ': 'Position Z (Distance)',
    'mm.pitch': 'Inclinaison Haut/Bas (Pitch)',
    'mm.yaw': 'Orientation Gauche/Droite (Yaw)',
    'mm.size': 'Taille maquette',
    'mm.activeFloor': '🎯 Affichage : Étage actif uniquement',
    'mm.presets': 'Positions pré-réglées :',
    'mm.preset.bottomLeft': 'Bas-Gauche',
    'mm.preset.bottomLeftTip': 'Vue HUD 3/4 plongeante en bas à gauche (défaut)',
    'mm.preset.bottomCenter': 'Bas-Centre',
    'mm.preset.bottomCenterTip': 'Vue HUD centrée sous le regard',
    'mm.preset.topDown': 'Plongeante',
    'mm.preset.topDownTip': 'Vue quasi verticale 2D/3D (80° de pitch)',
    'mm.copy': '📋 Copier coordonnées',
    'mm.copied': '✓ Copié dans le presse-papier !',

    // Param categories and params
    'cat.general': 'Général',
    'cat.floors': 'Détection des sols',
    'cat.walls': 'Murs',
    'cat.stairs': 'Escaliers',
    'cat.rooms': 'Pièces & couloirs',
    'param.gridSize': 'Taille grille (m)',
    'param.normalThreshold': 'Seuil normale sol',
    'param.minFloorGap': 'Écart min. étages',
    'param.histoHeightSize': 'Tranche histogramme',
    'param.minPeakArea': 'Aire min. de pic',
    'param.floorOpeningRadius': 'Rayon d\'ouverture',
    'param.wallScanHeight': 'Hauteur scan murs',
    'param.wallNormalThreshold': 'Seuil normale murs',
    'param.minStairArea': 'Aire min. escalier',
    'param.maxStairArea': 'Aire max. escalier',
    'param.maxSlopeDeg': 'Pente max escal. (°)',
    'param.stairFlatTolerance': 'Tolérance plat escal.',
    'param.maxLandingRun': 'Long. max palier',
    'param.doorWidth': 'Largeur de porte',
    'param.minRoomArea': 'Aire min. pièce',
    'param.minRoomWidth': 'Largeur min. pièce',
    'param.corridorMaxWidth': 'Larg. max couloir',
    'param.corridorMinElongation': 'Allong. min couloir',

    // VR edit panel
    'vr.defaults': 'Valeurs par défaut',
    'vr.defaultsDone': 'Valeurs rétablies ✓',
    'vr.save': 'Sauvegarder la carte',
    'vr.saveDone': 'Carte sauvegardée ✓',
    'vr.nothingToSave': 'Aucune carte à sauvegarder',
    'vr.configHint1': '↕ choisir · ↔ onglet · clic valider',
    'vr.configHint2': 'gâchette+↔ régler · B calcul · A fermer',
    'vr.status.cancel': ({ percent }) => `Calcul ${percent}% · B : arrêter`,
    'vr.status.restart': ({ percent }) => `Calcul ${percent}% · B : relancer`,
    'vr.status.noMap': 'Aucune carte · B : calculer',
    'vr.status.dirty': 'bouton B : recalculer',
    'vr.status.upToDate': 'À jour',
    'vr.floorsNoMapHint': 'stick ← : onglet Config',
    'vr.cancelMove': 'Annuler le déplacement',
    'vr.cancelMoveDone': 'Déplacement annulé ✓',
    'vr.floorsHint1': '↕ étage · ↔ onglet · clic axe',
    'vr.floorsHint2': 'gâchette+stick déplacer · B confirmer',
    'vr.floorsPending': 'bouton B : confirmer',
    'vr.floorsNoChange': 'aucun changement',

    // Notifications (messages above the hands)
    'notify.defaultsRestored': 'Valeurs par défaut rétablies',
    'notify.nothingToSave': 'Aucune carte à sauvegarder',
    'notify.mapSaved': 'Carte sauvegardée',
    'notify.nothingToCancel': 'Rien à annuler',
    'notify.moveCancelled': 'Déplacement annulé',
    'notify.editOn': 'Mode édition',
    'notify.editOff': 'Édition fermée',
    'notify.minimapShown': 'Minimap affichée',
    'notify.minimapHidden': 'Minimap masquée',
    'notify.view': ({ mode }) => `Vue : ${mode}`,
    'notify.mapType': ({ type }) => `Carte : ${type}`,
    'notify.mapReady': 'Carte prête',
    'notify.buildFailed': 'Échec du calcul',
    'notify.buildStopped': 'Calcul arrêté',
    'notify.buildRestarted': 'Calcul relancé',
    'notify.buildStarted': 'Calcul de la carte lancé',
    'notify.nothingToConfirm': 'Rien à confirmer',
    'notify.floorMoved': ({ id }) => `Étage ${id} déplacé`,
    'notify.menuClosed': 'Menu fermé',
    'notify.debugShown': 'Grille de debug affichée',
    'notify.debugHidden': 'Grille de debug masquée',
    'notify.teleported': 'Téléporté',
    'notify.clickToConfirm': 'Cliquer encore pour confirmer',
    'notify.stepDone': ({ n, total }) => `Étape ${n}/${total} réussie`,
    'notify.tutorialDone': 'Tutoriel terminé · B : menu et aide',
    'view.solid': 'pleine',
    'view.room': 'pièce',
    'view.roomAndNeighbours': 'pièce + voisines',
    'mapType.classic': 'classique',
    'mapType.building': 'bâtiment entier',

    // VR menu
    'menu.title': 'Menu',
    'menu.help': 'Aide des contrôles',
    'menu.tutorial': 'Revoir le tutoriel',
    'menu.changeMap': 'Changer de carte',
    'menu.close': 'Fermer',
    'menu.confirmChangeMap': 'Confirmer : quitter la carte',
    'menu.hint': 'viser + gâchette · stick ↕ + clic · B : fermer',
    'menu.back': '← Retour (clic stick)',

    // Controls help
    'help.title': 'Contrôles',
    'help.subtitle': 'Main gauche : minimap et déplacement · main droite : vue, étages, réglages',
    'help.editTitle': 'En mode édition (A) · la main droite pilote les panneaux',
    'help.editStick': ({ config, floors }) => `Config : ${config} — Étages : ${floors}`,
    'btn.leftStick': 'Stick gauche',
    'btn.leftTrigger': 'Gâchette gauche',
    'btn.leftGrip': 'Grip gauche',
    'btn.rightStick': 'Stick droit',
    'btn.rightTrigger': 'Gâchette droite',
    'btn.rightGrip': 'Grip droit',

    // Control hints
    'hint.left.thumbstick': 'Se déplacer · clic : minimap',
    'hint.left.trigger': 'Vue minimap (pleine / pièce / voisines) · maintenir : carte classique / bâtiment entier',
    'hint.left.squeeze': 'Maintenir : zoom minimap · + stick droit ↔ : la tourner, clic : la remettre droite',
    'hint.left.x': 'Descendre',
    'hint.left.y': 'Monter',
    'hint.right.thumbstick': '↔ tourner · grip gauche ou en visant la minimap : ↔ la tourner, clic la remettre droite · en visant la minimap ↕ : étage visé (±1 par cran)',
    'hint.right.trigger': 'Viser un étage de la minimap : y aller · maintenir + stick ↕ : ±n étages',
    'hint.debugGrid': 'Grille de debug',
    'hint.right.a': 'Mode édition',
    'hint.right.b': 'Menu : aide des contrôles, tutoriel, changer de carte, langue',
    'hint.config.thumbstick': '↕ choisir · ↔ onglet · clic : valider',
    'hint.config.trigger': 'Viser le panneau : cliquer / glisser · maintenir + stick ↔ : régler',
    'hint.leaveEdit': 'Quitter l\'édition',
    'hint.stopBuild': 'Arrêter le calcul',
    'hint.restartBuild': 'Relancer le calcul',
    'hint.rebuild': 'Recalculer la carte',
    'hint.build': 'Calculer la carte',
    'hint.floors.thumbstick': '↕ étage · ↔ onglet · clic : axe',
    'hint.floors.trigger': 'Viser le panneau : cliquer · maintenir + stick : déplacer',
    'hint.floors.b': 'Confirmer le déplacement',

    // Tutorial
    'tuto.header': ({ n, total }) => `TUTORIEL · ÉTAPE ${n}/${total}`,
    'tuto.footer': 'Fais-le pour passer à la suite',
    'tuto.move.title': 'Se déplacer',
    'tuto.move.text': 'Stick gauche : se déplacer. Stick droit ← → : tourner par crans.',
    'tuto.minimap.title': 'La minimap',
    'tuto.minimap.text': 'Regarde ta main gauche : c\'est la carte du bâtiment, toi en rouge. Maintiens le grip gauche pour l\'agrandir.',
    'tuto.menu.title': 'Menu et réglages',
    'tuto.menu.text': 'B : menu, aide des contrôles, langue et changement de carte. A : mode édition, pour régler la carte.',

    // Histogram
    'histo.title': 'Histogramme Y',
    'histo.empty': 'Recalcule pour voir',

    // Minimap
    'minimap.releaseToConfirm': 'relâcher gâchette = confirmer',
    'legend.room': 'Pièce',
    'legend.corridor': 'Couloir',
    'legend.stair': 'Escalier',

    // Debug overlay
    'debug.stair': ({ from, dest }) => `Escalier ${from} → ${dest}`,
    'debug.unresolved': '? (non résolu)',
    'debug.bridged': ({ id }) => `${id} (projeté)`,

    // three's VR button
    'vrButton.enter': 'ENTRER VR',
    'vrButton.exit': 'QUITTER VR',
    'vrButton.notSupported': 'VR NON SUPPORTÉE',
    'vrButton.notAllowed': 'VR NON AUTORISÉE',
    'vrButton.needsHttps': 'WEBXR NÉCESSITE HTTPS',
    'vrButton.notAvailable': 'WEBXR NON DISPONIBLE',
} satisfies Record<string, Entry>;

export type TKey = keyof typeof fr;

const en: Record<TKey, Entry> = {
    'lang.switchTo': 'Passer en français',
    'lang.menu': 'Language: English',
    'lang.changed': 'Language: English',

    'floor': ({ id }) => `Floor ${id}`,
    'noMap': 'No map',
    'mapBuilding': 'Map being computed…',
    'axis.vertical': 'Axis: Vertical (Y)',
    'axis.horizontal': 'Axis: Horizontal (X/Z)',
    'axis.verticalShort': 'Axis: vertical',
    'axis.horizontalShort': 'Axis: horizontal',
    'noFloorAbove': 'No floor above',
    'noFloorBelow': 'No floor below',
    'size.mb': ({ n }) => `${n} MB`,
    'size.kb': ({ n }) => `${n} KB`,

    'start.subtitle': 'Pick a model and the map to load. Without a map, it is computed once in the scene, while you can already move around and tune its parameters.',
    'start.catalogError': 'Unable to list the models: the catalog is only served by the dev server (npm run dev).',
    'start.scanning': 'Scanning models… (large files take a few seconds the first time)',
    'start.modelTitle': '1. Model',
    'start.refresh': '↻ Refresh',
    'start.noModel.before': 'No model found: add ',
    'start.noModel.middle': ' files to the ',
    'start.noModel.after': ' folder.',
    'start.mapCount': ({ n }) => Number(n) === 0 ? 'no map' : `${n} ${plural(n, 'map', 'maps')}`,
    'start.mapTitle': '2. Map',
    'start.noMap.name': 'None — compute the map in the scene',
    'start.noMap.meta': 'The computation runs in the background, the parameters stay editable (edit mode: E / A button)',
    'start.mapFloors': ({ n }) => `${n} ${plural(n, 'floor', 'floors')}`,
    'start.mapGrid': ({ size }) => `${size} m grid`,
    'start.autoBuild': 'Start computing as soon as the scene opens',
    'start.autoBuildHint': 'Unchecked: the scene opens in edit mode to tune the parameters before the first computation (useful when it is long).',
    'start.saveHint.before': 'Saved maps (💾 Save map, in edit mode) are downloaded as ',
    'start.saveHint.middle': ': put them in ',
    'start.saveHint.after': ' to find them here.',
    'start.unitTitle': '3. Model unit',
    'start.unitHint': 'Auto: the scale is guessed from the model\'s size, then from the height of its storeys (models in inches or feet). Force the unit if the floors look too high or too low.',
    'start.launch': 'Launch ▶',
    'start.loading': 'Loading',
    'unit.auto': 'Auto',
    'unit.in': 'inches',
    'unit.ft': 'feet',

    'load.detectUnit': 'Detecting the model\'s unit…',
    'load.download': 'Downloading the model…',
    'load.downloadSize': ({ loaded }) => `Downloading the model… ${loaded} MB`,
    'load.downloadProgress': ({ loaded, total }) => `Downloading the model… ${loaded} / ${total} MB`,
    'load.prepare': 'Preparing the model…',
    'load.map': 'Loading the map…',
    'load.failed': ({ file, error }) => `Failed to load ${file}: ${error}`,

    'build.bvh': 'Building BVH…',
    'build.raycast': 'Raycasting floors…',
    'build.floors': 'Detecting floors…',
    'build.grids': 'Building walkable grids…',
    'build.walls': ({ n, total }) => `Detecting walls (floor ${n}/${total})…`,
    'build.rooms': 'Segmenting rooms…',
    'build.stairs': 'Detecting stairs…',

    'loadingBar.hint': 'E: edit mode (change the parameters)',

    'panel.title': '⚙ Edit mode (E to close)',
    'panel.tab.config': 'Config',
    'panel.tab.floors': 'Floors',
    'panel.tab.minimap': '3D minimap',
    'panel.save': '💾 Save map',
    'panel.stopBuild': '■ Stop computing',
    'panel.defaults': '↺ Defaults',
    'panel.confirm': '✓ Confirm',
    'panel.cancel': '✕ Cancel',
    'panel.rebuild': 'Rebuild minimap',
    'panel.build': 'Compute the map',
    'panel.restart': '↻ Restart with these parameters',
    'panel.status.building': ({ percent, label }) => `Computing ${percent} % — ${label}`,
    'panel.status.buildingDirty': ' (changed: restart to apply)',
    'panel.status.dirty': 'Changed — remember to rebuild',
    'panel.status.noMap': 'No map — start the computation',
    'mm.title': '3D minimap — Live settings',
    'mm.display': 'Display (V / left trigger):',
    'mm.display.solid': 'Solid',
    'mm.display.room': 'Room',
    'mm.display.roomAndNeighbours': 'Room + neighbours',
    'mm.mapType': 'Map (B / left trigger held):',
    'mm.mapType.classic': 'Classic',
    'mm.mapType.building': 'Whole building',
    'mm.posX': 'Position X (Left / Right)',
    'mm.posY': 'Position Y (Height)',
    'mm.posZ': 'Position Z (Distance)',
    'mm.pitch': 'Up/Down tilt (Pitch)',
    'mm.yaw': 'Left/Right orientation (Yaw)',
    'mm.size': 'Model size',
    'mm.activeFloor': '🎯 Display: active floor only',
    'mm.presets': 'Preset positions:',
    'mm.preset.bottomLeft': 'Bottom-Left',
    'mm.preset.bottomLeftTip': '3/4 top-down HUD view at the bottom left (default)',
    'mm.preset.bottomCenter': 'Bottom-Center',
    'mm.preset.bottomCenterTip': 'HUD view centred below the gaze',
    'mm.preset.topDown': 'Top-down',
    'mm.preset.topDownTip': 'Near-vertical 2D/3D view (80° pitch)',
    'mm.copy': '📋 Copy coordinates',
    'mm.copied': '✓ Copied to clipboard!',

    'cat.general': 'General',
    'cat.floors': 'Floor detection',
    'cat.walls': 'Walls',
    'cat.stairs': 'Stairs',
    'cat.rooms': 'Rooms & corridors',
    'param.gridSize': 'Grid size (m)',
    'param.normalThreshold': 'Floor normal thr.',
    'param.minFloorGap': 'Min floor gap',
    'param.histoHeightSize': 'Histogram slice',
    'param.minPeakArea': 'Min peak area',
    'param.floorOpeningRadius': 'Opening radius',
    'param.wallScanHeight': 'Wall scan height',
    'param.wallNormalThreshold': 'Wall normal thr.',
    'param.minStairArea': 'Min stair area',
    'param.maxStairArea': 'Max stair area',
    'param.maxSlopeDeg': 'Stair max slope (°)',
    'param.stairFlatTolerance': 'Stair flat tolerance',
    'param.maxLandingRun': 'Max landing run',
    'param.doorWidth': 'Door width',
    'param.minRoomArea': 'Min room area',
    'param.minRoomWidth': 'Min room width',
    'param.corridorMaxWidth': 'Corridor max width',
    'param.corridorMinElongation': 'Corridor min elong.',

    'vr.defaults': 'Default values',
    'vr.defaultsDone': 'Values restored ✓',
    'vr.save': 'Save map',
    'vr.saveDone': 'Map saved ✓',
    'vr.nothingToSave': 'No map to save',
    'vr.configHint1': '↕ select · ↔ tab · click confirm',
    'vr.configHint2': 'trigger+↔ adjust · B compute · A close',
    'vr.status.cancel': ({ percent }) => `Computing ${percent}% · B: stop`,
    'vr.status.restart': ({ percent }) => `Computing ${percent}% · B: restart`,
    'vr.status.noMap': 'No map · B: compute',
    'vr.status.dirty': 'B button: rebuild',
    'vr.status.upToDate': 'Up to date',
    'vr.floorsNoMapHint': 'stick ←: Config tab',
    'vr.cancelMove': 'Cancel the move',
    'vr.cancelMoveDone': 'Move cancelled ✓',
    'vr.floorsHint1': '↕ floor · ↔ tab · click axis',
    'vr.floorsHint2': 'trigger+stick move · B confirm',
    'vr.floorsPending': 'B button: confirm',
    'vr.floorsNoChange': 'no change',

    'notify.defaultsRestored': 'Default values restored',
    'notify.nothingToSave': 'No map to save',
    'notify.mapSaved': 'Map saved',
    'notify.nothingToCancel': 'Nothing to cancel',
    'notify.moveCancelled': 'Move cancelled',
    'notify.editOn': 'Edit mode',
    'notify.editOff': 'Edit mode closed',
    'notify.minimapShown': 'Minimap shown',
    'notify.minimapHidden': 'Minimap hidden',
    'notify.view': ({ mode }) => `View: ${mode}`,
    'notify.mapType': ({ type }) => `Map: ${type}`,
    'notify.mapReady': 'Map ready',
    'notify.buildFailed': 'Computation failed',
    'notify.buildStopped': 'Computation stopped',
    'notify.buildRestarted': 'Computation restarted',
    'notify.buildStarted': 'Map computation started',
    'notify.nothingToConfirm': 'Nothing to confirm',
    'notify.floorMoved': ({ id }) => `Floor ${id} moved`,
    'notify.menuClosed': 'Menu closed',
    'notify.debugShown': 'Debug grid shown',
    'notify.debugHidden': 'Debug grid hidden',
    'notify.teleported': 'Teleported',
    'notify.clickToConfirm': 'Click again to confirm',
    'notify.stepDone': ({ n, total }) => `Step ${n}/${total} done`,
    'notify.tutorialDone': 'Tutorial done · B: menu and help',
    'view.solid': 'solid',
    'view.room': 'room',
    'view.roomAndNeighbours': 'room + neighbours',
    'mapType.classic': 'classic',
    'mapType.building': 'whole building',

    'menu.title': 'Menu',
    'menu.help': 'Controls help',
    'menu.tutorial': 'Replay the tutorial',
    'menu.changeMap': 'Change map',
    'menu.close': 'Close',
    'menu.confirmChangeMap': 'Confirm: leave the map',
    'menu.hint': 'aim + trigger · stick ↕ + click · B: close',
    'menu.back': '← Back (stick click)',

    'help.title': 'Controls',
    'help.subtitle': 'Left hand: minimap and moving · right hand: view, floors, settings',
    'help.editTitle': 'In edit mode (A) · the right hand drives the panels',
    'help.editStick': ({ config, floors }) => `Config: ${config} — Floors: ${floors}`,
    'btn.leftStick': 'Left stick',
    'btn.leftTrigger': 'Left trigger',
    'btn.leftGrip': 'Left grip',
    'btn.rightStick': 'Right stick',
    'btn.rightTrigger': 'Right trigger',
    'btn.rightGrip': 'Right grip',

    'hint.left.thumbstick': 'Move · click: minimap',
    'hint.left.trigger': 'Minimap view (solid / room / neighbours) · hold: classic map / whole building',
    'hint.left.squeeze': 'Hold: zoom the minimap · + right stick ↔: turn it, click: straighten it',
    'hint.left.x': 'Go down',
    'hint.left.y': 'Go up',
    'hint.right.thumbstick': '↔ turn · left grip or aiming at the minimap: ↔ turn it, click straighten it · aiming at the minimap ↕: target floor (±1 per flick)',
    'hint.right.trigger': 'Aim at a floor of the minimap: go there · hold + stick ↕: ±n floors',
    'hint.debugGrid': 'Debug grid',
    'hint.right.a': 'Edit mode',
    'hint.right.b': 'Menu: controls help, tutorial, change map, language',
    'hint.config.thumbstick': '↕ select · ↔ tab · click: confirm',
    'hint.config.trigger': 'Aim at the panel: click / drag · hold + stick ↔: adjust',
    'hint.leaveEdit': 'Leave edit mode',
    'hint.stopBuild': 'Stop computing',
    'hint.restartBuild': 'Restart computing',
    'hint.rebuild': 'Rebuild the map',
    'hint.build': 'Compute the map',
    'hint.floors.thumbstick': '↕ floor · ↔ tab · click: axis',
    'hint.floors.trigger': 'Aim at the panel: click · hold + stick: move',
    'hint.floors.b': 'Confirm the move',

    'tuto.header': ({ n, total }) => `TUTORIAL · STEP ${n}/${total}`,
    'tuto.footer': 'Do it to move on',
    'tuto.move.title': 'Moving',
    'tuto.move.text': 'Left stick: move. Right stick ← →: turn by steps.',
    'tuto.minimap.title': 'The minimap',
    'tuto.minimap.text': 'Look at your left hand: it\'s the map of the building, you in red. Hold the left grip to enlarge it.',
    'tuto.menu.title': 'Menu and settings',
    'tuto.menu.text': 'B: menu, controls help, language and map change. A: edit mode, to tune the map.',

    'histo.title': 'Y histogram',
    'histo.empty': 'Rebuild to see it',

    'minimap.releaseToConfirm': 'release trigger = confirm',
    'legend.room': 'Room',
    'legend.corridor': 'Corridor',
    'legend.stair': 'Stairs',

    'debug.stair': ({ from, dest }) => `Stairs ${from} → ${dest}`,
    'debug.unresolved': '? (unresolved)',
    'debug.bridged': ({ id }) => `${id} (projected)`,

    'vrButton.enter': 'ENTER VR',
    'vrButton.exit': 'EXIT VR',
    'vrButton.notSupported': 'VR NOT SUPPORTED',
    'vrButton.notAllowed': 'VR NOT ALLOWED',
    'vrButton.needsHttps': 'WEBXR NEEDS HTTPS',
    'vrButton.notAvailable': 'WEBXR NOT AVAILABLE',
};

const DICTIONARIES: Record<Lang, Record<TKey, Entry>> = { fr, en };

const STORAGE_KEY = 'vr-minimap:lang';

function isLang(value: unknown): value is Lang {
    return value === 'fr' || value === 'en';
}

function initialLang(): Lang {
    try {
        const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
        if (isLang(stored)) return stored;
    } catch {
        // storage unavailable: fall back on the browser's language
    }
    const browser = globalThis.navigator?.language?.toLowerCase() ?? 'fr';
    return browser.startsWith('en') ? 'en' : 'fr';
}

let current: Lang = initialLang();
let version = 0;
const listeners = new Set<(lang: Lang) => void>();

function applyDocumentLang(): void {
    if (typeof document !== 'undefined') document.documentElement.lang = current;
}
applyDocumentLang();

/** Text of a key in the current language, with its {vars} */
export function t(key: TKey, vars: Vars = {}): string {
    const entry = DICTIONARIES[current][key] ?? fr[key];
    return typeof entry === 'function' ? entry(vars) : entry;
}

export function getLang(): Lang {
    return current;
}

/** Bumped on each language change: canvas panels compare it with the one they were drawn at */
export function getLangVersion(): number {
    return version;
}

/** Locale for dates and numbers */
export function getLocale(): string {
    return current === 'fr' ? 'fr-FR' : 'en-GB';
}

export function setLang(lang: Lang): void {
    if (lang === current) return;
    current = lang;
    version++;
    try {
        globalThis.localStorage?.setItem(STORAGE_KEY, lang);
    } catch {
        // storage unavailable: the choice lasts until the page is reloaded
    }
    applyDocumentLang();
    for (const listener of listeners) listener(lang);
}

/** French <-> English */
export function toggleLang(): Lang {
    setLang(current === 'fr' ? 'en' : 'fr');
    return current;
}

/** @return unsubscribe */
export function onLangChange(listener: (lang: Lang) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/**
 * FR / EN switch button (HTML), kept in step with the current language
 * @param className CSS class(es), styles are left to the caller
 */
export function createLanguageButton(className = ''): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    if (className) button.className = className;
    const refresh = () => {
        button.textContent = `🌐 ${LANGS.map(l => l.lang === current ? `[${l.short}]` : l.short).join(' / ')}`;
        button.title = t('lang.switchTo');
        button.setAttribute('aria-label', t('lang.switchTo'));
    };
    button.addEventListener('click', () => { toggleLang(); });
    // a button taken out of the page (screen redrawn) stops listening
    const unsubscribe = onLangChange(() => {
        if (button.isConnected) refresh();
        else unsubscribe();
    });
    refresh();
    return button;
}

// Texts three's VRButton sets, by key: translated in place when they show up or the language changes
const VR_BUTTON_TEXTS: Partial<Record<TKey, string>> = {
    'vrButton.enter': 'ENTER VR',
    'vrButton.exit': 'EXIT VR',
    'vrButton.notSupported': 'VR NOT SUPPORTED',
    'vrButton.notAllowed': 'VR NOT ALLOWED',
    'vrButton.needsHttps': 'WEBXR NEEDS HTTPS',
    'vrButton.notAvailable': 'WEBXR NOT AVAILABLE',
};

/** Translate the texts of three's VRButton (or the link it shows without WebXR) */
export function translateVRButton(element: HTMLElement): void {
    const keyOf = (text: string): TKey | null => {
        const normalized = text.trim();
        for (const key of Object.keys(VR_BUTTON_TEXTS) as TKey[]) {
            if (VR_BUTTON_TEXTS[key] === normalized || fr[key] === normalized || en[key] === normalized) return key;
        }
        return null;
    };
    const apply = () => {
        const key = keyOf(element.textContent ?? '');
        if (!key) return;
        const text = t(key);
        if (element.textContent !== text) element.textContent = text;
    };
    new MutationObserver(apply).observe(element, { childList: true, characterData: true, subtree: true });
    onLangChange(apply);
    apply();
}
