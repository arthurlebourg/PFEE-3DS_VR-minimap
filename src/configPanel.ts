import * as THREE from 'three';
import { isActionFlashing, type ConfigAction, type EditModeState, type EditPanel } from './editMode.js';
import { HUD_RENDER_ORDER } from './minimap.js';
import { EDITABLE_PARAMS, PARAM_CATEGORIES, type ParamCategory, getConfigRows, getRebuildAction, resetToDefaults, toggleCategory } from './editMode.js';
import {
    type MapContext,
    selectNextFloor, toggleAxisMode, nudgeVerticalStep, nudgeHorizontal, cancelPreview, hasPendingPreview,
} from './floorAdjust.js';
import { MINIMAP_DISPLAY_MODES, MINIMAP_MAP_TYPES, type MinimapDisplayMode, type MinimapMapType, type VRMinimap3D } from './minimap3D.ts';
import { t, getLangVersion, createLanguageButton, type TKey } from './i18n.js';

// Desktop panel (HTML overlay)

export interface DesktopConfigPanel {
    sync: () => void;
    dispose: () => void;
}

/**
 * HTML overlay with three tabs: config sliders, floor repositioning, and 3D minimap tuning.
 * Shown/hidden by the caller toggling state.active and calling sync()
 * @param state edit mode state, mutated as the user interacts with the panel
 * @param onRebuildConfig called when the Rebuild button is clicked (also while rebuilding: restarts with the edited config)
 * @param onCancelBuild called when the Stop button is clicked, shown while rebuilding
 * @param onSaveMap called when the Save map button is clicked
 * @param onConfirmFloorMove called when the floor-move Confirm button is clicked
 * @param getMapContext returns the current floor list + grid size
 * @param getVRMinimap3D returns the live VRMinimap3D instance
 */
export function createDesktopConfigPanel(
    state: EditModeState,
    onRebuildConfig: () => void,
    onCancelBuild: () => void,
    onSaveMap: () => void,
    onConfirmFloorMove: () => void,
    getMapContext: () => MapContext,
    getVRMinimap3D?: () => VRMinimap3D | null,
): DesktopConfigPanel {
    const panel = document.createElement('div');
    Object.assign(panel.style, {
        position: 'fixed', top: '8px', right: '8px',
        background: 'rgba(0,0,0,0.82)', color: '#eee',
        fontFamily: 'monospace', fontSize: '12px',
        padding: '10px 14px', borderRadius: '6px',
        border: '1px solid #444', display: 'none',
        minWidth: '260px', zIndex: '1000',
        maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', boxSizing: 'border-box',
    });

    // Texts set by applyTexts(), again on each language change
    const titleRow = document.createElement('div');
    Object.assign(titleRow.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' });
    const title = document.createElement('div');
    title.style.color = '#ffee44';
    const langBtn = createLanguageButton();
    Object.assign(langBtn.style, {
        padding: '3px 6px', background: '#333', color: '#eee', border: '1px solid #555',
        borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace', fontSize: '11px',
    });
    titleRow.append(title, langBtn);
    panel.appendChild(titleRow);

    // Tabs
    const tabsRow = document.createElement('div');
    Object.assign(tabsRow.style, { display: 'flex', gap: '6px', marginBottom: '8px' });

    function makeTabBtn(text: string): HTMLButtonElement {
        const btn = document.createElement('button');
        btn.textContent = text;
        Object.assign(btn.style, {
            flex: '1', padding: '6px', border: 'none', borderRadius: '4px',
            cursor: 'pointer', fontFamily: 'monospace',
        });
        return btn;
    }
    const configTabBtn = makeTabBtn('');
    const floorsTabBtn = makeTabBtn('');
    const minimapTabBtn = makeTabBtn('');
    configTabBtn.addEventListener('click', () => { state.panel = 'config'; sync(); });
    floorsTabBtn.addEventListener('click', () => { state.panel = 'floors'; sync(); });
    minimapTabBtn.addEventListener('click', () => { state.panel = 'minimap3d'; sync(); });
    tabsRow.appendChild(configTabBtn);
    tabsRow.appendChild(floorsTabBtn);
    tabsRow.appendChild(minimapTabBtn);
    panel.appendChild(tabsRow);

    // Save is global — available from either tab
    const saveBtn = document.createElement('button');
    Object.assign(saveBtn.style, {
        width: '100%', padding: '6px', marginBottom: '8px',
        background: '#2668a6', color: '#fff', border: 'none',
        borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
    });
    saveBtn.addEventListener('click', onSaveMap);
    panel.appendChild(saveBtn);

    // Config section
    const configSection = document.createElement('div');
    panel.appendChild(configSection);

    const inputs: Partial<Record<string, HTMLInputElement>> = {};
    const valueLabels: Partial<Record<string, HTMLSpanElement>> = {};
    const paramLabels: Partial<Record<string, Text>> = {};

    // One collapsible section per category, only one open at a time (shared with the VR panel)
    const categoryHeaders = new Map<ParamCategory, HTMLButtonElement>();
    const categoryBodies = new Map<ParamCategory, HTMLDivElement>();
    for (const { key } of PARAM_CATEGORIES) {
        const header = document.createElement('button');
        Object.assign(header.style, {
            display: 'block', width: '100%', textAlign: 'left', padding: '6px 8px', marginBottom: '4px',
            background: '#2a2a2a', color: '#ffee44', border: '1px solid #444',
            borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace', fontSize: '12px',
        });
        header.addEventListener('click', () => { toggleCategory(state, key); sync(); });
        configSection.appendChild(header);

        const body = document.createElement('div');
        Object.assign(body.style, { padding: '2px 4px 6px' });
        configSection.appendChild(body);

        categoryHeaders.set(key, header);
        categoryBodies.set(key, body);
    }

    for (const param of EDITABLE_PARAMS) {
        const row = document.createElement('div');
        row.style.marginBottom = '6px';

        const label = document.createElement('label');
        Object.assign(label.style, { display: 'flex', justifyContent: 'space-between' });
        const labelText = document.createTextNode('');
        label.appendChild(labelText);
        paramLabels[param.key] = labelText;

        const valueSpan = document.createElement('span');
        valueSpan.textContent = state.config[param.key].toFixed(2);
        label.appendChild(valueSpan);
        row.appendChild(label);

        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(param.min);
        input.max = String(param.max);
        input.step = String(param.step);
        input.value = String(state.config[param.key]);
        input.style.width = '100%';
        input.addEventListener('input', () => {
            state.config[param.key] = parseFloat(input.value);
            state.isDirty = true;
            valueSpan.textContent = state.config[param.key].toFixed(2);
        });

        row.appendChild(input);
        categoryBodies.get(param.category)!.appendChild(row);

        inputs[param.key] = input;
        valueLabels[param.key] = valueSpan;
    }

    const rebuildBtn = document.createElement('button');
    Object.assign(rebuildBtn.style, {
        marginTop: '6px', width: '100%', padding: '6px',
        background: '#2a6', color: '#fff', border: 'none',
        borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
    });
    rebuildBtn.addEventListener('click', onRebuildConfig);
    configSection.appendChild(rebuildBtn);

    const cancelBuildBtn = document.createElement('button');
    Object.assign(cancelBuildBtn.style, {
        marginTop: '6px', width: '100%', padding: '6px',
        background: '#a33', color: '#fff', border: 'none',
        borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
    });
    cancelBuildBtn.addEventListener('click', onCancelBuild);
    configSection.appendChild(cancelBuildBtn);

    const resetBtn = document.createElement('button');
    Object.assign(resetBtn.style, {
        marginTop: '6px', width: '100%', padding: '6px',
        background: '#555', color: '#fff', border: 'none',
        borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
    });
    resetBtn.addEventListener('click', () => { resetToDefaults(state); sync(); });
    configSection.appendChild(resetBtn);

    const configStatus = document.createElement('div');
    Object.assign(configStatus.style, { marginTop: '6px', color: '#888' });
    configSection.appendChild(configStatus);

    const buildTrack = document.createElement('div');
    Object.assign(buildTrack.style, { height: '4px', marginTop: '4px', borderRadius: '2px', background: '#333', overflow: 'hidden' });
    const buildFill = document.createElement('div');
    Object.assign(buildFill.style, { height: '100%', width: '0%', background: '#88aaff' });
    buildTrack.appendChild(buildFill);
    configSection.appendChild(buildTrack);

    // Floors section
    const floorsSection = document.createElement('div');
    floorsSection.style.display = 'none';
    panel.appendChild(floorsSection);

    const floorNavRow = document.createElement('div');
    Object.assign(floorNavRow.style, { display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' });

    function makeSmallBtn(text: string): HTMLButtonElement {
        const btn = document.createElement('button');
        btn.textContent = text;
        Object.assign(btn.style, {
            padding: '6px 10px', background: '#444', color: '#fff', border: 'none',
            borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
        });
        return btn;
    }

    const prevFloorBtn = makeSmallBtn('◀');
    const floorLabel = document.createElement('span');
    Object.assign(floorLabel.style, { flex: '1', textAlign: 'center' });
    const nextFloorBtn = makeSmallBtn('▶');
    prevFloorBtn.addEventListener('click', () => {
        const { levelCount } = getMapContext();
        selectNextFloor(state.floors, levelCount, -1);
        sync();
    });
    nextFloorBtn.addEventListener('click', () => {
        const { levelCount } = getMapContext();
        selectNextFloor(state.floors, levelCount, 1);
        sync();
    });
    floorNavRow.appendChild(prevFloorBtn);
    floorNavRow.appendChild(floorLabel);
    floorNavRow.appendChild(nextFloorBtn);
    floorsSection.appendChild(floorNavRow);

    const axisBtn = document.createElement('button');
    Object.assign(axisBtn.style, {
        width: '100%', padding: '6px', marginBottom: '6px',
        background: '#555', color: '#fff', border: 'none',
        borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
    });
    axisBtn.addEventListener('click', () => { toggleAxisMode(state.floors); sync(); });
    floorsSection.appendChild(axisBtn);

    const nudgeRow = document.createElement('div');
    Object.assign(nudgeRow.style, { display: 'flex', gap: '6px', marginBottom: '6px' });

    // Briefly show the axis line around a click, mirroring the VR "trigger held" gate.
    let flashTimeout: ReturnType<typeof setTimeout> | null = null;
    function flashMoving(): void {
        state.floors.isMoving = true;
        if (flashTimeout) clearTimeout(flashTimeout);
        flashTimeout = setTimeout(() => { state.floors.isMoving = false; }, 400);
    }

    const vNudgeUp = makeSmallBtn('▲ +0.1m');
    const vNudgeDown = makeSmallBtn('▼ -0.1m');
    vNudgeUp.style.flex = '1';
    vNudgeDown.style.flex = '1';
    vNudgeUp.addEventListener('click', () => { nudgeVerticalStep(state.floors, 0.1); flashMoving(); sync(); });
    vNudgeDown.addEventListener('click', () => { nudgeVerticalStep(state.floors, -0.1); flashMoving(); sync(); });

    const hNudgeXMinus = makeSmallBtn('X-');
    const hNudgeXPlus = makeSmallBtn('X+');
    const hNudgeZMinus = makeSmallBtn('Z-');
    const hNudgeZPlus = makeSmallBtn('Z+');
    for (const btn of [hNudgeXMinus, hNudgeXPlus, hNudgeZMinus, hNudgeZPlus]) btn.style.flex = '1';
    hNudgeXMinus.addEventListener('click', () => { nudgeHorizontal(state.floors, { x: -1, z: 0 }, getMapContext().gridSize); flashMoving(); sync(); });
    hNudgeXPlus.addEventListener('click', () => { nudgeHorizontal(state.floors, { x: 1, z: 0 }, getMapContext().gridSize); flashMoving(); sync(); });
    hNudgeZMinus.addEventListener('click', () => { nudgeHorizontal(state.floors, { x: 0, z: -1 }, getMapContext().gridSize); flashMoving(); sync(); });
    hNudgeZPlus.addEventListener('click', () => { nudgeHorizontal(state.floors, { x: 0, z: 1 }, getMapContext().gridSize); flashMoving(); sync(); });

    nudgeRow.appendChild(vNudgeUp);
    nudgeRow.appendChild(vNudgeDown);
    nudgeRow.appendChild(hNudgeXMinus);
    nudgeRow.appendChild(hNudgeXPlus);
    nudgeRow.appendChild(hNudgeZMinus);
    nudgeRow.appendChild(hNudgeZPlus);
    floorsSection.appendChild(nudgeRow);

    const deltaLabel = document.createElement('div');
    Object.assign(deltaLabel.style, { marginBottom: '6px', color: '#aaa' });
    floorsSection.appendChild(deltaLabel);

    const floorActionsRow = document.createElement('div');
    Object.assign(floorActionsRow.style, { display: 'flex', gap: '6px' });

    const confirmBtn = document.createElement('button');
    Object.assign(confirmBtn.style, {
        flex: '1', padding: '6px', background: '#2a6', color: '#fff', border: 'none',
        borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
    });
    confirmBtn.addEventListener('click', () => { onConfirmFloorMove(); sync(); });

    const cancelBtn = document.createElement('button');
    Object.assign(cancelBtn.style, {
        flex: '1', padding: '6px', background: '#a33', color: '#fff', border: 'none',
        borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
    });
    cancelBtn.addEventListener('click', () => { cancelPreview(state.floors); sync(); });

    floorActionsRow.appendChild(confirmBtn);
    floorActionsRow.appendChild(cancelBtn);
    floorsSection.appendChild(floorActionsRow);

    // Minimap 3D section
    const minimapSection = document.createElement('div');
    minimapSection.style.display = 'none';
    panel.appendChild(minimapSection);

    const mmTitle = document.createElement('div');
    Object.assign(mmTitle.style, { marginBottom: '8px', color: '#00f0ff', fontWeight: 'bold' });
    minimapSection.appendChild(mmTitle);

    // Display mode (also V on desktop, left trigger in VR)
    const displayLabel = document.createElement('div');
    Object.assign(displayLabel.style, { color: '#888', marginBottom: '4px' });
    minimapSection.appendChild(displayLabel);

    const displayRow = document.createElement('div');
    Object.assign(displayRow.style, { display: 'flex', gap: '4px', marginBottom: '8px' });
    const displayBtns = new Map<MinimapDisplayMode, HTMLButtonElement>();
    for (const mode of MINIMAP_DISPLAY_MODES) {
        const btn = makeSmallBtn('');
        btn.addEventListener('click', () => getVRMinimap3D?.()?.setDisplayMode(mode));
        displayRow.appendChild(btn);
        displayBtns.set(mode, btn);
    }
    minimapSection.appendChild(displayRow);

    const mapTypeLabel = document.createElement('div');
    Object.assign(mapTypeLabel.style, { color: '#888', marginBottom: '4px' });
    minimapSection.appendChild(mapTypeLabel);

    const mapTypeRow = document.createElement('div');
    Object.assign(mapTypeRow.style, { display: 'flex', gap: '4px', marginBottom: '8px' });
    const mapTypeBtns = new Map<MinimapMapType, HTMLButtonElement>();
    for (const type of MINIMAP_MAP_TYPES) {
        const btn = makeSmallBtn('');
        btn.addEventListener('click', () => getVRMinimap3D?.()?.setMapType(type));
        mapTypeRow.appendChild(btn);
        mapTypeBtns.set(type, btn);
    }
    minimapSection.appendChild(mapTypeRow);

    function createMinimapSlider(
        labelKey: TKey, min: number, max: number, step: number, defaultVal: number,
        unit: string, onChange: (val: number) => void
    ) {
        const row = document.createElement('div');
        row.style.marginBottom = '6px';
        const lbl = document.createElement('label');
        Object.assign(lbl.style, { display: 'flex', justifyContent: 'space-between' });
        const lblText = document.createTextNode(t(labelKey));
        lbl.appendChild(lblText);
        sliderLabels.push([lblText, labelKey]);
        const valSpan = document.createElement('span');
        valSpan.textContent = `${defaultVal.toFixed(step < 0.01 ? 3 : 2)}${unit}`;
        lbl.appendChild(valSpan);
        row.appendChild(lbl);

        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(min);
        input.max = String(max);
        input.step = String(step);
        input.value = String(defaultVal);
        input.style.width = '100%';
        input.addEventListener('input', () => {
            const v = parseFloat(input.value);
            valSpan.textContent = `${v.toFixed(step < 0.01 ? 3 : 2)}${unit}`;
            onChange(v);
        });
        row.appendChild(input);
        minimapSection.appendChild(row);

        return {
            setVal: (v: number) => {
                input.value = String(v);
                valSpan.textContent = `${v.toFixed(step < 0.01 ? 3 : 2)}${unit}`;
            }
        };
    }

    const sliderLabels: [Text, TKey][] = [];
    let liveOffsetX = -0.22;
    let liveOffsetY = -0.18;
    let liveOffsetZ = -0.55;
    let livePitch = 55;
    let liveYaw = 20;
    let liveSize = 0.14;

    const sliderX = createMinimapSlider('mm.posX', -0.60, 0.60, 0.01, liveOffsetX, 'm', (v) => {
        liveOffsetX = v;
        const mm = getVRMinimap3D?.();
        if (mm) mm.setWristOffset(liveOffsetX, liveOffsetY, liveOffsetZ);
    });

    const sliderY = createMinimapSlider('mm.posY', -0.50, 0.30, 0.01, liveOffsetY, 'm', (v) => {
        liveOffsetY = v;
        const mm = getVRMinimap3D?.();
        if (mm) mm.setWristOffset(liveOffsetX, liveOffsetY, liveOffsetZ);
    });

    const sliderZ = createMinimapSlider('mm.posZ', -1.00, -0.20, 0.01, liveOffsetZ, 'm', (v) => {
        liveOffsetZ = v;
        const mm = getVRMinimap3D?.();
        if (mm) mm.setWristOffset(liveOffsetX, liveOffsetY, liveOffsetZ);
    });

    const sliderPitch = createMinimapSlider('mm.pitch', 0, 90, 1, livePitch, '°', (v) => {
        livePitch = v;
        const mm = getVRMinimap3D?.();
        if (mm) mm.setWristTilt(livePitch, liveYaw);
    });

    const sliderYaw = createMinimapSlider('mm.yaw', -60, 60, 1, liveYaw, '°', (v) => {
        liveYaw = v;
        const mm = getVRMinimap3D?.();
        if (mm) mm.setWristTilt(livePitch, liveYaw);
    });

    createMinimapSlider('mm.size', 0.08, 0.30, 0.01, liveSize, 'm', (v) => {
        liveSize = v;
        const mm = getVRMinimap3D?.();
        if (mm) mm.setTargetSize(liveSize);
    });

    // Current floor indicator badge
    const floorInfoBadge = document.createElement('div');
    Object.assign(floorInfoBadge.style, {
        width: '100%', padding: '6px 8px', marginTop: '8px', marginBottom: '8px',
        background: '#0d2235', color: '#00f0ff', border: '1px solid #164060',
        borderRadius: '4px', fontFamily: 'monospace', textAlign: 'center', fontSize: '11px',
    });
    minimapSection.appendChild(floorInfoBadge);

    // Preset buttons row
    const presetLabel = document.createElement('div');
    Object.assign(presetLabel.style, { color: '#888', marginBottom: '4px', marginTop: '4px' });
    minimapSection.appendChild(presetLabel);

    const presetsRow = document.createElement('div');
    Object.assign(presetsRow.style, { display: 'flex', gap: '4px', marginBottom: '8px' });

    function applyPreset(x: number, y: number, z: number, pitch: number, yaw: number) {
        liveOffsetX = x; liveOffsetY = y; liveOffsetZ = z; livePitch = pitch; liveYaw = yaw;
        sliderX.setVal(x);
        sliderY.setVal(y);
        sliderZ.setVal(z);
        sliderPitch.setVal(pitch);
        sliderYaw.setVal(yaw);
        const mm = getVRMinimap3D?.();
        if (mm) {
            mm.setWristOffset(x, y, z);
            mm.setWristTilt(pitch, yaw);
        }
    }

    const presetBottomLeft = makeSmallBtn('');
    presetBottomLeft.addEventListener('click', () => applyPreset(-0.22, -0.18, -0.55, 55, 20));
    presetsRow.appendChild(presetBottomLeft);

    const presetBottomCenter = makeSmallBtn('');
    presetBottomCenter.addEventListener('click', () => applyPreset(0.00, -0.20, -0.50, 60, 0));
    presetsRow.appendChild(presetBottomCenter);

    const presetTopDown = makeSmallBtn('');
    presetTopDown.addEventListener('click', () => applyPreset(-0.22, -0.18, -0.55, 80, 20));
    presetsRow.appendChild(presetTopDown);

    minimapSection.appendChild(presetsRow);

    // Copy coords button
    const copyCoordsBtn = document.createElement('button');
    Object.assign(copyCoordsBtn.style, {
        width: '100%', padding: '6px', background: '#222', color: '#00f0ff',
        border: '1px solid #00f0ff', borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
    });
    copyCoordsBtn.addEventListener('click', () => {
        const text = `wristOffset: new THREE.Vector3(${liveOffsetX.toFixed(3)}, ${liveOffsetY.toFixed(3)}, ${liveOffsetZ.toFixed(3)}), wristRotation: new THREE.Euler(THREE.MathUtils.degToRad(${livePitch}), THREE.MathUtils.degToRad(${liveYaw}), 0)`;
        navigator.clipboard?.writeText(text);
        console.log('[Minimap 3D Config]', text);
        copiedUntil = performance.now() + 2000;
        copyCoordsBtn.textContent = t('mm.copied');
        setTimeout(() => { copyCoordsBtn.textContent = t('mm.copy'); }, 2000);
    });
    minimapSection.appendChild(copyCoordsBtn);

    let copiedUntil = 0;
    document.body.appendChild(panel);

    /** Every fixed text of the panel, in the current language */
    let textsLang = -1;
    function applyTexts(): void {
        textsLang = getLangVersion();
        title.textContent = t('panel.title');
        configTabBtn.textContent = t('panel.tab.config');
        floorsTabBtn.textContent = t('panel.tab.floors');
        minimapTabBtn.textContent = t('panel.tab.minimap');
        saveBtn.textContent = t('panel.save');
        for (const { key, label } of PARAM_CATEGORIES) {
            categoryHeaders.get(key)!.dataset.label = `${label} (${EDITABLE_PARAMS.filter(p => p.category === key).length})`;
        }
        for (const param of EDITABLE_PARAMS) paramLabels[param.key]!.textContent = param.label;
        cancelBuildBtn.textContent = t('panel.stopBuild');
        resetBtn.textContent = t('panel.defaults');
        confirmBtn.textContent = t('panel.confirm');
        cancelBtn.textContent = t('panel.cancel');
        mmTitle.textContent = t('mm.title');
        displayLabel.textContent = t('mm.display');
        for (const [mode, btn] of displayBtns) btn.textContent = t(`mm.display.${mode}` as TKey);
        mapTypeLabel.textContent = t('mm.mapType');
        for (const [type, btn] of mapTypeBtns) btn.textContent = t(`mm.mapType.${type}` as TKey);
        for (const [text, key] of sliderLabels) text.textContent = t(key);
        floorInfoBadge.textContent = t('mm.activeFloor');
        presetLabel.textContent = t('mm.presets');
        presetBottomLeft.textContent = t('mm.preset.bottomLeft');
        presetBottomLeft.title = t('mm.preset.bottomLeftTip');
        presetBottomCenter.textContent = t('mm.preset.bottomCenter');
        presetBottomCenter.title = t('mm.preset.bottomCenterTip');
        presetTopDown.textContent = t('mm.preset.topDown');
        presetTopDown.title = t('mm.preset.topDownTip');
        copyCoordsBtn.textContent = performance.now() < copiedUntil ? t('mm.copied') : t('mm.copy');
    }

    function sync() {
        if (textsLang !== getLangVersion()) applyTexts();
        panel.style.display = state.active ? 'block' : 'none';

        configTabBtn.style.background = state.panel === 'config' ? '#2668a6' : '#333';
        floorsTabBtn.style.background = state.panel === 'floors' ? '#2668a6' : '#333';
        minimapTabBtn.style.background = state.panel === 'minimap3d' ? '#2668a6' : '#333';
        configSection.style.display = state.panel === 'config' ? 'block' : 'none';
        floorsSection.style.display = state.panel === 'floors' ? 'block' : 'none';
        minimapSection.style.display = state.panel === 'minimap3d' ? 'block' : 'none';

        const displayMode = getVRMinimap3D?.()?.getDisplayMode();
        for (const [mode, btn] of displayBtns) btn.style.background = mode === displayMode ? '#2668a6' : '#444';
        const mapType = getVRMinimap3D?.()?.getMapType();
        for (const [type, btn] of mapTypeBtns) btn.style.background = type === mapType ? '#2668a6' : '#444';

        for (const { key } of PARAM_CATEGORIES) {
            const open = state.openCategory === key;
            const header = categoryHeaders.get(key)!;
            header.textContent = `${open ? '▾' : '▸'} ${header.dataset.label}`;
            categoryBodies.get(key)!.style.display = open ? 'block' : 'none';
        }

        for (const param of EDITABLE_PARAMS) {
            inputs[param.key]!.value = String(state.config[param.key]);
            valueLabels[param.key]!.textContent = state.config[param.key].toFixed(2);
        }
        const { levels } = getMapContext();
        const hasMap = levels.length > 0;
        saveBtn.disabled = !hasMap;
        saveBtn.style.opacity = saveBtn.disabled ? '0.5' : '1';
        const action = getRebuildAction(state);
        const percent = Math.round(state.buildProgress * 100);

        rebuildBtn.textContent = action === 'build'
            ? hasMap ? t('panel.rebuild') : t('panel.build')
            : t('panel.restart');
        // nothing new to apply while rebuilding with the same config
        rebuildBtn.disabled = action === 'cancel';
        rebuildBtn.style.opacity = rebuildBtn.disabled ? '0.5' : '1';
        cancelBuildBtn.style.display = state.isRebuilding ? 'block' : 'none';
        buildTrack.style.display = state.isRebuilding ? 'block' : 'none';
        buildFill.style.width = `${percent}%`;

        configStatus.textContent = state.isRebuilding
            ? t('panel.status.building', { percent, label: state.buildLabel }) + (state.isDirty ? t('panel.status.buildingDirty') : '')
            : state.isDirty ? t('panel.status.dirty')
            : hasMap ? '' : t('panel.status.noMap');
        configStatus.style.color = state.isRebuilding || hasMap ? '#888' : '#ff8844';

        const level = levels[state.floors.selectedFloorIdx];
        floorLabel.textContent = level
            ? `${t('floor', { id: level.id })} — Y=${level.floorY.toFixed(2)}m`
            : state.isRebuilding ? t('mapBuilding') : t('noMap');

        const vertical = state.floors.axisMode === 'vertical';
        axisBtn.textContent = vertical ? t('axis.vertical') : t('axis.horizontal');
        vNudgeUp.style.display = vertical ? 'block' : 'none';
        vNudgeDown.style.display = vertical ? 'block' : 'none';
        hNudgeXMinus.style.display = vertical ? 'none' : 'block';
        hNudgeXPlus.style.display = vertical ? 'none' : 'block';
        hNudgeZMinus.style.display = vertical ? 'none' : 'block';
        hNudgeZPlus.style.display = vertical ? 'none' : 'block';

        const { x, y, z } = state.floors.previewDelta;
        deltaLabel.textContent = `Δ x=${x.toFixed(2)} y=${y.toFixed(2)} z=${z.toFixed(2)}`;
        confirmBtn.disabled = !hasPendingPreview(state.floors);
        confirmBtn.style.opacity = confirmBtn.disabled ? '0.5' : '1';
    }

    sync();

    return { sync, dispose: () => panel.remove() };
}

// VR panel (canvas texture on a controller grip)

export interface VRConfigPanel {
    mesh: THREE.Mesh;
    texture: THREE.CanvasTexture;
    canvas: HTMLCanvasElement;
}

// Canvas pixels per logical pixel: drawing stays in canvasSize units, small texts stay readable in the headset
const VR_PANEL_PIXEL_RATIO = 3;

/** Side of the square VR edit panel, in metres: big enough to read without bringing it to the face */
export const VR_PANEL_SIZE = 0.28;

function prepareCanvas(canvas: HTMLCanvasElement, canvasSize: number): CanvasRenderingContext2D {
    const ctx = canvas.getContext('2d')!;
    canvas.width = canvas.height = canvasSize * VR_PANEL_PIXEL_RATIO;
    ctx.setTransform(VR_PANEL_PIXEL_RATIO, 0, 0, VR_PANEL_PIXEL_RATIO, 0, 0);
    return ctx;
}

/** @param parent the panel is added at its origin, the caller places it */
export function createVRConfigPanel(parent: THREE.Object3D, canvasSize = 256): VRConfigPanel {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = canvasSize * VR_PANEL_PIXEL_RATIO;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(VR_PANEL_SIZE, VR_PANEL_SIZE),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false })
    );
    mesh.renderOrder = HUD_RENDER_ORDER;
    parent.add(mesh);

    return { mesh, texture, canvas };
}

// Draw the appropriate sub-panel (config tuning or floor repositioning) for the active tab
/** What a spot of the VR panel does when the controller's ray clicks it */
export type PanelTarget =
    | { kind: 'tab'; panel: EditPanel }
    /** slider: the param's value bar, from x0 (min) to x1 (max) */
    | { kind: 'configRow'; index: number; slider?: { x0: number; x1: number } }
    | { kind: 'floor'; index: number }
    | { kind: 'cancelFloorMove' }
    | { kind: 'axis' };

/** Clickable area of the VR panel, in canvasSize units from its top left corner */
export interface PanelRegion {
    x: number;
    y: number;
    w: number;
    h: number;
    target: PanelTarget;
}

/**
 * Draw the appropriate sub-panel (config tuning or floor repositioning) for the active tab
 * @return its clickable areas, for the controller's ray
 */
export function renderConfigPanel(
    state: EditModeState,
    map: MapContext,
    canvas: HTMLCanvasElement,
    canvasSize = 256,
): PanelRegion[] {
    const regions: PanelRegion[] = [];
    if (state.panel === 'config') renderConfigParamsPanel(state, map, canvas, canvasSize, regions);
    else renderFloorsPanel(state, map, canvas, canvasSize, regions);
    return regions;
}

const CATEGORY_ROW_H = 20;
const PARAM_ROW_H = 22;
const ACTION_ROW_H = 30;

/**
 * Button of a VR panel (config list's reset / save, floors panel's cancel): greyed when there's nothing to do,
 * green with its "done" label for a moment after being pressed
 */
function drawPanelButton(
    ctx: CanvasRenderingContext2D, label: string, y: number, h: number, canvasSize: number,
    { enabled, selected, done }: { enabled: boolean; selected: boolean; done: boolean },
): void {
    const x = 12, w = canvasSize - 24, top = y + 4, height = h - 6;

    ctx.fillStyle = done ? '#1f6b3a' : !enabled ? '#2a2a2a' : selected ? '#2668a6' : '#24384d';
    ctx.fillRect(x, top, w, height);
    if (selected) {
        ctx.strokeStyle = '#ffc83c';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, top + 1, w - 2, height - 2);
    }

    ctx.fillStyle = enabled || done ? '#fff' : '#666';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, canvasSize / 2, top + height / 2 + 4);
}

/** Label and state of a button of the VR config list */
function configActionButton(action: ConfigAction, state: EditModeState, map: MapContext): { label: string; enabled: boolean; done: boolean } {
    const done = isActionFlashing(state, action);
    if (action === 'reset') {
        return { label: done ? t('vr.defaultsDone') : t('vr.defaults'), enabled: true, done };
    }
    const enabled = map.levelCount > 0;
    return { label: done ? t('vr.saveDone') : enabled ? t('vr.save') : t('vr.nothingToSave'), enabled, done };
}

/**
 * Draw the config-tuning panel: category headers with the params of the open one, scrolled to keep
 * the selection in view, key hints + status line at the bottom (rebuilding / dirty / up to date)
 */
function renderConfigParamsPanel(state: EditModeState, map: MapContext, canvas: HTMLCanvasElement, canvasSize: number, regions: PanelRegion[]): void {
    const ctx = prepareCanvas(canvas, canvasSize);

    ctx.fillStyle = 'rgba(10,10,10,0.92)';
    ctx.fillRect(0, 0, canvasSize, canvasSize);

    drawPanelTabs(ctx, state.panel, canvasSize, regions);

    // List viewport, between the title and the key hints
    const listTop = 30;
    const listBottom = canvasSize - 62;
    const viewH = listBottom - listTop;

    const rows = getConfigRows(state);
    const selected = Math.min(state.selectedRow, rows.length - 1);
    const heights = rows.map(row => row.kind === 'param' ? PARAM_ROW_H : row.kind === 'action' ? ACTION_ROW_H : CATEGORY_ROW_H);
    const tops: number[] = [];
    let contentH = 0;
    for (const h of heights) { tops.push(contentH); contentH += h; }

    // Keep the selected row centered when the list is taller than the viewport
    const maxScroll = Math.max(0, contentH - viewH);
    const scroll = state.selectedByPointer
        ? Math.min(state.listScroll, maxScroll)
        : Math.max(0, Math.min(maxScroll, tops[selected] + heights[selected] / 2 - viewH / 2));
    state.listScroll = scroll;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, listTop, canvasSize, viewH);
    ctx.clip();

    rows.forEach((row, idx) => {
        const y = listTop + tops[idx] - scroll;
        const h = heights[idx];
        if (y + h < listTop || y > listBottom) return;
        // clickable within the list viewport only
        const top = Math.max(y, listTop), bottom = Math.min(y + h, listBottom);
        regions.push({
            x: 6, y: top, w: canvasSize - 12, h: bottom - top,
            target: { kind: 'configRow', index: idx, slider: row.kind === 'param' ? { x0: 20, x1: canvasSize - 12 } : undefined },
        });
        const isSelected = idx === selected;

        if (isSelected && row.kind !== 'action') {
            ctx.fillStyle = 'rgba(255,200,60,0.2)';
            ctx.fillRect(6, y + 1, canvasSize - 12, h - 2);
        }

        if (row.kind === 'action') {
            const { label, enabled, done } = configActionButton(row.action, state, map);
            drawPanelButton(ctx, label, y, h, canvasSize, { enabled, selected: isSelected, done });
            return;
        }

        if (row.kind === 'category') {
            const open = state.openCategory === row.category;
            ctx.fillStyle = isSelected ? '#ffc83c' : '#ffee44';
            ctx.font = 'bold 12px monospace';
            ctx.textAlign = 'left';
            ctx.fillText(`${open ? '▾' : '▸'} ${row.label}`, 10, y + 14);
            ctx.fillStyle = '#888';
            ctx.font = '10px monospace';
            ctx.textAlign = 'right';
            ctx.fillText(`${row.count}`, canvasSize - 12, y + 14);
            return;
        }

        const { param } = row;
        const value = state.config[param.key];
        ctx.fillStyle = isSelected ? '#ffc83c' : '#ccc';
        ctx.font = `${isSelected ? 'bold ' : ''}11px monospace`;
        ctx.textAlign = 'left';
        ctx.fillText(param.label, 20, y + 13);
        ctx.font = `${isSelected ? 'bold ' : ''}12px monospace`;
        ctx.textAlign = 'right';
        // integer params (e.g. opening radius) are rounded when applied, show them the same way
        ctx.fillText(param.step >= 1 ? `${Math.round(value)}` : value.toFixed(2), canvasSize - 12, y + 13);

        // Position of the value within its range
        const t = (value - param.min) / (param.max - param.min);
        ctx.fillStyle = '#333';
        ctx.fillRect(20, y + 17, canvasSize - 32, 2);
        ctx.fillStyle = isSelected ? '#ffc83c' : '#777';
        ctx.fillRect(20, y + 17, (canvasSize - 32) * t, 2);
    });
    ctx.restore();

    // More rows above / below
    ctx.fillStyle = '#888';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    if (scroll > 0) ctx.fillText('▲', canvasSize / 2, listTop + 7);
    if (scroll < contentH - viewH) ctx.fillText('▼', canvasSize / 2, listBottom - 1);

    ctx.fillText(t('vr.configHint1'), canvasSize / 2, canvasSize - 44);
    ctx.fillText(t('vr.configHint2'), canvasSize / 2, canvasSize - 30);

    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = state.isRebuilding ? '#ffc83c' : state.isDirty || map.levelCount === 0 ? '#ff8844' : '#55ff88';
    ctx.fillText(rebuildStatusText(state, map), canvasSize / 2, canvasSize - 12);

    // Progress of the running rebuild, under the status line
    if (state.isRebuilding) {
        ctx.fillStyle = '#333';
        ctx.fillRect(20, canvasSize - 6, canvasSize - 40, 3);
        ctx.fillStyle = '#ffc83c';
        ctx.fillRect(20, canvasSize - 6, (canvasSize - 40) * state.buildProgress, 3);
    }
}

/** Status line of the VR config panel, ending with what the B button does now */
function rebuildStatusText(state: EditModeState, map: MapContext): string {
    const percent = Math.round(state.buildProgress * 100);
    switch (getRebuildAction(state)) {
        case 'cancel': return t('vr.status.cancel', { percent });
        case 'restart': return t('vr.status.restart', { percent });
        case 'build':
            if (map.levelCount === 0) return t('vr.status.noMap');
            return state.isDirty ? t('vr.status.dirty') : t('vr.status.upToDate');
    }
}

// Tabs of the VR panel, cycled by the left stick click (the minimap 3D tab is desktop only)
const VR_PANEL_TABS: { panel: EditPanel; readonly label: string }[] = [
    { panel: 'config', get label() { return t('panel.tab.config'); } },
    { panel: 'floors', get label() { return t('panel.tab.floors'); } },
];

/** Tab bar at the top of the VR panel: every tab, the shown one highlighted */
function drawPanelTabs(ctx: CanvasRenderingContext2D, active: EditPanel, canvasSize: number, regions: PanelRegion[]): void {
    const margin = 6, gap = 4, top = 5, height = 19;
    const width = (canvasSize - 2 * margin - gap * (VR_PANEL_TABS.length - 1)) / VR_PANEL_TABS.length;

    ctx.textAlign = 'center';
    VR_PANEL_TABS.forEach(({ panel, label }, i) => {
        const x = margin + i * (width + gap);
        const isActive = panel === active;
        regions.push({ x, y: top, w: width, h: height, target: { kind: 'tab', panel } });
        ctx.fillStyle = isActive ? '#2668a6' : '#2a2a2a';
        ctx.fillRect(x, top, width, height);
        if (isActive) {
            ctx.fillStyle = '#ffee44';
            ctx.fillRect(x, top + height - 2, width, 2);
        }
        ctx.fillStyle = isActive ? '#fff' : '#888';
        ctx.font = `${isActive ? 'bold ' : ''}12px monospace`;
        ctx.fillText(label, x + width / 2, top + 14);
    });
}

// Draw the floor-repositioning panel: floor list with the active one highlighted, axis + delta info
function renderFloorsPanel(state: EditModeState, map: MapContext, canvas: HTMLCanvasElement, canvasSize: number, regions: PanelRegion[]): void {
    const ctx = prepareCanvas(canvas, canvasSize);

    ctx.fillStyle = 'rgba(10,10,10,0.92)';
    ctx.fillRect(0, 0, canvasSize, canvasSize);

    drawPanelTabs(ctx, state.panel, canvasSize, regions);

    const rowH = 22;
    const startY = 36;

    if (map.levelCount === 0) {
        ctx.fillStyle = '#ccc';
        ctx.font = '12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(state.isRebuilding ? t('mapBuilding') : t('noMap'), canvasSize / 2, canvasSize / 2 - 8);
        ctx.fillStyle = '#888';
        ctx.font = '10px monospace';
        ctx.fillText(t('vr.floorsNoMapHint'), canvasSize / 2, canvasSize / 2 + 12);
        return;
    }

    map.levels.forEach((level, idx) => {
        // floor 0 (lowest) at the bottom
        const rowFromTop = map.levels.length - 1 - idx;
        const y = startY + rowFromTop * rowH;
        const isSelected = idx === state.floors.selectedFloorIdx;
        regions.push({ x: 8, y: y - 4, w: canvasSize - 16, h: rowH - 4, target: { kind: 'floor', index: idx } });

        // with the cancel button selected, the floor stays the one being moved: no selection fill
        if (isSelected && !state.floors.cancelSelected) {
            ctx.fillStyle = 'rgba(255,200,60,0.2)';
            ctx.fillRect(8, y - 4, canvasSize - 16, rowH - 4);
        }

        ctx.fillStyle = isSelected ? '#ffc83c' : '#ccc';
        ctx.font = `${isSelected ? 'bold ' : ''}12px monospace`;
        ctx.textAlign = 'left';
        ctx.fillText(t('floor', { id: level.id }), 14, y + 12);

        ctx.textAlign = 'right';
        ctx.fillText(`Y=${level.floorY.toFixed(2)}m`, canvasSize - 14, y + 12);
    });

    const cancelH = 26;
    const pending = hasPendingPreview(state.floors);
    const cancelDone = isActionFlashing(state, 'cancelFloorMove');
    const cancelY = startY + map.levels.length * rowH - 4;
    regions.push({ x: 12, y: cancelY + 4, w: canvasSize - 24, h: cancelH - 6, target: { kind: 'cancelFloorMove' } });
    drawPanelButton(ctx, cancelDone ? t('vr.cancelMoveDone') : t('vr.cancelMove'), cancelY, cancelH, canvasSize,
        { enabled: pending, selected: state.floors.cancelSelected, done: cancelDone });

    const infoY = startY + map.levels.length * rowH + cancelH + 10;
    regions.push({ x: 8, y: infoY - 14, w: canvasSize - 16, h: 20, target: { kind: 'axis' } });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#55ddff';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(
        state.floors.axisMode === 'vertical' ? t('axis.vertical') : t('axis.horizontal'),
        canvasSize / 2, infoY
    );

    const { x, y, z } = state.floors.previewDelta;
    ctx.fillStyle = '#ccc';
    ctx.font = '11px monospace';
    ctx.fillText(`Δ x=${x.toFixed(2)} y=${y.toFixed(2)} z=${z.toFixed(2)}`, canvasSize / 2, infoY + 18);

    ctx.font = '10px monospace';
    ctx.fillStyle = '#888';
    ctx.fillText(t('vr.floorsHint1'), canvasSize / 2, canvasSize - 44);
    ctx.fillText(t('vr.floorsHint2'), canvasSize / 2, canvasSize - 30);

    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = hasPendingPreview(state.floors) ? '#ff8844' : '#55ff88';
    ctx.fillText(hasPendingPreview(state.floors) ? t('vr.floorsPending') : t('vr.floorsNoChange'), canvasSize / 2, canvasSize - 12);
}
