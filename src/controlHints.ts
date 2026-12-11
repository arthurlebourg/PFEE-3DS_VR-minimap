import type { EditPanel, RebuildAction } from './editMode.js';
import { t } from './i18n.js';

export type Hand = 'left' | 'right';

/** Buttons of a Touch controller: A / B on the right one, X / Y on the left one */
export type ControllerButton = 'trigger' | 'squeeze' | 'thumbstick' | 'a' | 'b' | 'x' | 'y';

/** What each button does right now, no entry = the button does nothing */
export type ControlHints = Partial<Record<ControllerButton, string>>;

/** What the buttons do depends on */
export interface ControlContext {
    editActive: boolean;
    panel: EditPanel;
    rebuildAction: RebuildAction;
    hasMap: boolean;
}

/**
 * What each button of a controller does in the current context, in the current language. The single description of the VR controls, for the
 * help shown in the headset: keep it in step with the input code (main.ts, editMode.ts, floorManager.ts)
 */
export function getControlHints(hand: Hand, ctx: ControlContext): ControlHints {
    return hand === 'left' ? leftHints() : rightHints(ctx);
}

// The left hand is the minimap's (and moving), the same in every mode
function leftHints(): ControlHints {
    return {
        thumbstick: t('hint.left.thumbstick'),
        trigger: t('hint.left.trigger'),
        squeeze: t('hint.left.squeeze'),
        x: t('hint.left.x'),
        y: t('hint.left.y'),
    };
}

// The right hand turns the view, changes floor and drives the edit mode
function rightHints({ editActive, panel, rebuildAction, hasMap }: ControlContext): ControlHints {
    if (!editActive) {
        return {
            thumbstick: t('hint.right.thumbstick'),
            trigger: t('hint.right.trigger'),
            squeeze: t('hint.debugGrid'),
            a: t('hint.right.a'),
            b: t('hint.right.b'),
        };
    }
    if (panel === 'config') {
        return {
            thumbstick: t('hint.config.thumbstick'),
            trigger: t('hint.config.trigger'),
            squeeze: t('hint.debugGrid'),
            a: t('hint.leaveEdit'),
            b: rebuildAction === 'cancel' ? t('hint.stopBuild')
                : rebuildAction === 'restart' ? t('hint.restartBuild')
                : hasMap ? t('hint.rebuild') : t('hint.build'),
        };
    }
    return {
        thumbstick: t('hint.floors.thumbstick'),
        trigger: t('hint.floors.trigger'),
        squeeze: t('hint.debugGrid'),
        a: t('hint.leaveEdit'),
        b: t('hint.floors.b'),
    };
}
