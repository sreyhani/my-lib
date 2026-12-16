import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { VignetteShader } from 'three/examples/jsm/shaders/VignetteShader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SHELVES_PER_UNIT, SHELF_INNER_WIDTH } from './store.js';
import { createMaterials, board, woodUVs, floorCanvas, wallpaperCanvas, rugCanvas, woodGrainCanvas } from './materials.js';
import { createDecor, LIGHTS } from './decor.js';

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
  renderer.toneMappingExposure = LIGHTS.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0f0b08');
  scene.fog = new THREE.Fog('#0f0b08', 5, 13);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envMap;
  scene.environmentIntensity = LIGHTS.env;

  const camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.05, 60);

  const mats = createMaterials(renderer, envMap);
  const { wood, woodDark, brass, tex } = mats;
  const ROOM_X0 = -5;
  const ROOM_X1 = 25;
  const roomW = ROOM_X1 - ROOM_X0;
  const roomCx = (ROOM_X0 + ROOM_X1) / 2;

  // ---------- floor, rug, walls ----------
  const floorTex = tex(floorCanvas(), [roomW / 1.2, 12 / 1.2]);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(roomW, 12),
    new THREE.MeshPhysicalMaterial({ map: floorTex, bumpMap: floorTex, bumpScale: 0.5, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.45 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(roomCx, 0, 6);
  floor.receiveShadow = true;
  scene.add(floor);

  // A Persian rug in front of the desk and shelves.
  const rugTex = tex(rugCanvas());
  rugTex.wrapS = rugTex.wrapT = THREE.ClampToEdgeWrapping;
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 2.5 * (1024 / 1536)),
    new THREE.MeshPhysicalMaterial({
      map: rugTex,
      bumpMap: rugTex,
      bumpScale: 0.8,
      alphaTest: 0.5,
      roughness: 1,
      sheen: 0.6,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color('#ffdcb8'),
    }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-0.15, 0.004, 1.2);
  rug.receiveShadow = true;
  scene.add(rug);

  const wallTex = tex(wallpaperCanvas(), [roomW / 0.6, 4 / 0.6]);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(roomW, 4), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 }));
  wall.position.set(roomCx, 2, 0);
  wall.receiveShadow = true;
  scene.add(wall);

  // Panelled wainscoting: a backing board, rails, stiles and raised panels.
  const WAIN_H = 0.95;
  const backing = board(roomW, WAIN_H, 0.012, woodDark, 0.002);
  backing.position.set(roomCx, WAIN_H / 2, 0.006);
  const skirting = board(roomW, 0.13, 0.024, wood, 0.004);
  skirting.position.set(roomCx, 0.065, 0.012);
  const skirtBead = board(roomW, 0.014, 0.03, wood, 0.006);
  skirtBead.position.set(roomCx, 0.137, 0.015);
  const rail = board(roomW, 0.045, 0.036, wood, 0.008);
  rail.position.set(roomCx, WAIN_H + 0.0225, 0.018);
  const railBead = board(roomW, 0.014, 0.028, wood, 0.006);
  railBead.position.set(roomCx, WAIN_H - 0.012, 0.014);
  const topRail = board(roomW, 0.07, 0.016, wood, 0.003);
  topRail.position.set(roomCx, WAIN_H - 0.055, 0.016);
  const lowRail = board(roomW, 0.07, 0.016, wood, 0.003);
  lowRail.position.set(roomCx, 0.19, 0.016);
  scene.add(backing, skirting, skirtBead, rail, railBead, topRail, lowRail);
  const PANEL = 0.56;
  const count = Math.ceil(roomW / PANEL);
  const panelH = WAIN_H - 0.09 - 0.225;
  const panelY = 0.225 + panelH / 2;
  const variants = [0, 1, 2].map((v) => {
    const geo = woodUVs(new RoundedBoxGeometry(PANEL - 0.13, panelH - 0.04, 0.012, 2, 0.005), { seed: 100 + v });
    const inst = new THREE.InstancedMesh(geo, wood, Math.ceil(count / 3));
    inst.receiveShadow = true;
    scene.add(inst);
    return { inst, n: 0 };
  });
  const stileGeo = woodUVs(new RoundedBoxGeometry(0.07, panelH, 0.016, 2, 0.003), { seed: 120 });
  const stiles = new THREE.InstancedMesh(stileGeo, wood, count + 1);
  stiles.receiveShadow = true;
  scene.add(stiles);
  const mtx = new THREE.Matrix4();
  for (let i = 0; i <= count; i++) {
    const x = ROOM_X0 + i * PANEL;
    stiles.setMatrixAt(i, mtx.makeTranslation(x, panelY, 0.016));
    if (i < count) {
      const v = variants[i % 3];
      v.inst.setMatrixAt(v.n++, mtx.makeTranslation(x + PANEL / 2, panelY, 0.016));
    }
  }

  // ---------- lights: an evening room, lit by lamps ----------
  scene.add(new THREE.HemisphereLight('#ffd9a8', '#2a1a10', LIGHTS.hemi));
  const sun = new THREE.DirectionalLight('#ffcf9a', LIGHTS.fill);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 12;
  scene.add(sun, sun.target);

  // ---------- writing desk: tapered legs, aprons, a drawer ----------
  const desk = new THREE.Group();
  const deskW = DESK.x1 - DESK.x0;
  const deskD = DESK.z1 - DESK.z0;
  const deskTop = board(deskW, 0.034, deskD, wood, 0.009);
  deskTop.position.y = DESK.top - 0.017;
  desk.add(deskTop);
  const legH = DESK.top - 0.034;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const geo = woodUVs(new THREE.CylinderGeometry(0.024, 0.015, legH, 4, 1).rotateY(Math.PI / 4), { seed: 60 + sx + sz * 3 });
      const leg = new THREE.Mesh(geo, wood);
      leg.position.set(sx * (deskW / 2 - 0.06), legH / 2, sz * (deskD / 2 - 0.06));
      leg.castShadow = leg.receiveShadow = true;
      desk.add(leg);
    }
  }
  const apronY = DESK.top - 0.034 - 0.045;
  for (const sz of [-1, 1]) {
    const a = board(deskW - 0.14, 0.09, 0.02, wood, 0.003);
    a.position.set(0, apronY, sz * (deskD / 2 - 0.06));
    desk.add(a);
  }
  for (const sx of [-1, 1]) {
    const a = board(0.02, 0.09, deskD - 0.14, wood, 0.003);
    a.position.set(sx * (deskW / 2 - 0.06), apronY, 0);
    desk.add(a);
  }
  const drawer = board(0.46, 0.066, 0.012, wood, 0.004);
  drawer.position.set(0, apronY, deskD / 2 - 0.044);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.009, 16, 12), brass);
  knob.position.set(0, apronY, deskD / 2 - 0.033);
  knob.castShadow = true;
  desk.add(drawer, knob);
  desk.position.set((DESK.x0 + DESK.x1) / 2, 0, (DESK.z0 + DESK.z1) / 2);
  scene.add(desk);

  // ---------- bookcases ----------
  const casesGroup = new THREE.Group();
  scene.add(casesGroup);
  const colliders = [];
  let units = 0;
  const backMat = new THREE.MeshStandardMaterial({ map: tex(woodGrainCanvas('#3b2414', 7)), roughness: 0.75 });

  function buildUnit(u) {
    const g = new THREE.Group();
    const put = (m, x, y, z) => {
      m.position.set(x, y, z);
      g.add(m);
    };
    const cx = UNIT_W / 2;
    const inner = UNIT_W - 2 * BOARD;
    // Sides and back.
    put(board(BOARD, CASE_H, CASE_D, wood), BOARD / 2, CASE_H / 2, CASE_D / 2);
    put(board(BOARD, CASE_H, CASE_D, wood), UNIT_W - BOARD / 2, CASE_H / 2, CASE_D / 2);
    put(board(inner, CASE_H - PLINTH, 0.008, backMat, 0.002), cx, PLINTH + (CASE_H - PLINTH) / 2, 0.006);
    // A recessed plinth, so the case seems to float a little.
    put(board(inner, PLINTH, BOARD, woodDark), cx, PLINTH / 2, CASE_D - 0.035);
    // Shelves, each with a thicker front lip.
    for (let k = 0; k <= SHELVES_PER_UNIT; k++) {
      const y = PLINTH + BOARD / 2 + k * (SHELF_GAP + BOARD);
      put(board(inner, BOARD, CASE_D - 0.03, wood), cx, y, (CASE_D - 0.03) / 2 + 0.008);
      put(board(inner, BOARD + 0.017, 0.022, wood, 0.004), cx, y - 0.007, CASE_D - 0.011);
    }
    // Stepped crown on top.
    put(board(UNIT_W + 0.012, 0.02, CASE_D + 0.012, wood, 0.004), cx, CASE_H + 0.01, CASE_D / 2 + 0.006);
    put(board(UNIT_W + 0.032, 0.025, CASE_D + 0.026, wood, 0.006), cx, CASE_H + 0.0325, CASE_D / 2 + 0.013);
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

  const decor = createDecor({ scene, renderer, envMap, mats, DESK, UNIT_W, CASE_H, CASE_D });

  function setUnits(n) {
    while (units < n) buildUnit(units++);
    decor.setUnits(units);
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

  // ---------- post-processing: soft glow around lights, darker corners ----------
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), LIGHTS.bloom, 0.55, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const vignette = new ShaderPass(VignetteShader);
  vignette.uniforms.offset.value = 0.95;
  vignette.uniforms.darkness.value = LIGHTS.vignette;
  composer.addPass(vignette);

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  function render(dt) {
    decor.update(dt);
    composer.render(dt);
  }

  return { renderer, scene, camera, controls, colliders, setUnits, frame, clampTarget, render, getUnits: () => units };
}
