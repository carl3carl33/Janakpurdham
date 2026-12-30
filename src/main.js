import * as THREE from 'three';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildWorld } from './world.js';
import './style.css';

const MODEL_ROOT = '/models/janaki-mandir/';
const MODEL_NAME = 'janaki-mandir';
const RIDER_URL = '/models/rider/cyclist-base.glb';
const BIKE_URL = '/models/rider/parked-bicycle.glb';
const MAP_URL = '/data/janakpur-map.json';

// --- Player tuning ---
const RIDE_SPEED = 9; // starting speed, metres per second
const MIN_SPEED = -3.5; // negative speed backs the bike out of a corner
const MAX_SPEED = 16;
const ACCEL = 7; // m/s² when speeding up with W / ArrowUp
const BRAKE = 11; // m/s² when slowing down with S / ArrowDown
const TURN_RATE = 2.2; // rad/s of steering at full speed with A/D or ArrowLeft/ArrowRight
const MAX_LEAN = 0.3; // radians of lean while turning
const RIDE_RADIUS = 0.75; // metres kept clear around walls and water when riding
const WORLD_LIMIT = 900; // metres from the map origin the bike can reach
const TITLE_S = 181; // metres along Janki Road where the cyclist waits on the start screen

// --- Look-around camera (mouse drag, scroll wheel, one-finger drag and pinch on touch screens) ---
const LOOK_YAW_SPEED = 0.0062; // radians per pixel dragged sideways
const LOOK_PITCH_SPEED = 0.0042; // radians per pixel dragged up or down
const LOOK_PITCH_MIN = -0.06;
const LOOK_PITCH_MAX = 1.05;
const LOOK_DIST_MIN = 5.0;
const LOOK_DIST_MAX = 30;
const LOOK_DEFAULT_PITCH = 0.2;
const LOOK_DEFAULT_DIST = 12;
const LOOK_RECENTER_DELAY = 2.6; // seconds without touch before the view drifts back behind the bike

// Seating fit for the two Polyfork GLBs (measured from the files):
// rider hips y=1.22 z=0.04, hands y=1.44 z=0.40 in the Ride pose; bike saddle top y=0.97 z=-0.26,
// handlebar grips y=1.00 z=0.31. Both GLBs face local +Z.
const RIDER_LEAN = THREE.MathUtils.degToRad(28);
const HIP_PIVOT = new THREE.Vector3(0, 0.99, -0.10);
const RIDER_HIPS_LOCAL = new THREE.Vector3(0, 1.22, 0.04);
const WHEEL_RADIUS = 0.34;

// --- DOM ---
const mount = document.querySelector('#scene');
const startScreen = document.querySelector('#start-screen');
const startBtn = document.querySelector('#btn-start');
const howBtn = document.querySelector('#btn-how');
const howPanel = document.querySelector('#how-panel');
const statusEl = document.querySelector('#load-status');
const hud = document.querySelector('#hud');
const pauseBtn = document.querySelector('#btn-pause');
const distanceEl = document.querySelector('#hud-distance');
const speedEl = document.querySelector('#hud-speed');
const lookHint = document.querySelector('#look-hint');
let lookHintTimer = 0;

// --- Renderer / scene ---
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(46, 1, 0.2, 7000);
camera.position.set(110, 3, 44);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearColor(0x000000, 0);
mount.appendChild(renderer.domElement);

// --- Lights (key light follows the rider so shadows stay crisp along the whole road) ---
scene.add(new THREE.HemisphereLight(0xc9ddff, 0x9a8669, 0.95));

// Low-angle golden sun: same compass bearing as the HDRI sun, lower in the sky so shadows run long.
const keyLight = new THREE.DirectionalLight(0xffe8c8, 3.1);
keyLight.position.set(72, 52, 46);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 360;
keyLight.shadow.camera.left = -95;
keyLight.shadow.camera.right = 95;
keyLight.shadow.camera.top = 85;
keyLight.shadow.camera.bottom = -65;
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.45;
scene.add(keyLight);
scene.add(keyLight.target);
// Low sun from the east-south-east (about 31° above the horizon), so long soft shadows cross the lane.
const KEY_LIGHT_OFFSET = new THREE.Vector3(72, 52, 46);

const fillLight = new THREE.DirectionalLight(0xa9c6ff, 0.35);
fillLight.position.set(-40, 30, -35);
scene.add(fillLight);

// --- State ---
let mode = 'title';
let mapData = null;
let world = null;
let temple = null;
let rider = null;
let mixer = null;
let rideAction = null;
let bikeWheelFront = null;
let bikeWheelRear = null;
let distance = 0;
let speed = RIDE_SPEED; // current forward speed in m/s
let lean = 0; // current lean angle in radians
let bikeX = 0; // metres east of the map origin
let bikeZ = 0; // metres south of the map origin
let heading = 0; // radians; 0 faces +Z (south)
let path = null; // { pts, cum, length } (used for the start pose on Janki Road)
const look = { yaw: 0, pitch: LOOK_DEFAULT_PITCH, dist: LOOK_DEFAULT_DIST };
let lastLookTime = -Infinity;
let colliderCells = null;
const colliderCellSize = 40;

const clock = new THREE.Clock();
const lerpTarget = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
const cameraLook = new THREE.Vector3();
let titleCam = new THREE.Vector3(110, 3, 44);
let titleLook = new THREE.Vector3(40, 10, 20);

// --- Player input ---
const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
const FASTER_KEYS = ['ArrowUp', 'KeyW'];
const SLOWER_KEYS = ['ArrowDown', 'KeyS'];
const CONTROL_KEYS = new Set([...LEFT_KEYS, ...RIGHT_KEYS, ...FASTER_KEYS, ...SLOWER_KEYS]);
const pressed = new Set();
const anyPressed = (codes) => codes.some((code) => pressed.has(code));
const touchButtons = document.querySelectorAll('.touch-btn');

function clearPressed() {
  pressed.clear();
  for (const button of touchButtons) button.classList.remove('active');
}

// Touch buttons set the same key codes as the keyboard, so both inputs share one path.
for (const button of touchButtons) {
  const code = button.dataset.code;
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (mode !== 'playing') return;
    button.setPointerCapture(event.pointerId);
    pressed.add(code);
    button.classList.add('active');
  });
  const release = () => {
    pressed.delete(code);
    button.classList.remove('active');
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('contextmenu', (event) => event.preventDefault());
}

window.addEventListener('keydown', (event) => {
  if (mode !== 'playing' || !CONTROL_KEYS.has(event.code)) return;
  event.preventDefault();
  pressed.add(event.code);
});
window.addEventListener('keyup', (event) => {
  pressed.delete(event.code);
});
window.addEventListener('blur', clearPressed);

// --- Look-around camera: drag the scene, pinch or scroll to zoom ---
const canvas = renderer.domElement;
const pointers = new Map();
let pinchDistance = 0;

function clampLook() {
  look.pitch = THREE.MathUtils.clamp(look.pitch, LOOK_PITCH_MIN, LOOK_PITCH_MAX);
  look.dist = THREE.MathUtils.clamp(look.dist, LOOK_DIST_MIN, LOOK_DIST_MAX);
  look.yaw = Math.atan2(Math.sin(look.yaw), Math.cos(look.yaw));
}

function resetLook() {
  look.yaw = 0;
  look.pitch = LOOK_DEFAULT_PITCH;
  look.dist = LOOK_DEFAULT_DIST;
  pointers.clear();
  pinchDistance = 0;
}

canvas.addEventListener('pointerdown', (event) => {
  if (mode !== 'playing') return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is not available for every input device.
  }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
  }
  lastLookTime = performance.now();
});
canvas.addEventListener('pointermove', (event) => {
  const prev = pointers.get(event.pointerId);
  if (!prev || mode !== 'playing') return;
  const dx = event.clientX - prev.x;
  const dy = event.clientY - prev.y;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 1) {
    look.yaw -= dx * LOOK_YAW_SPEED;
    look.pitch += dy * LOOK_PITCH_SPEED;
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDistance > 0 && d > 0) look.dist *= pinchDistance / d;
    pinchDistance = d;
  }
  clampLook();
  lastLookTime = performance.now();
});
const endPointer = (event) => {
  pointers.delete(event.pointerId);
  pinchDistance = 0;
  lastLookTime = performance.now();
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (event) => {
  if (mode !== 'playing') return;
  event.preventDefault();
  look.dist += Math.sign(event.deltaY) * 1.2;
  clampLook();
  lastLookTime = performance.now();
}, { passive: false });
canvas.addEventListener('dblclick', () => {
  resetLook();
  lastLookTime = performance.now();
});

// --- Map data helpers ---
function fetchMap() {
  return fetch(MAP_URL).then((res) => {
    if (!res.ok) throw new Error(`Map data request failed: ${res.status}`);
    return res.json();
  });
}

function setupPath(map) {
  const pts = map.ridePath;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  path = { pts, cum, length: cum[cum.length - 1] };
}

// --- Free riding: the bike can go anywhere except through buildings, ponds, temples and the map edge ---
const closeRing = (pts) => {
  const ring = pts.map((p) => [p[0], p[1]]);
  if (ring.length && (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1])) ring.push([ring[0][0], ring[0][1]]);
  return ring;
};
const pointInRing = (x, z, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const zi = ring[i][1];
    const xj = ring[j][0];
    const zj = ring[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
const distToRing = (x, z, ring) => {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const ax = ring[i][0];
    const az = ring[i][1];
    const bx = ring[i + 1][0];
    const bz = ring[i + 1][1];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
};

function buildColliders(map) {
  const cells = new Map();
  const addRing = (pts) => {
    const ring = closeRing(pts);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of ring) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    const shape = { ring, minX, maxX, minZ, maxZ };
    const cs = colliderCellSize;
    for (let ix = Math.floor(minX / cs); ix <= Math.floor(maxX / cs); ix++) {
      for (let iz = Math.floor(minZ / cs); iz <= Math.floor(maxZ / cs); iz++) {
        const key = `${ix},${iz}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(shape);
      }
    }
  };
  const addBox = (cx, cz, halfX, halfZ) =>
    addRing([[cx - halfX, cz - halfZ], [cx + halfX, cz - halfZ], [cx + halfX, cz + halfZ], [cx - halfX, cz + halfZ]]);
  for (const b of map.buildings || []) addRing(b.points);
  for (const p of map.ponds || []) addRing(p.points);
  // Temple buildings on their real sites.
  addBox(-0.55, 2.95, 43, 31); // Janaki Mandir
  addBox(-65.2, -62.95, 23, 23); // Vivah Mandap
  addBox(140.4, 230.3, 14, 14); // Ram Mandir
  addBox(239.2, 139.15, 13, 11); // Rajarshi Janak Mandir
  addBox(-27.35, 306.85, 10, 8); // Hanuman Mandir
  return cells;
}

function pointBlocked(x, z, margin) {
  if (!colliderCells) return false;
  if (Math.abs(x) > WORLD_LIMIT || Math.abs(z) > WORLD_LIMIT) return true;
  const cs = colliderCellSize;
  const cx = Math.floor(x / cs);
  const cz = Math.floor(z / cs);
  for (let ix = cx - 1; ix <= cx + 1; ix++) {
    for (let iz = cz - 1; iz <= cz + 1; iz++) {
      const list = colliderCells.get(`${ix},${iz}`);
      if (!list) continue;
      for (const c of list) {
        if (x < c.minX - margin || x > c.maxX + margin || z < c.minZ - margin || z > c.maxZ + margin) continue;
        if (pointInRing(x, z, c.ring) || distToRing(x, z, c.ring) < margin) return true;
      }
    }
  }
  return false;
}

/** Sample the ride path at arc length s (metres). Returns position and unit tangent (+X east, +Z south). */
function samplePath(s) {
  const total = path.length;
  let d = ((s % total) + total) % total;
  let i = 0;
  while (i < path.cum.length - 2 && path.cum[i + 1] < d) i++;
  const a = path.pts[i];
  const b = path.pts[i + 1];
  const segLen = path.cum[i + 1] - path.cum[i] || 1;
  const t = (d - path.cum[i]) / segLen;
  const dx = (b[0] - a[0]) / segLen;
  const dz = (b[1] - a[1]) / segLen;
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx, dz };
}

// --- Real map roads (flat ribbons with PBR texture UVs in metres) ---
function buildRoads(map, roadMaterials) {
  const layers = {
    road: { positions: [], normals: [], uvs: [], indices: [], base: 0, tile: 6.5 },
    path: { positions: [], normals: [], uvs: [], indices: [], base: 0, tile: 2.6 },
  };

  for (const road of map.roads) {
    const pts = road.points;
    const n = pts.length;
    if (n < 2) continue;
    const half = road.width / 2;
    const isPath =
      road.cls === 'footway' || road.cls === 'path' || road.cls === 'cycleway' ||
      road.cls === 'pedestrian' || road.cls === 'steps';
    const G = isPath ? layers.path : layers.road;
    const y = isPath ? 0.036 : road.cls === 'service' || road.cls === 'track' ? 0.046 : 0.056;
    let cum = 0;

    for (let i = 0; i < n; i++) {
      if (i > 0) cum += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      let tx = 0;
      let tz = 0;
      if (i > 0) {
        const dx = pts[i][0] - pts[i - 1][0];
        const dz = pts[i][1] - pts[i - 1][1];
        const l = Math.hypot(dx, dz) || 1;
        tx += dx / l;
        tz += dz / l;
      }
      if (i < n - 1) {
        const dx = pts[i + 1][0] - pts[i][0];
        const dz = pts[i + 1][1] - pts[i][1];
        const l = Math.hypot(dx, dz) || 1;
        tx += dx / l;
        tz += dz / l;
      }
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      // Right side of travel direction (x east, z south): (-tz, tx).
      const rx = -tz;
      const rz = tx;
      G.positions.push(
        pts[i][0] - rx * half, y, pts[i][1] - rz * half,
        pts[i][0] + rx * half, y, pts[i][1] + rz * half
      );
      G.normals.push(0, 1, 0, 0, 1, 0);
      G.uvs.push(cum / G.tile, 0, cum / G.tile, road.width / G.tile);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = G.base + i * 2;
      G.indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    G.base += n * 2;
  }

  const group = new THREE.Group();
  group.name = 'roads';
  const addLayer = (G, material, name) => {
    if (!G.indices.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(G.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(G.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(G.uvs, 2));
    geometry.setIndex(G.indices);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  addLayer(layers.road, roadMaterials.road, 'roads-asphalt');
  addLayer(layers.path, roadMaterials.path, 'roads-paths');
  return group;
}

function buildMapLayers(map, roadMaterials) {
  scene.add(buildRoads(map, roadMaterials));
}

// --- Janaki Mandir (original OBJ, MTL and textures, placed on its real OSM footprint) ---
function loadTemple(map) {
  return new Promise((resolve, reject) => {
    const mtlLoader = new MTLLoader();
    mtlLoader.setPath(MODEL_ROOT);
    mtlLoader.load(`${MODEL_NAME}.mtl`, (materials) => {
      materials.preload();
      const objLoader = new OBJLoader();
      objLoader.setMaterials(materials);
      objLoader.setPath(MODEL_ROOT);
      objLoader.load(`${MODEL_NAME}.obj`, (object) => {
        // Center the supplied model horizontally and place its lowest point at y=0.
        const bounds = new THREE.Box3().setFromObject(object);
        const center = bounds.getCenter(new THREE.Vector3());
        object.position.x -= center.x;
        object.position.z -= center.z;
        object.position.y -= bounds.min.y;

        object.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.material) {
              const mats = Array.isArray(child.material) ? child.material : [child.material];
              for (const material of mats) {
                if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
                material.side = THREE.DoubleSide;
                material.needsUpdate = true;
              }
            }
          }
        });

        // OSM building footprint relation 7081543: 82.5 m (east-west) x 56.9 m (north-south).
        // The OBJ is 57.2 m x 82.2 m with its front facade on local +Z, so rotate it so the
        // front faces east across the real courtyard (rotationY from the map data).
        temple = new THREE.Group();
        temple.name = 'janaki-mandir';
        temple.position.set(map.temple.center[0], 0, map.temple.center[1]);
        temple.rotation.y = map.temple.rotationY;
        temple.scale.setScalar(map.temple.scale);
        temple.add(object);
        scene.add(temple);
        resolve(temple);
      }, undefined, reject);
    }, undefined, reject);
  });
}

// --- Rigged cyclist on a bike (Polyfork: Cyclist + Parked Bicycle, both CC BY 4.0) ---
const gltfLoader = new GLTFLoader();
function loadGLB(url) {
  return new Promise((resolve, reject) => gltfLoader.load(url, resolve, undefined, reject));
}

async function loadRider() {
  const [cyclistGltf, bikeGltf] = await Promise.all([loadGLB(RIDER_URL), loadGLB(BIKE_URL)]);

  const rig = new THREE.Group();
  rig.position.set(0, 0.06, 0);

  // Bicycle
  const bike = bikeGltf.scene;
  bike.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      child.frustumCulled = false;
    }
  });
  bikeWheelFront = bike.getObjectByName('wheel-front');
  bikeWheelRear = bike.getObjectByName('wheel-rear');
  rig.add(bike);

  // Rider, pivoted at the hips and leaned onto the saddle and handlebars
  const riderModel = cyclistGltf.scene;
  riderModel.position.copy(RIDER_HIPS_LOCAL).multiplyScalar(-1);
  riderModel.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.frustumCulled = false;
    }
  });

  const riderPivot = new THREE.Group();
  riderPivot.position.copy(HIP_PIVOT);
  riderPivot.rotation.x = RIDER_LEAN;
  riderPivot.add(riderModel);
  rig.add(riderPivot);

  mixer = new THREE.AnimationMixer(riderModel);
  const rideClip =
    THREE.AnimationClip.findByName(cyclistGltf.animations, 'Ride') || cyclistGltf.animations[0];
  if (rideClip) {
    rideAction = mixer.clipAction(rideClip);
    rideAction.play();
    rideAction.timeScale = 0.85;
  }

  rider = rig;
  scene.add(rig);
  return rig;
}

// --- Rider placement on the real road ---
function placeRider(sway, deltaLean) {
  rider.position.x = bikeX;
  rider.position.z = bikeZ;
  rider.rotation.y = heading;
  rider.rotation.z = deltaLean + sway;

  keyLight.position.copy(rider.position).add(KEY_LIGHT_OFFSET);
  keyLight.target.position.copy(rider.position);
  keyLight.target.updateMatrixWorld();
}

/** Start-screen framing: cyclist in the foreground, Janaki Mandir behind across its real courtyard. */
function setupTitleCamera() {
  const p = samplePath(TITLE_S);
  const tx = mapData.temple.center[0];
  const tz = mapData.temple.center[1];
  let ax = p.x - tx;
  let az = p.z - tz;
  const al = Math.hypot(ax, az) || 1;
  ax /= al;
  az /= al;

  // Camera 10 m beyond the rider, away from the temple, eye height 3 m.
  titleCam = new THREE.Vector3(p.x + ax * 10, 3.0, p.z + az * 10);

  // Look direction: toward the rider/temple bearing, 11.4° to the left so the pair sits in the
  // right two-thirds of the frame (the start-screen panel is on the left on wide screens).
  const bx = -ax;
  const bz = -az;
  const theta = THREE.MathUtils.degToRad(11.4);
  // f = cos(theta) * b - sin(theta) * R(b), with R(b) = (-bz, bx)
  const forwardX = Math.cos(theta) * bx + Math.sin(theta) * bz;
  const forwardZ = Math.cos(theta) * bz - Math.sin(theta) * bx;
  titleLook = new THREE.Vector3(titleCam.x + forwardX * 70, 7.0, titleCam.z + forwardZ * 70);
  camera.position.copy(titleCam);
  cameraLook.copy(titleLook);
  camera.lookAt(cameraLook);
}

// --- Camera ---
const tmpPos = new THREE.Vector3();
const tmpLook = new THREE.Vector3();
function desiredCamera() {
  if (mode === 'playing' && rider) {
    // Orbit camera: behind the bike by default, around the bike when the player drags.
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const rx = -fz;
    const rz = fx;
    const az = heading + THREE.MathUtils.degToRad(180) + look.yaw;
    const cosP = Math.cos(look.pitch);
    const sinP = Math.sin(look.pitch);
    tmpPos.set(
      bikeX + Math.sin(az) * cosP * look.dist - rx * 1.8,
      1.5 + sinP * look.dist,
      bikeZ + Math.cos(az) * cosP * look.dist - rz * 1.8
    );
    const lead = 3.2 * Math.max(0, Math.cos(look.yaw));
    tmpLook.set(bikeX + fx * lead, 2.2, bikeZ + fz * lead);
    lerpTarget.pos.copy(tmpPos);
    lerpTarget.look.copy(tmpLook);
  } else {
    const t = clock.elapsedTime;
    lerpTarget.pos.copy(titleCam);
    lerpTarget.pos.x += Math.sin(t * 0.22) * 1.1;
    lerpTarget.pos.y += Math.sin(t * 0.31) * 0.25;
    lerpTarget.look.copy(titleLook);
  }
}

// --- Game flow ---
function resetRide() {
  distance = 0;
  speed = RIDE_SPEED;
  lean = 0;
  const p = samplePath(TITLE_S);
  bikeX = p.x;
  bikeZ = p.z;
  heading = Math.atan2(p.dx, p.dz);
  resetLook();
  clearPressed();
  if (rider) placeRider(0, 0);
  if (rideAction) rideAction.timeScale = 0.85;
}

function startGame() {
  if (!temple || !rider || !path) return;
  mode = 'playing';
  resetRide();
  lastLookTime = performance.now();
  startScreen.classList.add('hidden');
  hud.hidden = false;
  if (lookHint) {
    lookHint.classList.remove('fade');
    window.clearTimeout(lookHintTimer);
    lookHintTimer = window.setTimeout(() => lookHint.classList.add('fade'), 7000);
  }
  updateHud();
}

function pauseGame() {
  mode = 'title';
  resetRide();
  hud.hidden = true;
  startScreen.classList.remove('hidden');
  updateHud();
}

function updateHud() {
  distanceEl.textContent = `${Math.floor(distance)} m`;
  speedEl.textContent = `${Math.round(speed * 3.6)} km/h`;
}

startBtn.addEventListener('click', startGame);
pauseBtn.addEventListener('click', pauseGame);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && mode === 'playing') pauseGame();
});
howBtn.addEventListener('click', () => {
  const open = howPanel.hidden;
  howPanel.hidden = !open;
  howBtn.setAttribute('aria-expanded', String(open));
  howBtn.textContent = open ? 'Hide Help' : 'How to Play';
});

// --- Resize ---
function resize() {
  const width = mount.clientWidth;
  const height = mount.clientHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}
new ResizeObserver(resize).observe(mount);
resize();

// --- Loop ---
let lastHudTick = 0;
function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.1);

  if (mixer) mixer.update(delta);

  if (mode === 'playing' && rider && path) {
    // Speed: W / ArrowUp speeds up, S / ArrowDown slows down, otherwise keep cruising.
    if (anyPressed(FASTER_KEYS)) speed += ACCEL * delta;
    if (anyPressed(SLOWER_KEYS)) speed -= BRAKE * delta;
    speed = THREE.MathUtils.clamp(speed, MIN_SPEED, MAX_SPEED);

    // Steering: A / ArrowLeft turns left, D / ArrowRight turns right. The bike turns more at speed,
    // and it can still turn slowly when stopped so the rider can never get stuck.
    let steer = 0;
    if (anyPressed(LEFT_KEYS)) steer -= 1;
    if (anyPressed(RIGHT_KEYS)) steer += 1;
    const steerGrip = THREE.MathUtils.clamp(0.3 + Math.abs(speed) / 6, 0.3, 1);
    heading -= steer * TURN_RATE * steerGrip * delta;
    if (heading > Math.PI) heading -= Math.PI * 2;
    else if (heading < -Math.PI) heading += Math.PI * 2;

    // Lean into the turn, smoothed, with a small pedalling sway on top.
    const targetLean = steer * MAX_LEAN * THREE.MathUtils.clamp(Math.abs(speed) / 4.5, 0.15, 1);
    lean += (targetLean - lean) * (1 - Math.exp(-delta * 8));
    const sway = Math.sin(clock.elapsedTime * 4.2) * 0.018 * Math.min(Math.abs(speed) / RIDE_SPEED, 1);

    // Move along the bike heading, on the road or across open ground.
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const step = speed * delta;
    const nx = bikeX + fx * step;
    const nz = bikeZ + fz * step;
    if (!pointBlocked(nx, nz, RIDE_RADIUS)) {
      distance += step;
      bikeX = nx;
      bikeZ = nz;
    } else if (!pointBlocked(nx, bikeZ, RIDE_RADIUS)) {
      distance += Math.abs(nx - bikeX);
      bikeX = nx;
      speed *= 0.55;
    } else if (!pointBlocked(bikeX, nz, RIDE_RADIUS)) {
      distance += Math.abs(nz - bikeZ);
      bikeZ = nz;
      speed *= 0.55;
    } else {
      speed = 0;
    }

    placeRider(sway, lean);

    // Spin the wheels to match the ground speed (rig's local +Z is the forward direction).
    const spin = (speed / WHEEL_RADIUS) * delta;
    if (bikeWheelFront) bikeWheelFront.rotation.x += spin;
    if (bikeWheelRear) bikeWheelRear.rotation.x += spin;

    // Pedal faster when riding faster, and turn the pedals backwards when backing up.
    if (rideAction) {
      rideAction.timeScale = THREE.MathUtils.clamp(speed / RIDE_SPEED, -0.6, 1.8);
    }

    // Let the view drift back behind the bike when the player stops dragging while riding.
    if (pointers.size === 0 && Math.abs(speed) > 1.5 && performance.now() - lastLookTime > LOOK_RECENTER_DELAY * 1000) {
      const k = 1 - Math.exp(-delta * 1.1);
      look.yaw *= 1 - k;
      look.pitch += (LOOK_DEFAULT_PITCH - look.pitch) * k * 0.5;
    }

    if (clock.elapsedTime - lastHudTick > 0.1) {
      lastHudTick = clock.elapsedTime;
      updateHud();
    }
  } else if (rider && path) {
    const sway = Math.sin(clock.elapsedTime * 3.0) * 0.012;
    placeRider(sway, 0);
  }

  if (world) world.update(delta, clock.elapsedTime);

  desiredCamera();
  const smooth = 1 - Math.exp(-delta * (mode === 'playing' ? 3.2 : 2.2));
  camera.position.lerp(lerpTarget.pos, smooth);
  cameraLook.lerp(lerpTarget.look, smooth);
  camera.lookAt(cameraLook);

  renderer.render(scene, camera);
}

// --- Boot ---
async function boot() {
  hud.hidden = true;
  startScreen.classList.remove('hidden');
  try {
    mapData = await fetchMap();
    setupPath(mapData);
    colliderCells = buildColliders(mapData);
    world = await buildWorld({ scene, renderer, map: mapData, camera });
    buildMapLayers(mapData, world.materials);
    setupTitleCamera();
    await Promise.all([loadTemple(mapData), loadRider()]);
    resetRide();
    startBtn.disabled = false;
    statusEl.textContent = 'Ready';
    statusEl.classList.add('ready');
  } catch (error) {
    console.error(error);
    statusEl.textContent = 'Could not load the game scene';
    statusEl.classList.add('error');
  }
}

animate();
boot();
