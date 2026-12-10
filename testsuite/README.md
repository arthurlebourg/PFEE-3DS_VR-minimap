# Detection testsuite

Builds the minimap of every model listed in `groundTruth.json` and found in `models/`, the way the app does with the
"Auto" unit and the default parameters (`src/defaultConfig.ts`), then scores it against the model's annotations: real
unit, floors (height, area) and stairs (which floors, where). With `--tune`, searches the parameter values with the best
mean score over the annotated models.

```bash
npm run test                                # every model: table in the console
npm run test -- submarine a380              # only these (name or file contains the text)
npm run test -- --details                   # + each annotated floor and stair, found or not
npm run test -- --set minFloorGap=1.2       # try a parameter value
npm run test -- --tune                      # search the best parameters (a few minutes)
npm run test -- --md results.md             # + the table in a file, for the slides (--csv, --json too)
npm run test -- submarine --list --views    # what was detected + images, to annotate a model
```

Node >= 22.18. Each model is built in its own process, several at a time (`--jobs n`, default: CPU count - 1).
Models aren't in the repo: put them in `models/`, the link of each one is in `groundTruth.json` (`source`).

## The table

| Column | |
|---|---|
| Triangles · meshes | size of the model |
| Scale | auto-scale (power of 10) → unit detected, ✓ when it's the annotated one |
| Size (m) | model size at that scale |
| Peaks → floors | peaks of the height histogram → floors kept (furniture and landings merged into their floor) |
| Floors | floors detected / annotated, (+n) optional ones |
| Floor areas | floors whose walkable area is within ±25 % of the annotated one |
| Stairs found | annotated stairs found / annotated (not annotated models: stairs resolved) |
| Fake stairs | stairs found that aren't annotated + stairs leading nowhere (dead ends) |
| Build | build time of the map |
| Score, Verdict | out of 100: usable from 85, partial from 50, else fail |

## What a good detection is

| Check | Passes when | Weight in the score |
|---|---|---|
| Scale | the unit found is the model's real unit (±1 %) | 15 |
| Floors | every annotated floor has a detected one within 0.5 m, and no other floor is detected (optional floors may be detected or not). Score: F1 of the floors | 25 |
| Floor areas | the walkable area of each floor is within ±25 % of the annotated one. Score: 1 when exact, 0.5 at 25 %, 0 from 50 % | 15 |
| Stairs found | every annotated stair is found: a stair linking the same two floors, less than 1.5 m from the annotated point. Score: share found | 30 |
| Fake stairs | no other stair, and no stair leading nowhere. Score: 1 / (1 + fake stairs) | 15 |

A part that doesn't apply (no annotated area, no stair) is left out of the score. The annotations are made at the
model's real scale and brought to the scale it was built at before matching: a wrong unit only fails the scale check,
the floors and stairs are scored in the model's own frame. A resized model (fit into a unit cube when exported) gives
its own `scaleTolerance`: its real scale is only measured. Tolerances and weights:
`evaluate.mjs`.

What counts as a floor: a level a person can walk on, inside the model or on an exterior deck they can reach (terrace,
outer deck of a ship). Roofs and outer shells that nothing leads to are not floors (the top of a fuselage), or are
optional when it's debatable (a flat roof with no stairs). A stair is one link between two consecutive floors in one
place: a U-shaped staircase between two floors is one stair, a stairwell through 4 floors is 3. Inclined ladders are
optional stairs (they link floors, finding them is a plus, missing them isn't a fault); vertical ladders aren't
annotated: the detection doesn't look for them. Optional stairs (to an optional floor, unsure ones) are marked
`"optional": true` too.

## Tuning the parameters

`npm run test -- --tune` builds the annotated models again and again (coordinate descent): for each parameter of
`TUNABLE` (run.mjs) in turn, it tries each value with the others fixed and keeps the one that raises the mean score,
until a pass changes nothing (`--rounds n`, default 2). It prints the scores of every value tried, the score of each
model with the current and the tuned parameters, and the parameters to change in `src/defaultConfig.ts`.

With few annotated models, the tuned values fit those models and may not fit others: mark one or two models
`"holdout": true` in `groundTruth.json`, they're left out of the tuning and only scored at the end, to check the tuned
values on models they weren't tuned on. Parameters given with `--set` stay fixed. Only the parameters that change the
scored results are tuned (floors and stairs, not walls nor rooms); `gridSize` isn't either (time), try it with `--set`.

## Annotate a model

1. Add it to `groundTruth.json` with `"status": "todo"`, its file, its `source` link and its real `scale`
   (0.001 mm, 0.01 cm, 0.0254 inches, 0.3048 feet, 1 metres).
2. `npm run test -- <model> --list --views`: prints what was detected in the ground truth format, and writes in
   `testsuite/out/<model>/`:
   - `profile-x.png`, `profile-z.png`: side views of every floor surface, the detected floors in cyan. Floors are the long
     horizontal lines, stairs the slanted ones.
   - `floor-<i>.png`: top view of each detected floor on a grid in metres (the coordinates of `groundTruth.json`). Grey:
     walkable floor, orange: higher surfaces (steps, furniture, light = high), blue: lower ones, black: detected walls.
     Detected stairs leaving this floor: green = matches an annotated stair, magenta = extra, red = dead end.
     Annotated stairs: white circle (1.5 m tolerance).
3. Check each floor and stair against the images and the model in the app, then fill `floors` (`y`, `area` in m²,
   `label`, `optional`) and `stairs` (`from` and `to` = indices in `floors`, `x`, `z` = any point on the stair). The
   detected values are a start, not the truth: add what was missed, remove what's fake. The printed areas are every
   floor surface within 0.3 m of the floor's height: remove what isn't floor (wings, roofs).
4. Set `"status": "draft"`, then `"checked"` once someone else has checked it.

## How it runs

`run.mjs` starts one process per model (`worker.mjs`). It loads the GLB without its textures (Node can't decode
images, they play no part in the detection) and bakes all its triangles into one mesh per material side before
raycasting: same hits as in the app, much faster. Then it runs the app's own code: `detectModelScale`
(src/unitDetection.ts) and `buildSceneMap` (src/minimapBuilder.ts), and scores the map (`evaluate.mjs`).
