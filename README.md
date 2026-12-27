# Janaki Mandir — Three.js starter

A Vite + Three.js project that loads the `janaki-mandir.obj` model from the supplied ZIP, along with its `.mtl` file and texture images.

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

## Model files

The original files are kept together so the relative texture paths in the MTL continue to work:

```text
public/models/janaki-mandir/
  janaki-mandir.obj
  janaki-mandir.mtl
  texture0.png
  texture1.png
  texture2.png
  texture3.png
```

Do not rename or separate these files unless you also update the material references.

## Use in the larger Janakpur 3D world

The viewer's loader is in `src/main.js`. The key model-loading sequence uses Three.js `MTLLoader` followed by `OBJLoader`. To add the model to an existing Three.js world, adapt this snippet (use the same public asset path or copy the model folder into your app's static assets):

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
      // Optional: center the asset and put its base at local y=0.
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

Then place it in the world scene:

```js
const temple = await /* wrap loadJanakiMandir in a Promise in your app */;
temple.position.set(worldX, worldY, worldZ);
temple.rotation.y = headingRadians;
temple.scale.setScalar(worldUnitsPerModelUnit);
worldScene.add(temple);
```

### Geospatial placement notes

- The standalone viewer recenters the model in X/Z and aligns its lowest point to Y=0. It does **not** georeference it.
- Before placing it on a real-world Janakpur map, establish the model's real-world footprint, coordinate reference system, orientation/heading, and scale in meters. Then convert its anchor coordinate into your world's local coordinate system.
- Keep a consistent world convention (for example, Y-up in Three.js, meters as world units, and a documented origin).
- For production streaming, consider converting the OBJ to glTF/GLB after validating materials and scale. GLB is generally more efficient to load than OBJ/MTL.

## Controls

- Left drag: orbit
- Wheel: zoom
- Right drag: pan
- Reset view: restore the fitted camera
- Hide/show grid: toggle the ground reference grid
