import * as THREE from 'three';
import { hash, isRtlText } from './store.js';
import { shortTitle, cleanTitle } from './covers.js';

// Latin text keeps its classic book faces; Persian/Arabic letters fall through
// to Vazirmatn (Georgia, Gill Sans and Avenir have no Arabic-script glyphs).
export const PERSIAN_FONT = '"Vazirmatn Variable"';
const SERIF = `Georgia, ${PERSIAN_FONT}, "Iowan Old Style", "Palatino Linotype", "Times New Roman", serif`;
const SANS = `"Gill Sans", "Avenir Next", ${PERSIAN_FONT}, "Segoe UI", "Helvetica Neue", Arial, sans-serif`;

const PALETTE = ['#7b2d26', '#1f3a5f', '#2f5233', '#c9a227', '#e8dcc4', '#2b2b2b', '#1d5c63', '#b5542c', '#5b3a6b', '#8a8f5c', '#d9cbb0', '#3d1f1a'];

export function fallbackColor(book) {
  return PALETTE[Math.floor(hash(book.title + book.author) * PALETTE.length)];
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

export function toTexture(source, renderer) {
  const tex = source instanceof HTMLCanvasElement ? new THREE.CanvasTexture(source) : new THREE.Texture(source);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.needsUpdate = true;
  return tex;
}

// ---------- colour helpers ----------

const hexToRgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const luminance = (hex) => {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};
export const shade = (hex, f) => {
  const [r, g, b] = hexToRgb(hex);
  return f < 0 ? rgbToHex(r * (1 + f), g * (1 + f), b * (1 + f)) : rgbToHex(r + (255 - r) * f, g + (255 - g) * f, b + (255 - b) * f);
};

/**
 * The colour a spine most likely has: the cover's dominant colour, weighting
 * the strip next to the spine (left edge) most. Null if the image is tainted.
 */
export function dominantColor(img) {
  const W = 24;
  const H = 36;
  const [, ctx] = canvas(W, H);
  ctx.drawImage(img, 0, 0, W, H);
  let data;
  try {
    data = ctx.getImageData(0, 0, W, H).data;
  } catch {
    return null;
  }
  const buckets = new Map();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const w = x < W * 0.15 ? 3 : x === W - 1 || y === 0 || y === H - 1 ? 1.5 : 1;
      const bk = buckets.get(key) || { w: 0, r: 0, g: 0, b: 0 };
      bk.w += w;
      bk.r += r * w;
      bk.g += g * w;
      bk.b += b * w;
      buckets.set(key, bk);
    }
  }
  let best = null;
  for (const bk of buckets.values()) if (!best || bk.w > best.w) best = bk;
  return rgbToHex(best.r / best.w, best.g / best.w, best.b / best.w);
}

// ---------- text fitting ----------

function fitLines(ctx, text, maxLen, maxSize, minSize, maxLines, font, twoLineMax = maxSize * 0.8) {
  for (let size = maxSize; size >= minSize; size -= 1) {
    ctx.font = font(size);
    if (ctx.measureText(text).width <= maxLen) return { size, lines: [text] };
  }
  if (maxLines > 1) {
    const words = text.split(/\s+/);
    for (let size = twoLineMax; size >= minSize; size -= 1) {
      ctx.font = font(size);
      let best = null;
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(' ');
        const b = words.slice(i).join(' ');
        const w = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
        if (w <= maxLen && (!best || w < best.w)) best = { w, lines: [a, b] };
      }
      if (best) return { size, lines: best.lines };
    }
  }
  ctx.font = font(minSize);
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxLen) t = t.slice(0, -1);
  return { size: minSize, lines: [t.trimEnd() + '…'] };
}

/** Draws text along the spine, reading top to bottom, centred at (cx, cy). */
function spineText(ctx, text, cx, cy, maxLen, maxThick, opts) {
  const { font, color, maxLines = 1 } = opts;
  const rtl = isRtlText(text);
  const max = Math.min(maxThick * (maxLines > 1 ? 0.62 : 0.56), 120);
  const fit = fitLines(ctx, text, maxLen, max, Math.max(9, maxThick * 0.2), maxLines, font, Math.min(maxThick * 0.4, 90));
  ctx.save();
  ctx.translate(cx, cy);
  // Left-to-right spines read top to bottom with letters leaning right; a
  // right-to-left book is bound on the other side, so its lettering is turned
  // the other way (still starting at the top).
  ctx.rotate(rtl ? -Math.PI / 2 : Math.PI / 2);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.font = font(fit.size);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lh = fit.size * 1.05;
  fit.lines.forEach((line, i) => ctx.fillText(line, 0, (i - (fit.lines.length - 1) / 2) * lh));
  ctx.restore();
}

function shortAuthor(author) {
  const parts = author.trim().split(/\s+/);
  return parts.length ? parts[parts.length - 1] : '';
}

// ---------- spine ----------

/** A spine texture designed from the book's colour, title and author. */
export function spineCanvas(book, size, color) {
  const H = 1024;
  const W = Math.max(40, Math.round((H * size.t) / size.h));
  const [c, ctx] = canvas(W, H);
  const r = hash(book.id + 'spine');
  const style = Math.floor(r * 4);
  const dark = luminance(color) < 0.5;
  const ink = dark ? '#f3ead8' : '#1f1a15';
  const foil = dark ? '#d9b56c' : '#5a3d1e';

  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);

  // Cloth / paper grain.
  for (let i = 0; i < W * H * 0.02; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 1);
  }

  // Spines carry the main title only, not subtitles or "(Series, #2)".
  const main = shortTitle(book.title) || book.title;
  const title = style === 0 || style === 3 ? main.toUpperCase() : main;
  const titleFont = (s) => `${style === 2 ? '' : 'bold '}${s}px ${style === 1 ? SANS : SERIF}`;
  const authorFont = (s) => `${s}px ${style === 1 ? SANS : SERIF}`;
  const accent = style === 3 ? foil : ink;
  let titleTop = H * 0.07;
  let titleBottom = H * 0.7;

  if (style === 0 || style === 3) {
    // Classic bands near the top and bottom.
    ctx.fillStyle = accent;
    for (const y of [H * 0.045, H * 0.955]) {
      ctx.fillRect(0, y - 3, W, 6);
      if (style === 3) ctx.fillRect(0, y + (y < H / 2 ? 12 : -14), W, 2);
    }
    titleTop = H * 0.09;
  }
  if (style === 2) {
    // A contrasting block at the foot of the spine holding the author.
    ctx.fillStyle = shade(color, dark ? 0.75 : -0.65);
    ctx.fillRect(0, H * 0.74, W, H * 0.26);
  }

  spineText(ctx, title, W / 2, (titleTop + titleBottom) / 2, titleBottom - titleTop, W, {
    font: titleFont,
    color: accent,
    maxLines: W > 70 ? 2 : 1,
  });
  if (book.author) {
    const authorInk = style === 2 ? (dark ? '#1f1a15' : '#f3ead8') : accent;
    spineText(ctx, shortAuthor(book.author).toUpperCase(), W / 2, H * 0.84, H * 0.17, W * 0.8, {
      font: authorFont,
      color: authorInk,
    });
  }

  addSpineShading(ctx, W, H);
  return c;
}

/** Rounded-spine shading plus a little shelf wear; also used on uploaded photos. */
function addSpineShading(ctx, W, H) {
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.38)');
  g.addColorStop(0.18, 'rgba(0,0,0,0.06)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.10)');
  g.addColorStop(0.7, 'rgba(0,0,0,0.0)');
  g.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const v = ctx.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, 'rgba(0,0,0,0.25)');
  v.addColorStop(0.03, 'rgba(0,0,0,0)');
  v.addColorStop(0.97, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
}

export function photoSpineCanvas(img) {
  const H = 1024;
  const W = Math.max(32, Math.round((img.width / img.height) * H));
  const [c, ctx] = canvas(W, H);
  ctx.drawImage(img, 0, 0, W, H);
  addSpineShading(ctx, W, H);
  return c;
}

// ---------- covers ----------

/** A designed cover for books Open Library has no image for. */
export function generatedCover(book, color, rtl = false) {
  const W = 400;
  const H = 600;
  const [c, ctx] = canvas(W, H);
  const dark = luminance(color) < 0.5;
  const ink = dark ? '#f3ead8' : '#1f1a15';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.lineWidth = 1;
  ctx.strokeRect(32, 32, W - 64, H - 64);
  ctx.globalAlpha = 1;
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.direction = rtl ? 'rtl' : 'ltr';

  const words = (cleanTitle(book.title) || book.title).split(/\s+/);
  const lines = [];
  ctx.font = `bold 40px ${SERIF}`;
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > W - 100 && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  lines.slice(0, 6).forEach((l, i) => ctx.fillText(l, W / 2, 170 + i * 50));
  ctx.font = `italic 24px ${SERIF}`;
  ctx.fillText(book.author || '', W / 2, H - 80);
  hinge(ctx, W, H, 30, 0.35, rtl);
  return c;
}

/** A soft shadow along the bound edge: the left for most books, the right for RTL ones. */
function hinge(ctx, W, H, width, alpha, rtl) {
  const x0 = rtl ? W : 0;
  const g = ctx.createLinearGradient(x0, 0, rtl ? W - width : width, 0);
  g.addColorStop(0, `rgba(0,0,0,${alpha})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(rtl ? W - width : 0, 0, width, H);
}

/** Cover photo with a slight hinge shadow near the spine. */
export function photoCoverCanvas(img, rtl = false) {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const [c, ctx] = canvas(W, H);
  ctx.drawImage(img, 0, 0);
  hinge(ctx, W, H, W * 0.06, 0.3, rtl);
  return c;
}

/**
 * Page edges (top, bottom, fore-edge): fine paper lines, with the cover
 * boards' colour along both sides so a single box reads as a bound book.
 */
export function pagesCanvas(color, size) {
  const W = 128;
  const [c, ctx] = canvas(W, 4);
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(0, 0, W, 4);
  for (let x = 0; x < W; x++) {
    const v = Math.random();
    ctx.fillStyle = v < 0.5 ? `rgba(120,100,70,${0.08 + v * 0.12})` : `rgba(255,255,255,${(v - 0.5) * 0.3})`;
    ctx.fillRect(x, 0, 1, 4);
  }
  const board = Math.max(1, Math.min(18, Math.round((W * 0.0018) / size.t)));
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, board, 4);
  ctx.fillRect(W - board, 0, board, 4);
  return c;
}

// ---------- room ----------

export function woodCanvas(base = '#6b4426', w = 512, h = 512, planks = 0) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  const rows = planks || 1;
  for (let p = 0; p < rows; p++) {
    const y0 = (p * h) / rows;
    const ph = h / rows;
    ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '255,230,200' : '40,20,5'},${Math.random() * 0.12})`;
    ctx.fillRect(0, y0, w, ph);
    for (let i = 0; i < 60; i++) {
      const y = y0 + Math.random() * ph;
      ctx.strokeStyle = `rgba(${Math.random() < 0.6 ? '40,22,8' : '255,225,190'},${0.04 + Math.random() * 0.1})`;
      ctx.lineWidth = 0.5 + Math.random() * 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.01 + i) * (1 + Math.random() * 2));
      ctx.stroke();
    }
    if (planks) {
      ctx.fillStyle = 'rgba(20,10,2,0.5)';
      ctx.fillRect(0, y0, w, 2);
      const joint = Math.random() * w;
      ctx.fillRect(joint, y0, 2, ph);
    }
  }
  return c;
}

export function plasterCanvas(color = '#d9cdb8') {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '20,15,5'},${Math.random() * 0.045})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  return c;
}

/** Wainscoting: a strip of raised wooden panels. */
export function panelCanvas(base = '#4a2c19') {
  const c = woodCanvas(base, 512, 256);
  const ctx = c.getContext('2d');
  for (let i = 0; i < 2; i++) {
    const x = 20 + i * 256;
    const [w, h, y] = [216, 176, 40];
    ctx.strokeStyle = 'rgba(255,220,180,0.18)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.moveTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(x + 10, y + 10, w - 20, h - 20);
  }
  return c;
}

/** The view out of the window: a night sky, the moon, and rooftops with lit windows. */
export function nightSkyCanvas() {
  const W = 512;
  const H = 600;
  const [c, ctx] = canvas(W, H);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#060912');
  sky.addColorStop(0.55, '#141c34');
  sky.addColorStop(0.8, '#2c2a45');
  sky.addColorStop(1, '#3a3048');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 140; i++) {
    ctx.fillStyle = `rgba(255,250,235,${0.2 + Math.random() * 0.6})`;
    const r = Math.random() < 0.9 ? 0.8 : 1.6;
    ctx.beginPath();
    ctx.arc(Math.random() * W, Math.random() * H * 0.6, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const [mx, my] = [W * 0.7, H * 0.2];
  const glow = ctx.createRadialGradient(mx, my, 10, mx, my, 110);
  glow.addColorStop(0, 'rgba(255,240,210,0.35)');
  glow.addColorStop(1, 'rgba(255,240,210,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f3ead6';
  ctx.beginPath();
  ctx.arc(mx, my, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(150,130,100,0.15)';
  for (const [dx, dy, r] of [[-8, -6, 7], [9, 5, 5], [-3, 10, 4]]) {
    ctx.beginPath();
    ctx.arc(mx + dx, my + dy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Rooftops along the bottom, a few windows still lit.
  let x = -10;
  while (x < W) {
    const w = 50 + Math.random() * 70;
    const h = 70 + Math.random() * 90;
    const top = H - h;
    ctx.fillStyle = '#07080e';
    ctx.beginPath();
    ctx.moveTo(x, H);
    ctx.lineTo(x, top);
    if (Math.random() < 0.6) ctx.lineTo(x + w / 2, top - 25 - Math.random() * 20);
    ctx.lineTo(x + w, top);
    ctx.lineTo(x + w, H);
    ctx.fill();
    if (Math.random() < 0.5) ctx.fillRect(x + w * 0.7, top - 30, 9, 30);
    for (let i = 0; i < 4; i++) {
      if (Math.random() < 0.45) {
        ctx.fillStyle = Math.random() < 0.8 ? '#f2b85f' : '#d9e3f0';
        ctx.fillRect(x + 8 + Math.random() * (w - 22), top + 12 + Math.random() * (h - 30), 7, 10);
      }
    }
    x += w + 2;
  }
  return c;
}

/** Rain on the glass: transparent, tiles vertically so it can scroll. */
export function rainCanvas() {
  const W = 256;
  const H = 512;
  const [c, ctx] = canvas(W, H);
  for (let i = 0; i < 110; i++) {
    const x = Math.random() * W;
    const y = Math.random() * H;
    const len = 12 + Math.random() * 40;
    ctx.strokeStyle = `rgba(200,215,235,${0.12 + Math.random() * 0.25})`;
    ctx.lineWidth = Math.random() < 0.8 ? 1 : 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.06, y + len);
    ctx.stroke();
  }
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(220,230,245,${0.15 + Math.random() * 0.25})`;
    ctx.beginPath();
    ctx.arc(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

/** A soft round dot, for dust motes and steam. */
export function softDotCanvas() {
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return c;
}
