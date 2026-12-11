import * as THREE from 'three';

import type { SceneMap } from './minimap.js';
import { placePlayerOnFloor } from './player.js';
import { noFeedback, type Notify } from './feedback.js';
import { SPAWN_ABOVE_FLOOR } from './minimapUtils.js';
import { t } from './i18n.js';

// trigger value in [0,1]
const TRIGGER_THRESHOLD = 0.5;
const JOYSTICK_THRESHOLD = 0.7;
const JOYSTICK_REARM = 0.3; // the stick has to come back near the centre before the next floor
const COOLDOWN_MS = 600;

/**
 * @typedef FloorManagerState
 * @prop curFloorIdx current floor id
 * @prop prevFloorIdx previewed floor id (curFloorIdx + offset while the trigger is held)
 * @prop triggerHeld to indicate trigger holding
 * @prop offset floors to go up (> 0) or down (< 0) on release: one per stick flick (up, centre, up = +2)
 * @prop dir sign of the last flick, for the up / down arrows
 */
export interface FloorManagerState {
    curFloorIdx: number;
    prevFloorIdx: number;
    triggerHeld: boolean;
    offset: number;
    dir: -1 | 0 | 1;
    stickArmed: boolean;
    isCoolingDown: boolean;
}

export function createFloorManager(initialIdx = 0): FloorManagerState {
    return {
        curFloorIdx: initialIdx,
        prevFloorIdx: initialIdx,
        triggerHeld: false,
        offset: 0,
        dir: 0,
        stickArmed: true,
        isCoolingDown: false,
    };
}

// Above this much under a floor the feet count as on it: the next floor shows up near the top of a staircase
const FLOOR_SNAP_BELOW = 0.3;

/**
 * Index of the floor the feet are on: the highest floor whose height they reached (lowest floor when under all of them)
 * @param feetY world height of the user's feet
 */
export function floorIndexAtHeight(map: SceneMap, feetY: number): number {
    let best = -1;
    for (let i = 0; i < map.levels.length; i++) {
        const { floorY } = map.levels[i];
        if (feetY >= floorY - FLOOR_SNAP_BELOW && (best < 0 || floorY > map.levels[best].floorY)) best = i;
    }
    if (best >= 0) return best;
    for (let i = 0; i < map.levels.length; i++) {
        if (best < 0 || map.levels[i].floorY < map.levels[best].floorY) best = i;
    }
    return Math.max(0, best);
}

/**
 * Follow the player's height (walking up stairs, Y / X buttons): the current floor becomes the one under their feet.
 * Not while the trigger previews another floor
 */
export function syncFloorWithHeight(state: FloorManagerState, map: SceneMap, feetY: number): void {
    if (state.triggerHeld || map.levels.length === 0) return;
    state.curFloorIdx = floorIndexAtHeight(map, feetY);
    state.prevFloorIdx = state.curFloorIdx;
}

/**
 * Returns the currently targeted floor index (preview floor while trigger is held, or confirmed current floor)
 */
export function getActiveFloorIdx(state: FloorManagerState): number {
    return state.triggerHeld ? state.prevFloorIdx : state.curFloorIdx;
}

/**
 * Right trigger held + stick flicks up / down preview the floor n above / below on the minimap (one floor per flick,
 * the stick back to the centre between two), releasing the trigger goes there
 * @param notify feedback in the right hand: the previewed floor changing, arriving on a floor, no floor that way
 */
export function updateFloorManager(
    state: FloorManagerState,
    map: SceneMap,
    session: XRSession | null,
    player: THREE.Group,
    camera: THREE.Camera,
    notify: Notify = noFeedback,
): void {
    if (!session) return;

    let gp: Gamepad | null = null;
    for (const src of session.inputSources) {
        if (src.handedness === 'right' && src.gamepad) {
            gp = src.gamepad;
            break;
        }
    }
    if (!gp) return;

    const triggerVal = gp.buttons[0]?.value ?? 0;
    const joystickY = gp.axes[3] ?? 0;

    const wasHeld = state.triggerHeld;
    state.triggerHeld = triggerVal > TRIGGER_THRESHOLD;

    if (state.triggerHeld) {
        if (!wasHeld) {
            state.offset = 0;
            state.dir = 0;
            // a stick already pushed when the trigger goes down counts as a flick
            state.stickArmed = true;
        }
        if (state.stickArmed && Math.abs(joystickY) > JOYSTICK_THRESHOLD) {
            state.stickArmed = false;
            const step = joystickY < 0 ? 1 : -1; // stick up = negative axis value
            const target = state.curFloorIdx + state.offset + step;
            if (target < 0 || target >= map.levels.length) {
                notify('right', 'refused', step > 0 ? t('noFloorAbove') : t('noFloorBelow'));
            } else {
                state.offset += step;
                state.dir = step;
                notify('right', 'tick', formatFloorOffset(map, target, state.offset));
            }
        } else if (Math.abs(joystickY) < JOYSTICK_REARM) {
            state.stickArmed = true;
        }
        state.prevFloorIdx = state.curFloorIdx + state.offset;

    } else if (wasHeld) {
        const target = state.curFloorIdx + state.offset;

        if (state.offset !== 0 && target >= 0 && target < map.levels.length) {
            state.curFloorIdx = target;
            const level = map.levels[target];
            placePlayerOnFloor(player, camera, level.spawnPoint.x, level.spawnPoint.y - SPAWN_ABOVE_FLOOR, level.spawnPoint.z);

            notify('right', 'done', t('floor', { id: level.id }));

            // avoid spamming command
            state.isCoolingDown = true;
            setTimeout(() => { state.isCoolingDown = false; }, COOLDOWN_MS);
        }
        state.offset = 0;
        state.dir = 0;
        state.prevFloorIdx = state.curFloorIdx;
    }
}

/** "Étage 3 (+2)" / "Floor 3 (+2)": the floor and how many floors away it is */
export function formatFloorOffset(map: SceneMap, floorIdx: number, offset: number): string {
    const level = map.levels[floorIdx];
    const name = t('floor', { id: level ? level.id : floorIdx });
    return offset === 0 ? name : `${name} (${offset > 0 ? '+' : ''}${offset})`;
}
