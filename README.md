# Janakpur — Ride to Janaki Mandir

A Vite + Three.js 3D game built on the real map of Janakpur, Madhesh. Janaki Mandir is loaded from `janaki-mandir.obj` (with its `.mtl` file and textures) and placed on the temple's real OpenStreetMap building footprint. Around it is a full 3D world: a real photo sky (HDRI) with a matching sun and image lighting, textured ground and roads, the real sacred ponds with stepped ghats, 1,177 weathered OpenStreetMap city buildings, 669 trees built from leaf cards, and procedural 3D models of Ram Mandir, Vivah Mandap, Rajarshi Janak Mandir and Hanuman Mandir on their real locations. A rigged cyclist on a bicycle rides freely on Janki Road, across open ground and into temple courtyards.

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
2. **Start Ride** hides the menu, shows the HUD and puts the cyclist on Janki Road near the temple complex.
3. **Esc** or **Pause** returns to the start screen.

## Controls

- **→ / D**: turn the bike right. **← / A**: turn the bike left. The bike turns more at speed, and it can still turn slowly when stopped.
- **↑ / W**: speed up (max 16 m/s). **↓ / S**: slow down. Hold **S** at a stop to back the bike up (max 3.5 m/s backwards).
- **Drag** the scene to look around the rider. **Mouse wheel** or a **two-finger pinch** zooms. **Double-click** resets the view behind the bike. While riding, the view drifts back behind the bike after about 2.6 seconds without a drag.
- **Ride anywhere**: the bike is not tied to the road. It can cross grass, plazas and courtyards. Buildings, ponds, temples and the map edge stop the bike.
- **Esc**: return to the start screen. The **Pause** button does the same.
- **Touch screens**: when riding, on-screen buttons appear. **◀ ▶** turn left and right. **− +** slow down and speed up. Press **Pause** to return to the start screen. Drag the scene to look around, and pinch to zoom.

## Real map data

The scene uses OpenStreetMap data around Janaki Mandir, saved in `public/data/janakpur-map.json`.

- **Origin**: the OSM node "Janaki Mandir" at 26.7304113 N, 85.9256600 E.
- **Grid**: local metres, +X = east, +Z = south, Y = up. Terrain is flat at Y = 0.
- **Temple placement**: the building outline is OSM relation 7081543, 82.5 m east-west by 56.9 m north-south. The OBJ is 57.2 m by 82.2 m at real scale with its front facade on +Z. It is centred on the footprint centre and rotated so the front faces east across the real courtyard, matching the building's 1.1° tilt on the map.
- **Courtyard**: the OSM relation 7081539 "Janaki Mandir Area" is drawn as the paved plaza.
- **Roads**: all `highway` ways within 1200 m, drawn as textured ribbons with a width per road class.
- **Ride path**: Janki Road (OSM ways 89406703, 1128223644 and 206) from the north-west, along the north and east side of the complex, then south-east to Station Road beside Dhanush Sagar.
- **Ponds**: Dhanush Sagar (OSM way 89406696) and Ganga Sagar (OSM way 89406697), with a 3D water surface and stepped ghats around each real outline.
- **Parks and courtyards**: the Ram Mandir Area (way 353720405) as a paved courtyard, plus the city parks from OSM.
- **City buildings**: 1,177 building footprints within 450 m of Janaki Mandir, with height in floors, windows and flat roofs.

To regenerate the map file (needs internet access to Overpass and the OSM API):

```bash
node scripts/build-map.mjs
node scripts/build-world.mjs
```

`build-map.mjs` fetches the roads and Janaki Mandir relations. `build-world.mjs` adds ponds, parks, buildings, nearby temple placements and the rest of the ride path. With `OSM_CACHE=1` the scripts read cached responses from `/tmp`. Both try several public Overpass mirrors.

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

## 3D world layers

| Layer | File | What it does |
| --- | --- | --- |
| Sky, sun, environment | `src/world.js` | Poly Haven HDRI sky photo (`public/textures/sky/kloofendal_48d_partly_cloudy_puresky_2k.hdr`) as the visible sky and the image-based light source. The directional sun light in `src/main.js` points along the sun in the HDRI. A drawn `Sky` dome is the fallback if the HDRI fails to load. |
| Terrain | `src/world.js` | Flat 4.2 km textured plane. Real terrain in Janakpur is flat, so the map grid stays at y = 0. |
| Ponds and ghats | `src/world.js` | Water inside the OSM pond outlines, surrounded by three stepped stone ghat rings. The water normal map moves slowly each frame. |
| City buildings | `src/world.js` | OSM footprints extruded to 1–5 floors. Walls are merged into seven weathered plaster facade materials (rain streaks, damp, cracks, shutters, curtains, iron bars, balconies, AC units) with a plaster normal map; flat textured roofs, parapets and rooftop tanks are merged into one mesh. |
| Trees | `src/world.js` | Instanced leaf-card trees: two broadleaf shapes and one tall, narrow ashoka. Each tree has a textured trunk and limbs, crossed leaf cards with a drawn leaf-cluster texture, and small colour changes per tree. 669 trees in total, including the ashoka avenue to Vivah Mandap, trees around both ponds, street trees and an outer green belt. |
| Landmark models | `src/temples.js` | Procedural Ram Mandir, Vivah Mandap, Rajarshi Janak Mandir and Hanuman Mandir, built from the reference photos and placed from OSM data. |
| Labels | `src/world.js` | World-space name labels for the five landmarks. Labels hide when far away so they do not show through closer temples. |
| Town detail | `src/street.js` | TOWN 10 upgrades: beveled and chamfered parts, modular balconies, window sills, shutters, AC units, shop fronts, awnings, signboards and rooftop water tanks on buildings near the ride, procedural brick, plaster, cobblestone and worn tar maps with normal and roughness maps, street props (scooters, stools, fruit crates), concrete poles with overhead electrical wires, contact ambient occlusion bands and prop shadows, weathering decals, and a warm horizon haze. |

## Nearby temples in the world

| Landmark | Model | Placement source |
| --- | --- | --- |
| Janaki Mandir | Supplied OBJ/MTL/textures, unchanged | OSM relation 7081543, centre `[-0.55, 2.95]`, `rotationY 1.55114` |
| Ram Janaki Vivah Mandap | White marble two-tier pagoda hall on a 43.5 m platform, four corner shrines, gilt finials, columned entrance | OSM way 415014511, centre `[-65.2, -62.95]`, front faces east toward the ashoka avenue |
| Ram Mandir | Two red-brick pagoda towers with three grey roof tiers each, sloping carved timber struts, gilt eave trim and finials, entrance porch, bell pavilion | Mapped location 26.7283275 N, 85.9270717 E, centre `[140.4, 230.3]`, courtyard from OSM way 353720405 |
| Rajarshi Janak Mandir | Orange curved shikhara with cream bands and gold amalaka, three-domed mandapa, cream-and-maroon entrance gate, compound wall, side shrines | OSM way 1315840345, centre `[239.2, 139.15]`, gate faces south toward Dhanush Sagar |
| Hanuman Mandir | Small orange shikhara shrine, porch and low compound wall | OSM way 353719115, centre `[-27.35, 306.85]` |

## Textures and materials

The PBR texture sets are 1K JPG maps from [Poly Haven](https://polyhaven.com) (CC0), stored in `public/textures/<set>/`. Each set has the maps that Poly Haven provides: `albedo.jpg` (sRGB colour), `normal.jpg` (OpenGL normal map), `roughness.jpg`, and where available `ao.jpg`. UVs are scaled in metres so each texture tiles at its real-world size. The sky is the Poly Haven HDRI `kloofendal_48d_partly_cloudy_puresky` (2K, CC0) in `public/textures/sky/`. Tree leaf cards, bark and the building facades are drawn on canvases at runtime.

| Set | Used for | Maps |
| --- | --- | --- |
| `leafy_grass` | Terrain, garden, parks | albedo, normal, roughness, AO |
| `sparse_grass` | Downloaded and kept for dry ground variants | albedo, normal, roughness, AO |
| `stone_tiles_02` | Janaki plaza, temple paving, footpaths, Ram courtyard | albedo, normal, roughness, AO |
| `precast_stone_paving` | Ghats, marble platform bases, courtyard walls, avenue | albedo, normal, roughness, AO |
| `brick_wall_001` | Ram Mandir walls | albedo, normal, roughness, AO |
| `marble_01` | Vivah Mandap walls and steps | albedo, normal, roughness, AO |
| `rough_plaster_03` | Orange and cream temple plaster | albedo, normal, roughness |
| `grey_roof_01` | Pagoda roofs | albedo, normal, roughness, AO |
| `dark_wooden_planks` | Temple struts, doors, window frames | albedo, normal, roughness |
| `asphalt_02` | Downloaded and kept; motor roads now use the procedural worn tar set | albedo, normal, roughness |
| `water/normal.jpg` | Pond water ripples (Three.js example normal map, MIT) | normal |

Solid materials cover what textures cannot: gold (metalness 0.82, roughness 0.3), brass, warm emissive glass, maroon lattice, saffron and red flag cloth, and dark timber. Building facades are generated on HTML canvases at runtime with windows, balconies, sills, air-conditioning units and floor slabs.

Procedural runtime textures in `src/street.js`:

- **Worn tar road**: canvas albedo, normal map (stone grain, tar patches, cracks) and roughness map (smoother wheel tracks, oil stains, matte patches).
- **Cobblestone paths**: domed stones with dark joints, a height-derived normal map for raised stones, and a roughness map with a few glossy wet stones.
- **Brick**: staggered bricks with mortar grooves, a height-derived normal map and per-brick roughness.
- **Plaster**: trowel sweeps, damp patches and grain, used on concrete parts and crates.
- **Facade roughness**: blotchy matte plaster with glossier rain-washed bands.
- **Weathering decals**: rain streaks, rusty drips, faded paint and mud splash along the base of road-facing walls.
- **Others**: rolling shutter slats with rust, striped awnings, faded signboards, satin iron railing panels, contact-AO gradients and warm haze.

The sun in `src/main.js` sits low (about 31° above the horizon) from the same compass bearing as the HDRI sun, so shadows lie long across the lane. The fog is a warm haze that starts at 150 m and fully covers at 1150 m, with a horizon haze ring behind the rooftops.

Reference photos used to shape the models are in `public/reference/`; see [public/reference/CREDITS.md](public/reference/CREDITS.md) for authors, licenses and source links.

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
- **PBR textures**: [Poly Haven](https://polyhaven.com), CC0. Sets: `leafy_grass`, `sparse_grass`, `stone_tiles_02`, `precast_stone_paving`, `brick_wall_001`, `marble_01`, `rough_plaster_03`, `grey_roof_01`, `dark_wooden_planks`, `asphalt_02`, and the sky HDRI `kloofendal_48d_partly_cloudy_puresky` (Greg Zaal / Jarod Guest).
- **Water normal map**: Three.js examples (`textures/waternormals.jpg`), MIT license.
- **Reference photos**: Wikimedia Commons, CC BY-SA 4.0 — Sntshkumar750 (Ram Mandir, Rajarshi Janak Mandir), Bijay Chaurasia (Vivah Mandap, Ganga Sagar) and Rajesh Dhungana / Sangita21957 (Rajarshi Janak Temple gate). Full source list in [public/reference/CREDITS.md](public/reference/CREDITS.md).
