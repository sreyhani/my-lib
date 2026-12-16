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
  shade,
  toTexture,
} from './textures.js';

const BOOKMARK_OUT = 0.045; // how far a bookmark sticks out of the pages
const BOOKMARK_LEN = 0.09;

/**
 * One book in the room. The box is t (x) × h (y) × d (z): the front cover
 * faces +x, the spine faces +z (out of the shelf), as on a real shelf.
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
    this.mats = null;
    this.mesh = null;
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
    if (!this.mesh) {
      this.mats = Array.from({ length: 6 }, () => new THREE.MeshStandardMaterial({ roughness: 0.7 }));
      this.mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.mats);
      this.mesh.castShadow = this.mesh.receiveShadow = true;
      this.mesh.userData = { kind: 'book', id: book.id };
      this.group.add(this.mesh);
    }
    this.mesh.scale.set(size.t, size.h, size.d);

    const [cover, back, top, bottom, spine, fore] = this.mats;
    // Box faces: +x, -x, +y, -y, +z (spine), -z. A right-to-left book's front
    // cover is on the -x side, so the cover and back swap faces.
    this.mesh.material = this.rtl ? [back, cover, top, bottom, spine, fore] : [cover, back, top, bottom, spine, fore];
    const setMap = (mat, tex) => {
      mat.map?.dispose();
      mat.map = tex;
      mat.color.set('#ffffff');
      mat.needsUpdate = true;
    };
    const pages = toTexture(pagesCanvas(shade(color, -0.15), size), this.renderer);
    setMap(top, pages);
    setMap(bottom, pages);
    setMap(fore, pages);
    for (const m of [top, bottom, fore]) m.roughness = 0.9;
    back.map?.dispose();
    back.map = null;
    back.color.set(color);
    back.roughness = 0.6;
    back.needsUpdate = true;
    cover.roughness = spine.roughness = 0.55;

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
      const [cover] = this.mats;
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
      const x = THREE.MathUtils.clamp(side * (size.t / 2 - frac * size.t), -size.t / 2 + 0.002, size.t / 2 - 0.002);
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
    return [this.mesh, ...this.marks.children.map((s) => s.children[0])];
  }

  setWarn(on) {
    for (const m of this.mats) m.emissive.set(on ? '#7a1010' : '#000000');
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
    for (const m of this.mats) {
      m.map?.dispose();
      m.dispose();
    }
    this.mesh.geometry.dispose();
    this.buildBookmarks({ bookmarks: [] }, this.size);
  }
}
