# VR Minimap Project Setup (WebXR + HTTPS)

This project is a Three.js template using TypeScript and Vite, configured for WebXR development.

## Context

Large 3D environments such as multi-storey buildings, industrial plants or scaffoldings are hard to explore in VR: you quickly lose track of where you are, which floor you are on and how rooms connect.

This project loads a `.glb` model of a building and analyses its geometry to generate a minimap without any manual annotation:

- **Unit and scale detection**: guesses the model's unit (metres, centimetres, inches, feet...) from typical storey heights.
- **Floor detection**: finds the walkable levels of the building with a walkable grid computed by raycasting (accelerated with `three-mesh-bvh`).
- **Wall and stair detection**: marks walls on the grid and links floors through the staircases they share.
- **Room segmentation**: splits each floor into rooms and corridors (distance transform and seeded region growing).
- **2D / 3D minimap**: displays the result as a HUD minimap on desktop and as a 3D minimap held in the left hand in VR.

Built with [Three.js](https://threejs.org/), TypeScript and Vite. Runs in the browser, on desktop and on WebXR headsets (controls designed for Meta Quest Touch controllers).

## Build

[Examples to get started with XR](https://threejs.org/examples/?q=webxr)

### 1. Prerequisites
- **Node.js**: Ensure you have Node.js installed (v20.19.0+ or v22+ recommended).
- **Network**: Your VR headset and your computer must be on the **same Wi-Fi network**.

### 2. Installation
```bash
npm install
```

### 3. Add models
Put your `.glb` models in the `models/` folder (they are git-ignored, don't commit them). See [Some examples models](#some-examples-models-to-use-dont-commit-them-to-the-git) below.

Saved maps (`<model>_sceneMap.json`, downloaded with the **💾 Save map** button) go in the `maps/` folder: the start screen offers them for the matching model, so you don't have to recompute the map each time.

### 4. Running the project
```bash
npm run dev
```
The output will look like this:
```bash
VITE v8.x.x  ready in 400 ms

  ➜  Local:   https://localhost:5173/
  ➜  Network: [https://192.168.1.](https://192.168.1.)XX:5173/
```

Other scripts:

| Command | Description |
|---|---|
| `npm run build` | Type-check (`tsc`) and build for production into `dist/` |
| `npm run preview` | Serve the production build locally |

> The model / map catalog (`/api/catalog`) is served by a Vite plugin (`vitePlugins/assetCatalog.ts`), so use `npm run dev` to pick models from the start screen.

### Connecting your Headset

1. Look for the Network URL in your terminal (e.g., `https://192.168.1.25:5173`).
2. Put on your VR headset and open the Browser (Oculus Browser, Wolvic, etc.).
3. Type the Network URL exactly as it appears (don't forget the `s` in `https`).
4. SSL Warning: since we use a self-signed certificate, the browser will show a warning ("Your connection is not private"). Click **Advanced**, then **Proceed to 192.168.1.XX (unsafe)**.
5. Click the **Enter VR** button at the bottom of the page.

### Use the emulator

Using Chrome, install the [Immersive Web Emulator](https://chromewebstore.google.com/detail/immersive-web-emulator/cgffilbpcibhmcfbgggfhfolhkfbhmik) from Meta.

Open your webpage, then open the developer tools (`F12`) and look for the **WebXR** tab at the top.

## Usage

On launch, the start screen lets you pick a model from `models/`, an optional saved map from `maps/` and, without a map, the model's unit (or auto-detection). You can choose to start computing the map right away or to open the edit mode first to tune the parameters.

### Features

| Feature | Description |
|---|---|
| Automatic map building | Floors, walls, stairs and rooms detected from the model's geometry, with a progress bar |
| Save / load maps | Save the computed map as JSON and reload it from the start screen |
| 3D minimap | Minimap held in the left hand in VR, can be shown / hidden and zoomed |
| Display modes | Whole floor, current room only, or current room and its neighbours |
| Floor navigation | Point at a floor of the minimap to teleport there, or go up / down floor by floor |
| Edit mode | Config panel (desktop HTML overlay or VR panel) to tune the detection parameters, rebuild the map, move floors and tweak the 3D minimap |
| VR menu | Controls help, replay the tutorial, language, change map |
| Tutorial | Short first-launch tutorial in VR (moving, minimap, menu and edit mode) |
| Language | Whole interface in French or English: 🌐 button (start screen, bottom left of the scene, edit panel), `L` key, or the VR menu. Remembered per browser, defaults to the browser's language |
| Feedback | Haptic feedback and short messages above the hand for VR actions |
| Debug overlay | Grid showing the walkable cells, walls and stairs |

### Controls

#### Desktop (keyboard and mouse)

| Input | Action |
|---|---|
| Mouse | Orbit / pan / zoom the camera |
| `M` | Show / hide the minimap |
| `V` | Cycle the minimap display mode (whole floor → room → room and neighbours) |
| `E` | Toggle the edit mode (config panel) |
| `R` | Rebuild the map (edit mode only) |
| `H` | Show / hide the debug overlay |
| `G` | Debug overlay: show stairs only |
| `B` | Toggle the minimap type (classic / whole building) |
| `L` | Switch the language (French / English) |

#### VR (Meta Quest Touch controllers)

The left hand is for the minimap and moving, the right hand for turning, floors and the edit mode. The full help is also available in the headset from the menu (`B`).

| Controller | Input | Action |
|---|---|---|
| Left | Thumbstick | Move |
| Left | Thumbstick click | Show / hide the minimap |
| Left | Trigger | Cycle the minimap display mode |
| Left | Grip (hold) | Zoom the minimap |
| Left | `Y` / `X` | Go up / down one floor |
| Right | Thumbstick ↔ | Turn |
| Right | Thumbstick ↕ while aiming at the minimap | Select a floor (±1 per flick) |
| Right | Trigger while aiming at a minimap floor | Teleport to that floor |
| Right | Trigger (hold) + thumbstick ↕ | Move ±n floors |
| Right | Grip | Show / hide the debug grid |
| Right | `A` | Enter / leave the edit mode |
| Right | `B` | Open the menu (controls help, tutorial, language, change map) |

In the edit mode, the right controller drives the panel:

| Input | Action |
|---|---|
| Trigger while aiming at the panel | Click / drag (tabs, rows, buttons, sliders) |
| Thumbstick ↕ / ↔ | Select a row / change tab (floors tab: ↕ selects a floor) |
| Thumbstick click | Validate (floors tab: switch the axis) |
| Trigger (hold) + thumbstick | Adjust the value (floors tab: move the floor) |
| `B` | Compute / rebuild / stop the map (floors tab: confirm the move) |
| `A` | Leave the edit mode |

# Some examples models to use (don't commit them to the git)

[apartment 2 4F～7Ｆ in japan](https://sketchfab.com/3d-models/apartment-2-4f7f-in-japan-2f22bce6d02e4012a784780376dc28be)

[Catari scaffolding model designed with PON CAD](https://sketchfab.com/3d-models/catari-scaffolding-model-designed-with-pon-cad-464ffb914dfd4421a8b58ac2181bf034)

[Plant-3](https://sketchfab.com/3d-models/plant-3-11fa1d82f2394c3aaa2a12329ef8dd2b)

# Contribute

## Git Rules

### Branching Strategy

- All development work must be based on the  **dev** branch.
- New features must be created from **dev** and merged back into **dev** through a pull request.

### Branch Naming Convention

Use the following format for branch names:

> <parent-branch>_<feature-name>

Example:

Movement branch from dev
> dev_movement

joystickXYZ branch from movement
> movement_joystickXYZ

### Release Process

When preparing a new release:
1. Ensure **dev** branch up to date
2. Rebase **dev** onto **main**
3. Create a version tag following *vX.X.X*
4. Push tag

Example:
```shell
git checkout dev
git rebase main

git checkout main
git merge dev --ff-only

git tag -a v1.2.0 -m "v1.2.0"
git push origin main --follow-tags
```

# Translations

Every text shown to the user goes through `t()` from [`src/i18n.ts`](src/i18n.ts), which holds the French and English dictionaries (the English one must have every key of the French one, `tsc` checks it). To add a text, add its key to both dictionaries and call `t('my.key', { var: value })`. Texts drawn on a canvas (VR panels, minimap, tutorial) are redrawn when the language changes: compare `getLangVersion()` with the one they were drawn at, or listen to `onLangChange()`. Console logs stay in English.

# Detection testsuite

`npm run test` scores the scale, floor and stair detection on annotated models and tunes the build parameters: see [testsuite/README.md](testsuite/README.md).
