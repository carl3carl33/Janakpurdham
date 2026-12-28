# Janakpur — Ride to Janaki Mandir

A Vite + Three.js game start screen and 3D scene built on the real map of Janakpur, Madhesh. Janaki Mandir is loaded from `janaki-mandir.obj` (with its `.mtl` file and textures) and placed on the temple's real OpenStreetMap building footprint. The roads in the scene are the real roads around Janaki Mandir. A rigged cyclist on a bicycle rides along Janki Road.

## Run locally

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. To make a production build:

```bash
npm run build
npm run preview
```

## Game flow

1. The start screen shows the title, **Start Ride** and **How to Play**, with the cyclist on Janki Road and Janaki Mandir behind.
2. **Start Ride** hides the menu, shows the HUD and moves the cyclist along Janki Road past the temple complex.
3. **Esc** or **Pause** returns to the start screen.

## Controls

- **→ / D**: move right on the road. **← / A**: move left on the road.
- **↑ / W**: speed up (max 16 m/s). **↓ / S**: slow down (down to a stop).
- **Esc**: return to the start screen. The **Pause** button does the same.
- **Touch screens**: when riding, on-screen buttons appear. **◀ ▶** move left and right on the road. **− +** slow down and speed up. Press **Pause** to return to the start screen.

## Real map data

The scene uses OpenStreetMap data around Janaki Mandir, saved in `public/data/janakpur-map.json`.

- **Origin**: the OSM node "Janaki Mandir" at 26.7304113 N, 85.9256600 E.
- **Grid**: local metres, +X = east, +Z = south, Y = up. Terrain is flat at Y = 0.
- **Temple placement**: the building outline is OSM relation 7081543, 82.5 m east-west by 56.9 m north-south. The OBJ is 57.2 m by 82.2 m at real scale with its front facade on +Z. It is centred on the footprint centre and rotated so the front faces east across the real courtyard, matching the building's 1.1° tilt on the map.
- **Courtyard**: the OSM relation 7081539 "Janaki Mandir Area" is drawn as the paved plaza.
- **Roads**: all `highway` ways within 1200 m, drawn as flat ribbons with a width per road class.
- **Ride path**: Janki Road (OSM ways 89406703 and 1128223644) from the north-west, along the north and east side of the complex, then south-east.

To regenerate the map file (needs internet access to the Overpass API):

```bash
node scripts/build-map.mjs
```

The script tries several public Overpass mirrors. With `OSM_CACHE=1` it reads cached responses from `/tmp`.

## Model files

The temple files are kept together so the relative texture paths in the MTL continue to work:

```text
public/models/janaki-mandir/
  janaki-mandir.obj
  janaki-mandir.mtl
  texture0.png
  texture1.png
  texture2.png
  texture3.png
```

The rider and bicycle are separate GLB files, mounted together in `src/main.js`:

```text
public/models/rider/
  cyclist-base.glb     rigged cyclist (22-bone skeleton, Idle / Walk / Run / Ride clips)
  parked-bicycle.glb   city bicycle with steer-front, wheel-front and wheel-rear pivots
```

`src/main.js` plays the `Ride` clip, leans the rider at the hips onto the saddle and handlebars, and spins the wheels to match the riding speed.

## Use in the larger Janakpur 3D world

The viewer's loaders are in `src/main.js`. The key model-loading sequence uses Three.js `MTLLoader` followed by `OBJLoader`. To add the model to an existing Three.js world, adapt this snippet (use the same public asset path or copy the model folder into your app's static assets):

```js
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

export function loadJanakiMandir(onLoaded) {
  const root = '/models/janaki-mandir/';
  const mtlLoader = new MTLLoader();
  mtlLoader.setPath(root);
  mtlLoader.load('janaki-mandir.mtl', (materials) => {
    materials.preload();
    const objLoader = new OBJLoader();
    objLoader.setMaterials(materials);
    objLoader.setPath(root);
    objLoader.load('janaki-mandir.obj', (temple) => {
      // Center the asset, put its base at y=0, then place it on the real footprint.
      const bounds = new THREE.Box3().setFromObject(temple);
      const center = bounds.getCenter(new THREE.Vector3());
      temple.position.x -= center.x;
      temple.position.z -= center.z;
      temple.position.y -= bounds.min.y;
      onLoaded(temple);
    });
  });
}
```

### Placement notes

- `public/data/janakpur-map.json` holds the temple centre, rotation and scale in local metres, ready to copy into another scene.
- For production streaming, consider converting the OBJ to glTF/GLB after validating materials and scale. GLB is generally more efficient to load than OBJ/MTL.

## Credits and licenses

- **Map data**: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
- **Cyclist** and **Parked Bicycle** by [Polyfork](https://polyfork.dev), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Sources: [Cyclist](https://polyfork.dev/asset/cyclist-base), [Parked Bicycle](https://polyfork.dev/asset/parked-bicycle-d07a59).
- **Janaki Mandir** OBJ model, materials and textures: supplied with the project.
