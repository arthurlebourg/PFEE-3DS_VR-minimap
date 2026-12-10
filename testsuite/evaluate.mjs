export const TOLERANCE = {
    scale: 0.01,
    floorY: 0.5,
    floorArea: 0.25,
    stairDistance: 1.5,
};

export const WEIGHTS = { scale: 15, floors: 25, areas: 15, stairs: 30, fakeStairs: 15 };

export const VERDICTS = [{ min: 85, label: 'usable' }, { min: 50, label: 'partial' }, { min: -Infinity, label: 'fail' }];

export function cellPosition(map, cell) {
    return {
        x: map.sceneBounds.sceneMinX + (cell.c + 0.5) * map.gridSize,
        z: map.sceneBounds.sceneMinZ + (cell.r + 0.5) * map.gridSize,
    };
}

export function walkableArea(level, gridSize) {
    let cells = 0;
    for (const row of level.walkable) for (const walkable of row) if (walkable) cells++;
    return cells * gridSize * gridSize;
}

function distanceToStair(map, connector, point) {
    let best = Infinity;
    for (const cell of connector.cells) {
        const { x, z } = cellPosition(map, cell);
        best = Math.min(best, Math.hypot(x - point.x, z - point.z));
    }
    return best;
}

function matchClosest(pairs) {
    const matched = new Map();
    const usedB = new Set();
    for (const { a, b } of [...pairs].sort((p, q) => p.cost - q.cost)) {
        if (matched.has(a) || usedB.has(b)) continue;
        matched.set(a, b);
        usedB.add(b);
    }
    return matched;
}

function scoreOf(parts) {
    let sum = 0;
    let weights = 0;
    for (const [part, value] of Object.entries(parts)) {
        if (value === null) continue;
        sum += WEIGHTS[part] * value;
        weights += WEIGHTS[part];
    }
    return weights ? Math.round((1000 * sum) / weights) / 10 : null;
}

export function verdictOf(score) {
    return score === null ? null : VERDICTS.find(v => score >= v.min).label;
}

export function evaluate(map, scale, truth) {
    const levels = map.levels.map(level => ({ id: level.id, y: level.floorY, area: walkableArea(level, map.gridSize) }));
    const k = truth.scale ? scale / truth.scale : 1;
    truth = {
        ...truth,
        floors: truth.floors.map(f => ({ ...f, y: f.y * k, area: f.area == null ? f.area : f.area * k * k })),
        stairs: truth.stairs.map(s => ({ ...s, x: s.x * k, z: s.z * k })),
    };

    const floorPairs = [];
    truth.floors.forEach((floor, a) => levels.forEach((level, b) => {
        const cost = Math.abs(level.y - floor.y);
        if (cost <= TOLERANCE.floorY) floorPairs.push({ a, b, cost });
    }));
    const floorMatch = matchClosest(floorPairs);
    const floors = truth.floors.map((floor, i) => {
        const level = floorMatch.has(i) ? levels[floorMatch.get(i)] : null;
        const areaError = level && floor.area != null ? (level.area - floor.area) / floor.area : null;
        return { ...floor, detected: level, areaError, areaOk: areaError === null ? null : Math.abs(areaError) <= TOLERANCE.floorArea };
    });
    const required = floors.filter(f => !f.optional);
    const optional = floors.length - required.length;
    const matchedLevels = new Set(floors.filter(f => f.detected).map(f => f.detected.id));
    const extraFloors = levels.filter(l => !matchedLevels.has(l.id)).length;
    const foundRequired = required.filter(f => f.detected).length;
    const foundOptional = floors.filter(f => f.optional && f.detected).length;

    const resolved = map.connectors.filter(c => c.resolved);
    const stairPairs = [];
    truth.stairs.forEach((stair, a) => {
        const from = floors[stair.from]?.detected?.id;
        const to = floors[stair.to]?.detected?.id;
        if (from == null || to == null) return;
        resolved.forEach((connector, b) => {
            const sameFloors = (connector.fromFloorId === from && connector.toFloorId === to)
                || (connector.fromFloorId === to && connector.toFloorId === from);
            if (!sameFloors) return;
            const cost = distanceToStair(map, connector, stair);
            if (cost <= TOLERANCE.stairDistance) stairPairs.push({ a, b, cost });
        });
    });
    const stairMatch = matchClosest(stairPairs);
    const stairs = truth.stairs.map((stair, i) => ({ ...stair, found: stairMatch.has(i) }));
    const matchedConnectors = new Set([...stairMatch.values()].map(b => resolved[b]));
    const connectorStatus = map.connectors.map(c => !c.resolved ? 'deadEnd' : matchedConnectors.has(c) ? 'matched' : 'extra');
    const extraStairs = connectorStatus.filter(s => s === 'extra').length;
    const deadEnds = connectorStatus.filter(s => s === 'deadEnd').length;
    const requiredStairs = stairs.filter(s => !s.optional);
    const foundStairs = requiredStairs.filter(s => s.found).length;

    const annotated = truth.status === 'draft' || truth.status === 'checked';
    const withArea = required.filter(f => f.area != null);
    const checks = {
        scale: truth.scale == null ? null : Math.abs(scale / truth.scale - 1) <= (truth.scaleTolerance ?? TOLERANCE.scale),
        floorCount: levels.length >= required.length && levels.length <= required.length + optional,
        floorHeights: foundRequired === required.length && extraFloors === 0,
        floorAreas: withArea.length === 0 ? null : withArea.every(f => f.areaOk),
        stairs: foundStairs === requiredStairs.length,
        noFakeStairs: extraStairs + deadEnds === 0,
    };

    const consideredLevels = levels.length - foundOptional;
    const parts = {
        scale: checks.scale === null ? null : Number(checks.scale),
        floors: required.length + consideredLevels ? (2 * foundRequired) / (required.length + consideredLevels) : null,
        areas: withArea.length
            ? withArea.reduce((sum, f) => sum + (f.detected ? Math.max(0, 1 - Math.abs(f.areaError) / (2 * TOLERANCE.floorArea)) : 0), 0) / withArea.length
            : null,
        stairs: requiredStairs.length ? foundStairs / requiredStairs.length : null,
        fakeStairs: 1 / (1 + extraStairs + deadEnds),
    };
    const score = annotated ? scoreOf(parts) : null;

    return {
        levels, floors, required: required.length, optional, extraFloors,
        stairs, requiredStairs: requiredStairs.length, foundStairs, resolved: resolved.length, connectors: map.connectors.length, extraStairs, deadEnds, connectorStatus,
        withArea: withArea.length, scaleOk: checks.scale, checks: annotated ? checks : null, parts: annotated ? parts : null,
        score, verdict: verdictOf(score),
    };
}

export function asGroundTruth(map, floorSurfaceArea) {
    const round = value => Number(value.toFixed(2));
    const floors = map.levels.map(level => ({ y: round(level.floorY), area: Math.round(floorSurfaceArea(level)) }));
    const index = new Map(map.levels.map((level, i) => [level.id, i]));
    const stairs = map.connectors.filter(c => c.resolved).map(connector => {
        const points = connector.cells.map(cell => cellPosition(map, cell));
        const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
        const cz = points.reduce((s, p) => s + p.z, 0) / points.length;
        const point = points.reduce((best, p) => Math.hypot(p.x - cx, p.z - cz) < Math.hypot(best.x - cx, best.z - cz) ? p : best);
        return { from: index.get(connector.fromFloorId), to: index.get(connector.toFloorId), x: round(point.x), z: round(point.z) };
    });
    return { floors, stairs };
}
