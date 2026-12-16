import * as THREE from 'three';
import { nightSkyCanvas, rainCanvas, softDotCanvas, toTexture } from './textures.js';

/** Every light's strength in one place, to tune the mood. */
export const LIGHTS = {
  exposure: 1.05,
  hemi: 0.4, // general room light
  fill: 1.0, // soft warm fill from the front (keeps every spine readable)
  env: 0.16, // reflections
  deskLamp: 0.55, // pool of light on the desk
  deskGlow: 0.05,
  floorLamp: 0.6,
  shelf: 0.3, // the little brass lamps above each bookcase
  candle: 0.05,
  bloom: 0.5, // glow around bright things
  vignette: 1.15, // darker corners
};

const MAX_SHELF_LIGHTS = 6;

export function createDecor({ scene, renderer, DESK, UNIT_W, CASE_H, CASE_D, brass }) {
  const dot = toTexture(softDotCanvas(), renderer);
  const tickers = [];
  const deskCx = (DESK.x0 + DESK.x1) / 2;

  // ---------- window above the desk, rain on the glass ----------
  const WIN = { cx: deskCx, w: 0.95, y0: 1.04, y1: 2.12 };
  const glassH = WIN.y1 - WIN.y0;
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(WIN.w, glassH),
    new THREE.MeshBasicMaterial({ map: toTexture(nightSkyCanvas(), renderer) }),
  );
  sky.position.set(WIN.cx, (WIN.y0 + WIN.y1) / 2, 0.004);
  const rainTex = toTexture(rainCanvas(), renderer);
  rainTex.wrapS = rainTex.wrapT = THREE.RepeatWrapping;
  rainTex.repeat.set(1.4, 1.2);
  const rain = new THREE.Mesh(
    new THREE.PlaneGeometry(WIN.w, glassH),
    new THREE.MeshBasicMaterial({ map: rainTex, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  rain.position.set(WIN.cx, (WIN.y0 + WIN.y1) / 2, 0.012);
  scene.add(sky, rain);
  tickers.push((t, dt) => (rainTex.offset.y = (rainTex.offset.y + dt * 0.3) % 1));

  const frameMat = new THREE.MeshStandardMaterial({ color: '#2a1a10', roughness: 0.55 });
  const box = (w, h, d, x, y, z, mat = frameMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const F = 0.06;
  box(WIN.w + 2 * F, F, F, WIN.cx, WIN.y1 + F / 2, F / 2);
  box(WIN.w + 2 * F, F, F, WIN.cx, WIN.y0 - F / 2, F / 2);
  box(F, glassH, F, WIN.cx - WIN.w / 2 - F / 2, (WIN.y0 + WIN.y1) / 2, F / 2);
  box(F, glassH, F, WIN.cx + WIN.w / 2 + F / 2, (WIN.y0 + WIN.y1) / 2, F / 2);
  box(0.025, glassH, 0.03, WIN.cx, (WIN.y0 + WIN.y1) / 2, 0.02);
  box(WIN.w, 0.025, 0.03, WIN.cx, WIN.y0 + glassH * 0.58, 0.02);
  box(WIN.w + 0.24, 0.035, 0.15, WIN.cx, WIN.y0 - F - 0.0175, 0.075); // sill

  // Velvet curtains, gathered to each side.
  const curtainMat = new THREE.MeshPhysicalMaterial({
    color: '#5e2119',
    roughness: 0.9,
    sheen: 1,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#d0806a'),
    side: THREE.DoubleSide,
  });
  const top = WIN.y1 + 0.17;
  const bottom = 0.84; // stops just above the desk
  for (const side of [-1, 1]) {
    const w = 0.4;
    const geo = new THREE.PlaneGeometry(w, top - bottom, 56, 6);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / w + 0.5;
      pos.setZ(i, 0.03 + Math.sin(u * Math.PI * 9) * 0.022 + Math.sin(u * Math.PI * 3.3) * 0.01);
    }
    geo.computeVertexNormals();
    const curtain = new THREE.Mesh(geo, curtainMat);
    curtain.position.set(WIN.cx + side * (WIN.w / 2 + 0.12), (top + bottom) / 2, 0.06);
    curtain.castShadow = curtain.receiveShadow = true;
    scene.add(curtain);
  }
  const rodLen = WIN.w + 0.8;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, rodLen, 16), brass);
  rod.rotation.z = Math.PI / 2;
  rod.position.set(WIN.cx, top + 0.02, 0.1);
  scene.add(rod);
  for (const side of [-1, 1]) {
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), brass);
    finial.position.set(WIN.cx + (side * rodLen) / 2, top + 0.02, 0.1);
    scene.add(finial);
  }

  // ---------- desk lamp ----------
  const lamp = new THREE.Group();
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.022, 32), brass);
  lampBase.position.y = 0.011;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 12), brass);
  pole.position.y = 0.22;
  const shadeOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.135, 0.13, 40, 1, true),
    new THREE.MeshStandardMaterial({ color: '#244a35', roughness: 0.35, metalness: 0.2, side: THREE.FrontSide }),
  );
  const shadeInner = new THREE.Mesh(
    shadeOuter.geometry,
    new THREE.MeshStandardMaterial({ color: '#f4e4c4', emissive: '#ffc777', emissiveIntensity: 1.2, side: THREE.BackSide }),
  );
  shadeOuter.position.y = shadeInner.position.y = 0.44;
  shadeOuter.castShadow = true;
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4.6, 2.6) }),
  );
  bulb.position.y = 0.41;
  lamp.add(lampBase, pole, shadeOuter, shadeInner, bulb);
  lamp.position.set(DESK.x0 + 0.17, DESK.top, DESK.z0 + 0.13);
  scene.add(lamp);

  const deskSpot = new THREE.SpotLight('#ffb867', LIGHTS.deskLamp, 4, 0.95, 0.55, 2);
  deskSpot.position.set(lamp.position.x, DESK.top + 0.4, lamp.position.z);
  deskSpot.target.position.set(lamp.position.x + 0.35, DESK.top, lamp.position.z + 0.3);
  deskSpot.castShadow = true;
  deskSpot.shadow.mapSize.set(1024, 1024);
  deskSpot.shadow.camera.near = 0.05;
  deskSpot.shadow.bias = -0.0006;
  deskSpot.shadow.normalBias = 0.01;
  const deskGlow = new THREE.PointLight('#ffb867', LIGHTS.deskGlow, 1.2, 2);
  deskGlow.position.set(lamp.position.x, DESK.top + 0.47, lamp.position.z);
  scene.add(deskSpot, deskSpot.target, deskGlow);

  // ---------- floor lamp between the desk and the bookcases ----------
  const floorLamp = new THREE.Group();
  const darkBrass = new THREE.MeshStandardMaterial({ color: '#6b5332', metalness: 0.8, roughness: 0.4 });
  const flBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.03, 32), darkBrass);
  flBase.position.y = 0.015;
  const flPole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.42, 12), darkBrass);
  flPole.position.y = 0.73;
  const flShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.155, 0.26, 40, 1, true),
    new THREE.MeshStandardMaterial({
      color: '#efdcb8',
      emissive: '#ffad5c',
      emissiveIntensity: 0.9,
      roughness: 0.95,
      side: THREE.DoubleSide,
    }),
  );
  flShade.position.y = 1.5;
  const flBulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 16), bulb.material);
  flBulb.position.y = 1.46;
  floorLamp.add(flBase, flPole, flShade, flBulb);
  floorLamp.traverse((o) => o.isMesh && o !== flBulb && (o.castShadow = true));
  floorLamp.position.set(-0.14, 0, 0.53);
  const flLight = new THREE.PointLight('#ffb867', LIGHTS.floorLamp, 6, 2);
  flLight.position.set(-0.14, 1.46, 0.53);
  scene.add(floorLamp, flLight);

  // ---------- candle ----------
  const candle = new THREE.Group();
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.008, 32), brass);
  saucer.position.y = 0.004;
  const wax = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.075, 24),
    new THREE.MeshStandardMaterial({ color: '#f1e6cf', roughness: 0.55, emissive: '#ff9a40', emissiveIntensity: 0.06 }),
  );
  wax.position.y = 0.0455;
  wax.castShadow = true;
  const flame = new THREE.Mesh(
    new THREE.SphereGeometry(0.007, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.8, 0.9) }),
  );
  flame.position.y = 0.1;
  flame.scale.set(1, 2.4, 1);
  candle.add(saucer, wax, flame);
  candle.position.set(DESK.x1 - 0.12, DESK.top, DESK.z0 + 0.12);
  const candleLight = new THREE.PointLight('#ff9e45', LIGHTS.candle, 2, 2);
  candleLight.position.set(candle.position.x, DESK.top + 0.13, candle.position.z + 0.02);
  scene.add(candle, candleLight);
  tickers.push((t) => {
    const f = 0.84 + 0.09 * Math.sin(t * 13.1) + 0.05 * Math.sin(t * 23.7 + 1) + 0.04 * Math.sin(t * 5.3);
    candleLight.intensity = LIGHTS.candle * f;
    flame.scale.y = 2.4 * f;
    flame.position.x = Math.sin(t * 3.1) * 0.0012;
  });

  // ---------- mug of tea, steaming ----------
  const mug = new THREE.Group();
  const glaze = new THREE.MeshStandardMaterial({ color: '#2f5d62', roughness: 0.3, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.095, 32, 1, true), glaze);
  body.position.y = 0.0475;
  const mugBottom = new THREE.Mesh(new THREE.CircleGeometry(0.036, 32), glaze);
  mugBottom.rotation.x = -Math.PI / 2;
  mugBottom.position.y = 0.002;
  const tea = new THREE.Mesh(
    new THREE.CircleGeometry(0.039, 32),
    new THREE.MeshStandardMaterial({ color: '#3a210f', roughness: 0.12 }),
  );
  tea.rotation.x = -Math.PI / 2;
  tea.position.y = 0.08;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0065, 12, 24, Math.PI), glaze);
  handle.rotation.z = -Math.PI / 2;
  handle.position.set(0.04, 0.05, 0);
  mug.add(body, mugBottom, tea, handle);
  mug.traverse((o) => o.isMesh && (o.castShadow = true));
  mug.position.set(DESK.x1 - 0.27, DESK.top, DESK.z0 + 0.15);
  mug.rotation.y = -0.6;
  scene.add(mug);

  const steam = Array.from({ length: 6 }, (_, i) => {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: dot, color: '#fff6ea', transparent: true, opacity: 0, depthWrite: false }),
    );
    s.userData.phase = i / 6;
    scene.add(s);
    return s;
  });
  tickers.push((t) => {
    for (const [i, s] of steam.entries()) {
      const p = (t * 0.22 + s.userData.phase) % 1;
      s.position.set(mug.position.x + Math.sin(t * 1.3 + i * 2) * 0.012 * p, DESK.top + 0.1 + p * 0.17, mug.position.z);
      s.scale.setScalar(0.025 + p * 0.07);
      s.material.opacity = Math.sin(p * Math.PI) * 0.13;
    }
  });

  // ---------- trailing plant on top of the bookcases ----------
  const plant = new THREE.Group();
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.058, 0.13, 32),
    new THREE.MeshStandardMaterial({ color: '#a4573a', roughness: 0.85 }),
  );
  pot.position.y = 0.065;
  pot.castShadow = true;
  const soil = new THREE.Mesh(new THREE.CircleGeometry(0.068, 24), new THREE.MeshStandardMaterial({ color: '#2b1d12' }));
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = 0.122;
  plant.add(pot, soil);

  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.bezierCurveTo(0.62, 0.25, 0.55, 0.95, 0, 1.3);
  leafShape.bezierCurveTo(-0.55, 0.95, -0.62, 0.25, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 8);
  const leafMats = ['#3d6b34', '#4d7f3d', '#2f5a2c'].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, side: THREE.DoubleSide }),
  );
  const stemMat = new THREE.MeshStandardMaterial({ color: '#4a6a2e', roughness: 0.8 });
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const addLeaf = (p, size, facing) => {
    const leaf = new THREE.Mesh(leafGeo, leafMats[Math.floor(rnd() * 3)]);
    leaf.scale.setScalar(size);
    leaf.position.copy(p);
    leaf.lookAt(p.clone().add(facing));
    leaf.rotateZ((rnd() - 0.5) * 2.4);
    leaf.rotateX(-0.4);
    leaf.castShadow = true;
    plant.add(leaf);
  };
  // A crown of leaves on the pot...
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const p = new THREE.Vector3(Math.cos(a) * 0.05, 0.14 + rnd() * 0.05, Math.sin(a) * 0.05);
    addLeaf(p, 0.032 + rnd() * 0.012, new THREE.Vector3(Math.cos(a), 0.9, Math.sin(a)));
  }
  // ...and vines spilling over the front edge.
  const front = CASE_D - 0.17; // relative to the pot
  for (const [dx, len] of [[-0.06, 0.55], [0.02, 0.32], [0.07, 0.7], [-0.02, 0.42]]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dx * 0.5, 0.13, 0.03),
      new THREE.Vector3(dx, 0.11, front * 0.6),
      new THREE.Vector3(dx * 1.4, 0.0, front + 0.025),
      new THREE.Vector3(dx * 1.7, -0.06 - len * 0.4, front + 0.04),
      new THREE.Vector3(dx * 2, -0.06 - len, front + 0.045),
    ]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.0018, 5), stemMat);
    plant.add(stem);
    const n = Math.round(len * 26);
    for (let i = 1; i <= n; i++) {
      const p = curve.getPointAt(i / (n + 1));
      addLeaf(p, 0.026 + rnd() * 0.01, new THREE.Vector3((rnd() - 0.5) * 1.2, 0.2, 1));
    }
  }
  plant.position.set(UNIT_W, CASE_H + 0.03, 0.17);
  scene.add(plant);

  // ---------- dust in the lamplight ----------
  const N = 260;
  const dustPos = new Float32Array(N * 3);
  const base = Array.from({ length: N }, () => [
    DESK.x0 + rnd() * (2 * UNIT_W - DESK.x0),
    0.3 + rnd() * 1.9,
    0.15 + rnd() * 1.4,
    rnd() * 100,
  ]);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      map: dot,
      color: '#ffd7a0',
      size: 0.007,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  dust.frustumCulled = false;
  scene.add(dust);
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
  function setUnits(n) {
    for (; lampUnits < n; lampUnits++) {
      const cx = lampUnits * UNIT_W + UNIT_W / 2;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.44, 20), brass);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(cx, CASE_H + 0.085, CASE_D + 0.075);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.003, 0.012), glowMat);
      glow.position.set(cx, CASE_H + 0.068, CASE_D + 0.075);
      scene.add(bar, glow);
      for (const s of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.13, 8), brass);
        arm.position.set(cx + s * 0.15, CASE_H + 0.06, CASE_D + 0.02);
        arm.rotation.x = Math.PI / 2.6;
        scene.add(arm);
      }
      if (lampUnits < MAX_SHELF_LIGHTS) {
        const spot = new THREE.SpotLight('#ffcf8f', LIGHTS.shelf, 0, 0.78, 0.85, 2);
        spot.position.set(cx, CASE_H + 0.06, CASE_D + 0.1);
        spot.target.position.set(cx, 0.8, 0.12);
        scene.add(spot, spot.target);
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
