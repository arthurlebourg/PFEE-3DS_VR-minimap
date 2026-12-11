import * as THREE from 'three';
import type { SceneMap } from './minimap.js';
import type { VRMinimap3D } from './minimap3D.ts';
import { formatFloorOffset, type FloorManagerState } from './floorManager.js';
import { placePlayerOnFloor } from './player.js';
import type { Notify } from './feedback.js';
import type { ControllerRay } from './controllerRay.js';
import { t } from './i18n.js';

/**
 * Navigation from the minimap: the right controller points at the maquette in the left hand.
 * While it does, the maquette opens up (exploded view: every floor shown, spread apart) and the trigger takes the player
 * to the pointed spot of the pointed floor, n floors above or below in one go.
 * Floors hidden behind others: stick flicks up / down lock the floor above / below (up, centre, up = +2), the ray then
 * only aims at it. Stick left / right turns the maquette meanwhile (main.ts). Elsewhere, the right controller does as usual (trigger + stick: floors)
 */

const TRIGGER_THRESHOLD = 0.5;
const BROWSE_THRESHOLD = 0.7;
const BROWSE_REARM = 0.3; // the stick has to come back near the centre before the next floor
// The maquette stays open (and a locked floor locked) this long after the ray leaves it: it moves as it opens,
// and there are gaps between the floors
const BROWSE_KEEP_MS = 1500;

export interface MinimapPointer {
    /**
     * Once per frame in VR, after ray.update() and before the floor manager
     * @param enabled pointing allowed (not in edit mode, the maquette shown...)
     */
    update: (minimap: VRMinimap3D | null, map: SceneMap | null, floorState: FloorManagerState, enabled: boolean) => void;
    /** The right controller's stick and trigger are the pointer's this frame: the floor manager must ignore them */
    readonly isActive: boolean;
    /** Floor shown on the maquette while pointing (pointed at, or locked with the stick), null when not pointing */
    readonly shownFloorIdx: number | null;
    /** Pointing at the maquette (or just left it): it should be open (exploded view) */
    readonly wantsExplode: boolean;
}

export function createMinimapPointer(
    ray: ControllerRay,
    player: THREE.Group,
    camera: THREE.Camera,
    notify: Notify,
): MinimapPointer {
    let isActive = false;
    // floor last pointed at, and the one the stick locked (the ray only aims at it then)
    let hoveredFloorIdx: number | null = null;
    let lockedFloorIdx: number | null = null;
    let pointing = false;
    let triggerWasHeld = false;
    // the trigger went down while pointing: until it's released it stays the pointer's
    let triggerFromPointer = false;
    let browseArmed = true;
    let lastHitAt = -Infinity;

    function reset() {
        hoveredFloorIdx = null;
        lockedFloorIdx = null;
        pointing = false;
    }

    return {
        get isActive() { return isActive; },
        get shownFloorIdx() { return pointing ? lockedFloorIdx ?? hoveredFloorIdx : null; },
        get wantsExplode() { return pointing; },

        update(minimap, map, floorState, enabled) {
            const gamepad = ray.gamepad;
            const triggerHeld = (gamepad?.buttons[0]?.value ?? 0) > TRIGGER_THRESHOLD;
            const triggerPressed = triggerHeld && !triggerWasHeld;
            triggerWasHeld = triggerHeld;
            if (!triggerHeld) triggerFromPointer = false;

            // The floor manager has the trigger (held before pointing): leave it alone until released
            if (!enabled || !gamepad || !minimap || !map || map.levels.length === 0 || floorState.triggerHeld) {
                reset();
                minimap?.setAimMarker(null);
                isActive = triggerFromPointer;
                return;
            }

            const hit = minimap.pick(ray.raycaster, lockedFloorIdx ?? undefined);

            if (!hit) {
                minimap.setAimMarker(null);
                if (performance.now() - lastHitAt > BROWSE_KEEP_MS) reset();
                ray.show(null);
                // the stick stays the pointer's while the maquette is open: a lock can still be moved
                isActive = triggerFromPointer || pointing;
                if (pointing) browse(map, floorState);
                return;
            }

            isActive = true;
            pointing = true;
            lastHitAt = performance.now();
            if (lockedFloorIdx === null && hit.floorIdx !== hoveredFloorIdx && hoveredFloorIdx !== null) {
                notify('right', 'tick');
            }
            hoveredFloorIdx = hit.floorIdx;
            ray.show(hit.world.distanceTo(ray.origin));
            minimap.setAimMarker(hit.world);

            browse(map, floorState);

            // Trigger: go to the pointed spot of the pointed floor
            if (triggerPressed) {
                triggerFromPointer = true;
                const target = hit.floorIdx;
                const level = map.levels[target];
                const offset = target - floorState.curFloorIdx;
                placePlayerOnFloor(player, camera, hit.model.x, hit.model.y, hit.model.z);
                floorState.curFloorIdx = target;
                floorState.prevFloorIdx = target;
                lockedFloorIdx = null;
                notify('right', 'done', level ? formatFloorOffset(map, target, offset) : t('notify.teleported'));
            }
        },
    };

    /**
     * Stick up / down: lock the floor above / below the shown one (stick up = negative axis value). Only a mostly
     * vertical push: sideways turns the maquette (main.ts), a diagonal while turning it mustn't change floor
     */
    function browse(map: SceneMap, floorState: FloorManagerState) {
        const stickX = ray.gamepad?.axes[2] ?? 0;
        const stickY = ray.gamepad?.axes[3] ?? 0;
        if (browseArmed && Math.abs(stickY) > BROWSE_THRESHOLD && Math.abs(stickY) > Math.abs(stickX)) {
            browseArmed = false;
            const from = lockedFloorIdx ?? hoveredFloorIdx ?? floorState.curFloorIdx;
            const next = from + (stickY < 0 ? 1 : -1);
            if (next < 0 || next >= map.levels.length) {
                notify('right', 'refused', stickY < 0 ? t('noFloorAbove') : t('noFloorBelow'));
            } else {
                lockedFloorIdx = next;
                lastHitAt = performance.now();
                notify('right', 'tick', formatFloorOffset(map, next, next - floorState.curFloorIdx));
            }
        } else if (Math.abs(stickY) < BROWSE_REARM) {
            browseArmed = true;
        }
    }
}
