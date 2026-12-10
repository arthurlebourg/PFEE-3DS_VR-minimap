# VR Minimap Project Setup (WebXR + HTTPS)

This project is a Three.js template using TypeScript and Vite, configured for WebXR development.

## Getting Started

[Examples to get started with XR](https://threejs.org/examples/?q=webxr)

### 1. Prerequisites
- **Node.js**: Ensure you have Node.js installed (v20.19.0+ or v22+ recommended).
- **Network**: Your VR headset and your computer must be on the **same Wi-Fi network**.

### 2. Installation
```bash
npm install
```

### 3. Running the project
```bash
npm run dev
```
The output will look like this:
```bash
VITE v5.x.x  ready in 400 ms

  ➜  Local:   https://localhost:5173/
  ➜  Network: [https://192.168.1.](https://192.168.1.)XX:5173/
```


## Connecting your Headset

Look for the Network URL in your terminal (e.g., https://192.168.1.25:5173).

Put on your VR headset and open the Browser (Oculus Browser, Wolvic, etc.).

Type the Network URL exactly as it appears (don't forget the s in https).

SSL Warning: Since we use a self-signed certificate, the browser will show a warning ("Your connection is not private").

    Click Advanced.

    Click Proceed to 192.168.1.XX (unsafe).

Click the "Enter VR" button at the bottom of the page.

## Use the emulator

Using chrome
Install the Immersive Web Emulator from meta:
[https://chromewebstore.google.com/detail/immersive-web-emulator/cgffilbpcibhmcfbgggfhfolhkfbhmik](https://chromewebstore.google.com/detail/immersive-web-emulator/cgffilbpcibhmcfbgggfhfolhkfbhmik)

Open your webpage and then open the developer tools (f12), Look for the WebXR tab at the top.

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

# Detection testsuite

`npm run test` scores the scale, floor and stair detection on annotated models and tunes the build parameters: see [testsuite/README.md](testsuite/README.md).
