import * as THREE from 'three';
import { nightSkyCanvas, rainCanvas, softDotCanvas, toTexture } from './textures.js';
import { fabricCanvas, leafCanvas, board } from './materials.js';

/** Every light's strength in one place, to tune the mood. */
export const LIGHTS = {
  exposure: 1.05,
  hemi: 0.42, // general room light
  fill: 1.0, // soft warm fill from the front (keeps every spine readable)
  env: 0.16, // reflections on non-metal surfaces
  deskLamp: 0.55, // pool of light on the desk
  deskGlow: 0.05,
  floorLamp: 0.6,
  shelf: 0.3, // the little brass lamps above each bookcase
  candle: 0.05,
  bloom: 0.45, // glow around bright things
  vignette: 1.1, // darker corners
};

const MAX_SHELF_LIGHTS = 6;
const v2 = (x, y) => new THREE.Vector2(x, y);
/** A turned (lathe) shape from a radius/height profile. */
const lathe = (pts, mat, segments = 48) => {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => v2(r, y)), segments), mat);
  m.castShadow = m.receiveShadow = true;
  return m;
};

function rng(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Orientation whose +y points along `dir` and whose face (+z) leans toward `face`. */
function orient(dir, face) {
  const y = dir.clone().normalize();
  const z = face.clone().sub(y.clone().multiplyScalar(face.dot(y))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export function createDecor({ scene, renderer, envMap, mats, DESK, UNIT_W, CASE_H, CASE_D }) {
  const { brass, darkBrass, tex } = mats;
  const dot = toTexture(softDotCanvas(), renderer);
  const tickers = [];
  const deskCx = (DESK.x0 + DESK.x1) / 2;
  const add = (...objs) => scene.add(...objs);

  // ---------- window above the desk ----------
  const WIN = { cx: deskCx, w: 0.95, y0: 1.04, y1: 2.12 };
  const glassH = WIN.y1 - WIN.y0;
  const winY = (WIN.y0 + WIN.y1) / 2;
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(WIN.w, glassH),
    new THREE.MeshBasicMaterial({ map: toTexture(nightSkyCanvas(), renderer), color: '#d9d9e6' }),
  );
  sky.position.set(WIN.cx, winY, 0.002);
  const rainTex = toTexture(rainCanvas(), renderer);
  rainTex.wrapS = rainTex.wrapT = THREE.RepeatWrapping;
  rainTex.repeat.set(1.6, 1.3);
  const rain = new THREE.Mesh(
    new THREE.PlaneGeometry(WIN.w, glassH),
    new THREE.MeshBasicMaterial({ map: rainTex, transparent: true, opacity: 0.22, depthWrite: false }),
  );
  rain.position.set(WIN.cx, winY, 0.02);
  // Glass that catches a faint reflection of the room.
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(WIN.w, glassH),
    new THREE.MeshPhysicalMaterial({
      color: '#9fb0c4',
      transparent: true,
      opacity: 0.12,
      roughness: 0.04,
      envMap,
      envMapIntensity: 0.7,
      depthWrite: false,
    }),
  );
  glass.position.set(WIN.cx, winY, 0.024);
  add(sky, rain, glass);
  tickers.push((t, dt) => (rainTex.offset.y = (rainTex.offset.y + dt * 0.25) % 1));

  const paint = new THREE.MeshPhysicalMaterial({ color: '#2b1c12', roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 });
  const place = (m, x, y, z) => {
    m.position.set(x, y, z);
    add(m);
    return m;
  };
  const F = 0.055; // frame depth: the glass sits back in the frame
  place(board(WIN.w + 2 * F, F, 0.07, paint, 0.004), WIN.cx, WIN.y1 + F / 2, 0.035);
  place(board(WIN.w + 2 * F, F, 0.07, paint, 0.004), WIN.cx, WIN.y0 - F / 2, 0.035);
  place(board(F, glassH, 0.07, paint, 0.004), WIN.cx - WIN.w / 2 - F / 2, winY, 0.035);
  place(board(F, glassH, 0.07, paint, 0.004), WIN.cx + WIN.w / 2 + F / 2, winY, 0.035);
  place(board(0.026, glassH, 0.035, paint, 0.003), WIN.cx, winY, 0.03);
  place(board(WIN.w, 0.026, 0.035, paint, 0.003), WIN.cx, WIN.y0 + glassH * 0.58, 0.03);
  // Casing trim around it on the wall, a deep sill and an apron below.
  const T = 0.075;
  place(board(WIN.w + 2 * F + 2 * T, T, 0.022, paint, 0.004), WIN.cx, WIN.y1 + F + T / 2, 0.011);
  place(board(T, glassH + 2 * F + T, 0.022, paint, 0.004), WIN.cx - WIN.w / 2 - F - T / 2, winY + T / 2, 0.011);
  place(board(T, glassH + 2 * F + T, 0.022, paint, 0.004), WIN.cx + WIN.w / 2 + F + T / 2, winY + T / 2, 0.011);
  const sillTop = WIN.y0 - F;
  place(board(WIN.w + 2 * F + 2 * T + 0.06, 0.032, 0.17, paint, 0.006), WIN.cx, sillTop - 0.016, 0.085);
  place(board(WIN.w + 2 * F + 2 * T, 0.06, 0.02, paint, 0.004), WIN.cx, sillTop - 0.032 - 0.03, 0.01);

  // ---------- curtains: wine velvet, pleated, on brass rings ----------
  const velvet = tex(fabricCanvas('#5a1a1d', 9), [5, 3]);
  const curtainMat = new THREE.MeshPhysicalMaterial({
    map: velvet,
    color: '#ffffff',
    roughness: 0.92,
    sheen: 1,
    sheenRoughness: 0.4,
    sheenColor: new THREE.Color('#c86b5e'),
    side: THREE.DoubleSide,
  });
  const top = WIN.y1 + F + T + 0.1;
  const bottom = 0.86; // stops just above the desk
  const rodLen = WIN.w + 2 * F + 2 * T + 0.5;
  const r = rng(77);
  for (const side of [-1, 1]) {
    const w = 0.36;
    const geo = new THREE.PlaneGeometry(w, top - bottom, 90, 24);
    const pos = geo.attributes.position;
    const phases = [r() * 6, r() * 6, r() * 6];
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / w + 0.5;
      const v = (pos.getY(i) + (top - bottom) / 2) / (top - bottom); // 0 bottom, 1 top
      // Deep regular pleats at the top relaxing into softer, fuller folds below.
      const pleat = Math.sin(u * Math.PI * 14);
      const soft = Math.sin(u * Math.PI * 5 + phases[0]) * 0.6 + Math.sin(u * Math.PI * 2.3 + phases[1]) * 0.4;
      const depth = 0.016 + (1 - v) * 0.012;
      pos.setZ(i, 0.045 + (pleat * v + soft * (1 - v) * 0.9) * depth);
      // Gathered narrower at the rod, spreading toward the hem.
      pos.setX(i, pos.getX(i) * (0.82 + (1 - v) * 0.18));
      // A slightly uneven hem.
      if (v < 0.02) pos.setY(i, pos.getY(i) + Math.sin(u * 19 + phases[2]) * 0.006);
    }
    geo.computeVertexNormals();
    const curtain = new THREE.Mesh(geo, curtainMat);
    curtain.position.set(WIN.cx + side * (WIN.w / 2 + F + T - 0.02), (top + bottom) / 2, 0.06);
    curtain.castShadow = curtain.receiveShadow = true;
    add(curtain);
    for (let k = 0; k < 8; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0028, 8, 24), brass);
      ring.position.set(curtain.position.x + (k / 7 - 0.5) * w * 0.82, top + 0.018, 0.1);
      add(ring);
    }
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, rodLen, 20), brass);
  rod.rotation.z = Math.PI / 2;
  rod.position.set(WIN.cx, top + 0.035, 0.1);
  add(rod);
  for (const side of [-1, 1]) {
    const finial = lathe([[0, 0], [0.012, 0.004], [0.02, 0.018], [0.014, 0.032], [0.004, 0.04], [0, 0.042]], brass, 24);
    finial.rotation.z = (-side * Math.PI) / 2;
    finial.position.set(WIN.cx + (side * rodLen) / 2, top + 0.035, 0.1);
    const bracket = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.1, 10), brass);
    bracket.rotation.x = Math.PI / 2;
    bracket.position.set(WIN.cx + side * (rodLen / 2 - 0.08), top + 0.035, 0.05);
    add(finial, bracket);
  }

  // ---------- banker's lamp on the desk ----------
  const lamp = new THREE.Group();
  const lampBase = board(0.17, 0.016, 0.105, brass, 0.007);
  lampBase.position.y = 0.008;
  const lampStep = board(0.09, 0.012, 0.06, brass, 0.005);
  lampStep.position.set(0, 0.022, -0.012);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0075, 0.29, 16), brass);
  stem.position.set(0, 0.17, -0.02);
  const arm = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 10, 24, Math.PI), brass);
  arm.rotation.y = Math.PI / 2;
  arm.position.set(0, 0.315, 0.01);
  const shadeGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.25, 40, 1, true, -Math.PI / 2, Math.PI);
  shadeGeo.rotateZ(Math.PI / 2).rotateX(-Math.PI / 2); // axis along x, the half-pipe on top
  const glassGreen = new THREE.MeshPhysicalMaterial({
    color: '#0c5534',
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMap,
    envMapIntensity: 1.1,
    side: THREE.FrontSide,
  });
  const opal = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffd79a', emissiveIntensity: 1.5, side: THREE.BackSide });
  const shade = new THREE.Group();
  const shadeOuter = new THREE.Mesh(shadeGeo, glassGreen);
  shadeOuter.castShadow = true;
  const shadeInner = new THREE.Mesh(shadeGeo, opal);
  shade.add(shadeOuter, shadeInner);
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.CircleGeometry(0.06, 24, 0, Math.PI), glassGreen);
    cap.material = glassGreen.clone();
    cap.material.side = THREE.DoubleSide;
    cap.rotation.y = (s * Math.PI) / 2;
    cap.position.x = s * 0.125;
    shade.add(cap);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.0025, 6, 24, Math.PI), brass);
    rim.rotation.y = (s * Math.PI) / 2;
    rim.position.x = s * 0.125;
    shade.add(rim);
  }
  shade.position.set(0, 0.31, 0.04);
  shade.rotation.x = 0.28; // tipped toward the reader
  const bulb = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.009, 0.16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4.6, 2.6) }),
  );
  bulb.rotation.z = Math.PI / 2;
  bulb.position.set(0, 0.3, 0.045);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.07, 6), brass);
  chain.position.set(0.1, 0.255, 0.085);
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 12, 10), brass);
  bead.position.set(0.1, 0.218, 0.085);
  lamp.add(lampBase, lampStep, stem, arm, shade, bulb, chain, bead);
  lamp.traverse((o) => o.isMesh && o !== bulb && (o.castShadow = true));
  shadeInner.castShadow = false;
  // Far enough from the wall that the shade clears the curtain.
  lamp.position.set(DESK.x0 + 0.22, DESK.top, DESK.z0 + 0.2);
  add(lamp);

  const deskSpot = new THREE.SpotLight('#ffbf78', LIGHTS.deskLamp, 4, 1.0, 0.6, 2);
  deskSpot.position.set(lamp.position.x, DESK.top + 0.29, lamp.position.z + 0.05);
  deskSpot.target.position.set(lamp.position.x + 0.2, DESK.top, lamp.position.z + 0.35);
  deskSpot.castShadow = true;
  deskSpot.shadow.mapSize.set(1024, 1024);
  deskSpot.shadow.camera.near = 0.03;
  deskSpot.shadow.bias = -0.0006;
  deskSpot.shadow.normalBias = 0.01;
  const deskGlow = new THREE.PointLight('#ffbf78', LIGHTS.deskGlow, 1.2, 2);
  deskGlow.position.set(lamp.position.x, DESK.top + 0.36, lamp.position.z + 0.04);
  add(deskSpot, deskSpot.target, deskGlow);

  // ---------- floor lamp between the desk and the bookcases ----------
  const floorLamp = new THREE.Group();
  floorLamp.add(
    lathe(
      [[0, 0], [0.135, 0], [0.142, 0.005], [0.138, 0.013], [0.105, 0.021], [0.05, 0.03], [0.026, 0.046], [0.016, 0.062], [0.012, 0.07], [0, 0.07]],
      darkBrass,
    ),
  );
  const flPole = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 1.36, 16), darkBrass);
  flPole.position.y = 0.07 + 0.68;
  flPole.castShadow = true;
  const collar = lathe([[0, 0], [0.018, 0], [0.02, 0.012], [0.015, 0.03], [0.012, 0.04], [0, 0.04]], darkBrass, 24);
  collar.position.y = 0.72;
  floorLamp.add(flPole, collar);
  const linen = tex(fabricCanvas('#efe0c2', 13), [14, 3]);
  const shadeProfile = [[0.165, 0], [0.152, 0.09], [0.132, 0.18], [0.113, 0.26]].map(([x, y]) => v2(x, y));
  const flShadeGeo = new THREE.LatheGeometry(shadeProfile, 64);
  const flShadeOut = new THREE.Mesh(
    flShadeGeo,
    new THREE.MeshStandardMaterial({
      map: linen,
      emissiveMap: linen,
      emissive: '#ffb468',
      emissiveIntensity: 0.95,
      roughness: 0.95,
      side: THREE.FrontSide,
    }),
  );
  const flShadeIn = new THREE.Mesh(
    flShadeGeo,
    new THREE.MeshStandardMaterial({ map: linen, emissiveMap: linen, emissive: '#ffcf8e', emissiveIntensity: 1.8, side: THREE.BackSide }),
  );
  flShadeOut.castShadow = true;
  for (const m of [flShadeOut, flShadeIn]) m.position.y = 1.37;
  for (const [rad, y] of [[0.165, 1.37], [0.113, 1.63]]) {
    const trim = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.003, 6, 64), new THREE.MeshStandardMaterial({ color: '#cdb995', roughness: 0.8 }));
    trim.rotation.x = Math.PI / 2;
    trim.position.y = y;
    floorLamp.add(trim);
  }
  const flBulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 16), bulb.material);
  flBulb.position.y = 1.47;
  const finial = lathe([[0, 0], [0.008, 0], [0.012, 0.012], [0.006, 0.024], [0, 0.028]], darkBrass, 16);
  finial.position.y = 1.6;
  floorLamp.add(flShadeOut, flShadeIn, flBulb, finial);
  floorLamp.position.set(-0.14, 0, 0.53);
  const flLight = new THREE.PointLight('#ffb867', LIGHTS.floorLamp, 6, 2);
  flLight.position.set(-0.14, 1.47, 0.53);
  add(floorLamp, flLight);

  // ---------- candle in a brass holder ----------
  const candle = new THREE.Group();
  candle.add(
    lathe(
      [[0, 0], [0.046, 0], [0.05, 0.004], [0.048, 0.009], [0.03, 0.011], [0.017, 0.016], [0.014, 0.024], [0.024, 0.03], [0.026, 0.035], [0.021, 0.035], [0, 0.034]],
      brass,
      32,
    ),
  );
  const wax = lathe(
    [[0, 0.033], [0.02, 0.033], [0.0205, 0.1], [0.02, 0.104], [0.016, 0.1015], [0.007, 0.099], [0, 0.0985]],
    new THREE.MeshStandardMaterial({ color: '#f2e6cc', roughness: 0.5, emissive: '#ff9a40', emissiveIntensity: 0.07 }),
    32,
  );
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 0.012, 6), new THREE.MeshBasicMaterial({ color: '#1a1410' }));
  wick.position.y = 0.104;
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.8, 0.9) }));
  flame.position.y = 0.119;
  flame.scale.set(1, 2.4, 1);
  candle.add(wax, wick, flame);
  candle.position.set(DESK.x1 - 0.12, DESK.top, DESK.z0 + 0.21); // flame well clear of the curtain
  const candleLight = new THREE.PointLight('#ff9e45', LIGHTS.candle, 2, 2);
  candleLight.position.set(candle.position.x, DESK.top + 0.14, candle.position.z + 0.02);
  add(candle, candleLight);
  tickers.push((t) => {
    const f = 0.84 + 0.09 * Math.sin(t * 13.1) + 0.05 * Math.sin(t * 23.7 + 1) + 0.04 * Math.sin(t * 5.3);
    candleLight.intensity = LIGHTS.candle * f;
    flame.scale.y = 2.4 * f;
    flame.position.x = Math.sin(t * 3.1) * 0.0012;
  });

  // ---------- a ceramic mug of tea, steaming ----------
  const glaze = new THREE.MeshPhysicalMaterial({ color: '#2d5a60', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, envMap, envMapIntensity: 0.6 });
  const mug = new THREE.Group();
  mug.add(
    lathe(
      [[0, 0], [0.033, 0], [0.036, 0.003], [0.039, 0.05], [0.0405, 0.093], [0.0395, 0.097], [0.0365, 0.096], [0.035, 0.05], [0.032, 0.008], [0, 0.008]],
      glaze,
      40,
    ),
  );
  const tea = new THREE.Mesh(new THREE.CircleGeometry(0.0355, 32), new THREE.MeshPhysicalMaterial({ color: '#3a210f', roughness: 0.05, clearcoat: 1 }));
  tea.rotation.x = -Math.PI / 2;
  tea.position.y = 0.078;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0065, 12, 24, Math.PI * 1.1), glaze);
  handle.rotation.z = -Math.PI / 2 - 0.05;
  handle.position.set(0.039, 0.05, 0);
  handle.castShadow = true;
  mug.add(tea, handle);
  mug.position.set(DESK.x1 - 0.28, DESK.top, DESK.z0 + 0.2);
  mug.rotation.y = -0.6;
  add(mug);

  const steam = Array.from({ length: 6 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: '#fff6ea', transparent: true, opacity: 0, depthWrite: false }));
    s.userData.phase = i / 6;
    add(s);
    return s;
  });
  tickers.push((t) => {
    for (const [i, s] of steam.entries()) {
      const p = (t * 0.22 + s.userData.phase) % 1;
      s.position.set(mug.position.x + Math.sin(t * 1.3 + i * 2) * 0.012 * p, DESK.top + 0.1 + p * 0.17, mug.position.z);
      s.scale.setScalar(0.025 + p * 0.07);
      s.material.opacity = Math.sin(p * Math.PI) * 0.12;
    }
  });

  // ---------- pothos on the window sill, trailing over the edge ----------
  const plant = new THREE.Group();
  const terracotta = new THREE.MeshStandardMaterial({ color: '#a85b3c', roughness: 0.85 });
  plant.add(lathe([[0, 0], [0.048, 0], [0.06, 0.085], [0.069, 0.087], [0.07, 0.105], [0.065, 0.107], [0.058, 0.095], [0, 0.095]], terracotta, 36));
  const soil = new THREE.Mesh(new THREE.CircleGeometry(0.058, 24), new THREE.MeshStandardMaterial({ color: '#2a1b10', roughness: 1 }));
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = 0.096;
  plant.add(soil);

  const leafGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); // base at the origin
  const leafMats = [31, 32, 33].map(
    (seed) =>
      new THREE.MeshStandardMaterial({
        map: toTexture(leafCanvas(seed), renderer),
        alphaTest: 0.5,
        side: THREE.DoubleSide,
        roughness: 0.45,
      }),
  );
  const stemMat = new THREE.MeshStandardMaterial({ color: '#56713a', roughness: 0.7 });
  const pr = rng(4242);
  const addLeaf = (pos, size, dir, face) => {
    const leaf = new THREE.Mesh(leafGeo, leafMats[Math.floor(pr() * 3)]);
    leaf.position.copy(pos);
    leaf.quaternion.copy(orient(dir, face));
    leaf.scale.setScalar(size);
    leaf.castShadow = true;
    plant.add(leaf);
  };
  // A full crown of leaves on the pot.
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + pr() * 0.3;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const pos = out.clone().multiplyScalar(0.02 + pr() * 0.03).setY(0.1 + pr() * 0.04);
    addLeaf(pos, 0.055 + pr() * 0.03, out.clone().multiplyScalar(0.8).setY(0.6 + pr() * 0.6), new THREE.Vector3(0, 1, 0.4));
  }
  // Vines over the front edge of the sill (the pot sits 8 cm from the wall; the
  // sill's edge is 17 cm out). The desk is 22 cm below, so they stay shorter.
  const vines = [
    [-0.05, 0.1, 0.0],
    [0.0, 0.15, 0.03],
    [0.05, 0.08, -0.02],
    [0.09, 0.16, 0.05],
    [-0.1, 0.12, -0.05],
  ];
  for (const [dx, drop, sway] of vines) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dx * 0.4, 0.1, 0.02),
      new THREE.Vector3(dx * 0.8, 0.09, 0.07),
      new THREE.Vector3(dx, 0.0, 0.1),
      new THREE.Vector3(dx + sway * 0.5, -0.04, 0.115),
      new THREE.Vector3(dx + sway, -0.04 - drop * 0.5, 0.12),
      new THREE.Vector3(dx + sway * 1.4, -0.04 - drop, 0.125),
    ]);
    plant.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.0016, 5), stemMat));
    const n = Math.round(4 + drop * 22);
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 0.5);
      const p = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t);
      const side = i % 2 ? 1 : -1;
      // Leaves hang off the vine, tips down and outward, faces turned to the room.
      const dir = tangent.clone().multiplyScalar(0.6).add(new THREE.Vector3(side * 0.5, -0.4, 0.35));
      addLeaf(p, (0.05 - t * 0.018) * (0.85 + pr() * 0.3), dir, new THREE.Vector3(side * 0.3, 0.3, 1));
    }
  }
  // Two more trail along the sill itself.
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.03, 0.1, 0.03),
      new THREE.Vector3(s * 0.09, 0.03, 0.07),
      new THREE.Vector3(s * 0.18, 0.006, 0.09),
      new THREE.Vector3(s * 0.3, 0.005, 0.075),
    ]);
    plant.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.0016, 5), stemMat));
    for (let i = 1; i <= 7; i++) {
      const t = i / 7.5;
      const p = curve.getPointAt(t);
      const dir = curve.getTangentAt(t).add(new THREE.Vector3(0, 0.25, i % 2 ? 0.4 : -0.3));
      addLeaf(p, 0.045 * (0.85 + pr() * 0.3), dir, new THREE.Vector3(0, 1, 0.3));
    }
  }
  plant.position.set(WIN.cx + 0.3, sillTop, 0.08);
  add(plant);

  // ---------- dust in the lamplight ----------
  const N = 260;
  const dustPos = new Float32Array(N * 3);
  const dr = rng(99);
  const base = Array.from({ length: N }, () => [DESK.x0 + dr() * (2 * UNIT_W - DESK.x0), 0.3 + dr() * 1.9, 0.15 + dr() * 1.4, dr() * 100]);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({ map: dot, color: '#ffd7a0', size: 0.006, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  dust.frustumCulled = false;
  add(dust);
  tickers.push((t) => {
    for (let i = 0; i < N; i++) {
      const [x, y, z, ph] = base[i];
      dustPos[i * 3] = x + Math.sin(t * 0.07 + ph) * 0.06;
      dustPos[i * 3 + 1] = y + Math.sin(t * 0.05 + ph * 1.7) * 0.09;
      dustPos[i * 3 + 2] = z + Math.cos(t * 0.06 + ph * 0.7) * 0.05;
    }
    dustGeo.attributes.position.needsUpdate = true;
  });

  // ---------- brass picture lamps above each bookcase ----------
  let lampUnits = 0;
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.4, 1.4) });
  const crownTop = CASE_H + 0.045;
  function setUnits(n) {
    for (; lampUnits < n; lampUnits++) {
      const cx = lampUnits * UNIT_W + UNIT_W / 2;
      const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.44, 24, 1, false, Math.PI * 0.15, Math.PI * 1.2), brass);
      hood.rotation.z = Math.PI / 2;
      hood.position.set(cx, crownTop + 0.07, CASE_D + 0.085);
      hood.material = brass.clone();
      hood.material.side = THREE.DoubleSide;
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.003, 0.012), glowMat);
      glow.position.set(cx, crownTop + 0.056, CASE_D + 0.085);
      add(hood, glow);
      for (const s of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.12, 8), brass);
        arm.position.set(cx + s * 0.15, crownTop + 0.035, CASE_D + 0.035);
        arm.rotation.x = Math.PI / 3;
        const foot = board(0.03, 0.006, 0.04, brass, 0.002);
        foot.position.set(cx + s * 0.15, crownTop + 0.003, CASE_D - 0.02);
        add(arm, foot);
      }
      if (lampUnits < MAX_SHELF_LIGHTS) {
        const spot = new THREE.SpotLight('#ffcf8f', LIGHTS.shelf, 0, 0.78, 0.85, 2);
        spot.position.set(cx, crownTop + 0.05, CASE_D + 0.1);
        spot.target.position.set(cx, 0.8, 0.12);
        add(spot, spot.target);
      }
    }
  }

  let t = 0;
  return {
    setUnits,
    update(dt) {
      t += dt;
      for (const fn of tickers) fn(t, dt);
    },
  };
}
