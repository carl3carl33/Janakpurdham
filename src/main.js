import * as THREE from 'three';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import './style.css';

const MODEL_ROOT = '/models/janaki-mandir/';
const MODEL_NAME = 'janaki-mandir';
const RIDER_URL = '/models/rider/cyclist-base.glb';
const BIKE_URL = '/models/rider/parked-bicycle.glb';
const MAP_URL = '/data/janakpur-map.json';

// --- Player tuning ---
const RIDE_SPEED = 9; // starting speed, metres per second
const MIN_SPEED = 0;
const MAX_SPEED = 16;
const ACCEL = 7; // m/s² when speeding up with W / ArrowUp
const BRAKE = 11; // m/s² when slowing down with S / ArrowDown
const LATERAL_SPEED = 5.5; // m/s across the road with A/D or ArrowLeft/ArrowRight
const MAX_LEAN = 0.3; // radians of lean while turning
const RIDE_ROAD_WIDTH = 10; // Janki Road (tertiary) width in the map data
const EDGE_MARGIN = 1.1; // keep the bike inside the road edges
const LATERAL_LIMIT = RIDE_ROAD_WIDTH / 2 - EDGE_MARGIN;
const TITLE_S = 181; // metres along Janki Road where the cyclist waits on the start screen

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

// --- Renderer / scene ---
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x9c6a55, 420, 1800);

const camera = new THREE.PerspectiveCamera(46, 1, 0.2, 3500);
camera.position.set(110, 3, 44);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearColor(0x000000, 0);
mount.appendChild(renderer.domElement);

// --- Lights (key light follows the rider so shadows stay crisp along the whole road) ---
scene.add(new THREE.HemisphereLight(0xdceaff, 0x6b5140, 1.7));

const keyLight = new THREE.DirectionalLight(0xffd7a6, 3.0);
keyLight.position.set(45, 58, 85);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 260;
keyLight.shadow.camera.left = -75;
keyLight.shadow.camera.right = 75;
keyLight.shadow.camera.top = 65;
keyLight.shadow.camera.bottom = -45;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);
scene.add(keyLight.target);
const KEY_LIGHT_OFFSET = new THREE.Vector3(45, 58, 85);

const fillLight = new THREE.DirectionalLight(0x9dbdff, 0.9);
fillLight.position.set(-40, 30, -35);
scene.add(fillLight);

// --- State ---
let mode = 'title';
let mapData = null;
let temple = null;
let rider = null;
let mixer = null;
let rideAction = null;
let bikeWheelFront = null;
let bikeWheelRear = null;
let distance = 0;
let speed = RIDE_SPEED; // current forward speed in m/s
let lean = 0; // current lean angle in radians
let lateral = 0; // metres from the road centreline
let pathS = TITLE_S; // metres along the ride path
let path = null; // { pts, cum, length }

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

// --- Real map ground, roads and temple courtyard ---
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(3600, 3600),
  new THREE.MeshStandardMaterial({ color: 0x3a473d, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.05;
ground.receiveShadow = true;
scene.add(ground);

function buildRoads(map) {
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];
  const color = new THREE.Color();
  let v = 0;

  for (const road of map.roads) {
    const pts = road.points;
    const n = pts.length;
    if (n < 2) continue;
    color.set(road.color);
    const half = road.width / 2;
    const isPath =
      road.cls === 'footway' || road.cls === 'path' || road.cls === 'cycleway' ||
      road.cls === 'pedestrian' || road.cls === 'steps';
    const y = isPath ? 0.035 : road.cls === 'service' || road.cls === 'track' ? 0.045 : 0.055;

    const left = [];
    const right = [];
    for (let i = 0; i < n; i++) {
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
      left.push([pts[i][0] - rx * half, pts[i][1] - rz * half]);
      right.push([pts[i][0] + rx * half, pts[i][1] + rz * half]);
    }

    for (let i = 0; i < n - 1; i++) {
      const quad = [left[i], right[i], left[i + 1], right[i + 1]];
      for (const p of quad) {
        positions.push(p[0], y, p[1]);
        normals.push(0, 1, 0);
        colors.push(color.r, color.g, color.b);
      }
      indices.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
      v += 4;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide })
  );
  mesh.receiveShadow = true;
  mesh.name = 'roads';
  return mesh;
}

function buildFlatPolygon(points, y, colorHex) {
  const contour = points.map((p) => new THREE.Vector2(p[0], p[1]));
  const faces = THREE.ShapeUtils.triangulateShape(contour, []);
  // Make every triangle face up (+Y) so the double-sided material keeps the up normal.
  for (const face of faces) {
    const [a, b, c] = face.map((i) => points[i]);
    const crossY = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    if (crossY < 0) [face[1], face[2]] = [face[2], face[1]];
  }
  const positions = [];
  const normals = [];
  for (const p of points) {
    positions.push(p[0], y, p[1]);
    normals.push(0, 1, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(faces.flat());
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.9, side: THREE.DoubleSide })
  );
  mesh.receiveShadow = true;
  return mesh;
}

function buildMapLayers(map) {
  scene.add(buildRoads(map));
  // Janaki Mandir complex courtyard / plaza from the OSM boundary.
  for (const poly of map.temple.complex) {
    scene.add(buildFlatPolygon(poly, 0.02, 0xd6c9b1));
  }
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
  const p = samplePath(pathS);
  // Right vector for travel direction (dx, dz): (-dz, dx).
  const rx = -p.dz;
  const rz = p.dx;
  rider.position.x = p.x + rx * lateral;
  rider.position.z = p.z + rz * lateral;
  rider.rotation.y = Math.atan2(p.dx, p.dz);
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
    const p = samplePath(pathS);
    const rx = -p.dz;
    const rz = p.dx;
    const riderX = p.x + rx * lateral;
    const riderZ = p.z + rz * lateral;
    // Chase camera behind the rider, slightly left of the road, looking ahead and 26° to the
    // right so the temple side stays in view while the road ahead is still readable.
    const theta = THREE.MathUtils.degToRad(26);
    const fx = Math.cos(theta) * p.dx + Math.sin(theta) * rx;
    const fz = Math.cos(theta) * p.dz + Math.sin(theta) * rz;
    tmpPos.set(riderX - p.dx * 10.5 - rx * 2.2, 4.6, riderZ - p.dz * 10.5 - rz * 2.2);
    tmpLook.set(riderX + fx * 14, 2.4, riderZ + fz * 14);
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
  lateral = 0;
  pathS = TITLE_S;
  clearPressed();
  if (rider) placeRider(0, 0);
  if (rideAction) rideAction.timeScale = 0.85;
}

function startGame() {
  if (!temple || !rider || !path) return;
  mode = 'playing';
  resetRide();
  startScreen.classList.add('hidden');
  hud.hidden = false;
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

    // Steering: A / ArrowLeft and D / ArrowRight move across the real road width.
    let steer = 0;
    if (anyPressed(LEFT_KEYS)) steer -= 1;
    if (anyPressed(RIGHT_KEYS)) steer += 1;
    lateral = THREE.MathUtils.clamp(lateral + steer * LATERAL_SPEED * delta, -LATERAL_LIMIT, LATERAL_LIMIT);

    // Lean into the turn, smoothed, with a small pedalling sway on top.
    const targetLean = steer * MAX_LEAN;
    lean += (targetLean - lean) * (1 - Math.exp(-delta * 8));
    const sway = Math.sin(clock.elapsedTime * 4.2) * 0.018 * Math.min(speed / RIDE_SPEED, 1);

    // Advance along Janki Road and loop around the route.
    pathS += speed * delta;
    if (pathS > path.length) pathS -= path.length;
    distance += speed * delta;

    placeRider(sway, lean);

    // Spin the wheels to match the ground speed (rig's local +Z is the forward direction).
    const spin = (speed / WHEEL_RADIUS) * delta;
    if (bikeWheelFront) bikeWheelFront.rotation.x += spin;
    if (bikeWheelRear) bikeWheelRear.rotation.x += spin;

    // Pedal faster when riding faster, and stop pedalling when stopped.
    if (rideAction) {
      rideAction.timeScale = THREE.MathUtils.clamp(speed / RIDE_SPEED, 0, 1.8);
    }

    if (clock.elapsedTime - lastHudTick > 0.1) {
      lastHudTick = clock.elapsedTime;
      updateHud();
    }
  } else if (rider && path) {
    const sway = Math.sin(clock.elapsedTime * 3.0) * 0.012;
    placeRider(sway, 0);
  }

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
    buildMapLayers(mapData);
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
