import * as THREE from 'three';
import { DEFAULT_MINIMAP_CONFIG } from '../src/defaultConfig.ts';
import { detectModelScale } from '../src/unitDetection.ts';
import { buildSceneMap } from '../src/minimapBuilder.ts';
import { loadModel, buildRaycastScene, disposeRaycastScene } from './loadModel.mjs';
import { renderViews, viewWindow, sampleSurfaces } from './views.mjs';
import { evaluate, asGroundTruth } from './evaluate.mjs';

const FLOOR_SURFACE_BAND = 0.3;

let loaded = null;

async function quietly(fn) {
    const saved = { ...console };
    for (const key of ['log', 'info', 'warn', 'group', 'groupCollapsed', 'groupEnd', 'time', 'timeEnd', 'table']) console[key] = () => { };
    try {
        return await fn();
    } finally {
        Object.assign(console, saved);
    }
}

function floorSurfaceArea(map, level, sampled) {
    let cells = 0;
    for (const ys of sampled.surfaces) if (ys.some(y => Math.abs(y - level.floorY) <= FLOOR_SURFACE_BAND)) cells++;
    return cells * map.gridSize * map.gridSize;
}

async function init({ truth, path, trueScale }) {
    const start = performance.now();
    const { model, autoScale } = await quietly(() => loadModel(path));
    let triangles = 0;
    let meshes = 0;
    model.traverse(object => {
        if (!object.isMesh) return;
        meshes++;
        triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3;
    });

    const detection = await quietly(() => detectModelScale(model, autoScale, DEFAULT_MINIMAP_CONFIG.normalThreshold));
    let scene = buildRaycastScene(model);
    const scale = trueScale && truth.scale ? truth.scale : detection.scale;
    if (scale !== autoScale) {
        disposeRaycastScene(scene);
        model.scale.setScalar(scale);
        scene = buildRaycastScene(model);
    }
    loaded = { truth, scene, scale };
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).toArray();
    return {
        triangles, meshes, autoScale, scale, size, unit: trueScale && truth.scale ? null : detection.unit,
        method: detection.method, seconds: (performance.now() - start) / 1000,
    };
}

async function build({ config, views, list }) {
    const start = performance.now();
    const { map, peakCount } = await quietly(() => buildSceneMap(loaded.scene, config, undefined, { sliceMs: () => Infinity }));
    const seconds = (performance.now() - start) / 1000;
    const result = evaluate(map, loaded.scale, loaded.truth);

    let images = null;
    let detected = null;
    if (views || list) {
        const view = viewWindow(map);
        const sampled = sampleSurfaces(loaded.scene, map, view);
        if (views) images = renderViews(loaded.scene, map, result, loaded.truth, views, view, sampled);
        if (list) detected = asGroundTruth(map, level => floorSurfaceArea(map, level, sampled));
    }
    return { ...result, peakCount, seconds, images, detected };
}

process.on('message', async ({ id, cmd, ...payload }) => {
    if (cmd === 'exit') process.exit(0);
    try {
        const value = cmd === 'init' ? await init(payload) : await build(payload);
        process.send({ id, ok: true, value });
    } catch (error) {
        process.send({ id, ok: false, error: error?.stack ?? String(error) });
    }
});
