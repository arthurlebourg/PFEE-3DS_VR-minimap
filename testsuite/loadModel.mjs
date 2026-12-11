import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { computeAutoScale } from '../src/glbLoader.ts';

const BVH_MAX_DEPTH = 64;

const IMAGE_EXTENSIONS = ['KHR_texture_basisu', 'EXT_texture_webp', 'EXT_texture_avif'];

function stripTextures(json) {
    delete json.images;
    delete json.textures;
    delete json.samplers;
    const scrub = node => {
        if (!node || typeof node !== 'object') return;
        for (const key of Object.keys(node)) {
            const value = node[key];
            if (key.endsWith('Texture') && value && typeof value === 'object' && 'index' in value) delete node[key];
            else scrub(value);
        }
    };
    for (const material of json.materials ?? []) scrub(material);
    const keep = name => !IMAGE_EXTENSIONS.includes(name) && name !== 'KHR_texture_transform';
    if (json.extensionsUsed) json.extensionsUsed = json.extensionsUsed.filter(keep);
    if (json.extensionsRequired) json.extensionsRequired = json.extensionsRequired.filter(keep);
}

function withoutTextures(glb) {
    const jsonLength = glb.readUInt32LE(12);
    const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
    stripTextures(json);
    let jsonChunk = Buffer.from(JSON.stringify(json), 'utf8');
    jsonChunk = Buffer.concat([jsonChunk, Buffer.alloc((4 - (jsonChunk.length % 4)) % 4, 0x20)]);
    const rest = glb.subarray(20 + jsonLength);
    const out = Buffer.alloc(20 + jsonChunk.length + rest.length);
    glb.copy(out, 0, 0, 12);
    out.writeUInt32LE(out.length, 8);
    out.writeUInt32LE(jsonChunk.length, 12);
    out.writeUInt32LE(0x4E4F534A, 16);
    jsonChunk.copy(out, 20);
    rest.copy(out, 20 + jsonChunk.length);
    return out;
}

export async function loadModel(path) {
    const glb = withoutTextures(readFileSync(path));
    const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
    const model = gltf.scene;
    model.position.set(0, 0, 0);
    const autoScale = computeAutoScale(model);
    model.scale.setScalar(autoScale);
    model.updateMatrixWorld(true);
    return { model, autoScale };
}

export function buildRaycastScene(model) {
    model.updateMatrixWorld(true);
    const bySide = new Map();
    const vertex = new THREE.Vector3();
    model.traverse(object => {
        if (!object.isMesh || !object.geometry || object.isInstancedMesh || object.isSkinnedMesh) return;
        const geometry = object.geometry;
        const position = geometry.getAttribute('position');
        if (!position) return;
        const index = geometry.index;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const indexCount = index ? index.count : position.count;
        const groups = geometry.groups.length && Array.isArray(object.material)
            ? geometry.groups
            : [{ start: 0, count: indexCount, materialIndex: 0 }];
        for (const group of groups) {
            const side = (materials[group.materialIndex ?? 0] ?? materials[0])?.side ?? THREE.FrontSide;
            if (!bySide.has(side)) bySide.set(side, []);
            const end = Math.min(group.start + group.count, indexCount);
            const baked = new Float32Array((end - group.start) * 3);
            for (let i = group.start; i < end; i++) {
                vertex.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(object.matrixWorld);
                vertex.toArray(baked, (i - group.start) * 3);
            }
            bySide.get(side).push(baked);
        }
    });

    const scene = new THREE.Group();
    for (const [side, chunks] of bySide) {
        const all = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
        let offset = 0;
        for (const chunk of chunks) {
            all.set(chunk, offset);
            offset += chunk.length;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(all, 3));
        computeBoundsTree.call(geometry, { maxDepth: BVH_MAX_DEPTH });
        scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side })));
    }

    const box = new THREE.Box3().setFromObject(model);
    const bounds = new THREE.Points(new THREE.BufferGeometry().setFromPoints([box.min, box.max]));
    bounds.raycast = () => { };
    scene.add(bounds);
    scene.updateMatrixWorld(true);
    return scene;
}

export function disposeRaycastScene(scene) {
    scene.traverse(object => {
        if (!object.geometry) return;
        if (object.geometry.boundsTree) disposeBoundsTree.call(object.geometry);
        object.geometry.dispose();
    });
}
