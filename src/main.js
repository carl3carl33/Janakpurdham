import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import './style.css';

const MODEL_ROOT = '/models/janaki-mandir/';
const MODEL_NAME = 'janaki-mandir';

const mount = document.querySelector('#viewer');
const status = document.querySelector('#load-status');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111827);
scene.fog = new THREE.Fog(0x111827, 90, 260);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
camera.position.set(42, 32, 48);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
mount.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0, 8, 0);
controls.minDistance = 5;
controls.maxDistance = 500;
controls.maxPolarAngle = Math.PI * 0.495;

scene.add(new THREE.HemisphereLight(0xdceaff, 0x5c4639, 2.0));

const keyLight = new THREE.DirectionalLight(0xffedcf, 3.0);
keyLight.position.set(35, 65, 25);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x9dbdff, 1.2);
fillLight.position.set(-35, 25, -30);
scene.add(fillLight);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1000, 1000),
  new THREE.MeshStandardMaterial({ color: 0x26352f, roughness: 0.96 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.04;
ground.receiveShadow = true;
scene.add(ground);

const grid = new THREE.GridHelper(300, 60, 0x78918b, 0x40554f);
grid.position.y = 0.01;
scene.add(grid);

let model = null;
let homePosition = new THREE.Vector3();
let homeTarget = new THREE.Vector3();

function fitCamera(object) {
  const bounds = new THREE.Box3().setFromObject(object);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const fov = camera.fov * (Math.PI / 180);
  let distance = Math.abs(maxDim / (2 * Math.tan(fov / 2)));
  distance *= 1.55;

  camera.near = Math.max(0.01, maxDim / 1000);
  camera.far = Math.max(2000, maxDim * 30);
  camera.updateProjectionMatrix();
  camera.position.set(
    center.x + distance * 0.9,
    center.y + distance * 0.65,
    center.z + distance * 1.05
  );
  controls.target.copy(center);
  controls.maxDistance = Math.max(500, maxDim * 12);
  controls.update();
  homePosition.copy(camera.position);
  homeTarget.copy(center);
}

function loadModel() {
  status.textContent = 'Loading materials and geometry…';
  const mtlLoader = new MTLLoader();
  mtlLoader.setPath(MODEL_ROOT);
  mtlLoader.load(`${MODEL_NAME}.mtl`, (materials) => {
    materials.preload();
    const objLoader = new OBJLoader();
    objLoader.setMaterials(materials);
    objLoader.setPath(MODEL_ROOT);
    objLoader.load(`${MODEL_NAME}.obj`, (object) => {
      model = object;
      // Center the supplied model horizontally and place its lowest point at y=0.
      // Keep its original dimensions; adjust this transform when integrating into a geospatial world.
      const bounds = new THREE.Box3().setFromObject(model);
      const center = bounds.getCenter(new THREE.Vector3());
      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= bounds.min.y;

      model.traverse((child) => {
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

      scene.add(model);
      fitCamera(model);
      status.textContent = 'Model loaded · Janaki Mandir';
    }, undefined, (error) => {
      console.error(error);
      status.textContent = 'Could not load OBJ model';
    });
  }, undefined, (error) => {
    console.error(error);
    status.textContent = 'Could not load MTL materials';
  });
}

document.querySelector('#reset-view').addEventListener('click', () => {
  camera.position.copy(homePosition);
  controls.target.copy(homeTarget);
  controls.update();
});

const gridButton = document.querySelector('#toggle-grid');
gridButton.addEventListener('click', () => {
  grid.visible = !grid.visible;
  gridButton.textContent = grid.visible ? 'Hide grid' : 'Show grid';
  gridButton.setAttribute('aria-pressed', String(grid.visible));
});

function resize() {
  const width = mount.clientWidth;
  const height = mount.clientHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}
const resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(mount);
resize();

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
loadModel();

// Integration hook: import the model into another Three.js scene using the same loaders.
// See README.md for a reusable loader example and placement notes.
