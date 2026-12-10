import * as THREE from 'three';
import { ensureBoundsTrees, collectRayTargets, castDown, castUp } from './minimapBuilder.js';

// Coarse pre-scan: one downward ray per column, a few thousand at most so it stays under a second or so
const PRESCAN_MAX_RAYS = 10_000;

const CANDIDATE_UNITS = [
    { unit: 'mm', scale: 0.001 },
    { unit: 'cm', scale: 0.01 },
    { unit: 'in', scale: 0.0254 },
    { unit: 'ft', scale: 0.3048 },
    { unit: 'm', scale: 1 },
] as const;

export type DetectedUnit = typeof CANDIDATE_UNITS[number]['unit'];

const MIN_MODEL_HEIGHT = 1.8;
const MAX_MODEL_SIZE = 500;

const MIN_ROOM_HEIGHT = 1.8;
const MAX_ROOM_HEIGHT = 4;
const MIN_HEADROOM_SHARE_OF_HEIGHT = 0.002;
const MIN_HEADROOMS = 200;
const MIN_ROOM_SHARE = 0.05;

const TUBE_DIAMETER = 0.0483;
const MIN_TUBES = 100;
const TUBE_MIN_ROUNDNESS = 0.85;
const TUBE_MIN_ELONGATION = 8;
const LIFT_HEIGHT = 2.0;
const MODE_BIN = 0.02;

// Floor levels are the Y slices where many columns have an upward surface. Measured in auto-scale units
// (see glbLoader.ts), within a factor ~3 of metres for the units handled here
const LEVEL_BIN = 0.02;
const LEVEL_SUPPRESS = 0.5; // a level hides weaker ones closer than this: furniture tops, slab thickness
const LEVEL_MIN_COVERAGE = 0.3; // relative to the most covered level: under it, furniture or a mezzanine, not a floor

// Storey height (m) of a real building
const MIN_STOREY_HEIGHT = 1.8;
const MAX_STOREY_HEIGHT = 6;

// Units the power of 10 auto-scale can't express. Their storey heights in raw units don't overlap
// (inches: 71 to 236, feet: 5.9 to 19.7), so at most one of them fits
const IMPERIAL_UNITS = [
    { unit: 'in', scale: 0.0254 },
    { unit: 'ft', scale: 0.3048 },
] as const;

const YIELD_EVERY_MS = 30;

/**
 * @typedef ScaleDetection
 * @prop scale scale to apply to the model's raw coordinates
 * @prop storeyHeight median storey height (m) at that scale, null when the model has a single floor level
 * @prop levels floor levels found by the pre-scan
 * @prop rays rays cast by the pre-scan
 */
export interface ScaleDetection {
    scale: number;
    unit: DetectedUnit | null;
    method: 'room height' | 'tube diameter' | 'lift height' | 'storey height' | 'auto-scale';
    roomShare: number | null;
    storeyHeight: number | null;
    levels: number;
    rays: number;
}

/**
 * Fix the power of 10 auto-scale of models in inches or feet, which it can't express (×0.01 instead of ×0.0254,
 * ×0.1 instead of ×0.3048): their storeys come out 2.5 to 3 times too low.
 * The storey height is the gap between the model's floor levels, found by a coarse pre-scan
 * @param model loaded model, at its auto-scale
 * @param autoScale the power of 10 auto-scale applied to it
 * @param normalThreshold same floor normal threshold as the build
 * @param onProgress Called with progress in [0, 1]
 */
export async function detectModelScale(
    model: THREE.Object3D,
    autoScale: number,
    normalThreshold: number,
    onProgress: (progress: number) => void = () => { },
): Promise<ScaleDetection> {
    model.updateMatrixWorld(true);
    const { min, max } = new THREE.Box3().setFromObject(model);
    const sizeX = max.x - min.x;
    const sizeY = max.y - min.y;
    const sizeZ = max.z - min.z;
    const step = Math.sqrt((sizeX * sizeZ) / PRESCAN_MAX_RAYS) || 1;
    const cols = Math.max(1, Math.ceil(sizeX / step));
    const rows = Math.max(1, Math.ceil(sizeZ / step));

    // Built once here, reused by the build
    ensureBoundsTrees(model);
    const targets = collectRayTargets(model);
    const raycaster = new THREE.Raycaster();
    const rayOriginY = max.y + 1;
    raycaster.far = rayOriginY - min.y + 1;
    raycaster.firstHitOnly = false;
    const upRaycaster = new THREE.Raycaster();
    upRaycaster.far = sizeY;
    upRaycaster.firstHitOnly = true;
    const origin = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, 0);

    // Columns with an upward surface in each Y slice, counted once per column
    const binCount = Math.ceil(sizeY / LEVEL_BIN) + 1;
    const columnsPerBin = new Float64Array(binCount);
    const columnBins = new Set<number>();
    const headrooms: number[] = [];
    const minHeadroom = MIN_HEADROOM_SHARE_OF_HEIGHT * sizeY;
    const startAbove = minHeadroom / 2;
    let rays = 0;
    let lastYield = performance.now();

    for (let r = 0; r < rows; r++) {
        if (performance.now() - lastYield > YIELD_EVERY_MS) {
            onProgress(r / rows);
            await new Promise(resolve => setTimeout(resolve, 0));
            lastYield = performance.now();
        }
        for (let c = 0; c < cols; c++) {
            const x = min.x + (c + 0.5) * step;
            const z = min.z + (r + 0.5) * step;
            const ys = castDown(targets, raycaster, origin, down, normalThreshold, x, z, rayOriginY);
            rays++;
            columnBins.clear();
            for (const y of ys) {
                columnBins.add(Math.floor((y - min.y) / LEVEL_BIN));
                const free = castUp(targets, upRaycaster, origin, x, y + startAbove, z);
                rays++;
                if (free !== undefined && free + startAbove > minHeadroom) headrooms.push((free + startAbove) / autoScale);
            }
            for (const bin of columnBins) columnsPerBin[bin]++;
        }
    }
    onProgress(1);

    const levels = findFloorLevels(columnsPerBin).map(bin => min.y + (bin + 0.5) * LEVEL_BIN);
    const gaps = levels.slice(1).map((y, i) => y - levels[i]);
    const storey = gaps.length ? median(gaps) : null;
    const found = { levels: levels.length, rays };

    const rawHeight = sizeY / autoScale;
    const rawSize = Math.max(sizeX, sizeY, sizeZ) / autoScale;
    let best: { unit: DetectedUnit; scale: number; share: number } | null = null;
    if (headrooms.length >= MIN_HEADROOMS) {
        for (const { unit, scale } of CANDIDATE_UNITS) {
            if (rawHeight * scale < MIN_MODEL_HEIGHT || rawSize * scale > MAX_MODEL_SIZE) continue;
            const rooms = headrooms.filter(h => h * scale >= MIN_ROOM_HEIGHT && h * scale <= MAX_ROOM_HEIGHT).length;
            const share = rooms / headrooms.length;
            if (!best || share > best.share) best = { unit, scale, share };
        }
    }
    if (best && best.share >= MIN_ROOM_SHARE) {
        return {
            scale: best.scale, unit: best.unit, method: 'room height', roomShare: best.share,
            storeyHeight: storey === null ? null : storey / autoScale * best.scale, ...found,
        };
    }

    const plausible = (scale: number) => rawHeight * scale >= MIN_MODEL_HEIGHT && rawSize * scale <= MAX_MODEL_SIZE;
    if (!CANDIDATE_UNITS.some(({ scale }) => plausible(scale))) {
        const tube = tubeDiameter(model);
        const tubeScale = tube === null ? null : TUBE_DIAMETER / (tube / autoScale);
        const lift = headrooms.length >= MIN_HEADROOMS ? mostCommon(headrooms) : null;
        const liftScale = lift === null ? null : LIFT_HEIGHT / lift;
        const measured = tubeScale !== null && plausible(tubeScale) ? { scale: tubeScale, method: 'tube diameter' as const }
            : liftScale !== null && plausible(liftScale) ? { scale: liftScale, method: 'lift height' as const }
                : null;
        if (measured) {
            return {
                ...measured, unit: null, roomShare: null,
                storeyHeight: storey === null ? null : storey / autoScale * measured.scale, ...found,
            };
        }
    }

    // Storey height in auto-scale units. A plausible one keeps the auto-scale, and so does a too high one:
    // a hall in metres and a house in feet can't be told apart, the start screen's unit choice settles it
    const autoScaleKept = {
        scale: autoScale, unit: null, method: 'auto-scale', roomShare: null, storeyHeight: storey, ...found,
    } as const;
    if (storey === null || storey >= MIN_STOREY_HEIGHT) return autoScaleKept;

    const rawStorey = storey / autoScale;
    const fit = IMPERIAL_UNITS.find(({ scale }) => {
        const height = rawStorey * scale;
        return height >= MIN_STOREY_HEIGHT && height <= MAX_STOREY_HEIGHT;
    });
    if (!fit) return autoScaleKept;
    return {
        scale: fit.scale, unit: fit.unit, method: 'storey height', roomShare: null,
        storeyHeight: rawStorey * fit.scale, ...found,
    };
}

/**
 * Floor levels: the most covered Y slices, each hiding the weaker ones around it, down to a fraction of the most covered
 * @returns bin indices, bottom up
 */
function findFloorLevels(columnsPerBin: Float64Array): number[] {
    // smoothed over 3 slices: a flat floor straddling two slices still makes one peak
    const smoothed = columnsPerBin.map((_, i) => (columnsPerBin[i - 1] ?? 0) + columnsPerBin[i] + (columnsPerBin[i + 1] ?? 0));
    const byCoverage = [...smoothed.keys()].filter(i => smoothed[i] > 0).sort((a, b) => smoothed[b] - smoothed[a]);
    if (byCoverage.length === 0) return [];

    const minCoverage = LEVEL_MIN_COVERAGE * smoothed[byCoverage[0]];
    const suppressBins = LEVEL_SUPPRESS / LEVEL_BIN;
    const levels: number[] = [];
    for (const bin of byCoverage) {
        if (smoothed[bin] < minCoverage) break;
        if (levels.some(level => Math.abs(level - bin) < suppressBins)) continue;
        levels.push(bin);
    }
    return levels.sort((a, b) => a - b);
}

function mostCommon(values: number[]): number {
    const bins = new Map<number, number>();
    for (const value of values) {
        const bin = Math.round(Math.log10(value) / MODE_BIN);
        bins.set(bin, (bins.get(bin) ?? 0) + 1);
    }
    const [bin] = [...bins].reduce((best, entry) => entry[1] > best[1] ? entry : best);
    const low = 10 ** ((bin - 1.5) * MODE_BIN);
    const high = 10 ** ((bin + 1.5) * MODE_BIN);
    return median(values.filter(v => v >= low && v <= high));
}

function tubeDiameter(model: THREE.Object3D): number | null {
    const widths: number[] = [];
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    model.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const [small, middle, long] = box.setFromObject(object).getSize(size).toArray().sort((a, b) => a - b);
        if (small > 0 && small / middle >= TUBE_MIN_ROUNDNESS && long / middle >= TUBE_MIN_ELONGATION) widths.push(small);
    });
    return widths.length >= MIN_TUBES ? mostCommon(widths) : null;
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
