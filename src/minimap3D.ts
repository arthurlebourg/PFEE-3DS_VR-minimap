import * as THREE from 'three';
import { WALL_N, WALL_E, WALL_S, WALL_W, type SceneMap, type FloorLevel, type StairConnector } from './minimap.js';
import { NO_ROOM } from './roomSegmentation.js';

/**
 * How the active floor is drawn
 *  solid              : every cell and wall, translucent
 *  room               : wireframe, the player's room solid
 *  roomAndNeighbours  : wireframe, the player's room solid and the rooms reachable from it without crossing a wall dimmer
 */
export type MinimapDisplayMode = 'solid' | 'room' | 'roomAndNeighbours';

export const MINIMAP_DISPLAY_MODES: MinimapDisplayMode[] = ['solid', 'room', 'roomAndNeighbours'];

export type MinimapMapType = 'classic' | 'building';

export const MINIMAP_MAP_TYPES: MinimapMapType[] = ['classic', 'building'];

// Off any room (wall footprint, doorway scrap): the nearest room within this many cells is the player's
const ROOM_SEARCH_CELLS = 3;

export interface Minimap3DConfig {
    /** Target maximum dimension of the building in meters (12 to 15 cm) */
    targetSize: number;
    /** Slab thickness in world meters */
    slabHeight: number;
    /** Fractional gap between adjacent floor cells, shows the map grid (only drawn when showGrid) */
    slabGapRatio: number;
    /** Draw the map's cells apart (debug, with the scene's debug grid), else the floor is one continuous surface */
    showGrid: boolean;
    /** Wall quad height in world meters */
    wallHeight: number;
    /** Position offset relative to the left grip controller */
    wristOffset: THREE.Vector3;
    /** Incline rotation tilting the maquette towards the player's eyes */
    wristRotation: THREE.Euler;
    /** Incline angle (legacy fallback) */
    wristTiltAngle: number;
    /** In VR: position relative to the left controller grip (grip space: -Z along the controller, +Y above it) */
    handOffset: THREE.Vector3;
    /** In VR: rotation relative to the left controller grip, +X pitch tilts the base towards the user, -X away from them */
    handRotation: THREE.Euler;
    /** In VR, zoomed in (left grip held): size multiplier of the maquette */
    handZoomScale: number;
    /** In VR, zoomed in: position relative to the left controller grip, higher and further so the bigger maquette clears the hand */
    handZoomOffset: THREE.Vector3;
    /** Color of the active floor slabs */
    activeColor: number;
    /** Opacity of the active floor slabs */
    activeOpacity: number;
    /** Wall color for active floor */
    wallColor: number;
    /** Wall opacity for active floor */
    wallOpacity: number;
    /** Color of the pedestal base plate */
    pedestalColor: number;
    /** Color of the glowing rim on the pedestal */
    pedestalBorderColor: number;
    /** Color of the player 3D marker */
    playerMarkerColor: number;
    /** How the active floor is drawn */
    displayMode: MinimapDisplayMode;
    mapType: MinimapMapType;
    /** Wireframe line color and opacity (room display modes) */
    wireColor: number;
    wireOpacity: number;
    /** Slab and wall color of the rooms next to the player's (roomAndNeighbours mode) */
    neighbourColor: number;
    /** Stairs of the active floor: going up from it, going down from it, dead-ended climb */
    stairUpColor: number;
    stairDownColor: number;
    stairUnknownColor: number;
}

export const DEFAULT_MINIMAP_3D_CONFIG: Minimap3DConfig = {
    targetSize: 0.14,
    slabHeight: 0.05,
    slabGapRatio: 0.04,
    showGrid: false,
    wallHeight: 1.0, // half a storey: tall enough to read the rooms, low enough to see into them from above
    wristOffset: new THREE.Vector3(-0.22, -0.18, -0.55),
    wristRotation: new THREE.Euler(THREE.MathUtils.degToRad(55), THREE.MathUtils.degToRad(20), 0),
    wristTiltAngle: THREE.MathUtils.degToRad(55),
    handOffset: new THREE.Vector3(0, 0.07, -0.05),
    // Negative pitch: a relaxed hand holds the controller pitched up, which alone tilts the maquette towards the eyes
    // and flattens it into a top view. This tips it back forward so it sits about level in that rest pose, walls in perspective
    handRotation: new THREE.Euler(THREE.MathUtils.degToRad(-20), 0, 0),
    handZoomScale: 2.5,
    handZoomOffset: new THREE.Vector3(0, 0.14, -0.12),
    activeColor: 0x00f0ff,
    activeOpacity: 0.85,
    wallColor: 0xd0f0ff,
    wallOpacity: 0.55,
    pedestalColor: 0x07111c,
    pedestalBorderColor: 0x00f0ff,
    playerMarkerColor: 0xff3344,
    displayMode: 'solid',
    mapType: 'classic',
    wireColor: 0x7fe8ff,
    wireOpacity: 0.45,
    neighbourColor: 0x2f7fd0,
    stairUpColor: 0xffb43c,
    stairDownColor: 0xff783c,
    stairUnknownColor: 0x969696,
};

// Stair direction arrow size (maquette metres) and its gap above the flight
const STAIR_ARROW_RADIUS = 0.0022;
const STAIR_ARROW_HEIGHT = 0.0055;
const STAIR_ARROW_GAP = 0.002;
// Shade of a stair block's sides relative to its top, so the steps read without lighting
const STAIR_SIDE_SHADE = 0.6;
// Shade of the deepest tile of a flight going down, relative to its top: it reads as sinking away
const STAIR_DEEP_SHADE = 0.45;

// Exploded view (pointing at the maquette): every floor shown, spread this far apart (maquette metres, before zoom),
// the whole stack no taller than EXPLODE_HEIGHT_MAX
const EXPLODE_STEP_MAX = 0.035;
const EXPLODE_HEIGHT_MAX = 0.15;

const BUILDING_SLAB_OPACITY = 0.95;
const BUILDING_WALL_OPACITY = 0.8;
const BUILDING_WIRE_OPACITY = 0.4;
const BUILDING_ROOM_WIRE_OPACITY = 0.15;
const BUILDING_HEIGHT_MAX = 0.2;

export type UpperFloorsMode = 'dim' | 'hide';

export type MinimapMount = 'head' | 'hand';

export interface Floor3D {
    id: number;
    floorY: number;
    ceilingY: number;
    group: THREE.Group;
    slabsMesh: THREE.Mesh;
    wallsMesh: THREE.Mesh;
    wallEdgesMesh?: THREE.LineSegments;
    /** Floor outline, wall bottoms, wall tops and wall corners as lines (room display modes) */
    wireMesh?: THREE.LineSegments;
    stairs: THREE.Group;
}

export interface VRMinimap3D {
    root: THREE.Group;
    buildingContainer: THREE.Group;
    pedestalGroup: THREE.Group;
    playerMarker: THREE.Group;
    floors: Floor3D[];
    config: Minimap3DConfig;
    scaleFactor: number;
    update: (playerPos: THREE.Vector3, cameraDir: THREE.Vector3) => void;
    setFloorHighlight: (floorIndex: number, isPreview?: boolean) => void;
    setUpperFloorsMode: (mode: UpperFloorsMode) => void;
    getUpperFloorsMode: () => UpperFloorsMode;
    setDisplayMode: (mode: MinimapDisplayMode) => void;
    getDisplayMode: () => MinimapDisplayMode;
    setMapType: (type: MinimapMapType) => void;
    getMapType: () => MinimapMapType;
    setWristOffset: (x: number, y: number, z: number) => void;
    setWristTilt: (pitchDegrees: number, yawDegrees?: number) => void;
    setTargetSize: (sizeMeters: number) => void;
    rebuild: (sceneMap: SceneMap) => void;
    /**
     * Move the maquette under another parent
     * @param mount 'head': camera HUD pose (wristOffset / wristRotation), 'hand': controller pose (handOffset / handRotation)
     */
    attachTo: (newParent: THREE.Object3D, mount?: MinimapMount) => void;
    /**
     * Zoom of the maquette held in the hand, from its normal size (0) to handZoomScale (1). No effect on the camera HUD
     * @param amount in [0, 1], animate it for a smooth zoom
     */
    setHandZoom: (amount: number) => void;
    /** Turn the maquette about its vertical (radians, + = counter-clockwise seen from above), kept until turned again */
    rotateMap: (deltaRadians: number) => void;
    /** Back to the maquette's original orientation (the model's axes) */
    resetMapRotation: () => void;
    /**
     * Exploded view: the floors spread apart vertically, all of them shown, so any floor can be pointed at
     * @param amount in [0, 1] (0 = only the highlighted floor, as usual), animate it for a smooth opening
     */
    setExplode: (amount: number) => void;
    /** Floor the player is on: in the exploded view it stays drawn in full and carries the player marker */
    setPlayerFloor: (floorIndex: number) => void;
    /**
     * Point of a floor under a ray (pointing at the maquette), null if the ray misses it or the maquette is hidden.
     * The shown floor, or in the exploded view the nearest floor hit (only onlyFloor when given)
     * @return world: the hit on the maquette; model: the matching point of the model, its y on the floor (or sub-level);
     * floorIdx: the floor hit
     */
    pick: (raycaster: THREE.Raycaster, onlyFloor?: number) => { world: THREE.Vector3; model: THREE.Vector3; floorIdx: number } | null;
    /** Target marker on the maquette, at a world point from pick; null hides it */
    setAimMarker: (worldPoint: THREE.Vector3 | null) => void;
    /** Draw the map's cells apart (debug) or the floors as continuous surfaces. Rebuilds the maquette on change */
    setGridVisible: (visible: boolean) => void;
    setVisible: (visible: boolean) => void;
    dispose: () => void;
}

function pushQuad(
    pos: number[], norm: number[], idx: number[],
    p0: number[], p1: number[], p2: number[], p3: number[],
    n: [number, number, number]
) {
    const base = pos.length / 3;
    pos.push(...p0, ...p1, ...p2, ...p3);
    norm.push(...n, ...n, ...n, ...n);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

/** Keeps only some cells of the floor's main walkable grid (e.g. one room's) */
type CellFilter = (r: number, c: number) => boolean;

/**
 * Floor slabs, a box per walkable cell
 * @param slabGapRatio gap between cells, as a fraction of a cell: shows the grid. At 0 the floor is one surface:
 *                     the sides between two walkable cells (inside the slab, seen through its top) aren't drawn
 */
export function buildFloorSlabsGeometry(
    level: FloorLevel,
    sceneBounds: { sceneMinX: number; sceneMinZ: number },
    gridSize: number,
    slabHeight = DEFAULT_MINIMAP_3D_CONFIG.slabHeight,
    slabGapRatio = DEFAULT_MINIMAP_3D_CONFIG.slabGapRatio,
    cellFilter?: CellFilter
): THREE.BufferGeometry {
    const { sceneMinX, sceneMinZ } = sceneBounds;
    const half = (gridSize * (1 - slabGapRatio)) * 0.5;
    const merged = slabGapRatio === 0;
    // Sub-levels have no room ids: a filtered build keeps the main grid only
    const subLayers = cellFilter ? [] : (level.subLevels?.map(s => ({ walkable: s.walkable, y: s.absoluteY })) ?? []);
    const layers = [{ walkable: level.walkable, y: level.floorY }, ...subLayers];
    const pos: number[] = [], norm: number[] = [], idx: number[] = [];

    for (const { walkable, y } of layers) {
        const yTop = y + slabHeight;
        for (let r = 0; r < walkable.length; r++) {
            for (let c = 0; c < (walkable[0]?.length ?? 0); c++) {
                if (!walkable[r]?.[c]) continue;
                if (cellFilter && !cellFilter(r, c)) continue;
                const cx = sceneMinX + (c + 0.5) * gridSize;
                const cz = sceneMinZ + (r + 0.5) * gridSize;
                // merged: on the grid lines, computed the same way by both cells of a side so they share exact
                // vertices (no pinholes between the quads)
                const x0 = merged ? sceneMinX + c * gridSize : cx - half;
                const x1 = merged ? sceneMinX + (c + 1) * gridSize : cx + half;
                const z0 = merged ? sceneMinZ + r * gridSize : cz - half;
                const z1 = merged ? sceneMinZ + (r + 1) * gridSize : cz + half;
                const open = (nr: number, nc: number) => !merged || !walkable[nr]?.[nc];

                pushQuad(pos, norm, idx, [x0, yTop, z0], [x1, yTop, z0], [x1, yTop, z1], [x0, yTop, z1], [0, 1, 0]);
                if (open(r - 1, c)) pushQuad(pos, norm, idx, [x0, y, z0], [x1, y, z0], [x1, yTop, z0], [x0, yTop, z0], [0, 0, -1]);
                if (open(r, c + 1)) pushQuad(pos, norm, idx, [x1, y, z0], [x1, y, z1], [x1, yTop, z1], [x1, yTop, z0], [1, 0, 0]);
                if (open(r + 1, c)) pushQuad(pos, norm, idx, [x1, y, z1], [x0, y, z1], [x0, yTop, z1], [x1, yTop, z1], [0, 0, 1]);
                if (open(r, c - 1)) pushQuad(pos, norm, idx, [x0, y, z1], [x0, y, z0], [x0, yTop, z0], [x0, yTop, z1], [-1, 0, 0]);
            }
        }
    }

    const geo = new THREE.BufferGeometry();
    if (pos.length > 0) {
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
        geo.setIndex(idx);
    }
    return geo;
}

// sideKey: the cell side on the grid lines, 'h r c' from vertex (r, c) to (r, c + 1), 'v r c' from (r, c) to (r + 1, c).
// A wall between two walkable cells is in both cells' masks: same key, drawn once
const WALL_DIRS = [
    { bit: WALL_N, dx0: -0.5, dz0: -0.5, dx1: 0.5, dz1: -0.5, n: [0, 0, -1] as [number, number, number], sideKey: (r: number, c: number) => `h ${r} ${c}` },
    { bit: WALL_E, dx0: 0.5, dz0: -0.5, dx1: 0.5, dz1: 0.5, n: [1, 0, 0] as [number, number, number], sideKey: (r: number, c: number) => `v ${r} ${c + 1}` },
    { bit: WALL_S, dx0: 0.5, dz0: 0.5, dx1: -0.5, dz1: 0.5, n: [0, 0, 1] as [number, number, number], sideKey: (r: number, c: number) => `h ${r + 1} ${c}` },
    { bit: WALL_W, dx0: -0.5, dz0: 0.5, dx1: -0.5, dz1: -0.5, n: [-1, 0, 0] as [number, number, number], sideKey: (r: number, c: number) => `v ${r} ${c}` },
];

// Wall top lines sit this far (model metres) above the wall quads: on the quads' top edge they z-fight with them
const WALL_EDGE_LIFT = 0.02;

/**
 * Wall quads of a floor, one per wall side even when both cells beside it have the wall
 * (two coplanar transparent quads z-fight: the walls flicker)
 * @param drawnSides sides already drawn by another mesh, skipped; the sides drawn here are added to it.
 *                   Lets two meshes (the room and its neighbours) share a wall without both drawing it
 */
export function buildFloorWallsGeometry(
    level: FloorLevel,
    sceneBounds: { sceneMinX: number; sceneMinZ: number },
    gridSize: number,
    slabHeight = DEFAULT_MINIMAP_3D_CONFIG.slabHeight,
    wallHeight = DEFAULT_MINIMAP_3D_CONFIG.wallHeight,
    cellFilter?: CellFilter,
    drawnSides = new Set<string>(),
): THREE.BufferGeometry {
    if (!level.walls?.length) return new THREE.BufferGeometry();
    const { sceneMinX, sceneMinZ } = sceneBounds;
    const yBot = level.floorY + slabHeight, yTop = level.floorY + wallHeight;
    const pos: number[] = [], norm: number[] = [], idx: number[] = [];

    for (let r = 0; r < level.walls.length; r++) {
        for (let c = 0; c < (level.walls[0]?.length ?? 0); c++) {
            const mask = level.walls[r]?.[c] ?? 0;
            if (!mask || !level.walkable[r]?.[c]) continue;
            if (cellFilter && !cellFilter(r, c)) continue;
            const cx = sceneMinX + (c + 0.5) * gridSize;
            const cz = sceneMinZ + (r + 0.5) * gridSize;

            for (const { bit, dx0, dz0, dx1, dz1, n, sideKey } of WALL_DIRS) {
                if (mask & bit) {
                    const key = sideKey(r, c);
                    if (drawnSides.has(key)) continue;
                    drawnSides.add(key);
                    const x0 = cx + dx0 * gridSize, z0 = cz + dz0 * gridSize;
                    const x1 = cx + dx1 * gridSize, z1 = cz + dz1 * gridSize;
                    pushQuad(pos, norm, idx, [x0, yBot, z0], [x1, yBot, z1], [x1, yTop, z1], [x0, yTop, z0], n);
                }
            }
        }
    }

    const geo = new THREE.BufferGeometry();
    if (pos.length > 0) {
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
        geo.setIndex(idx);
    }
    return geo;
}

export function buildFloorWallEdgesGeometry(
    level: FloorLevel,
    sceneBounds: { sceneMinX: number; sceneMinZ: number },
    gridSize: number,
    wallHeight = DEFAULT_MINIMAP_3D_CONFIG.wallHeight
): THREE.BufferGeometry {
    if (!level.walls?.length) return new THREE.BufferGeometry();
    const { sceneMinX, sceneMinZ } = sceneBounds;
    const yTop = level.floorY + wallHeight + WALL_EDGE_LIFT;
    const pos: number[] = [];
    const drawnSides = new Set<string>();

    for (let r = 0; r < level.walls.length; r++) {
        for (let c = 0; c < (level.walls[0]?.length ?? 0); c++) {
            const mask = level.walls[r]?.[c] ?? 0;
            if (!mask || !level.walkable[r]?.[c]) continue;
            const cx = sceneMinX + (c + 0.5) * gridSize;
            const cz = sceneMinZ + (r + 0.5) * gridSize;

            for (const { bit, dx0, dz0, dx1, dz1, sideKey } of WALL_DIRS) {
                if (mask & bit) {
                    const key = sideKey(r, c);
                    if (drawnSides.has(key)) continue;
                    drawnSides.add(key);
                    pos.push(cx + dx0 * gridSize, yTop, cz + dz0 * gridSize, cx + dx1 * gridSize, yTop, cz + dz1 * gridSize);
                }
            }
        }
    }

    const geo = new THREE.BufferGeometry();
    if (pos.length > 0) geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geo;
}

/**
 * Wireframe of a floor: walkable area outline and wall bottoms at slab level, wall tops, and a vertical line at each
 * wall end or corner (not along straight runs, which would draw a fence)
 */
export function buildFloorWireframeGeometry(
    level: FloorLevel,
    sceneBounds: { sceneMinX: number; sceneMinZ: number },
    gridSize: number,
    slabHeight = DEFAULT_MINIMAP_3D_CONFIG.slabHeight,
    wallHeight = DEFAULT_MINIMAP_3D_CONFIG.wallHeight
): THREE.BufferGeometry {
    const { sceneMinX, sceneMinZ } = sceneBounds;
    const rows = level.walkable.length, cols = level.walkable[0]?.length ?? 0;
    const yBot = level.floorY + slabHeight, yTop = level.floorY + wallHeight;
    const isWalkable = (r: number, c: number) => !!level.walkable[r]?.[c];

    // Cell sides on the grid lines: 'h r c' goes from vertex (r, c) to (r, c + 1), 'v r c' from (r, c) to (r + 1, c).
    // Two cells sharing a wall side give the same key
    const wallSides = new Set<string>();
    const outlineSides = new Set<string>();
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            if (!level.walkable[r]?.[c]) continue;
            const mask = level.walls?.[r]?.[c] ?? 0;
            const sides: [bit: number, neighbourWalkable: boolean, key: string][] = [
                [WALL_N, isWalkable(r - 1, c), `h ${r} ${c}`],
                [WALL_S, isWalkable(r + 1, c), `h ${r + 1} ${c}`],
                [WALL_W, isWalkable(r, c - 1), `v ${r} ${c}`],
                [WALL_E, isWalkable(r, c + 1), `v ${r} ${c + 1}`],
            ];
            for (const [bit, neighbourWalkable, key] of sides) {
                if (mask & bit) wallSides.add(key);
                else if (!neighbourWalkable) outlineSides.add(key);
            }
        }
    }

    const vx = (c: number) => sceneMinX + c * gridSize;
    const vz = (r: number) => sceneMinZ + r * gridSize;
    const sideEnds = (key: string): [number, number, number, number] => {
        const [kind, rs, cs] = key.split(' ');
        const r = Number(rs), c = Number(cs);
        return kind === 'h' ? [r, c, r, c + 1] : [r, c, r + 1, c];
    };

    const pos: number[] = [];
    // Wall sides meeting at each grid vertex: dirs bit 1 = along x, bit 2 = along z
    const vertices = new Map<string, { r: number; c: number; dirs: number; count: number }>();
    for (const key of wallSides) {
        const [r0, c0, r1, c1] = sideEnds(key);
        pos.push(vx(c0), yBot, vz(r0), vx(c1), yBot, vz(r1));
        pos.push(vx(c0), yTop, vz(r0), vx(c1), yTop, vz(r1));
        const dir = r0 === r1 ? 1 : 2;
        for (const [r, c] of [[r0, c0], [r1, c1]]) {
            const vertexKey = `${r} ${c}`;
            const vertex = vertices.get(vertexKey) ?? { r, c, dirs: 0, count: 0 };
            vertex.dirs |= dir;
            vertex.count++;
            vertices.set(vertexKey, vertex);
        }
    }
    for (const key of outlineSides) {
        const [r0, c0, r1, c1] = sideEnds(key);
        pos.push(vx(c0), yBot, vz(r0), vx(c1), yBot, vz(r1));
    }
    // Wall end (a single side) or corner (sides along both axes)
    for (const { r, c, dirs, count } of vertices.values()) {
        if (count === 1 || dirs === 3) pos.push(vx(c), yBot, vz(r), vx(c), yTop, vz(r));
    }

    const geo = new THREE.BufferGeometry();
    if (pos.length > 0) geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return geo;
}

/** Where a stair connector leads from a floor, null if it doesn't touch it */
type StairDirection = 'up' | 'down' | 'unknown';

function stairDirection(connector: StairConnector, floorId: number): StairDirection | null {
    if (connector.fromFloorId === floorId) return connector.resolved ? 'up' : 'unknown';
    if (connector.toFloorId === floorId) return 'down';
    return null;
}

/**
 * Stair connector as seen from one of its floors. Climbing from it (up or dead-ended), one block per cell from the
 * floor to the cell's height: the flight rises above the floor. Arriving on it (down), a flat tile per cell: the flight
 * would sink under the base, so the tiles darken with depth instead. Both stand above the floor slabs, the stair cells
 * often being walkable floor cells too
 * @param rises true for a climb from this floor
 * @param color top face color (of the top tile when going down), the sides are darker
 */
export function buildStairGeometry(
    connector: StairConnector,
    floorY: number,
    sceneBounds: { sceneMinX: number; sceneMinZ: number },
    gridSize: number,
    slabHeight: number,
    rises: boolean,
    color: THREE.Color
): THREE.BufferGeometry {
    const { sceneMinX, sceneMinZ } = sceneBounds;
    const tops = new Map<string, number>();
    const depths = new Map<string, number>();
    for (const { r, c, y } of connector.cells) {
        const rise = rises ? Math.max(y - floorY, slabHeight) : 0;
        tops.set(`${r} ${c}`, floorY + rise + 2 * slabHeight);
        depths.set(`${r} ${c}`, Math.max(floorY - y, 0));
    }
    const maxDepth = rises ? 0 : Math.max(...depths.values());

    const sideColor = color.clone().multiplyScalar(STAIR_SIDE_SHADE);
    const topColor = new THREE.Color();
    const pos: number[] = [], norm: number[] = [], col: number[] = [], idx: number[] = [];
    const quad = (p0: number[], p1: number[], p2: number[], p3: number[], n: [number, number, number], quadColor: THREE.Color) => {
        pushQuad(pos, norm, idx, p0, p1, p2, p3, n);
        for (let i = 0; i < 4; i++) col.push(quadColor.r, quadColor.g, quadColor.b);
    };

    for (const [key, yTop] of tops) {
        const [r, c] = key.split(' ').map(Number);
        const x0 = sceneMinX + c * gridSize, x1 = x0 + gridSize;
        const z0 = sceneMinZ + r * gridSize, z1 = z0 + gridSize;
        const shade = maxDepth > 0 ? 1 - (1 - STAIR_DEEP_SHADE) * depths.get(key)! / maxDepth : 1;
        quad([x0, yTop, z0], [x1, yTop, z0], [x1, yTop, z1], [x0, yTop, z1], [0, 1, 0], topColor.copy(color).multiplyScalar(shade));

        // Sides only where the neighbour is lower or not a stair cell: the risers and the flight's outline
        const sides: [dr: number, dc: number, a: number[], b: number[], n: [number, number, number]][] = [
            [-1, 0, [x0, z0], [x1, z0], [0, 0, -1]],
            [0, 1, [x1, z0], [x1, z1], [1, 0, 0]],
            [1, 0, [x1, z1], [x0, z1], [0, 0, 1]],
            [0, -1, [x0, z1], [x0, z0], [-1, 0, 0]],
        ];
        for (const [dr, dc, [ax, az], [bx, bz], n] of sides) {
            const yBot = Math.max(floorY, tops.get(`${r + dr} ${c + dc}`) ?? floorY);
            if (yBot >= yTop) continue;
            quad([ax, yBot, az], [bx, yBot, bz], [bx, yTop, bz], [ax, yTop, az], n, sideColor);
        }
    }

    const geo = new THREE.BufferGeometry();
    if (pos.length > 0) {
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.setIndex(idx);
    }
    return geo;
}

/** Room of the cell under (x, z), or of the nearest room cell within ROOM_SEARCH_CELLS. NO_ROOM if none */
function roomAt(level: FloorLevel, sceneBounds: { sceneMinX: number; sceneMinZ: number }, gridSize: number, x: number, z: number): number {
    if (!level.roomIds?.length) return NO_ROOM;
    const r0 = Math.floor((z - sceneBounds.sceneMinZ) / gridSize);
    const c0 = Math.floor((x - sceneBounds.sceneMinX) / gridSize);
    for (let radius = 0; radius <= ROOM_SEARCH_CELLS; radius++) {
        for (let dr = -radius; dr <= radius; dr++) {
            for (let dc = -radius; dc <= radius; dc++) {
                if (Math.max(Math.abs(dr), Math.abs(dc)) !== radius) continue; // this ring only
                const id = level.roomIds[r0 + dr]?.[c0 + dc];
                if (id !== undefined && id !== NO_ROOM) return id;
            }
        }
    }
    return NO_ROOM;
}

// Doorway cells may belong to no room: a neighbour is reached through at most this many of them
const NEIGHBOUR_GAP_CELLS = 3;

const STEPS = [
    { dr: -1, dc: 0, bit: WALL_N, opposite: WALL_S },
    { dr: 0, dc: 1, bit: WALL_E, opposite: WALL_W },
    { dr: 1, dc: 0, bit: WALL_S, opposite: WALL_N },
    { dr: 0, dc: -1, bit: WALL_W, opposite: WALL_E },
];

/** Rooms reachable from a room without crossing a wall: through a doorway or an open split */
function findRoomNeighbours(level: FloorLevel, roomId: number): Set<number> {
    const { roomIds, walls, walkable } = level;
    const cols = roomIds[0]?.length ?? 0;
    const neighbours = new Set<number>();
    const seen = new Set<number>();
    let frontier: [number, number][] = [];
    for (let r = 0; r < roomIds.length; r++) {
        for (let c = 0; c < cols; c++) {
            if (roomIds[r][c] !== roomId) continue;
            frontier.push([r, c]);
            seen.add(r * cols + c);
        }
    }

    for (let depth = 0; depth <= NEIGHBOUR_GAP_CELLS && frontier.length > 0; depth++) {
        const next: [number, number][] = [];
        for (const [r, c] of frontier) {
            for (const { dr, dc, bit, opposite } of STEPS) {
                const nr = r + dr, nc = c + dc;
                if (nc < 0 || nc >= cols || !walkable[nr]?.[nc]) continue;
                if (((walls[r]?.[c] ?? 0) & bit) || ((walls[nr]?.[nc] ?? 0) & opposite)) continue;
                const key = nr * cols + nc;
                if (seen.has(key)) continue;
                seen.add(key);
                const id = roomIds[nr]?.[nc] ?? NO_ROOM;
                if (id === NO_ROOM) next.push([nr, nc]);
                else neighbours.add(id);
            }
        }
        frontier = next;
    }
    return neighbours;
}

function createPedestal(radius: number, config: Minimap3DConfig) {
    const group = new THREE.Group();
    const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

    const geo = new THREE.CylinderGeometry(radius, radius * 1.03, 0.005, 48);
    const mat = new THREE.MeshBasicMaterial({ color: config.pedestalColor, depthWrite: true, depthTest: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = -0.0025;
    mesh.renderOrder = 1;
    group.add(mesh);
    disposables.push(geo, mat);

    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
        const theta = (i / 48) * Math.PI * 2;
        ringPts.push(new THREE.Vector3(Math.cos(theta) * radius, 0.0006, Math.sin(theta) * radius));
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringMat = new THREE.LineBasicMaterial({ color: config.pedestalBorderColor });
    const ring = new THREE.LineLoop(ringGeo, ringMat);
    ring.renderOrder = 2;
    group.add(ring);
    disposables.push(ringGeo, ringMat);

    const naZ = -radius * 0.92, naSize = 0.007;
    const arrowGeo = new THREE.BufferGeometry();
    arrowGeo.setAttribute('position', new THREE.Float32BufferAttribute([
        0, 0.001, naZ - naSize * 1.2,
        naSize * 0.6, 0.001, naZ + naSize * 0.4,
        -naSize * 0.6, 0.001, naZ + naSize * 0.4
    ], 3));
    arrowGeo.setIndex([0, 1, 2]);
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
    arrowMesh.renderOrder = 2;
    group.add(arrowMesh);
    disposables.push(arrowGeo, arrowMat);

    return { group, disposables };
}

function create3DPlayerMarker(config: Minimap3DConfig) {
    const group = new THREE.Group();
    const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

    const coneGeo = new THREE.ConeGeometry(0.003, 0.008, 12).rotateX(-Math.PI / 2).translate(0, 0.003, -0.003);
    const coneMat = new THREE.MeshBasicMaterial({ color: config.playerMarkerColor, depthTest: true });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.renderOrder = 10;
    group.add(cone);
    disposables.push(coneGeo, coneMat);

    const sphereGeo = new THREE.SphereGeometry(0.0018, 10, 10);
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: true });
    const sphere = new THREE.Mesh(sphereGeo, sphereMat);
    sphere.position.y = 0.003;
    sphere.renderOrder = 11;
    group.add(sphere);
    disposables.push(sphereGeo, sphereMat);

    const ringGeo = new THREE.RingGeometry(0.0028, 0.0055, 18).rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: config.playerMarkerColor, transparent: true, opacity: 0.85, depthTest: true, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.0006;
    ring.renderOrder = 9;
    group.add(ring);
    disposables.push(ringGeo, ringMat);

    const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.001, 0), new THREE.Vector3(0, 0.016, 0)]);
    const beamMat = new THREE.LineBasicMaterial({ color: config.playerMarkerColor, transparent: true, opacity: 0.85, depthTest: true });
    const beam = new THREE.Line(beamGeo, beamMat);
    beam.renderOrder = 12;
    group.add(beam);
    disposables.push(beamGeo, beamMat);

    return { group, disposables };
}

/** The object and all its ancestors are visible */
function isShown(object: THREE.Object3D): boolean {
    for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
    return true;
}

export function createVRMinimap3D(
    parent: THREE.Object3D,
    map: SceneMap,
    userConfig?: Partial<Minimap3DConfig>
): VRMinimap3D {
    const config: Minimap3DConfig = { ...DEFAULT_MINIMAP_3D_CONFIG, ...userConfig };
    const root = new THREE.Group();
    root.name = 'vr-minimap-3d-root';
    root.position.copy(config.wristOffset);
    root.rotation.copy(config.wristRotation);
    parent.add(root);
    let mount: MinimapMount = 'head';
    let handZoom = 0;

    const buildingContainer = new THREE.Group();
    const pedestalGroup = new THREE.Group();
    let playerMarker: THREE.Group = new THREE.Group();
    // Turns the whole maquette (pedestal, building, player marker) about its vertical, set by the player and kept
    // across rebuilds and mounts. The pick and the aim marker go through world matrices: they follow it
    const spinGroup = new THREE.Group();
    spinGroup.name = 'vr-minimap-3d-spin';
    spinGroup.add(pedestalGroup, buildingContainer);
    root.add(spinGroup);

    // Where the right controller points on the maquette (minimap navigation). In root space: its size doesn't
    // depend on the building's scale. Drawn over the maquette
    const AIM_MARKER_RADIUS = 0.005; // m, before zoom
    const aimMarker = new THREE.Group();
    aimMarker.name = 'minimap-aim-marker';
    const aimRingMat = new THREE.MeshBasicMaterial({ color: 0xffee44, transparent: true, depthTest: false, side: THREE.DoubleSide });
    const aimRing = new THREE.Mesh(new THREE.RingGeometry(AIM_MARKER_RADIUS * 0.6, AIM_MARKER_RADIUS, 24), aimRingMat);
    aimRing.rotation.x = -Math.PI / 2;
    const aimDot = new THREE.Mesh(new THREE.CircleGeometry(AIM_MARKER_RADIUS * 0.25, 12), aimRingMat);
    aimDot.rotation.x = -Math.PI / 2;
    aimRing.renderOrder = aimDot.renderOrder = 20;
    aimMarker.add(aimRing, aimDot);
    aimMarker.visible = false;
    root.add(aimMarker);
    const pickHits: THREE.Intersection[] = [];

    const slabMat = new THREE.MeshBasicMaterial({ color: config.activeColor, transparent: true, opacity: config.activeOpacity, side: THREE.DoubleSide });
    const previewSlabMat = new THREE.MeshBasicMaterial({ color: 0xffb800, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
    const wallMat = new THREE.MeshBasicMaterial({ color: config.wallColor, transparent: true, opacity: config.wallOpacity, side: THREE.DoubleSide });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x99ffff, transparent: true, opacity: 0.95 });
    const previewEdgeMat = new THREE.LineBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95 });
    // Exploded view: the floors neither pointed at nor the player's
    const otherSlabMat = new THREE.MeshBasicMaterial({ color: config.activeColor, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false });
    const wireMat = new THREE.LineBasicMaterial({ color: config.wireColor, transparent: true, opacity: config.wireOpacity, depthWrite: false });
    const roomSlabMat = new THREE.MeshBasicMaterial({ color: config.activeColor, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    const roomWallMat = new THREE.MeshBasicMaterial({ color: config.wallColor, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
    const neighbourSlabMat = new THREE.MeshBasicMaterial({ color: config.neighbourColor, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
    const neighbourWallMat = new THREE.MeshBasicMaterial({ color: config.neighbourColor, transparent: true, opacity: 0.3, side: THREE.DoubleSide });
    const stairMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
    const stairColors: Record<StairDirection, number> = { up: config.stairUpColor, down: config.stairDownColor, unknown: config.stairUnknownColor };
    // White: a stair-colored arrow over a flight going down, seen from above, is lost in it
    const stairArrowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const buildingSlabMat = new THREE.MeshBasicMaterial({ color: config.activeColor, transparent: true, opacity: BUILDING_SLAB_OPACITY, side: THREE.DoubleSide });
    const buildingWallMat = new THREE.MeshBasicMaterial({ color: config.wallColor, transparent: true, opacity: BUILDING_WALL_OPACITY, side: THREE.DoubleSide });
    const buildingWireMat = new THREE.LineBasicMaterial({ color: config.wireColor, transparent: true, opacity: BUILDING_WIRE_OPACITY, depthWrite: false });
    const sharedMaterials = [
        slabMat, previewSlabMat, otherSlabMat, wallMat, edgeMat, previewEdgeMat, wireMat, roomSlabMat, roomWallMat, neighbourSlabMat, neighbourWallMat,
        stairMat, stairArrowMat, buildingSlabMat, buildingWallMat, buildingWireMat,
    ];

    let dynamicDisposables: (THREE.BufferGeometry | THREE.Material)[] = [];
    let floors: Floor3D[] = [];
    let scaleFactor = 1, currentHighlightIdx = 0, currentIsPreview = false;
    let centerX = 0, centerZ = 0, minY = 0, pedestalRadius = 0.08;
    let currentMap: SceneMap = map;
    let explode = 0, playerFloorIdx = 0;
    let buildingScale = 1;
    // Exploded view: each floor's place in the stack, lowest first (floor indices may not follow the heights)
    let floorRanks: number[] = [];

    // Room display modes: the player's room (and its neighbours) drawn solid over the wireframe, rebuilt on room change
    const roomHighlight = new THREE.Group();
    let roomHighlightGeometries: THREE.BufferGeometry[] = [];
    let currentRoomId = NO_ROOM;
    let highlightedKey = '';

    function slabGap(): number {
        return config.showGrid ? config.slabGapRatio : 0;
    }

    function isRoomMode(): boolean {
        return config.displayMode !== 'solid' && !currentIsPreview && explode === 0;
    }

    function isBuilding(): boolean {
        return config.mapType === 'building';
    }

    /** Exploded view: how high a floor is raised, maquette metres (root space) */
    function floorLift(idx: number, amount = explode): number {
        const n = floors.length;
        if (n < 2 || amount === 0) return 0;
        return amount * (floorRanks[idx] ?? idx) * Math.min(EXPLODE_STEP_MAX, EXPLODE_HEIGHT_MAX / (n - 1));
    }

    function buildingHeight(idx: number): number {
        return ((floors[idx]?.floorY ?? minY) - minY) * buildingScale * scaleFactor;
    }

    function clearRoomHighlight() {
        for (const geo of roomHighlightGeometries) geo.dispose();
        roomHighlightGeometries = [];
        roomHighlight.clear();
        roomHighlight.removeFromParent();
    }

    function addRoomHighlight(geo: THREE.BufferGeometry, material: THREE.Material, renderOrder: number) {
        roomHighlightGeometries.push(geo);
        if (!geo.attributes.position) return;
        const mesh = new THREE.Mesh(geo, material);
        mesh.renderOrder = renderOrder;
        roomHighlight.add(mesh);
    }

    function updateRoomHighlight() {
        const key = isRoomMode() && currentRoomId !== NO_ROOM ? `${currentHighlightIdx} ${currentRoomId} ${config.displayMode}` : '';
        if (key === highlightedKey) return;
        highlightedKey = key;
        clearRoomHighlight();
        const level = currentMap.levels[currentHighlightIdx];
        const floor = floors[currentHighlightIdx];
        if (!key || !level || !floor) return;

        const { sceneBounds, gridSize } = currentMap;
        const roomId = currentRoomId;
        const inRoom = (r: number, c: number) => level.roomIds[r]?.[c] === roomId;
        addRoomHighlight(buildFloorSlabsGeometry(level, sceneBounds, gridSize, config.slabHeight, slabGap(), inRoom), roomSlabMat, 5);
        const roomWallSides = new Set<string>(); // a wall between the room and a neighbour is the room's
        addRoomHighlight(buildFloorWallsGeometry(level, sceneBounds, gridSize, config.slabHeight, config.wallHeight, inRoom, roomWallSides), roomWallMat, 6);

        if (config.displayMode === 'roomAndNeighbours') {
            const neighbours = findRoomNeighbours(level, roomId);
            if (neighbours.size > 0) {
                const inNeighbour = (r: number, c: number) => neighbours.has(level.roomIds[r]?.[c] ?? NO_ROOM);
                addRoomHighlight(buildFloorSlabsGeometry(level, sceneBounds, gridSize, config.slabHeight, slabGap(), inNeighbour), neighbourSlabMat, 4);
                addRoomHighlight(buildFloorWallsGeometry(level, sceneBounds, gridSize, config.slabHeight, config.wallHeight, inNeighbour, roomWallSides), neighbourWallMat, 5);
            }
        }
        floor.group.add(roomHighlight);
    }

    /**
     * Stairs of a floor, shown in every display mode: the flights and an arrow above each one pointing where it leads
     * (none for a dead-ended climb)
     */
    function buildFloorStairs(sceneMap: SceneMap, level: FloorLevel): THREE.Group {
        const group = new THREE.Group();
        const arrowGeos = {
            up: new THREE.ConeGeometry(STAIR_ARROW_RADIUS / scaleFactor, STAIR_ARROW_HEIGHT / scaleFactor, 12),
            down: new THREE.ConeGeometry(STAIR_ARROW_RADIUS / scaleFactor, STAIR_ARROW_HEIGHT / scaleFactor, 12).rotateX(Math.PI),
        };
        dynamicDisposables.push(arrowGeos.up, arrowGeos.down);
        const arrowHalf = STAIR_ARROW_HEIGHT / scaleFactor / 2;
        const arrowGap = STAIR_ARROW_GAP / scaleFactor;

        for (const connector of sceneMap.connectors ?? []) {
            const direction = stairDirection(connector, level.id);
            if (!direction || connector.cells.length === 0) continue;
            const rises = direction !== 'down';
            const geo = buildStairGeometry(
                connector, level.floorY, sceneMap.sceneBounds, sceneMap.gridSize, config.slabHeight, rises, new THREE.Color(stairColors[direction]),
            );
            dynamicDisposables.push(geo);
            if (!geo.attributes.position) continue;
            const flight = new THREE.Mesh(geo, stairMat);
            flight.renderOrder = 8;
            group.add(flight);

            if (direction === 'unknown') continue;
            geo.computeBoundingBox();
            const { min, max } = geo.boundingBox!;
            const arrow = new THREE.Mesh(arrowGeos[direction], stairArrowMat);
            arrow.position.set((min.x + max.x) / 2, max.y + arrowGap + arrowHalf, (min.z + max.z) / 2);
            arrow.renderOrder = 8;
            group.add(arrow);
        }
        return group;
    }

    function buildModel(sceneMap: SceneMap) {
        currentMap = sceneMap;
        for (const item of dynamicDisposables) item.dispose();
        dynamicDisposables = [];
        clearRoomHighlight();
        currentRoomId = NO_ROOM;
        highlightedKey = '';
        floors = [];
        buildingContainer.clear();
        pedestalGroup.clear();
        if (playerMarker.parent) playerMarker.parent.remove(playerMarker);

        const { minX, maxX, minZ, maxZ } = sceneMap.bounds;
        const sizeX = maxX - minX, sizeZ = maxZ - minZ;
        const maxDim = Math.max(sizeX, sizeZ, 1);
        scaleFactor = config.targetSize / maxDim;

        centerX = (minX + maxX) * 0.5;
        centerZ = (minZ + maxZ) * 0.5;
        minY = sceneMap.levels.length > 0 ? Math.min(...sceneMap.levels.map(l => l.floorY)) : 0;
        const maxY = sceneMap.levels.length > 0 ? Math.max(...sceneMap.levels.map(l => l.floorY)) : 0;
        const stackHeight = (maxY - minY) * scaleFactor;
        buildingScale = stackHeight > BUILDING_HEIGHT_MAX ? BUILDING_HEIGHT_MAX / stackHeight : 1;

        buildingContainer.scale.setScalar(scaleFactor);
        buildingContainer.position.set(-centerX * scaleFactor, -minY * scaleFactor + 0.002, -centerZ * scaleFactor);

        pedestalRadius = Math.max(sizeX, sizeZ) * scaleFactor * 0.55 + 0.015;
        const { group: pedGroup, disposables: pedDisposables } = createPedestal(pedestalRadius, config);
        pedestalGroup.add(pedGroup);
        dynamicDisposables.push(...pedDisposables);

        sceneMap.levels.forEach((level) => {
            const floorGroup = new THREE.Group();
            const slabGeo = buildFloorSlabsGeometry(level, sceneMap.sceneBounds, sceneMap.gridSize, config.slabHeight, slabGap());
            const slabMesh = new THREE.Mesh(slabGeo, slabMat);
            slabMesh.renderOrder = 5;
            floorGroup.add(slabMesh);
            dynamicDisposables.push(slabGeo);

            const wallGeo = buildFloorWallsGeometry(level, sceneMap.sceneBounds, sceneMap.gridSize, config.slabHeight, config.wallHeight);
            const wallMesh = new THREE.Mesh(wallGeo, wallMat);
            wallMesh.renderOrder = 6;
            floorGroup.add(wallMesh);
            dynamicDisposables.push(wallGeo);

            const edgesGeo = buildFloorWallEdgesGeometry(level, sceneMap.sceneBounds, sceneMap.gridSize, config.wallHeight);
            let wallEdgesMesh: THREE.LineSegments | undefined;
            if (edgesGeo.attributes.position && edgesGeo.attributes.position.count > 0) {
                wallEdgesMesh = new THREE.LineSegments(edgesGeo, edgeMat);
                wallEdgesMesh.renderOrder = 7;
                floorGroup.add(wallEdgesMesh);
                dynamicDisposables.push(edgesGeo);
            }

            const wireGeo = buildFloorWireframeGeometry(level, sceneMap.sceneBounds, sceneMap.gridSize, config.slabHeight, config.wallHeight);
            let wireMesh: THREE.LineSegments | undefined;
            dynamicDisposables.push(wireGeo);
            if (wireGeo.attributes.position) {
                wireMesh = new THREE.LineSegments(wireGeo, wireMat);
                wireMesh.renderOrder = 3;
                floorGroup.add(wireMesh);
            }

            const stairs = buildFloorStairs(sceneMap, level);
            floorGroup.add(stairs);

            buildingContainer.add(floorGroup);
            floors.push({ id: level.id, floorY: level.floorY, ceilingY: level.ceilingY, group: floorGroup, slabsMesh: slabMesh, wallsMesh: wallMesh, wallEdgesMesh, wireMesh, stairs });
        });

        const byHeight = floors.map((_, idx) => idx).sort((a, b) => floors[a].floorY - floors[b].floorY);
        floorRanks = [];
        byHeight.forEach((idx, rank) => { floorRanks[idx] = rank; });

        const { group: markerGroup, disposables: markerDisposables } = create3DPlayerMarker(config);
        playerMarker = markerGroup;
        spinGroup.add(playerMarker);
        dynamicDisposables.push(...markerDisposables);

        applyFloorStyling();
    }

    function applyFloorStyling() {
        // A previewed floor is not the player's: no room to highlight, drawn solid
        const roomMode = isRoomMode();
        const exploded = explode > 0;
        const building = isBuilding() && !exploded;
        buildingWireMat.opacity = roomMode ? BUILDING_ROOM_WIRE_OPACITY : BUILDING_WIRE_OPACITY;
        floors.forEach((f, idx) => {
            const isActive = idx === currentHighlightIdx;
            f.wallsMesh.material = building && isActive ? buildingWallMat : wallMat;
            if (f.wireMesh) {
                const outline = building && !isActive;
                f.wireMesh.material = outline ? buildingWireMat : wireMat;
                f.wireMesh.renderOrder = outline ? 9 : 3;
            }
            f.stairs.visible = exploded || isActive;
            if (exploded) {
                // Every floor: the pointed one and the player's in full, the others faint outlines
                const isTarget = isActive && currentIsPreview;
                const detailed = isActive || idx === playerFloorIdx;
                f.group.visible = true;
                f.slabsMesh.material = isTarget ? previewSlabMat : detailed ? slabMat : otherSlabMat;
                f.slabsMesh.visible = true;
                f.wallsMesh.visible = detailed;
                if (f.wallEdgesMesh) {
                    f.wallEdgesMesh.material = isTarget ? previewEdgeMat : edgeMat;
                    f.wallEdgesMesh.visible = detailed;
                }
                if (f.wireMesh) f.wireMesh.visible = !detailed;
                return;
            }
            if (isActive) {
                f.group.visible = true;
                f.slabsMesh.material = currentIsPreview ? previewSlabMat : building ? buildingSlabMat : slabMat;
                if (f.wallEdgesMesh) f.wallEdgesMesh.material = currentIsPreview ? previewEdgeMat : edgeMat;
            } else {
                f.group.visible = building;
            }
            const wireOnly = roomMode || !isActive;
            f.slabsMesh.visible = !wireOnly;
            f.wallsMesh.visible = !wireOnly;
            if (f.wallEdgesMesh) f.wallEdgesMesh.visible = !wireOnly;
            if (f.wireMesh) f.wireMesh.visible = wireOnly;
        });
        applyFloorPositions();
        updateRoomHighlight();
    }

    /**
     * Height of each floor in the maquette: the shown floor on the pedestal (a previewed one a bit above),
     * or in the exploded view every floor at its place in the stack
     */
    function applyFloorPositions() {
        floors.forEach((f, idx) => {
            const base = -(f.floorY - minY);
            if (isBuilding()) {
                const rest = (buildingScale - 1) * (f.floorY - minY);
                f.group.position.y = THREE.MathUtils.lerp(rest, base + floorLift(idx, 1) / scaleFactor, explode);
            } else if (explode > 0) f.group.position.y = base + floorLift(idx) / scaleFactor;
            else if (idx === currentHighlightIdx) f.group.position.y = base + (currentIsPreview ? 0.008 / scaleFactor : 0);
            else f.group.position.y = 0;
        });
    }

    buildModel(map);

    const flatDir = new THREE.Vector3();

    const instance: VRMinimap3D = {
        root,
        buildingContainer,
        pedestalGroup,
        playerMarker,
        floors,
        config,
        scaleFactor,

        update: (playerPos: THREE.Vector3, cameraDir: THREE.Vector3) => {
            if (!playerMarker) return;
            const localX = (playerPos.x - centerX) * scaleFactor;
            const localZ = (playerPos.z - centerZ) * scaleFactor;
            const lift = isBuilding() ? THREE.MathUtils.lerp(buildingHeight(playerFloorIdx), floorLift(playerFloorIdx, 1), explode)
                : explode > 0 ? floorLift(playerFloorIdx) : currentIsPreview ? 0.008 : 0;
            const localY = lift + 0.003;

            const dist = Math.hypot(localX, localZ);
            const maxR = pedestalRadius * 0.93;
            if (dist > maxR && dist > 0.001) {
                const ratio = maxR / dist;
                playerMarker.position.set(localX * ratio, localY, localZ * ratio);
            } else {
                playerMarker.position.set(localX, localY, localZ);
            }

            // The maquette's axes are the model's (world) axes: turn the cone (tip on local -Z) about the base's
            // vertical to the gaze heading. lookAt would take a world point and tilt the cone out of the base
            flatDir.set(cameraDir.x, 0, cameraDir.z);
            if (flatDir.lengthSq() > 1e-6) playerMarker.rotation.set(0, Math.atan2(-flatDir.x, -flatDir.z), 0);

            // Off any room (doorway, wall footprint) the last room stays highlighted
            const level = currentMap.levels[currentHighlightIdx];
            if (isRoomMode() && level) {
                const roomId = roomAt(level, currentMap.sceneBounds, currentMap.gridSize, playerPos.x, playerPos.z);
                if (roomId !== NO_ROOM && roomId !== currentRoomId) {
                    currentRoomId = roomId;
                    updateRoomHighlight();
                }
            }
        },

        setFloorHighlight: (floorIndex: number, isPreview = false) => {
            if (currentHighlightIdx === floorIndex && currentIsPreview === isPreview) return;
            const nextIdx = Math.max(0, Math.min(floors.length - 1, floorIndex));
            if (nextIdx !== currentHighlightIdx) currentRoomId = NO_ROOM; // room ids are per floor
            currentHighlightIdx = nextIdx;
            currentIsPreview = isPreview;
            applyFloorStyling();
        },

        setUpperFloorsMode: () => {},
        getUpperFloorsMode: () => 'hide',

        setDisplayMode: (mode: MinimapDisplayMode) => {
            if (config.displayMode === mode) return;
            config.displayMode = mode;
            applyFloorStyling();
        },

        getDisplayMode: () => config.displayMode,

        setMapType: (type: MinimapMapType) => {
            if (config.mapType === type) return;
            config.mapType = type;
            applyFloorStyling();
        },

        getMapType: () => config.mapType,

        setWristOffset: (x: number, y: number, z: number) => {
            config.wristOffset.set(x, y, z);
            if (mount === 'head') root.position.copy(config.wristOffset);
        },

        setWristTilt: (pitchDegrees: number, yawDegrees?: number) => {
            const pitchRad = THREE.MathUtils.degToRad(pitchDegrees);
            const yawRad = yawDegrees !== undefined ? THREE.MathUtils.degToRad(yawDegrees) : config.wristRotation.y;
            config.wristRotation.set(pitchRad, yawRad, 0);
            config.wristTiltAngle = pitchRad;
            if (mount === 'head') root.rotation.copy(config.wristRotation);
        },

        setTargetSize: (sizeMeters: number) => {
            if (Math.abs(config.targetSize - sizeMeters) < 0.001) return;
            config.targetSize = sizeMeters;
            buildModel(currentMap);
            instance.scaleFactor = scaleFactor;
        },

        rebuild: (sceneMap: SceneMap) => {
            buildModel(sceneMap);
            instance.scaleFactor = scaleFactor;
        },

        attachTo: (newParent: THREE.Object3D, newMount: MinimapMount = 'head') => {
            if (root.parent) root.parent.remove(root);
            newParent.add(root);
            mount = newMount;
            root.position.copy(mount === 'hand' ? config.handOffset : config.wristOffset);
            root.rotation.copy(mount === 'hand' ? config.handRotation : config.wristRotation);
            root.scale.setScalar(1);
            handZoom = 0;
        },

        setExplode: (amount: number) => {
            const next = THREE.MathUtils.clamp(amount, 0, 1);
            if (next === explode) return;
            const styleChanges = (next > 0) !== (explode > 0);
            explode = next;
            if (styleChanges) applyFloorStyling();
            else applyFloorPositions();
        },

        setPlayerFloor: (floorIndex: number) => {
            if (floorIndex === playerFloorIdx) return;
            playerFloorIdx = floorIndex;
            if (explode > 0) applyFloorStyling();
        },

        pick: (raycaster: THREE.Raycaster, onlyFloor?: number) => {
            if (!isShown(root)) return null;
            const candidates = explode === 0 ? [currentHighlightIdx]
                : onlyFloor !== undefined ? [onlyFloor]
                    : floors.map((_, idx) => idx);
            buildingContainer.updateWorldMatrix(true, true);
            pickHits.length = 0;
            // the slabs of the whole floor, even hidden in the room display modes (raycasting ignores visibility)
            for (const idx of candidates) floors[idx]?.slabsMesh.raycast(raycaster, pickHits);
            pickHits.sort((a, b) => a.distance - b.distance);
            const hit = pickHits.find(h => (h.face?.normal.y ?? 0) > 0.5); // a slab's top, not its side
            if (!hit) return null;
            const floorIdx = floors.findIndex(f => f.slabsMesh === hit.object);
            const floor = floors[floorIdx];
            if (!floor) return null;
            const model = floor.slabsMesh.worldToLocal(hit.point.clone());
            model.y -= config.slabHeight;
            return { world: hit.point.clone(), model, floorIdx };
        },

        setAimMarker: (worldPoint: THREE.Vector3 | null) => {
            aimMarker.visible = !!worldPoint;
            if (!worldPoint) return;
            root.updateWorldMatrix(true, false);
            aimMarker.position.copy(root.worldToLocal(worldPoint.clone()));
            aimMarker.position.y += 0.001; // just over the slab
        },

        setGridVisible: (visible: boolean) => {
            if (config.showGrid === visible) return;
            config.showGrid = visible;
            buildModel(currentMap);
        },

        setHandZoom: (amount: number) => {
            if (mount !== 'hand' || amount === handZoom) return;
            handZoom = amount;
            root.position.lerpVectors(config.handOffset, config.handZoomOffset, amount);
            root.scale.setScalar(THREE.MathUtils.lerp(1, config.handZoomScale, amount));
        },

        rotateMap: (deltaRadians: number) => {
            spinGroup.rotation.y = (spinGroup.rotation.y + deltaRadians) % (Math.PI * 2);
        },

        resetMapRotation: () => {
            spinGroup.rotation.y = 0;
        },

        setVisible: (visible: boolean) => {
            root.visible = visible;
        },

        dispose: () => {
            clearRoomHighlight();
            for (const item of dynamicDisposables) item.dispose();
            for (const mat of sharedMaterials) mat.dispose();
            aimRing.geometry.dispose();
            aimDot.geometry.dispose();
            aimRingMat.dispose();
            if (root.parent) root.parent.remove(root);
        },
    };

    return instance;
}
