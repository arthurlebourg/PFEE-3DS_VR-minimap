import type { MinimapConfig } from './minimap.js';

export const DEFAULT_MINIMAP_CONFIG: MinimapConfig = {
    gridSize: 0.1,
    minWalkableArea: 3.0, // m², a floor smaller than this is noise (tank top, roof bump)
    normalThreshold: 0.7,
    voxYThr: 0.15,
    minFloorGap: 1.5, // m, surfaces closer than this above a floor (furniture, landings, raised parts) are part of it: no one stands under 1.5 m
    histoHeightSize: 0.15,
    minPeakArea: 2,
    floorOpeningRadius: 5, // cells, opening by reconstruction: areas with nothing wider than this disk are noise and removed (0 = off)
    // Wall detection
    wallScanHeight: 1.3, // metres above floorY where horizontal rays are fired: above furniture, under door lintels
    wallNormalThreshold: 0.3, // |normal.y| < this => wall (0 = perfectly vertical only)
    // Ground variation connectors
    minStairArea: 0.15, // m², filters out single-cell raycast noise
    maxStairArea: 30, // m², > treat as sub-level, not staircase. Also holds the flat floor around the seed (see maxLandingRun)
    maxSlopeDeg: 60, // °, steepest slope a stair flood climbs: max Y rise per cell = gridSize * tan(maxSlopeDeg), or a 0.25 m riser
    stairFlatTolerance: 0.03, // m, |deltaY| under this still counts as a flat step (keep it well under the max rise per cell)
    maxLandingRun: 2.0, // m, max consecutive flat run before considering that's a dead end: across the landing of a U-shaped staircase
    // Room segmentation
    doorWidth: 1.0, // openings narrower than this (m) split two rooms
    minRoomArea: 1.5, // rooms smaller than this (m²) are merged into a neighbour
    minRoomWidth: 0.5, // rooms narrower than this everywhere (m) are removed (gaps between two walls)
    corridorMaxWidth: 2.0, // mean width (m) under which a long room...
    corridorMinElongation: 4.0, // ...with length / width above this is a corridor
};
