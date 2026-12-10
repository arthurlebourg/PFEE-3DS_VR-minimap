import { mkdirSync } from 'node:fs';
import * as THREE from 'three';
import { collectRayTargets, castDown } from '../src/minimapBuilder.ts';
import { WALL_N, WALL_E, WALL_S, WALL_W } from '../src/minimap.ts';
import { Image } from './png.mjs';

const MAX_IMAGE_SIZE = 1400;
const MARGIN = { left: 70, top: 50, right: 30, bottom: 50 };
const BAND_BELOW_FLOOR = 0.3;
const LAST_FLOOR_HEIGHT = 3;

const BACKGROUND = [20, 22, 28];
const WALKABLE = [175, 175, 175];
const NOT_WALKABLE = [90, 90, 90];
const BELOW_FLOOR = [70, 90, 170];
const WALL = [0, 0, 0];
const STAIR_COLORS = { matched: [40, 230, 70, 0.7], extra: [230, 50, 230, 0.7], deadEnd: [240, 30, 30, 0.7] };
const ANNOTATION = [255, 255, 255];
const DETECTED_FLOOR = [80, 220, 240];

function heightColor(t) {
    const low = [130, 80, 30];
    const high = [255, 230, 150];
    const x = Math.min(Math.max(t, 0), 1);
    return low.map((v, k) => v + (high[k] - v) * x);
}

export function viewWindow(map) {
    const { sceneMinX, sceneMinZ } = map.sceneBounds;
    const g = map.gridSize;
    const c0 = Math.max(0, Math.floor((map.bounds.minX - sceneMinX) / g));
    const r0 = Math.max(0, Math.floor((map.bounds.minZ - sceneMinZ) / g));
    const c1 = Math.ceil((map.bounds.maxX - sceneMinX) / g);
    const r1 = Math.ceil((map.bounds.maxZ - sceneMinZ) / g);
    const px = Math.max(1, Math.min(4, Math.floor(MAX_IMAGE_SIZE / Math.max(c1 - c0, r1 - r0))));
    return {
        c0, r0, cols: c1 - c0, rows: r1 - r0, px,
        metresPerPixel: g / px,
        x: c => sceneMinX + (c + 0.5) * g,
        z: r => sceneMinZ + (r + 0.5) * g,
        xRange: [sceneMinX + c0 * g, sceneMinX + c1 * g],
        zRange: [sceneMinZ + r0 * g, sceneMinZ + r1 * g],
        toPixelX: x => MARGIN.left + ((x - sceneMinX) / g - c0) * px,
        toPixelZ: z => MARGIN.top + ((z - sceneMinZ) / g - r0) * px,
    };
}

export function sampleSurfaces(scene, map, view) {
    const box = new THREE.Box3().setFromObject(scene);
    const targets = collectRayTargets(scene);
    const raycaster = new THREE.Raycaster();
    raycaster.firstHitOnly = false;
    const rayOriginY = box.max.y + 1;
    raycaster.far = rayOriginY - box.min.y + 1;
    const origin = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, 0);
    const surfaces = new Array(view.rows * view.cols);
    for (let i = 0; i < view.rows; i++) {
        for (let j = 0; j < view.cols; j++) {
            const x = view.x(view.c0 + j);
            const z = view.z(view.r0 + i);
            surfaces[i * view.cols + j] = castDown(targets, raycaster, origin, down, map.config.normalThreshold, x, z, rayOriginY);
        }
    }
    return { surfaces, minY: box.min.y, maxY: box.max.y };
}

function fileName(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function drawGrid(image, toPixelH, toPixelV, hRange, vRange, axes) {
    const [h0, h1] = hRange;
    const [v0, v1] = vRange;
    for (let h = Math.ceil(h0); h <= h1; h++) {
        const major = h % 5 === 0;
        image.line(toPixelH(h), toPixelV(v0), toPixelH(h), toPixelV(v1), [255, 255, 255, major ? 0.22 : 0.07]);
        if (major) image.text(toPixelH(h) - 6, MARGIN.top - 22, h, [200, 200, 200], 2);
    }
    for (let v = Math.ceil(v0); v <= v1; v++) {
        const major = v % 5 === 0;
        image.line(toPixelH(h0), toPixelV(v), toPixelH(h1), toPixelV(v), [255, 255, 255, major ? 0.22 : 0.07]);
        if (major) image.text(6, toPixelV(v) - 7, v, [200, 200, 200], 2);
    }
    image.text(6, MARGIN.top - 44, axes, [150, 150, 150], 2);
}

function drawLegend(image, entries) {
    let x = MARGIN.left;
    const y = image.height - 30;
    for (const [label, color] of entries) {
        image.rect(x, y, x + 14, y + 14, color);
        x = image.text(x + 20, y + 1, label, [200, 200, 200], 2) + 20;
    }
}

function renderProfile(axis, sampled, result, truth, view, path) {
    const along = axis === 'x' ? view.cols : view.rows;
    const bin = view.metresPerPixel;
    const height = Math.ceil((sampled.maxY - sampled.minY) / bin) + 1;
    const counts = new Float32Array(along * height);
    for (let i = 0; i < view.rows; i++) {
        for (let j = 0; j < view.cols; j++) {
            const h = axis === 'x' ? j : i;
            for (const y of sampled.surfaces[i * view.cols + j]) counts[Math.floor((sampled.maxY - y) / bin) * along + h]++;
        }
    }
    const maxCount = counts.reduce((max, count) => Math.max(max, count), 1);
    const image = new Image(MARGIN.left + along * view.px + MARGIN.right, MARGIN.top + height + MARGIN.bottom, BACKGROUND);
    for (let row = 0; row < height; row++) {
        for (let h = 0; h < along; h++) {
            const count = counts[row * along + h];
            if (!count) continue;
            const level = 60 + 195 * (Math.log1p(count) / Math.log1p(maxCount));
            image.rect(MARGIN.left + h * view.px, MARGIN.top + row, MARGIN.left + (h + 1) * view.px, MARGIN.top + row + 1, [level, level, level]);
        }
    }

    const toPixelH = axis === 'x' ? view.toPixelX : z => view.toPixelZ(z) - MARGIN.top + MARGIN.left;
    const toPixelY = y => MARGIN.top + (sampled.maxY - y) / bin;
    const hRange = axis === 'x' ? view.xRange : view.zRange;
    drawGrid(image, toPixelH, toPixelY, hRange, [sampled.minY, sampled.maxY], `${axis} (m) right, y (m) up`);
    result.levels.forEach((level, i) => {
        image.line(toPixelH(hRange[0]), toPixelY(level.y), toPixelH(hRange[1]), toPixelY(level.y), [...DETECTED_FLOOR, 0.8]);
        image.text(MARGIN.left + 4, toPixelY(level.y) - 18, `F${i} ${level.y.toFixed(2)}`, DETECTED_FLOOR, 2);
    });
    for (const [i, floor] of truth.floors.entries()) {
        const y = toPixelY(floor.y);
        for (let h = toPixelH(hRange[0]); h < toPixelH(hRange[1]); h += 12) image.line(h, y, h + 6, y, ANNOTATION, 2);
        image.text(toPixelH(hRange[1]) - 130, y + 4, `GT${i} ${floor.y}`, ANNOTATION, 2);
    }
    image.text(MARGIN.left, image.height - 30, `${truth.name}: side view, detected floors (F), annotated floors (GT)`, [200, 200, 200], 2);
    image.save(path);
}

function renderFloor(map, sampled, result, truth, levelIndex, view, path) {
    const level = map.levels[levelIndex];
    const next = map.levels[levelIndex + 1];
    const low = level.floorY - BAND_BELOW_FLOOR;
    const high = next ? next.floorY - BAND_BELOW_FLOOR : level.floorY + LAST_FLOOR_HEIGHT;
    const tolerance = map.config.voxYThr;
    const { px } = view;
    const image = new Image(MARGIN.left + view.cols * px + MARGIN.right, MARGIN.top + view.rows * px + MARGIN.bottom, BACKGROUND);
    const fillCell = (r, c, color) => {
        const x = MARGIN.left + (c - view.c0) * px;
        const y = MARGIN.top + (r - view.r0) * px;
        image.rect(x, y, x + px, y + px, color);
    };

    for (let i = 0; i < view.rows; i++) {
        for (let j = 0; j < view.cols; j++) {
            let surface = Infinity;
            let under = -Infinity;
            for (const y of sampled.surfaces[i * view.cols + j]) {
                if (y >= level.floorY - tolerance && y < high) surface = Math.min(surface, y);
                else if (y >= low && y < level.floorY - tolerance) under = Math.max(under, y);
            }
            if (surface === Infinity) surface = under;
            if (surface === -Infinity) continue;
            const r = view.r0 + i;
            const c = view.c0 + j;
            const above = surface - level.floorY;
            let color;
            if (Math.abs(above) <= tolerance) color = level.walkable[r]?.[c] ? WALKABLE : NOT_WALKABLE;
            else if (above < 0) color = BELOW_FLOOR;
            else color = heightColor((above - tolerance) / (high - level.floorY - tolerance));
            fillCell(r, c, color);
        }
    }

    for (let i = 0; i < view.rows; i++) {
        for (let j = 0; j < view.cols; j++) {
            const bits = level.walls[view.r0 + i]?.[view.c0 + j];
            if (!bits) continue;
            const x = MARGIN.left + j * px;
            const y = MARGIN.top + i * px;
            if (bits & WALL_N) image.rect(x, y, x + px, y + 1, WALL);
            if (bits & WALL_S) image.rect(x, y + px - 1, x + px, y + px, WALL);
            if (bits & WALL_W) image.rect(x, y, x + 1, y + px, WALL);
            if (bits & WALL_E) image.rect(x + px - 1, y, x + px, y + px, WALL);
        }
    }

    map.connectors.forEach((connector, i) => {
        if (connector.fromFloorId !== level.id) return;
        for (const cell of connector.cells) fillCell(cell.r, cell.c, STAIR_COLORS[result.connectorStatus[i]]);
    });

    drawGrid(image, view.toPixelX, view.toPixelZ, view.xRange, view.zRange, 'x (m) right, z (m) down');

    const metresToPx = px / map.gridSize;
    for (const stair of truth.stairs) {
        const fromY = truth.floors[stair.from]?.y;
        if (fromY == null || result.levels.length === 0) continue;
        const closest = result.levels.reduce((best, l, i) => Math.abs(l.y - fromY) < Math.abs(result.levels[best].y - fromY) ? i : best, 0);
        if (closest !== levelIndex) continue;
        const x = view.toPixelX(stair.x);
        const z = view.toPixelZ(stair.z);
        image.circle(x, z, 1.5 * metresToPx, ANNOTATION);
        image.line(x - 6, z, x + 6, z, ANNOTATION, 2);
        image.line(x, z - 6, x, z + 6, ANNOTATION, 2);
        image.text(x + 8, z - 18, `${stair.from}>${stair.to}`, ANNOTATION, 2);
    }

    const area = result.levels[levelIndex].area.toFixed(0);
    image.text(MARGIN.left + 330, MARGIN.top - 44, `${truth.name}  F${levelIndex}  y=${level.floorY.toFixed(2)}  walkable ${area} m2`, [235, 235, 235], 2);
    drawLegend(image, [
        ['walkable', WALKABLE], ['floor, not walkable', NOT_WALKABLE], ['below', BELOW_FLOOR], ['higher', heightColor(0.5)], ['wall', WALL],
        ['stair ok', STAIR_COLORS.matched], ['extra stair', STAIR_COLORS.extra], ['dead end', STAIR_COLORS.deadEnd], ['annotated stair', ANNOTATION],
    ]);
    image.save(path);
}

export function renderViews(scene, map, result, truth, dir, view = viewWindow(map), sampled = sampleSurfaces(scene, map, view)) {
    const out = `${dir}/${fileName(truth.name)}`;
    mkdirSync(out, { recursive: true });
    renderProfile('x', sampled, result, truth, view, `${out}/profile-x.png`);
    renderProfile('z', sampled, result, truth, view, `${out}/profile-z.png`);
    map.levels.forEach((_, i) => renderFloor(map, sampled, result, truth, i, view, `${out}/floor-${i}.png`));
    return out;
}
