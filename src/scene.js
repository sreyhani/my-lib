import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SHELVES_PER_UNIT, SHELF_INNER_WIDTH } from './store.js';
import { woodCanvas, plasterCanvas, toTexture } from './textures.js';

// Dimensions in metres. The wall is the plane z = 0; bookcases stand against it.
export const UNIT_W = 0.9;
export const CASE_H = 2.0;
export const CASE_D = 0.34;
export const BOARD = 0.022;
const PLINTH = 0.08;
const SHELF_GAP = (CASE_H - PLINTH - BOARD * (SHELVES_PER_UNIT + 1)) / SHELVES_PER_UNIT;
export const SHELF_CLEARANCE = SHELF_GAP;
export const SPINE_Z = CASE_D - 0.012; // where spines line up

export const DESK = { x0: -1.55, x1: -0.25, z0: 0.02, z1: 0.72, top: 0.76 };

/** Global shelf index → shelf geometry. Shelf 0 is the top shelf of the first bookcase. */
export function shelfInfo(g) {
  const unit = Math.floor(g / SHELVES_PER_UNIT);
  const row = g % SHELVES_PER_UNIT; // 0 = top
  const k = SHELVES_PER_UNIT - 1 - row; // board index from the bottom
  const y = PLINTH + BOARD + k * (SHELF_GAP + BOARD);
  const left = unit * UNIT_W + BOARD;
  return { unit, row, y, left, right: left + SHELF_INNER_WIDTH };
}

export function createScene(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1b1612');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  const camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.05, 60);

  // ---------- materials ----------
  const woodTex = toTexture(woodCanvas('#6e4527'), renderer);
  woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
  const wood = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.62, metalness: 0 });
  const woodDark = new THREE.MeshStandardMaterial({ map: woodTex, color: '#8c7a6a', roughness: 0.75 });

  const floorTex = toTexture(woodCanvas('#5a3a22', 1024, 1024, 8), renderer);
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(6, 6);
  const wallTex = toTexture(plasterCanvas(), renderer);
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(20, 3);

  // ---------- room ----------
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 12),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(8, 0, 6);
  floor.receiveShadow = true;
  scene.add(floor);

  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 4),
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }),
  );
  wall.position.set(8, 2, 0);
  wall.receiveShadow = true;
  scene.add(wall);

  const skirting = new THREE.Mesh(new THREE.BoxGeometry(40, 0.12, 0.02), woodDark);
  skirting.position.set(8, 0.06, 0.01);
  scene.add(skirting);

  // ---------- lights ----------
  scene.add(new THREE.HemisphereLight('#fff1dc', '#3a2a1c', 0.9));
  const sun = new THREE.DirectionalLight('#ffe6c4', 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 12;
  scene.add(sun, sun.target);

  // ---------- desk with a lamp ----------
  const desk = new THREE.Group();
  const deskW = DESK.x1 - DESK.x0;
  const deskD = DESK.z1 - DESK.z0;
  const top = new THREE.Mesh(new THREE.BoxGeometry(deskW, 0.04, deskD), wood);
  top.position.set(0, DESK.top - 0.02, 0);
  top.castShadow = top.receiveShadow = true;
  desk.add(top);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, DESK.top - 0.04, 0.05), wood);
      leg.position.set(sx * (deskW / 2 - 0.05), (DESK.top - 0.04) / 2, sz * (deskD / 2 - 0.05));
      leg.castShadow = true;
      desk.add(leg);
    }
  }
  const apron = new THREE.Mesh(new THREE.BoxGeometry(deskW - 0.1, 0.1, 0.02), wood);
  apron.position.set(0, DESK.top - 0.09, deskD / 2 - 0.06);
  desk.add(apron);
  desk.position.set((DESK.x0 + DESK.x1) / 2, 0, (DESK.z0 + DESK.z1) / 2);
  scene.add(desk);

  const brass = new THREE.MeshStandardMaterial({ color: '#b08d57', metalness: 0.85, roughness: 0.3 });
  const lamp = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.02, 32), brass);
  base.position.y = 0.01;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 12), brass);
  pole.position.y = 0.22;
  const shadeMat = new THREE.MeshStandardMaterial({ color: '#2f4f3a', roughness: 0.5, side: THREE.DoubleSide });
  const shadeMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.13, 0.13, 32, 1, true), shadeMat);
  shadeMesh.position.y = 0.44;
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 16, 16),
    new THREE.MeshStandardMaterial({ color: '#fff3d0', emissive: '#ffcf80', emissiveIntensity: 3 }),
  );
  bulb.position.y = 0.41;
  const lampLight = new THREE.PointLight('#ffc77a', 1.6, 3, 2);
  lampLight.position.y = 0.38;
  lamp.add(base, pole, shadeMesh, bulb, lampLight);
  lamp.traverse((o) => o.isMesh && (o.castShadow = true));
  lamp.position.set(DESK.x0 + 0.18, DESK.top, DESK.z0 + 0.16);
  scene.add(lamp);

  // ---------- bookcases ----------
  const casesGroup = new THREE.Group();
  scene.add(casesGroup);
  const colliders = [];
  let units = 0;

  function buildUnit(u) {
    const g = new THREE.Group();
    const add = (w, h, d, x, y, z, mat = wood) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    };
    const cx = UNIT_W / 2;
    add(BOARD, CASE_H, CASE_D, BOARD / 2, CASE_H / 2, CASE_D / 2);
    add(BOARD, CASE_H, CASE_D, UNIT_W - BOARD / 2, CASE_H / 2, CASE_D / 2);
    add(UNIT_W - 2 * BOARD, CASE_H, 0.008, cx, CASE_H / 2, 0.004, woodDark);
    add(UNIT_W - 2 * BOARD, PLINTH, BOARD, cx, PLINTH / 2, CASE_D - BOARD / 2);
    for (let k = 0; k <= SHELVES_PER_UNIT; k++) {
      add(UNIT_W - 2 * BOARD, BOARD, CASE_D - 0.01, cx, PLINTH + BOARD / 2 + k * (SHELF_GAP + BOARD), CASE_D / 2 + 0.005);
    }
    add(UNIT_W + 0.02, 0.03, CASE_D + 0.02, cx, CASE_H + 0.015, CASE_D / 2 + 0.005); // crown
    g.position.x = u * UNIT_W;
    casesGroup.add(g);

    // Invisible drop zones, one per shelf.
    for (let row = 0; row < SHELVES_PER_UNIT; row++) {
      const s = shelfInfo(u * SHELVES_PER_UNIT + row);
      const zone = new THREE.Mesh(new THREE.BoxGeometry(SHELF_INNER_WIDTH, SHELF_GAP, CASE_D));
      zone.position.set(s.left + SHELF_INNER_WIDTH / 2, s.y + SHELF_GAP / 2, CASE_D / 2);
      zone.visible = false;
      zone.userData = { kind: 'shelf', shelf: u * SHELVES_PER_UNIT + row };
      scene.add(zone);
      colliders.push(zone);
    }
  }

  const deskZone = new THREE.Mesh(new THREE.BoxGeometry(deskW, 0.3, deskD));
  deskZone.position.set((DESK.x0 + DESK.x1) / 2, DESK.top + 0.15, (DESK.z0 + DESK.z1) / 2);
  deskZone.visible = false;
  deskZone.userData = { kind: 'desk' };
  scene.add(deskZone);
  colliders.push(deskZone);

  function setUnits(n) {
    while (units < n) buildUnit(units++);
    const right = units * UNIT_W;
    const cx = (DESK.x0 + right) / 2;
    const half = (right - DESK.x0) / 2 + 1;
    sun.position.set(cx - 1.5, 4.5, 4);
    sun.target.position.set(cx, 0.8, 0);
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: 3, bottom: -3 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  // ---------- camera ----------
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;
  controls.zoomToCursor = true;
  controls.minDistance = 0.35;
  controls.maxDistance = 5.5;
  controls.minPolarAngle = 1.0;
  controls.maxPolarAngle = 1.75;
  controls.minAzimuthAngle = -0.9;
  controls.maxAzimuthAngle = 0.9;
  // Browsing a wall of shelves is mostly sliding around: left drag pans.
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };

  function frame() {
    const right = Math.min(units, 2) * UNIT_W;
    const cx = (DESK.x0 + right) / 2;
    const w = right - DESK.x0 + 0.3;
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const dist = Math.max(w / 2 / Math.tan(hfov / 2), 2.25 / 2 / Math.tan(vfov / 2));
    controls.target.set(cx, 1.05, CASE_D);
    camera.position.set(cx, 1.25, CASE_D + dist);
    controls.update();
  }

  function clampTarget() {
    const t = controls.target;
    const before = t.clone();
    t.x = THREE.MathUtils.clamp(t.x, DESK.x0, units * UNIT_W);
    t.y = THREE.MathUtils.clamp(t.y, 0.2, CASE_H);
    t.z = THREE.MathUtils.clamp(t.z, 0, 1);
    camera.position.add(t.clone().sub(before));
  }

  function resize() {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
  }
  window.addEventListener('resize', resize);

  return { renderer, scene, camera, controls, colliders, setUnits, frame, clampTarget, getUnits: () => units };
}
