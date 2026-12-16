// Room surfaces: procedural textures painted on canvases, the materials made
// from them, and a helper that lays wood grain along each board's length.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toTexture } from './textures.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

// Deterministic randomness, so the room looks the same on every visit.
function rng(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const TAU = Math.PI * 2;

// ---------- wood ----------

/**
 * Wood with the grain running along x. Tiles seamlessly both ways:
 * every wave has a whole number of periods across the width.
 */
export function woodGrainCanvas(base, seed = 1, W = 1024, H = 512) {
  const r = rng(seed);
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // Broad, soft colour bands (the growth rings seen from the side).
  for (let i = 0; i < 26; i++) {
    const y = r() * H;
    const h = 6 + r() * 40;
    ctx.fillStyle = r() < 0.5 ? `rgba(255,220,170,${0.02 + r() * 0.05})` : `rgba(30,12,0,${0.03 + r() * 0.08})`;
    for (const dy of [-H, 0, H]) ctx.fillRect(0, y + dy, W, h);
  }

  // Long wavy fibres.
  const k1 = 1 + Math.floor(r() * 2);
  const k2 = 3 + Math.floor(r() * 3);
  const p1 = r() * TAU;
  const p2 = r() * TAU;
  const wave = (x, y0) => 7 * Math.sin((TAU * k1 * x) / W + p1 + y0 * 0.01) + 2.5 * Math.sin((TAU * k2 * x) / W + p2 + y0 * 0.03);
  for (let i = 0; i < 420; i++) {
    const y0 = r() * H;
    const dark = r() < 0.65;
    ctx.strokeStyle = dark ? `rgba(35,15,2,${0.04 + r() * 0.13})` : `rgba(255,225,185,${0.03 + r() * 0.07})`;
    ctx.lineWidth = 0.4 + r() * (dark ? 2.2 : 1.2);
    for (const dy of [-H, 0, H]) {
      ctx.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const y = y0 + dy + wave(x, y0);
        x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // "Cathedral" arches where the saw cut across the rings.
  for (let n = 0; n < 2; n++) {
    const xc = W * (0.2 + 0.5 * n + r() * 0.15);
    const yc = H * (0.3 + r() * 0.4);
    for (let k = 1; k < 12; k++) {
      const len = 40 + k * 26;
      const spread = k * 4.5;
      ctx.strokeStyle = `rgba(35,15,2,${0.05 + r() * 0.08})`;
      ctx.lineWidth = 0.8 + r() * 1.5;
      ctx.beginPath();
      for (let t = -1; t <= 1.0001; t += 0.05) {
        const x = xc - len * (1 - t * t);
        const y = yc + spread * t + wave(x, yc) * 0.4;
        t === -1 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // Pores: tiny dark dashes along the grain.
  for (let i = 0; i < 5000; i++) {
    const x = r() * W;
    const y = r() * H;
    ctx.fillStyle = `rgba(25,10,0,${0.08 + r() * 0.18})`;
    ctx.fillRect(x, y + wave(x, y), 2 + r() * 5, 0.8);
  }
  return c;
}

/**
 * Sets UVs so the texture lies flat on every face at real scale, with the
 * grain (texture u) along the board's longest side. Works for rounded boxes,
 * cylinders and any other shape.
 */
export function woodUVs(geometry, { metresU = 1.2, metresV = 0.6, seed = 0 } = {}) {
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  const along = ['x', 'y', 'z'].reduce((a, b) => (size[b] > size[a] ? b : a));
  const r = rng(seed * 7919 + 17);
  const [ou, ov] = [r() * 10, r() * 10];
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    const facing = ax >= ay && ax >= az ? 'x' : ay >= az ? 'y' : 'z';
    const inPlane = ['x', 'y', 'z'].filter((a) => a !== facing);
    // Grain along the board where possible; end grain just uses the face.
    const uAxis = inPlane.includes(along) ? along : inPlane[0];
    const vAxis = inPlane.find((a) => a !== uAxis);
    uv[i * 2] = p[uAxis] / metresU + ou;
    uv[i * 2 + 1] = p[vAxis] / metresV + ov;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

let boardSeed = 1;
/** A wooden board with softly rounded edges and grain along its length. */
export function board(w, h, d, mat, radius = 0.003) {
  const rad = Math.max(0.0004, Math.min(radius, Math.min(w, h, d) / 2 - 0.0002));
  const geo = woodUVs(new RoundedBoxGeometry(w, h, d, 2, rad), { seed: boardSeed++ });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// ---------- floor ----------

/** Oak planks, 15 cm wide, with staggered joints. Covers 1.2 m × 1.2 m. */
export function floorCanvas(seed = 3) {
  const W = 1024;
  const H = 1024;
  const r = rng(seed);
  const [c, ctx] = canvas(W, H);
  const rows = 8;
  const ph = H / rows;
  const grain = woodGrainCanvas('#4a2e1b', seed + 11, 1024, 256);
  for (let row = 0; row < rows; row++) {
    const y = row * ph;
    let x = -r() * 600;
    while (x < W) {
      const len = 420 + r() * 520;
      const tint = (r() - 0.5) * 0.18;
      for (const dx of [0, W]) {
        if (x + dx > W || x + dx + len < 0) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + dx, y, len, ph);
        ctx.clip();
        ctx.drawImage(grain, x + dx - r() * 300, y - r() * 120, W * 1.2, 256);
        ctx.fillStyle = tint > 0 ? `rgba(255,215,160,${tint})` : `rgba(20,8,0,${-tint})`;
        ctx.fillRect(x + dx, y, len, ph);
        ctx.restore();
        // End joint.
        ctx.fillStyle = 'rgba(12,5,0,0.55)';
        ctx.fillRect(x + dx + len - 1, y, 2, ph);
      }
      x += len;
    }
    // Long gap between rows, with a faint bevel highlight.
    ctx.fillStyle = 'rgba(12,5,0,0.6)';
    ctx.fillRect(0, y, W, 2);
    ctx.fillStyle = 'rgba(255,225,190,0.06)';
    ctx.fillRect(0, y + 2, W, 1);
  }
  return c;
}

// ---------- walls ----------

/** Deep green wallpaper: soft stripes, a thin muted-gold pinstripe, gentle mottling. 0.6 m square. */
export function wallpaperCanvas(seed = 5) {
  const W = 512;
  const r = rng(seed);
  const [c, ctx] = canvas(W, W);
  ctx.fillStyle = '#26382c';
  ctx.fillRect(0, 0, W, W);
  for (let x = 0; x < W; x += 64) {
    const g = ctx.createLinearGradient(x, 0, x + 32, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.035)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 32, W);
    ctx.fillStyle = 'rgba(190,160,90,0.12)';
    ctx.fillRect(x + 47, 0, 1.5, W);
  }
  for (let i = 0; i < 40; i++) {
    const [x, y, rad] = [r() * W, r() * W, 30 + r() * 110];
    const dark = r() < 0.5;
    for (const dx of [-W, 0, W]) {
      for (const dy of [-W, 0, W]) {
        const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
        g.addColorStop(0, dark ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,230,0.025)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
      }
    }
  }
  return c;
}

// ---------- fabric ----------

/** A tight weave with a few slubs; tiles both ways. */
export function fabricCanvas(color, seed = 9) {
  const W = 256;
  const r = rng(seed);
  const [c, ctx] = canvas(W, W);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, W);
  for (let x = 0; x < W; x += 2) {
    ctx.fillStyle = r() < 0.5 ? `rgba(255,255,255,${r() * 0.07})` : `rgba(0,0,0,${r() * 0.1})`;
    ctx.fillRect(x, 0, 1, W);
  }
  for (let y = 0; y < W; y += 2) {
    ctx.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`;
    ctx.fillRect(0, y, W, 1);
  }
  for (let i = 0; i < 70; i++) {
    const [x, y] = [r() * W, r() * W];
    ctx.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.06})`;
    ctx.fillRect(x, y, 1.5, 10 + r() * 40);
  }
  return c;
}

// ---------- Persian rug ----------

/** A Persian carpet: border, guard stripes, central medallion, corner pieces, fringe. */
export function rugCanvas(seed = 21) {
  const W = 1536; // along the rug's length
  const H = 1024;
  const FR = 36; // fringe at both short ends (transparent around it)
  const r = rng(seed);
  const [c, ctx] = canvas(W, H);
  const red = '#7d1d1b';
  const navy = '#1c2848';
  const ivory = '#e6d7b8';
  const gold = '#c4933d';
  const teal = '#2d5b55';

  // Fringe.
  for (let y = 6; y < H - 6; y += 5) {
    ctx.strokeStyle = `rgba(232,220,195,${0.7 + r() * 0.3})`;
    ctx.lineWidth = 2;
    for (const [x0, x1] of [[0, FR + 4], [W - FR - 4, W]]) {
      ctx.beginPath();
      ctx.moveTo(x0 + r() * 6, y + (r() - 0.5) * 3);
      ctx.lineTo(x1, y);
      ctx.stroke();
    }
  }

  const X0 = FR;
  const X1 = W - FR;
  const L = X1 - X0;
  ctx.fillStyle = navy;
  ctx.fillRect(X0, 0, L, H);

  // Border motifs: a running row of small diamonds and dots.
  const B = 120;
  const motif = (x, y, s, col, col2) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s, y);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s, y);
    ctx.fill();
    ctx.fillStyle = col2;
    ctx.beginPath();
    ctx.arc(x, y, s * 0.35, 0, TAU);
    ctx.fill();
  };
  for (let x = X0 + 40; x < X1 - 20; x += 64) {
    motif(x, B / 2, 22, gold, red);
    motif(x, H - B / 2, 22, gold, red);
    motif(x + 32, B / 2, 9, ivory, teal);
    motif(x + 32, H - B / 2, 9, ivory, teal);
  }
  for (let y = B + 30; y < H - B - 20; y += 64) {
    motif(X0 + B / 2, y, 22, gold, red);
    motif(X1 - B / 2, y, 22, gold, red);
  }
  // Guard stripes.
  for (const [inset, col, w] of [[8, ivory, 6], [B - 10, ivory, 6], [B - 2, gold, 3]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.strokeRect(X0 + inset, inset, L - inset * 2, H - inset * 2);
  }

  // Field.
  const fx = X0 + B + 4;
  const fy = B + 4;
  const fw = L - (B + 4) * 2;
  const fh = H - (B + 4) * 2;
  ctx.fillStyle = red;
  ctx.fillRect(fx, fy, fw, fh);
  // Small repeating rosettes, faint.
  for (let y = fy + 30; y < fy + fh; y += 60) {
    for (let x = fx + 30 + ((y / 60) % 2) * 30; x < fx + fw; x += 60) {
      ctx.fillStyle = 'rgba(28,40,72,0.35)';
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        ctx.arc(x + Math.cos((k * TAU) / 6) * 7, y + Math.sin((k * TAU) / 6) * 7, 4, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(196,147,61,0.45)';
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, TAU);
      ctx.fill();
    }
  }

  // Lobed star medallion, layered.
  const star = (cx, cy, rOut, rIn, points, col) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = 0; i <= points * 2; i++) {
      const rad = i % 2 ? rIn : rOut;
      const a = (i * Math.PI) / points;
      const x = cx + Math.cos(a) * rad * 1.35;
      const y = cy + Math.sin(a) * rad;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.fill();
  };
  const cx = X0 + L / 2;
  const cy = H / 2;
  star(cx, cy, 230, 195, 16, ivory);
  star(cx, cy, 215, 180, 16, navy);
  star(cx, cy, 150, 125, 12, gold);
  star(cx, cy, 135, 112, 12, red);
  star(cx, cy, 70, 55, 8, ivory);
  star(cx, cy, 58, 44, 8, teal);
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, TAU);
  ctx.fill();
  // Pendants above and below the medallion.
  for (const s of [-1, 1]) {
    motif(cx + s * 330, cy, 40, ivory, navy);
    motif(cx + s * 330, cy, 24, navy, gold);
  }
  // Corner pieces.
  for (const [x, y, sx, sy] of [[fx, fy, 1, 1], [fx + fw, fy, -1, 1], [fx, fy + fh, 1, -1], [fx + fw, fy + fh, -1, -1]]) {
    ctx.fillStyle = navy;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + sx * 230, y);
    ctx.quadraticCurveTo(x + sx * 150, y + sy * 70, x + sx * 90, y + sy * 160);
    ctx.lineTo(x, y + sy * 170);
    ctx.fill();
    motif(x + sx * 60, y + sy * 55, 18, gold, red);
  }

  // Wool: fine pile noise and a little wear in the middle.
  for (let i = 0; i < 26000; i++) {
    const x = X0 + r() * L;
    const y = r() * H;
    ctx.fillStyle = r() < 0.5 ? `rgba(255,240,220,${r() * 0.06})` : `rgba(0,0,0,${r() * 0.09})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const wear = ctx.createRadialGradient(cx, cy, 50, cx, cy, L * 0.55);
  wear.addColorStop(0, 'rgba(240,225,200,0.06)');
  wear.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = wear;
  ctx.fillRect(X0, 0, L, H);
  return c;
}

// ---------- plants ----------

/** A heart-shaped pothos leaf with pale variegation; transparent around it. Base at the bottom. */
export function leafCanvas(seed = 31) {
  const S = 128;
  const r = rng(seed);
  const [c, ctx] = canvas(S, S);
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(64, 120);
    ctx.bezierCurveTo(20, 116, 4, 70, 26, 38);
    ctx.bezierCurveTo(40, 18, 56, 10, 64, 4);
    ctx.bezierCurveTo(72, 10, 88, 18, 102, 38);
    ctx.bezierCurveTo(124, 70, 108, 116, 64, 120);
  };
  path();
  const g = ctx.createLinearGradient(0, 0, 128, 128);
  g.addColorStop(0, '#4f8a3c');
  g.addColorStop(1, '#2c5a26');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  path();
  ctx.clip();
  for (let i = 0; i < 14; i++) {
    ctx.strokeStyle = `rgba(230,225,140,${0.15 + r() * 0.25})`;
    ctx.lineWidth = 1 + r() * 3;
    ctx.beginPath();
    const side = r() < 0.5 ? -1 : 1;
    const y = 25 + r() * 85;
    ctx.moveTo(64, y);
    ctx.quadraticCurveTo(64 + side * 20, y - 10, 64 + side * (30 + r() * 30), y - 18 - r() * 14);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(210,230,160,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(64, 118);
  ctx.quadraticCurveTo(62, 60, 64, 8);
  ctx.stroke();
  path();
  ctx.strokeStyle = 'rgba(20,45,15,0.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  return c;
}

// ---------- paper ----------

/** Fine paper/cloth grain, used as a bump map on book covers. */
export function paperGrainCanvas(seed = 41) {
  const S = 256;
  const r = rng(seed);
  const [c, ctx] = canvas(S, S);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 16000; i++) {
    const v = Math.floor(100 + r() * 60);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(r() * S, r() * S, 1 + r() * 2, 1);
  }
  return c;
}

// ---------- the material set ----------

export function createMaterials(renderer, envMap) {
  const tex = (c, rep) => {
    const t = toTexture(c, renderer);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (rep) t.repeat.set(...rep);
    return t;
  };
  const walnut = tex(woodGrainCanvas('#5b3820', 1));
  const wood = new THREE.MeshPhysicalMaterial({
    map: walnut,
    bumpMap: walnut,
    bumpScale: 0.6,
    roughness: 0.5,
    clearcoat: 0.3, // a satin finish that catches the lamplight
    clearcoatRoughness: 0.35,
  });
  const woodDark = new THREE.MeshStandardMaterial({ map: walnut, color: '#7d6a5a', roughness: 0.7 });
  // Metals need something to reflect: give them the room's environment directly.
  const brass = new THREE.MeshStandardMaterial({ color: '#d0a868', metalness: 1, roughness: 0.27, envMap, envMapIntensity: 1.6 });
  const darkBrass = new THREE.MeshStandardMaterial({ color: '#8a6a40', metalness: 1, roughness: 0.36, envMap, envMapIntensity: 1.3 });
  return { wood, woodDark, brass, darkBrass, tex };
}
