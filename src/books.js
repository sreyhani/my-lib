import * as THREE from 'three';
import { bookSize, hash, isRtlBook } from './store.js';
import { coverSrc, loadImage } from './covers.js';
import {
  spineCanvas,
  photoSpineCanvas,
  generatedCover,
  photoCoverCanvas,
  pagesCanvas,
  fallbackColor,
  dominantColor,
  toTexture,
} from './textures.js';
import { paperGrainCanvas } from './materials.js';

const BOOKMARK_OUT = 0.045; // how far a bookmark sticks out of the pages
const BOOKMARK_LEN = 0.09;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Shared by every book: one box and one half-round spine, scaled per book.
let shared = null;
function getShared(renderer) {
  if (shared) return shared;
  const pages = toTexture(pagesCanvas(), renderer);
  const grain = toTexture(paperGrainCanvas(), renderer);
  grain.colorSpace = THREE.NoColorSpace;
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(3, 5);
  const box = new THREE.BoxGeometry(1, 1, 1);
  // Half a cylinder bulging toward +z; u runs left to right as seen from the front.
  const spine = new THREE.CylinderGeometry(0.5, 0.5, 1, 20, 1, true, -Math.PI / 2, Math.PI);
  shared = { pages, grain, box, spine };
  return shared;
}

/**
 * One book in the room, built like a real one: a page block set slightly in
 * from two cover boards, and a rounded spine. Overall t (x) × h (y) × d (z):
 * the front cover faces +x (-x for right-to-left books) and the spine faces
 * +z, out of the shelf.
 */
export class BookObject {
  constructor(book, renderer, onCoverInfo) {
    this.id = book.id;
    this.renderer = renderer;
    this.onCoverInfo = onCoverInfo; // (patch) => void, learned colour/aspect
    this.group = new THREE.Group();
    this.target = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
    this.placed = false;
    this.sig = '';
    this.marksSig = '';
    this.token = 0;
    this.hiRes = false;
    this.parts = null;
    this.mats = null;
    this.marks = new THREE.Group();
    this.group.add(this.marks);
    this.sync(book);
  }

  sync(book) {
    this.book = book;
    const size = bookSize(book);
    this.size = size;
    const color = book.spineColor || book.autoColor || fallbackColor(book);
    this.rtl = isRtlBook(book);
    const sig = JSON.stringify([book.title, book.author, color, coverSrc(book), book.spineImage.length, book.spineImage.slice(-40), size, this.rtl]);
    if (sig !== this.sig) {
      this.sig = sig;
      this.build(book, size, color);
    }
    const marksSig = JSON.stringify([book.bookmarks, size, book.pages]);
    if (marksSig !== this.marksSig) {
      this.marksSig = marksSig;
      this.buildBookmarks(book, size);
    }
  }

  build(book, size, color) {
    const token = ++this.token;
    const S = getShared(this.renderer);
    if (!this.parts) {
      this.mats = {
        cover: new THREE.MeshPhysicalMaterial(),
        back: new THREE.MeshPhysicalMaterial(),
        spine: new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide }),
        edge: new THREE.MeshStandardMaterial({ roughness: 0.65 }),
        pages: new THREE.MeshStandardMaterial({ map: S.pages, roughness: 0.92 }),
      };
      const part = (geo, mat) => {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = m.receiveShadow = true;
        m.userData = { kind: 'book', id: book.id };
        this.group.add(m);
        return m;
      };
      this.parts = {
        pages: part(S.box, this.mats.pages),
        front: part(S.box, []),
        back: part(S.box, []),
        spine: part(S.spine, this.mats.spine),
      };
    }
    const { cover, back, spine, edge } = this.mats;
    const { pages, front, back: backBoard, spine: spineMesh } = this.parts;

    // Some covers are glossy jackets, others matte paper or cloth.
    const glossy = hash(book.id + 'finish') < 0.45;
    for (const m of [cover, back, spine]) {
      m.roughness = glossy ? 0.42 : 0.7;
      m.clearcoat = glossy ? 0.55 : 0;
      m.clearcoatRoughness = 0.25;
      m.bumpMap = S.grain;
      m.bumpScale = glossy ? 0.15 : 0.5;
      m.needsUpdate = true;
    }
    edge.color.set(color);

    // Proportions of a bound book. Thin books are built like paperbacks.
    const { t, h, d } = size;
    const hard = t > 0.012;
    const B = hard ? 0.0024 : 0.0009; // board thickness
    const inset = hard ? 0.0032 : 0.001; // how far the boards overhang the pages
    const bulge = hard ? clamp(t * 0.1, 0.0015, 0.005) : 0.0008;
    pages.scale.set(t - 2 * B, h - 2 * inset, d - inset - 0.002);
    pages.position.set(0, 0, (inset - 0.002) / 2);
    const fx = this.rtl ? -1 : 1; // the side the front cover is on
    front.scale.set(B, h, d);
    front.position.set(fx * (t / 2 - B / 2), 0, 0);
    backBoard.scale.set(B, h, d);
    backBoard.position.set(-fx * (t / 2 - B / 2), 0, 0);
    // Box faces: +x, -x, +y, -y, +z, -z. Covers go on the outward faces.
    front.material = fx > 0 ? [cover, edge, edge, edge, edge, edge] : [edge, cover, edge, edge, edge, edge];
    backBoard.material = fx > 0 ? [edge, back, edge, edge, edge, edge] : [back, edge, edge, edge, edge, edge];
    spineMesh.scale.set(t, h, bulge * 2);
    spineMesh.position.set(0, 0, d / 2 - 0.0004);

    const setMap = (mat, tex) => {
      mat.map?.dispose();
      mat.map = tex;
      mat.color.set('#ffffff');
      mat.needsUpdate = true;
    };
    back.map?.dispose();
    back.map = null;
    back.color.set(color);

    // Placeholder spine/cover straight away; photos replace them when loaded.
    setMap(spine, toTexture(spineCanvas(book, size, color), this.renderer));
    setMap(cover, toTexture(generatedCover(book, color, this.rtl), this.renderer));

    if (book.spineImage) {
      loadImage(book.spineImage).then((img) => {
        if (img && token === this.token) setMap(spine, toTexture(photoSpineCanvas(img), this.renderer));
      });
    }
    this.loadCover(book, token, this.hiRes ? 'L' : 'M');
  }

  loadCover(book, token, sizeLetter) {
    const src = coverSrc(book, sizeLetter);
    loadImage(src).then((img) => {
      if (!img || token !== this.token) return;
      const { cover } = this.mats;
      cover.map?.dispose();
      cover.map = toTexture(photoCoverCanvas(img, this.rtl), this.renderer);
      cover.needsUpdate = true;
      // Learn the spine colour and true proportions from the cover, once.
      const patch = {};
      if (!book.autoColor) {
        const c = dominantColor(img);
        if (c) patch.autoColor = c;
      }
      const aspect = Math.round((img.naturalWidth / img.naturalHeight) * 100) / 100;
      if (!book.dimensions && Math.abs((book.coverAspect || 0) - aspect) > 0.02) patch.coverAspect = aspect;
      if (Object.keys(patch).length) this.onCoverInfo(patch);
    });
  }

  /** Sharper cover while the book is in your hands. */
  setHiRes(on) {
    if (on === this.hiRes) return;
    this.hiRes = on;
    if (on && !this.book.coverUrl && this.book.coverId) this.loadCover(this.book, this.token, 'L');
  }

  buildBookmarks(book, size) {
    for (const child of [...this.marks.children]) {
      child.geometry.dispose();
      child.material.dispose?.();
      this.marks.remove(child);
    }
    const n = book.bookmarks.length;
    book.bookmarks.forEach((m, i) => {
      const page = parseInt(m.page, 10);
      const frac = page && book.pages ? Math.min(0.97, page / book.pages) : (i + 1) / (n + 1);
      const r = hash(m.id);
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.0007, BOOKMARK_LEN, 0.017),
        new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.8 }),
      );
      strip.castShadow = true;
      // Page 1 sits by the front cover (+x, or -x for right-to-left books).
      const side = isRtlBook(book) ? -1 : 1;
      const inner = size.t / 2 - 0.004; // inside the page block, between the boards
      const x = THREE.MathUtils.clamp(side * (size.t / 2 - frac * size.t), -inner, inner);
      const z = -size.d * 0.32 + r * size.d * 0.45;
      strip.position.set(x, size.h / 2 + BOOKMARK_OUT - BOOKMARK_LEN / 2, z);
      // Slightly askew, the way real bookmarks sit, so they catch the eye from the front.
      strip.rotation.set(0, (r < 0.5 ? -1 : 1) * (0.3 + r * 0.35), (r - 0.5) * 0.12);
      strip.userData = { kind: 'bookmark', bookId: book.id, bookmarkId: m.id };
      // A larger invisible target so small slips are easy to click.
      const hit = new THREE.Mesh(new THREE.BoxGeometry(0.02, BOOKMARK_OUT + 0.01, 0.03), new THREE.MeshBasicMaterial());
      hit.visible = false;
      hit.position.y = BOOKMARK_LEN / 2 - (BOOKMARK_OUT + 0.01) / 2;
      hit.userData = strip.userData;
      strip.add(hit);
      this.marks.add(strip);
    });
  }

  pickables() {
    return [...Object.values(this.parts), ...this.marks.children.map((s) => s.children[0])];
  }

  setWarn(on) {
    for (const m of Object.values(this.mats)) m.emissive.set(on ? '#7a1010' : '#000000');
  }

  animate(k) {
    if (!this.placed) {
      this.group.position.copy(this.target.pos);
      this.group.quaternion.copy(this.target.quat);
      this.placed = true;
      return;
    }
    this.group.position.lerp(this.target.pos, k);
    this.group.quaternion.slerp(this.target.quat, k);
  }

  dispose() {
    // Geometries and the page texture are shared by all books; only free our own.
    const { cover, back, spine, edge, pages } = this.mats;
    for (const m of [cover, back, spine]) m.map?.dispose();
    for (const m of [cover, back, spine, edge, pages]) m.dispose();
    this.buildBookmarks({ bookmarks: [] }, this.size);
  }
}
