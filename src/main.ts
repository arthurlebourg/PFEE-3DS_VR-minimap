import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadGLB, MODEL_UNITS } from './glbLoader.js';
import { detectModelScale } from './unitDetection.js';
import { createPlayer, updateMovement, placePlayerOnFloor, snapTurn, getFeetY, calibrateEyeHeight, VIRTUAL_EYE_HEIGHT } from './player.js';
import {
    saveSceneMapAsFile, loadSceneMapFromFile,
    type SceneMap, type FloorLevel,
} from './minimap.js';
import { createFloorManager, updateFloorManager, getActiveFloorIdx, syncFloorWithHeight } from './floorManager.js';
import { SPAWN_ABOVE_FLOOR } from './minimapUtils.js';
import { DEFAULT_MINIMAP_CONFIG as defaultConfig } from './defaultConfig.js';
import { createVRMinimap3D, MINIMAP_DISPLAY_MODES, type MinimapMapType, type VRMinimap3D } from './minimap3D.ts';
import { initXrMove } from './xrMove.ts';
import { createDebugFloorOverlay, type DebugFloorOverlay } from './debugMinimap.ts';
import { buildSceneMap, type HistogramBin } from './minimapBuilder.js';
import { createEditMode, createEditModeInputHandler, createPanelActionPress, getRebuildAction, setCategoryOpen } from './editMode.js';
import { createDesktopConfigPanel, createVRConfigPanel, renderConfigPanel, VR_PANEL_SIZE, type PanelRegion, type VRConfigPanel } from './configPanel.js';
import { commitFloorMove, hasPendingPreview, type MapContext } from './floorAdjust.js';
import { createFeedback } from './feedback.js';
import { createMinimapPointer } from './minimapPointer.js';
import { createControllerRay } from './controllerRay.js';
import { createPanelPointer } from './panelPointer.js';
import { createVRMenu } from './vrMenu.js';
import { createTutorial } from './tutorial.js';
import { placeInFrontOfHead } from './vrCanvasPanel.js';
import { createFloorMoveVisual, type FloorMoveVisual } from './floorAdjustVisuals.js';
import { createHistogramHud, createDesktopHistogramPanel, renderHistogram, VR_HISTOGRAM_PIXEL_RATIO, type HistogramHud } from './histogramPanel.js';
import { createLoadingBar } from './loadingBar.js';
import { createStartScreen, type StartSelection } from './startScreen.js';
import { t, toggleLang, onLangChange, createLanguageButton, translateVRButton, type TKey } from './i18n.js';

// Patch XRWebGLBinding bug (Immersive Web Emulator: "Failed to construct 'XRWebGLBinding'"): without it, three
// renders VR through a classic XRWebGLLayer instead of an XRProjectionLayer
if ('XRWebGLBinding' in window) delete (window as any).XRWebGLBinding;
forceWebGLLayerSessions();

/**
 * three's VRButton always asks for the 'layers' feature. The Quest browser grants it, and once a session has it
 * the XRWebGLLayer three falls back to (XRWebGLBinding being deleted above) shows nothing: black screen in VR,
 * while PC + Link and the emulator still display it. Dropping 'layers' from every session request keeps the
 * XRWebGLLayer path valid on all three
 */
function forceWebGLLayerSessions(): void {
    const xr = navigator.xr as (XRSystem & { offerSession?: XRSystem['requestSession'] }) | undefined;
    if (!xr) return;
    const withoutLayers = (init?: XRSessionInit): XRSessionInit | undefined => init && {
        ...init,
        requiredFeatures: init.requiredFeatures?.filter(f => f !== 'layers'),
        optionalFeatures: init.optionalFeatures?.filter(f => f !== 'layers'),
    };
    for (const method of ['requestSession', 'offerSession'] as const) {
        const original = xr[method];
        if (typeof original !== 'function') continue;
        xr[method] = (mode: XRSessionMode, init?: XRSessionInit) => original.call(xr, mode, withoutLayers(init));
    }
}

// Renderer
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
renderer.xr.enabled = true;
renderer.xr.cameraAutoUpdate = false;
renderer.localClippingEnabled = true;
document.body.appendChild(renderer.domElement);

// Scene
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x121722);
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 100);

const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 2);
hemiLight.position.set(0, 20, 0);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 2);
dirLight.position.set(3, 10, 10);
scene.add(dirLight);

// Start screen: pick a model from models/ and one of its maps from maps/ (or none), then load them.
// A failed load goes back to the selection
const MB = 1024 * 1024;
const startScreen = createStartScreen();

/**
 * Scale of the model's raw coordinates: a loaded map keeps the one it was built at, otherwise the unit picked
 * on the start screen, or the auto-scale corrected from the model's storey height
 * @param model loaded model, at its auto-scale
 */
async function chooseModelScale(selection: StartSelection, model: THREE.Group, autoScale: number, map: SceneMap | null): Promise<number> {
    if (map) return map.modelScale ?? autoScale;

    const forced = MODEL_UNITS.find(u => u.unit === selection.unit);
    if (forced) {
        console.log(`Model unit: ${forced.unit} (start screen), scale = ${forced.scale}`);
        return forced.scale;
    }

    try {
        const label = () => t('load.detectUnit');
        startScreen.setProgress(null, label);
        const detection = await detectModelScale(model, autoScale, defaultConfig.normalThreshold, p => startScreen.setProgress(p, label));
        console.log(
            `Model unit: ${detection.unit ?? (detection.method === 'auto-scale' ? 'power of 10' : 'resized model')}, scale = ${detection.scale} (by ${detection.method}, auto-scale ${autoScale}, `
            + `rooms ${detection.roomShare === null ? '-' : Math.round(detection.roomShare * 100) + ' %'}, `
            + `${detection.levels} floor levels, storey ${detection.storeyHeight?.toFixed(2) ?? '-'} m, ${detection.rays} rays)`,
        );
        return detection.scale;
    } catch (e) {
        console.warn('Model unit detection failed, keeping the auto-scale:', e);
        return autoScale;
    }
}

async function loadSelection(): Promise<{
    selection: StartSelection;
    model: THREE.Group;
    modelSha1: string | null;
    map: SceneMap | null;
}> {
    for (;;) {
        const selection = await startScreen.waitForSelection();
        try {
            startScreen.setProgress(0, () => t('load.download'));
            const { model, sha1, autoScale } = await loadGLB(`/models/${encodeURIComponent(selection.modelFile)}`, (loaded, total) => {
                if (total === 0) startScreen.setProgress(null, () => t('load.downloadSize', { loaded: (loaded / MB).toFixed(0) }));
                else if (loaded < total) startScreen.setProgress(loaded / total, () => t('load.downloadProgress', { loaded: (loaded / MB).toFixed(0), total: (total / MB).toFixed(0) }));
                else startScreen.setProgress(null, () => t('load.prepare'));
            });

            let map: SceneMap | null = null;
            if (selection.mapFile) {
                startScreen.setProgress(null, () => t('load.map'));
                map = await loadSceneMapFromFile(`/maps/${encodeURIComponent(selection.mapFile)}`, sha1);
                if (!map) console.warn(`SceneMap: ${selection.mapFile} couldn't be loaded, building the map instead`);
            }
            model.scale.setScalar(await chooseModelScale(selection, model, autoScale, map));
            model.updateMatrixWorld(true);
            return { selection, model, modelSha1: sha1, map };
        } catch (e) {
            startScreen.showError(t('load.failed', { file: selection.modelFile, error: e instanceof Error ? e.message : String(e) }));
        }
    }
}

const { selection, model, modelSha1, map: loadedMap } = await loadSelection();
startScreen.close();
scene.add(model);
const modelBounds = new THREE.Box3().setFromObject(model);

// SceneMap: null until loaded or built. Building runs in the background: the scene is usable meanwhile
let sceneMap: SceneMap | null = loadedMap;
let histogram: HistogramBin[] = loadedMap?.histogram ?? [];
const loadingBar = createLoadingBar();

// Hidden at start, 'h' shows it
let debugOverlayVisible = false;
// 'g': only the stairs and their start / arrival cells
let debugStairsOnly = false;
let debugOverlay: DebugFloorOverlay | null = null;

// 3D Volumetric Minimap (Floating HUD anchored in field of view - 100% free hands).
// Created with the first map, rebuilt with each new one
const hudMinimapAnchor = new THREE.Group();
hudMinimapAnchor.name = 'hud-minimap-anchor';
camera.add(hudMinimapAnchor);

// In VR, things held in a hand: the 3D minimap in the left one, the edit mode panels in the right one.
// Moved onto the grip of the controller in that hand once it connects (the controller index doesn't tell the hand)
const handAnchors = { left: new THREE.Group(), right: new THREE.Group() };

// Vibration + short message above the hand for what the VR controls do
const feedback = createFeedback(renderer.xr, scene, handAnchors);

let vrMinimap3D: VRMinimap3D | null = null;
let hudMinimapVisible = true;

function refreshMinimap3D(): void {
    if (!sceneMap) return;
    if (vrMinimap3D) {
        vrMinimap3D.rebuild(sceneMap);
    } else {
        vrMinimap3D = createVRMinimap3D(hudMinimapAnchor, sceneMap);
        if (renderer.xr.isPresenting) vrMinimap3D.attachTo(handAnchors.left, 'hand');
        vrMinimap3D.setGridVisible(debugOverlayVisible);
        vrMinimap3D.setVisible(hudMinimapVisible);
    }
}

function toggleMinimap3D(): void {
    hudMinimapVisible = !hudMinimapVisible;
    hudMinimapAnchor.visible = hudMinimapVisible;
    if (vrMinimap3D) vrMinimap3D.setVisible(hudMinimapVisible);
    feedback.notify('left', 'tick', hudMinimapVisible ? t('notify.minimapShown') : t('notify.minimapHidden'));
}


// solid -> room -> room and neighbours -> solid
function cycleMinimapDisplayMode(): void {
    if (!vrMinimap3D) return;
    const next = MINIMAP_DISPLAY_MODES[(MINIMAP_DISPLAY_MODES.indexOf(vrMinimap3D.getDisplayMode()) + 1) % MINIMAP_DISPLAY_MODES.length];
    vrMinimap3D.setDisplayMode(next);
    console.log(`Minimap 3D display: ${next}`);
    feedback.notify('left', 'tick', t('notify.view', { mode: t(`view.${next}` as TKey) }));
}

function toggleMinimapMapType(): void {
    if (!vrMinimap3D) return;
    const next: MinimapMapType = vrMinimap3D.getMapType() === 'classic' ? 'building' : 'classic';
    vrMinimap3D.setMapType(next);
    console.log(`Minimap 3D map: ${next}`);
    feedback.notify('left', 'tick', t('notify.mapType', { type: t(`mapType.${next}` as TKey) }));
}

// Floor state
const floorState = createFloorManager(0);

/** Floor the player is on, null while there's no map (or the map found no floor) */
function currentLevel(): FloorLevel | null {
    return sceneMap?.levels[floorState.curFloorIdx] ?? null;
}

// Edit mode - live minimap config tuning (desktop panel + in-VR panel).
// Starts from the config the current map was built with (a loaded map may differ from defaultConfig);
// params added since that map was saved fall back to defaultConfig.
const editMode = createEditMode(defaultConfig, { ...defaultConfig, ...sceneMap?.config });

let floorMoveVisual: FloorMoveVisual | null = null;
let floorMoveVisualFloorId = -1;

function disposeFloorMoveVisual(): void {
    if (floorMoveVisual) {
        floorMoveVisual.dispose();
        floorMoveVisual = null;
        floorMoveVisualFloorId = -1;
    }
}

function getMapContext(): MapContext {
    if (!sceneMap) return { levelCount: 0, gridSize: editMode.config.gridSize, levels: [] };
    return { levelCount: sceneMap.levels.length, gridSize: sceneMap.gridSize, levels: sceneMap.levels };
}

/** The scene's debug grid, and the map cells drawn apart in the 3D minimap with it */
function toggleDebugOverlay(): void {
    debugOverlayVisible = !debugOverlayVisible;
    debugOverlay?.toggle();
    vrMinimap3D?.setGridVisible(debugOverlayVisible);
}

function recreateDebugOverlay(): void {
    debugOverlay?.dispose();
    debugOverlay = sceneMap ? createDebugFloorOverlay(scene, sceneMap) : null;
    if (debugOverlay && !debugOverlayVisible) debugOverlay.toggle();
    debugOverlay?.setStairsOnly(debugStairsOnly);
}

recreateDebugOverlay();
refreshMinimap3D();

// Background build: pauses often in VR so the headset keeps its framerate, less on desktop for a faster build
const VR_BUILD_SLICE_MS = 8;
const DESKTOP_BUILD_SLICE_MS = 30;
let buildController: AbortController | null = null;

/**
 * Build the map of the model with the edit mode config, in the background. A build already running
 * is restarted with the current config. The current map stays displayed until the new one is ready
 */
async function rebuildMinimap(): Promise<void> {
    buildController?.abort();
    const controller = new AbortController();
    buildController = controller;

    // the panels keep editing editMode.config during the build
    const config = { ...editMode.config };
    editMode.isRebuilding = true;
    editMode.isDirty = false;
    editMode.buildProgress = 0;
    editMode.buildLabel = '';
    loadingBar.set(0, '');
    loadingBar.show();

    try {
        const built = await buildSceneMap(
            model, config,
            (progress, label) => {
                if (buildController !== controller) return;
                editMode.buildProgress = progress;
                editMode.buildLabel = label;
                loadingBar.set(progress, label);
            },
            {
                signal: controller.signal,
                sliceMs: () => renderer.xr.isPresenting ? VR_BUILD_SLICE_MS : DESKTOP_BUILD_SLICE_MS,
            },
        );
        built.map.modelSha1 = modelSha1;
        built.map.histogram = built.histogram;
        built.map.modelScale = model.scale.x;
        applyMap(built.map, built.histogram);
        feedback.notify('right', 'done', t('notify.mapReady'));
    } catch (e) {
        if (controller.signal.aborted) return; // restarted or cancelled
        console.error('Minimap build failed:', e);
        editMode.isDirty = true;
        feedback.notify('right', 'refused', t('notify.buildFailed'));
    } finally {
        if (buildController === controller) {
            buildController = null;
            editMode.isRebuilding = false;
            loadingBar.hide();
        }
    }
}

/** Stop the running build, the current map (if any) stays */
function cancelBuild(): void {
    if (!buildController) return;
    buildController.abort();
    buildController = null;
    editMode.isRebuilding = false;
    editMode.isDirty = true; // the edited config hasn't been applied
    loadingBar.hide();
}

/** Rebuild button of the VR panel: build, restart with the edited config, or stop */
function onRebuildButton(): void {
    const action = getRebuildAction(editMode);
    feedback.notify('right', 'done', action === 'cancel' ? t('notify.buildStopped') : action === 'restart' ? t('notify.buildRestarted') : t('notify.buildStarted'));
    if (action === 'cancel') cancelBuild();
    else void rebuildMinimap();
}

function applyMap(map: SceneMap, bins: HistogramBin[]): void {
    const isFirstMap = sceneMap === null;

    disposeFloorMoveVisual();
    sceneMap = map;
    histogram = bins;
    recreateDebugOverlay();
    refreshMinimap3D();

    const lastLevel = Math.max(0, sceneMap.levels.length - 1);
    floorState.curFloorIdx = Math.min(floorState.curFloorIdx, lastLevel);
    floorState.prevFloorIdx = floorState.curFloorIdx;
    editMode.floors.selectedFloorIdx = Math.min(editMode.floors.selectedFloorIdx, lastLevel);

    // The player was placed without knowing the floors: move them to the spawn point, unless they walked away
    if (isFirstMap && spawnIsProvisional && renderer.xr.isPresenting) spawnPending = true;
}

function saveMinimap(): void {
    if (sceneMap) saveSceneMapAsFile(sceneMap, selection.modelFile);
}

function confirmFloorMove(): void {
    if (!sceneMap) return;
    const level = sceneMap.levels[editMode.floors.selectedFloorIdx];
    if (!level) return;
    if (!hasPendingPreview(editMode.floors)) {
        feedback.notify('right', 'refused', t('notify.nothingToConfirm'));
        return;
    }

    commitFloorMove(editMode.floors, level, sceneMap.gridSize);
    feedback.notify('right', 'done', t('notify.floorMoved', { id: level.id }));

    recreateDebugOverlay();
    disposeFloorMoveVisual();
    refreshMinimap3D();
}

function ensureFloorMoveVisual(): void {
    if (!sceneMap || !editMode.active || editMode.panel !== 'floors') {
        disposeFloorMoveVisual();
        return;
    }

    const level = sceneMap.levels[editMode.floors.selectedFloorIdx];
    if (!level) return;

    if (!floorMoveVisual || floorMoveVisualFloorId !== level.id) {
        disposeFloorMoveVisual();
        floorMoveVisual = createFloorMoveVisual(scene, sceneMap, level);
        floorMoveVisualFloorId = level.id;
    }

    floorMoveVisual.update(editMode.floors);
}

const desktopConfigPanel = createDesktopConfigPanel(editMode, rebuildMinimap, cancelBuild, saveMinimap, confirmFloorMove, getMapContext, () => vrMinimap3D);
// trigger + stick of the edit mode: not while the controller's ray uses the trigger on the panel
const editModeInputUpdate = createEditModeInputHandler(editMode, onRebuildButton, saveMinimap, confirmFloorMove, getMapContext, feedback.notify,
    () => panelPointer.hasTrigger);
const desktopHistogramPanel = createDesktopHistogramPanel();

// Player
const player = createPlayer(camera);
scene.add(player);

// Controllers
/**
 * Stand-in for a controller, on its target ray space (where it points): along the aiming ray, which leaves from its
 * front end. The grip space's axes don't follow the pointing direction (its -Z runs along the handle)
 */
function createControllerVisual(): THREE.Group {
    const group = new THREE.Group();

    const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.03, 0.1),
        new THREE.MeshStandardMaterial({ color: 0x222222 })
    );
    body.position.set(0, 0, 0.04); // front end just past the ray origin
    group.add(body);

    return group;
}

// Target ray spaces (where the controllers point), for the minimap pointer's ray
const pointingControllers: THREE.XRTargetRaySpace[] = [];

for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    controller.add(createControllerVisual());
    player.add(controller);
    pointingControllers.push(controller);

    const grip = renderer.xr.getControllerGrip(i);
    player.add(grip);
    grip.addEventListener('connected', (event) => {
        const handedness = event.data?.handedness;
        if (handedness === 'left' || handedness === 'right') grip.add(handAnchors[handedness]);
    });
}

// The right controller's ray: on the minimap (it opens up: aim at any floor, go to the pointed spot) or, in edit mode, on the
// edit panel (a mouse: select, click, drag the values)
const controllerRay = createControllerRay(pointingControllers);
const minimapPointer = createMinimapPointer(controllerRay, player, camera, feedback.notify);
const panelPointer = createPanelPointer(controllerRay, editMode,
    createPanelActionPress(editMode, saveMinimap, getMapContext, feedback.notify), feedback.notify,
    () => { lastEditPanelDraw = -Infinity; });
let vrPanelRegions: PanelRegion[] = [];

// Back to the model / map choice: the start screen comes back on reload, with the last choice selected
async function changeMap(): Promise<void> {
    try {
        await renderer.xr.getSession()?.end();
    } catch {
        // already ending
    }
    location.reload();
}

// First-launch tutorial. What each step watches, reset when the step shows
const tutorialProgress = { moveSeconds: 0, zoomed: false, menuOrEdit: false };
const tutorial = createTutorial(player, camera, [
    {
        get title() { return t('tuto.move.title'); },
        get text() { return t('tuto.move.text'); },
        onStart: () => { tutorialProgress.moveSeconds = 0; },
        isDone: () => tutorialProgress.moveSeconds > 1,
    },
    {
        get title() { return t('tuto.minimap.title'); },
        get text() { return t('tuto.minimap.text'); },
        onStart: () => { tutorialProgress.zoomed = false; },
        isDone: () => tutorialProgress.zoomed,
    },
    {
        get title() { return t('tuto.menu.title'); },
        get text() { return t('tuto.menu.text'); },
        onStart: () => { tutorialProgress.menuOrEdit = false; },
        isDone: () => tutorialProgress.menuOrEdit,
    },
], feedback.notify);

// Menu: right B outside the edit mode
const vrMenu = createVRMenu(player, camera, controllerRay, feedback.notify, {
    restartTutorial: () => tutorial.restart(),
    changeMap: () => { void changeMap(); },
});
renderer.xr.addEventListener('sessionend', () => vrMenu.close());

// XR movement
initXrMove(renderer.xr);

// Desktop navigation & initial camera position: around the spawn point, or the model center while there's no map
const initialSpawn = sceneMap?.levels[0]?.spawnPoint ?? modelBounds.getCenter(new THREE.Vector3());
camera.position.set(initialSpawn.x, initialSpawn.y + 2.0, initialSpawn.z + 8);

const desktopControls = new OrbitControls(camera, renderer.domElement);
desktopControls.target.set(initialSpawn.x, initialSpawn.y + 1.0, initialSpawn.z);
desktopControls.enableDamping = true;
desktopControls.dampingFactor = 0.05;

// Spawn is applied on the first frame with a tracked headset pose, the pose isn't known yet at sessionstart
let spawnPending = false;
// Placed without a map (center of the model, on its lowest point) and hasn't moved since
let spawnIsProvisional = false;

renderer.xr.addEventListener('sessionstart', () => {
    desktopControls.enabled = false;
    camera.position.set(0, 0, 0);
    player.rotation.set(0, 0, 0);
    spawnPending = true;
    spawnWaitFrames = 0;
    eyeHeightCalibrated = false;
});

// Headset poses can start before the tracking (at the origin, or emulated): calibrating the eye height on one of
// those puts the eyes too high once the real pose comes. Waits for a tracked pose above SPAWN_MIN_HEAD_Y, at most
// this many frames (with a 'local' reference space the head stays near y = 0)
const SPAWN_MAX_WAIT_FRAMES = 90;
const SPAWN_MIN_HEAD_Y = 0.5;
let spawnWaitFrames = 0;
// Once per session: a later respawn (first map built in VR) keeps the eye height the user started with
let eyeHeightCalibrated = false;

function trySpawn(): void {
    const frame = renderer.xr.getFrame();
    const refSpace = renderer.xr.getReferenceSpace();
    const pose = frame && refSpace ? frame.getViewerPose(refSpace) : null;
    if (!pose) return;
    spawnWaitFrames++;
    const poseIsReal = !pose.emulatedPosition && camera.position.y > SPAWN_MIN_HEAD_Y;
    if (!poseIsReal && spawnWaitFrames < SPAWN_MAX_WAIT_FRAMES) return;
    if (!eyeHeightCalibrated) {
        const headY = calibrateEyeHeight(camera);
        eyeHeightCalibrated = true;
        console.log(`Spawn: headset at y=${headY.toFixed(2)} m in the reference space after ${spawnWaitFrames} frames, taken as eyes ${VIRTUAL_EYE_HEIGHT} m above the floor`);
    }

    const level = currentLevel();
    if (level) {
        placePlayerOnFloor(player, camera, level.spawnPoint.x, level.spawnPoint.y - SPAWN_ABOVE_FLOOR, level.spawnPoint.z);
        spawnIsProvisional = false;
    } else {
        const center = modelBounds.getCenter(new THREE.Vector3());
        placePlayerOnFloor(player, camera, center.x, modelBounds.min.y, center.z);
        spawnIsProvisional = true;
    }
    spawnPending = false;
}

renderer.xr.addEventListener('sessionend', () => {
    desktopControls.enabled = true;
    // the orbit camera is in the player's space: back to the world's
    player.position.set(0, 0, 0);
    player.rotation.set(0, 0, 0);
    camera.position.set(initialSpawn.x, initialSpawn.y + 2.0, initialSpawn.z + 8);
    desktopControls.target.set(initialSpawn.x, initialSpawn.y + 1.0, initialSpawn.z);
});

// 3D minimap: held above the left controller in VR (it follows the hand, not the gaze), HUD of the camera on desktop
renderer.xr.addEventListener('sessionstart', () => {
    hudMinimapAnchor.visible = hudMinimapVisible;
    if (vrMinimap3D) {
        vrMinimap3D.attachTo(handAnchors.left, 'hand');
        vrMinimap3D.setVisible(hudMinimapVisible);
    }
});

renderer.xr.addEventListener('sessionend', () => {
    hudMinimapAnchor.visible = hudMinimapVisible;
    if (vrMinimap3D) {
        vrMinimap3D.attachTo(hudMinimapAnchor, 'head');
        vrMinimap3D.setVisible(hudMinimapVisible);
    }
});

// Edit mode panels (config / floors, and the histogram on their left): placed in front of the user when the edit mode
// opens, then they stay there. In the player's space, so they come along when moving with the stick or turning
const editPanelAnchor = new THREE.Group();
editPanelAnchor.name = 'edit-panel-anchor';
player.add(editPanelAnchor);
const EDIT_PANEL_DISTANCE = 0.55; // m in front of the head
const EDIT_PANEL_BELOW_EYES = 0.2; // m
const EDIT_PANEL_TILT = THREE.MathUtils.degToRad(-15); // facing up towards the eyes
const EDIT_PANEL_GAP = 0.02; // m between the config panel and the histogram
// Panels are redrawn at most this often: a canvas upload per frame costs the headset its framerate
const EDIT_PANEL_REDRAW_MS = 66;
const HISTOGRAM_REDRAW_MS = 250;
let editPanelPlaced = false;
let lastEditPanelDraw = -Infinity;
let lastHistogramDraw = -Infinity;
/** Put the edit panels in front of the head, at a comfortable reading height, facing it */
function placeEditPanels(): void {
    placeInFrontOfHead(editPanelAnchor, camera, { distance: EDIT_PANEL_DISTANCE, below: EDIT_PANEL_BELOW_EYES, tilt: EDIT_PANEL_TILT });
    editPanelPlaced = true;
}

let vrConfigPanel: VRConfigPanel | null = null;

renderer.xr.addEventListener('sessionstart', () => {
    vrConfigPanel = createVRConfigPanel(editPanelAnchor, 256);
    editPanelPlaced = false;
});

renderer.xr.addEventListener('sessionend', () => {
    if (vrConfigPanel) {
        editPanelAnchor.remove(vrConfigPanel.mesh);
        vrConfigPanel.texture.dispose();
        vrConfigPanel = null;
    }
});

let histogramHud: HistogramHud | null = null;

renderer.xr.addEventListener('sessionstart', () => {
    histogramHud = createHistogramHud(editPanelAnchor, VR_PANEL_SIZE);
    const width = (histogramHud.mesh.geometry as THREE.PlaneGeometry).parameters.width;
    histogramHud.mesh.position.x = -(VR_PANEL_SIZE / 2 + EDIT_PANEL_GAP + width / 2);
});

renderer.xr.addEventListener('sessionend', () => {
    if (histogramHud) {
        histogramHud.dispose();
        histogramHud = null;
    }
});

// Input
function getVRJoystick(): { x: number; y: number } {
    const session = renderer.xr.getSession();
    if (!session) return { x: 0, y: 0 };

    for (const source of session.inputSources) {
        if (source.handedness !== 'left') continue;
        const gp = source.gamepad;
        if (!gp) continue;
        const x = gp.axes[2] ?? 0;
        const y = gp.axes[3] ?? 0;
        if (Math.abs(x) > 0.1 || Math.abs(y) > 0.1) return { x, y };
    }
    return { x: 0, y: 0 };
}

// Right stick left / right turns the view by steps (smooth turning makes people sick). Not in edit mode, where
// the right stick drives the panels, nor while the trigger is held, where it picks a floor, nor while the left grip
// zooms the minimap, where it turns the minimap
const SNAP_TURN_ANGLE = THREE.MathUtils.degToRad(30);
const SNAP_TURN_THRESHOLD = 0.7;
const SNAP_TURN_REARM = 0.3; // the stick has to come back near the centre before the next step
let snapTurnArmed = true;

function updateSnapTurn(): void {
    const session = renderer.xr.getSession();
    if (!session || editMode.active || floorState.triggerHeld || minimapPointer.isActive || vrMenu.isOpen) {
        snapTurnArmed = true;
        return;
    }
    if (minimapZoomHeld) {
        snapTurnArmed = false; // a stick still pushed when the grip is let go doesn't turn the view
        return;
    }
    for (const source of session.inputSources) {
        if (source.handedness !== 'right' || !source.gamepad) continue;
        const x = source.gamepad.axes[2] ?? 0;
        if (snapTurnArmed && Math.abs(x) > SNAP_TURN_THRESHOLD) {
            snapTurn(player, camera, x > 0 ? -SNAP_TURN_ANGLE : SNAP_TURN_ANGLE);
            snapTurnArmed = false;
        } else if (Math.abs(x) < SNAP_TURN_REARM) {
            snapTurnArmed = true;
        }
    }
}

// Left grip held: the minimap in the left hand grows (and comes up off the hand), back on release
const MINIMAP_ZOOM_SPEED = 8; // per second, ~0.3 s to zoom in or out
let minimapZoom = 0;
let minimapZoomHeld = false;

function updateMinimapZoom(deltaTime: number): void {
    const session = renderer.xr.getSession();
    let held = false;
    if (session) {
        for (const source of session.inputSources) {
            if (source.handedness === 'left' && source.gamepad) held = (source.gamepad.buttons[1]?.value ?? 0) > 0.5;
        }
    }
    const target = held ? 1 : 0;
    if (held && !minimapZoomHeld) feedback.notify('left', 'tick');
    if (held) tutorialProgress.zoomed = true;
    minimapZoomHeld = held;
    minimapZoom += (target - minimapZoom) * Math.min(1, deltaTime * MINIMAP_ZOOM_SPEED);
    if (Math.abs(target - minimapZoom) < 0.001) minimapZoom = target;
    vrMinimap3D?.setHandZoom(minimapZoom);
}

// Left grip held (minimap zoomed in) or pointing at the minimap: right stick left / right turns the minimap about its
// vertical, so it can be read in any orientation, a right stick click puts it back. The orientation stays afterwards.
// While pointing, stick up / down browses the floors: only a mostly sideways push turns the maquette
const MINIMAP_SPIN_SPEED = THREE.MathUtils.degToRad(120); // per second, stick fully pushed
const MINIMAP_SPIN_DEADZONE = 0.15;
let minimapSpinResetWasPressed = false;

function updateMinimapSpin(deltaTime: number): void {
    const session = renderer.xr.getSession();
    const active = !!session && !!vrMinimap3D && (minimapZoomHeld || minimapPointer.isActive) && !editMode.active && !vrMenu.isOpen;
    let resetPressed = false;
    for (const source of session?.inputSources ?? []) {
        if (source.handedness !== 'right' || !source.gamepad) continue;
        resetPressed = source.gamepad.buttons[3]?.pressed ?? false;
        if (!active) continue;
        if (resetPressed && !minimapSpinResetWasPressed) {
            vrMinimap3D!.resetMapRotation();
            feedback.notify('right', 'tick');
        }
        const x = source.gamepad.axes[2] ?? 0;
        const y = source.gamepad.axes[3] ?? 0;
        if (Math.abs(x) < MINIMAP_SPIN_DEADZONE || Math.abs(x) < Math.abs(y)) continue;
        // stick right turns it clockwise seen from above, like a dial
        vrMinimap3D!.rotateMap(-x * MINIMAP_SPIN_SPEED * deltaTime);
    }
    // tracked even when inactive: a click already held when the grip goes down doesn't reset
    minimapSpinResetWasPressed = resetPressed;
}

// Pointing at the minimap opens it up (exploded view: every floor shown, spread apart), closed again after
const MINIMAP_EXPLODE_SPEED = 8; // per second, ~0.3 s to open or close
let minimapExplode = 0;

function updateMinimapExplode(deltaTime: number): void {
    const target = minimapPointer.wantsExplode ? 1 : 0;
    minimapExplode += (target - minimapExplode) * Math.min(1, deltaTime * MINIMAP_EXPLODE_SPEED);
    if (Math.abs(target - minimapExplode) < 0.001) minimapExplode = target;
    vrMinimap3D?.setExplode(minimapExplode);
}

// left Y / X buttons move the player up / down in absolute terms, not between floors (edit mode included)
const DEBUG_VERTICAL_SPEED = 0.03;
function getDebugVertical(): number {
    const session = renderer.xr.getSession();
    if (!session) return 0;

    for (const source of session.inputSources) {
        if (source.handedness !== 'left' || !source.gamepad) continue;
        const up = source.gamepad.buttons[5]?.pressed ?? false; // Y
        const down = source.gamepad.buttons[4]?.pressed ?? false; // X
        return (up ? 1 : 0) - (down ? 1 : 0);
    }
    return 0;
}

// No map to start from: build it right away, or open the edit mode first to tune the parameters
// (the grid size, in General, is what makes a build long)
if (!sceneMap) {
    if (selection.autoBuild || selection.mapFile) {
        void rebuildMinimap();
    } else {
        editMode.active = true;
        editMode.panel = 'config';
        setCategoryOpen(editMode, 'general', true);
    }
}

// VR button only once everything is set up: entering VR earlier would miss the sessionstart listeners (spawn, minimap...)
const vrButton = VRButton.createButton(renderer);
translateVRButton(vrButton);
document.body.appendChild(vrButton);

// Language: the 🌐 button (bottom left) or L on desktop, the menu (B) in VR. Texts drawn once on the debug grid are redrawn
const languageButton = createLanguageButton();
Object.assign(languageButton.style, {
    position: 'fixed', left: '12px', bottom: '20px', zIndex: '999',
    padding: '6px 10px', background: 'rgba(0,0,0,0.7)', color: '#fff', border: '1px solid #fff',
    borderRadius: '4px', cursor: 'pointer', fontFamily: 'sans-serif', fontSize: '13px',
});
document.body.appendChild(languageButton);
onLangChange(() => recreateDebugOverlay());

// Main
const playerDir = new THREE.Vector3();
const headPos = new THREE.Vector3();
const timer = new THREE.Timer();

renderer.setAnimationLoop(() => {
    timer.update();
    renderer.xr.updateCamera(camera);
    if (spawnPending) trySpawn();

    if (!renderer.xr.isPresenting) {
        desktopControls.update();
    }

    if (!floorState.isCoolingDown) {
        const joystick = getVRJoystick();
        if (joystick.x !== 0 || joystick.y !== 0) {
            spawnIsProvisional = false;
            tutorialProgress.moveSeconds += timer.getDelta();
        }
        updateMovement(player, camera, joystick);
    }

    const debugVertical = getDebugVertical();
    if (debugVertical !== 0) {
        spawnIsProvisional = false;
        player.position.y += debugVertical * DEBUG_VERTICAL_SPEED;
    }

    updateVRMinimapToggleInput();
    updateSnapTurn();
    updateMinimapZoom(timer.getDelta());
    updateMinimapSpin(timer.getDelta());

    const rayReady = renderer.xr.isPresenting && controllerRay.update(player);
    if (editMode.active && vrMenu.isOpen) vrMenu.close(); // A opened the edit mode
    vrMenu.update(rayReady);
    if (vrMenu.isOpen || editMode.active) tutorialProgress.menuOrEdit = true;
    tutorial.update(renderer.xr.isPresenting && !spawnPending, vrMenu.isOpen || editMode.active);
    panelPointer.update(rayReady && editPanelAnchor.visible ? vrConfigPanel?.mesh ?? null : null, vrPanelRegions, 256);
    editModeInputUpdate(renderer.xr.getSession(), timer.getDelta());

    minimapPointer.update(vrMinimap3D, sceneMap, floorState,
        rayReady && !editMode.active && !vrMenu.isOpen && hudMinimapVisible && !spawnPending);

    if (!editMode.active && sceneMap && sceneMap.levels.length > 0) {
        // while pointing at the minimap, the right trigger and stick are the pointer's
        if (!minimapPointer.isActive && !vrMenu.isOpen) updateFloorManager(floorState, sceneMap, renderer.xr.getSession(), player, camera, feedback.notify);
        // the floor shown is the one under the feet, whichever way the player got there (stairs, Y / X)
        if (renderer.xr.isPresenting && !spawnPending) {
            const floorBefore = floorState.curFloorIdx;
            syncFloorWithHeight(floorState, sceneMap, getFeetY(player));
            const level = sceneMap.levels[floorState.curFloorIdx];
            if (floorState.curFloorIdx !== floorBefore && level) feedback.notify('left', 'tick', t('floor', { id: level.id }));
        }
    }

    if (vrMinimap3D && sceneMap) {
        camera.getWorldDirection(playerDir);
        camera.getWorldPosition(headPos); // headset, not the player origin: they differ by the user's position in the play area
        const pointedFloor = minimapPointer.shownFloorIdx;
        vrMinimap3D.setPlayerFloor(floorState.curFloorIdx);
        updateMinimapExplode(timer.getDelta());
        if (editMode.active && editMode.panel === 'floors') {
            vrMinimap3D.setFloorHighlight(editMode.floors.selectedFloorIdx, false);
        } else if (pointedFloor !== null) {
            vrMinimap3D.setFloorHighlight(pointedFloor, pointedFloor !== floorState.curFloorIdx);
        } else {
            vrMinimap3D.setFloorHighlight(getActiveFloorIdx(floorState), floorState.triggerHeld);
        }
        vrMinimap3D.update(headPos, playerDir);
    }

    ensureFloorMoveVisual();

    // Edit panels: placed in front of the user each time the edit mode opens (once the headset pose is known)
    if (!editMode.active) editPanelPlaced = false;
    else if (!editPanelPlaced && renderer.xr.isPresenting && !spawnPending) placeEditPanels();
    editPanelAnchor.visible = editMode.active && editPanelPlaced;

    const now = performance.now();
    if (vrConfigPanel && editPanelAnchor.visible && now - lastEditPanelDraw > EDIT_PANEL_REDRAW_MS) {
        vrPanelRegions = renderConfigPanel(editMode, getMapContext(), vrConfigPanel.canvas, 256);
        vrConfigPanel.texture.needsUpdate = true;
        lastEditPanelDraw = now;
    }

    const levels = sceneMap?.levels ?? [];
    if (histogramHud && editPanelAnchor.visible && now - lastHistogramDraw > HISTOGRAM_REDRAW_MS) {
        renderHistogram(histogram, levels, histogramHud.canvas, undefined, undefined, VR_HISTOGRAM_PIXEL_RATIO);
        histogramHud.texture.needsUpdate = true;
        lastHistogramDraw = now;
    }

    desktopHistogramPanel.setVisible(editMode.active);
    if (editMode.active) renderHistogram(histogram, levels, desktopHistogramPanel.canvas);

    desktopConfigPanel.sync();
    feedback.update(camera);

    renderer.render(scene, camera);
});

// Resize
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// Left hand = the minimap, in every mode: stick click shows / hides it, trigger changes its display mode, a long press its map type.
// Right grip shows / hides the debug grid of the floors in the scene ('h' on desktop), edit mode included
let lastVRMinimapBtnState = false;
let lastVRDisplayModeBtnState = false;
const MAP_TYPE_HOLD_MS = 500;
let leftTriggerPressedAt = 0;
let leftTriggerHeldLong = false;
let lastVRDebugGridBtnState = false;
// B opens / closes the menu outside the edit mode (the left controller's Menu button is the Quest browser's own)
let lastVRMenuBtnState = false;

function toggleVRMenu(): void {
    if (vrMenu.isOpen) {
        vrMenu.close();
        feedback.notify('right', 'tick', t('notify.menuClosed'));
    } else {
        vrMenu.open();
    }
}

function updateVRMinimapToggleInput(): void {
    const session = renderer.xr.getSession();
    if (!session) return;
    for (const source of session.inputSources) {
        const gp = source.gamepad;
        if (!gp) continue;
        if (source.handedness === 'left') {
            const stickClicked = gp.buttons[3]?.pressed ?? false;
            if (stickClicked && !lastVRMinimapBtnState) toggleMinimap3D();
            lastVRMinimapBtnState = stickClicked;

            const triggerPressed = gp.buttons[0]?.pressed ?? false;
            const now = performance.now();
            if (triggerPressed && !lastVRDisplayModeBtnState) {
                leftTriggerPressedAt = now;
                leftTriggerHeldLong = false;
            } else if (triggerPressed && !leftTriggerHeldLong && now - leftTriggerPressedAt >= MAP_TYPE_HOLD_MS) {
                leftTriggerHeldLong = true;
                toggleMinimapMapType();
            } else if (!triggerPressed && lastVRDisplayModeBtnState && !leftTriggerHeldLong) {
                cycleMinimapDisplayMode();
            }
            lastVRDisplayModeBtnState = triggerPressed;
        } else if (source.handedness === 'right') {
            // in edit mode B is the panel's
            const bPressed = gp.buttons[5]?.pressed ?? false;
            if (bPressed && !lastVRMenuBtnState && !editMode.active) toggleVRMenu();
            lastVRMenuBtnState = bPressed;

            const gripPressed = gp.buttons[1]?.pressed ?? false;
            if (gripPressed && !lastVRDebugGridBtnState) {
                toggleDebugOverlay();
                feedback.notify('right', 'tick', debugOverlayVisible ? t('notify.debugShown') : t('notify.debugHidden'));
            }
            lastVRDebugGridBtnState = gripPressed;
        }
    }
}

// Display debug overlay
window.addEventListener('keydown', e => {
    if (e.key === 'h' || e.key === 'H') toggleDebugOverlay();
    if (e.key === 'g' || e.key === 'G') {
        debugStairsOnly = !debugStairsOnly;
        // asked while the overlay is hidden: show it
        if (debugStairsOnly && !debugOverlayVisible) toggleDebugOverlay();
        debugOverlay?.setStairsOnly(debugStairsOnly);
    }
    if (e.key === 'e' || e.key === 'E') {
        editMode.active = !editMode.active;
        desktopConfigPanel.sync();
    }
    if ((e.key === 'r' || e.key === 'R') && editMode.active) void rebuildMinimap();
    if (e.key === 'm' || e.key === 'M') toggleMinimap3D();
    if (e.key === 'v' || e.key === 'V') cycleMinimapDisplayMode();
    if (e.key === 'b' || e.key === 'B') toggleMinimapMapType();
    if (e.key === 'l' || e.key === 'L') toggleLang();
});
