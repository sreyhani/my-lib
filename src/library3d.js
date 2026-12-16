import * as THREE from 'three';
import { createScene, shelfInfo, DESK, CASE_D, SPINE_Z, SHELF_CLEARANCE } from './scene.js';
import { BookObject } from './books.js';
import * as store from './store.js';

// Lying flat, cover up: turn +x (or -x for right-to-left books) to face the ceiling.
const LYING = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const LYING_RTL = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
const lying = (obj) => (obj.rtl ? LYING_RTL : LYING);
const UP = new THREE.Vector3(0, 1, 0);
const yaw = (a) => new THREE.Quaternion().setFromAxisAngle(UP, a);

/** The 3D room: lays out books, animates them, and handles picking and dragging. */
export class Library3D {
  constructor(container, { onSelect, onBookmark, onToast }) {
    this.container = container;
    this.onSelect = onSelect;
    this.onBookmark = onBookmark;
    this.onToast = onToast;
    this.objects = new Map();
    this.selectedId = null;
    this.hoverId = null;
    this.matches = null;
    this.drag = null;
    this.pointer = null;
    this.inspectYaw = 0;
    this.focusOffset = new THREE.Vector2(-0.3, 0);
    this.dirty = true;
    this.deskPlaced = [];
    this.raycaster = new THREE.Raycaster();
    this.bookends = [];

    // Capture phase on the container runs before OrbitControls sees the event,
    // so pressing on a book can switch the camera controls off for that drag.
    container.addEventListener('pointerdown', (e) => this.onDown(e), { capture: true });
    container.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));

    Object.assign(this, createScene(container));
    this.timer = new THREE.Timer();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  // ---------- data → objects ----------

  syncAll() {
    const lib = store.getLibrary();
    const ids = new Set(lib.books.map((b) => b.id));
    for (const [id, obj] of this.objects) {
      if (!ids.has(id)) {
        this.scene.remove(obj.group);
        obj.dispose();
        this.objects.delete(id);
        if (this.selectedId === id) this.select(null);
      }
    }
    for (const book of lib.books) {
      const obj = this.objects.get(book.id);
      if (obj) obj.sync(book);
      else {
        const created = new BookObject(book, this.renderer, (patch) => store.updateBook(book.id, patch));
        this.objects.set(book.id, created);
        this.scene.add(created.group);
      }
    }
    const shelves = store.shelfCount(lib);
    // One bookcase per five shelves in use, plus room to grow; no empty extra case.
    const wanted = Math.max(1, Math.ceil((shelves + 1) / store.SHELVES_PER_UNIT));
    if (wanted !== this.getUnits()) {
      const first = this.getUnits() === 0;
      this.setUnits(wanted);
      if (first) this.frame();
    }
    this.dirty = true;
  }

  // ---------- layout ----------

  layout() {
    const lib = store.getLibrary();
    const dragId = this.drag?.active ? this.drag.id : null;
    const preview = this.drag?.preview;
    const byShelf = new Map();
    for (const b of lib.books) {
      if (b.placement?.where !== 'shelf' || b.id === dragId) continue;
      if (!byShelf.has(b.placement.shelf)) byShelf.set(b.placement.shelf, []);
      byShelf.get(b.placement.shelf).push(b);
    }
    for (const list of byShelf.values()) list.sort((a, b) => a.placement.order - b.placement.order);
    if (preview?.kind === 'shelf' && preview.valid) {
      if (!byShelf.has(preview.shelf)) byShelf.set(preview.shelf, []);
      byShelf.get(preview.shelf).splice(preview.index, 0, { gap: this.objects.get(dragId).size.t });
    }

    let ends = 0;
    for (const [g, list] of byShelf) {
      const info = shelfInfo(g);
      let x = info.left + 0.004;
      for (const b of list) {
        if (b.gap) {
          x += b.gap + store.BOOK_GAP;
          continue;
        }
        const obj = this.objects.get(b.id);
        if (!obj) continue;
        const s = obj.size;
        const pull = b.id === this.hoverId ? 0.022 : this.matches?.has(b.id) ? 0.06 : 0;
        obj.target.pos.set(x + s.t / 2, info.y + Math.min(s.h, SHELF_CLEARANCE - 0.01) / 2, SPINE_Z - s.d / 2 + pull);
        obj.target.quat.identity();
        x += s.t + store.BOOK_GAP;
      }
      // A bookend holds up a row that doesn't fill its shelf.
      if (list.length && info.right - x > 0.03) this.placeBookend(ends++, x + 0.002, info.y);
    }
    for (let i = ends; i < this.bookends.length; i++) this.bookends[i].visible = false;

    // Desk: books lie flat, cover up, stacking where they overlap.
    this.deskPlaced = [];
    const deskBooks = lib.books
      .filter((b) => b.placement?.where === 'desk' && b.id !== dragId)
      .sort((a, b) => a.placement.stack - b.placement.stack);
    for (const b of deskBooks) {
      const obj = this.objects.get(b.id);
      if (!obj) continue;
      const { x, z, rotY } = b.placement;
      const s = obj.size;
      const base = this.stackTop(x, z, s);
      obj.target.pos.set(x, base + s.t / 2 + (b.id === this.hoverId ? 0.01 : 0), z);
      obj.target.quat.copy(yaw(rotY)).multiply(lying(obj));
      this.deskPlaced.push({ x, z, r: Math.max(s.h, s.d) / 2, top: base + s.t });
    }
    this.dirty = false;
  }

  stackTop(x, z, s) {
    const r = Math.max(s.h, s.d) / 2;
    let base = DESK.top;
    for (const p of this.deskPlaced) {
      if (Math.hypot(p.x - x, p.z - z) < (p.r + r) * 0.75) base = Math.max(base, p.top);
    }
    return base;
  }

  placeBookend(i, x, y) {
    if (!this.bookends[i]) {
      const mat = new THREE.MeshStandardMaterial({ color: '#2a2622', metalness: 0.7, roughness: 0.35 });
      const g = new THREE.Group();
      const upright = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.16, 0.11), mat);
      upright.position.set(0.0015, 0.08, 0);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.003, 0.11), mat);
      foot.position.set(0.035, 0.0015, 0);
      g.add(upright, foot);
      g.traverse((o) => o.isMesh && (o.castShadow = true));
      this.scene.add(g);
      this.bookends[i] = g;
    }
    this.bookends[i].visible = true;
    this.bookends[i].position.set(x, y, SPINE_Z - 0.08);
  }

  // ---------- selection ----------

  select(id) {
    if (this.selectedId === id) return;
    if (this.selectedId) this.objects.get(this.selectedId)?.setHiRes(false);
    this.selectedId = id;
    this.inspectYaw = 0;
    if (id) this.objects.get(id)?.setHiRes(true);
    this.dirty = true;
    this.onSelect(id);
  }

  setMatches(ids) {
    this.matches = ids;
    this.dirty = true;
  }

  /** Where the picked-up book floats, in screen units (-1..1), to keep it clear of the panel. */
  setFocusOffset(x, y) {
    this.focusOffset.set(x, y);
  }

  // ---------- pointer ----------

  ndc(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  pick(e, list) {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    return this.raycaster.intersectObjects(list, false)[0] || null;
  }

  pickBookOrMark(e) {
    const list = [];
    for (const obj of this.objects.values()) if (obj.id !== this.drag?.id) list.push(...obj.pickables());
    return this.pick(e, list);
  }

  onDown(e) {
    if (e.button !== 0 || e.target !== this.renderer.domElement) return;
    const hit = this.pickBookOrMark(e);
    this.pointer = { x: e.clientX, y: e.clientY, moved: false, hit: hit?.object.userData || null };
    if (hit) this.controls.enabled = false;
  }

  onMove(e) {
    const p = this.pointer;
    if (p && !p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) {
      p.moved = true;
      if (p.hit?.kind === 'book' && p.hit.id !== this.selectedId) {
        this.drag = { id: p.hit.id, active: true, preview: null, rotY: (Math.random() - 0.5) * 0.5 };
        this.dirty = true;
      }
    }
    if (this.drag) return this.dragTo(e);
    if (p?.moved && p.hit?.kind === 'book' && p.hit.id === this.selectedId) {
      // Turning the book in your hands.
      this.inspectYaw += (e.clientX - p.lx || 0) * 0.012;
    }
    if (p) p.lx = e.clientX;
    if (!p) this.hover(e);
  }

  hover(e) {
    const hit = this.pickBookOrMark(e)?.object.userData;
    const id = hit?.kind === 'book' && hit.id !== this.selectedId ? hit.id : null;
    this.renderer.domElement.style.cursor = hit?.kind === 'bookmark' ? 'pointer' : id ? 'grab' : '';
    if (id !== this.hoverId) {
      this.hoverId = id;
      this.dirty = true;
    }
  }

  dragTo(e) {
    const obj = this.objects.get(this.drag.id);
    const s = obj.size;
    const lib = store.getLibrary();
    const hit = this.pick(e, this.colliders);
    const kind = hit?.object.userData.kind;
    let preview = null;
    this.renderer.domElement.style.cursor = 'grabbing';

    if (kind === 'shelf') {
      const g = hit.object.userData.shelf;
      const info = shelfInfo(g);
      let x = info.left + 0.004;
      let index = 0;
      for (const b of store.shelfBooks(lib, g, obj.id)) {
        const t = store.bookSize(b).t;
        if (x + t / 2 < hit.point.x) index++;
        x += t + store.BOOK_GAP;
      }
      const valid = store.shelfUsed(lib, g, obj.id) + s.t + store.BOOK_GAP <= store.SHELF_INNER_WIDTH;
      preview = { kind, shelf: g, index, valid };
      obj.target.pos.set(
        THREE.MathUtils.clamp(hit.point.x, info.left + s.t / 2, info.right - s.t / 2),
        info.y + s.h / 2 + 0.025,
        SPINE_Z - s.d / 2 + 0.1,
      );
      obj.target.quat.identity();
    } else if (kind === 'desk') {
      const x = THREE.MathUtils.clamp(hit.point.x, DESK.x0 + 0.15, DESK.x1 - 0.15);
      const z = THREE.MathUtils.clamp(hit.point.z, DESK.z0 + 0.36, DESK.z1 - 0.12);
      preview = { kind, x, z };
      obj.target.pos.set(x, this.stackTop(x, z, s) + s.t / 2 + 0.05, z);
      obj.target.quat.copy(yaw(this.drag.rotY)).multiply(lying(obj));
    } else {
      // In the air, in front of the shelves.
      this.raycaster.setFromCamera(this.ndc(e), this.camera);
      const point = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -(CASE_D + 0.15)), point)) {
        obj.target.pos.copy(point);
      }
      obj.target.quat.setFromEuler(new THREE.Euler(0, 0, -0.15));
    }

    const prev = this.drag.preview;
    if (JSON.stringify(prev) !== JSON.stringify(preview)) {
      this.drag.preview = preview;
      this.dirty = true;
    }
    obj.setWarn(preview?.kind === 'shelf' && !preview.valid);
  }

  onUp(e) {
    const p = this.pointer;
    this.pointer = null;
    this.controls.enabled = true;
    if (this.drag) {
      const { id, preview } = this.drag;
      this.objects.get(id)?.setWarn(false);
      this.drag = null;
      this.dirty = true;
      if (preview?.kind === 'shelf' && preview.valid) store.moveToShelf(id, preview.shelf, preview.index);
      else if (preview?.kind === 'shelf') this.onToast('That shelf is full — try another one.');
      else if (preview?.kind === 'desk') store.moveToDesk(id, preview.x, preview.z, (Math.random() - 0.5) * 0.5);
      this.hover(e);
      return;
    }
    if (!p || p.moved) return;
    if (p.hit?.kind === 'bookmark') this.onBookmark(p.hit.bookId, p.hit.bookmarkId);
    else if (p.hit?.kind === 'book') this.select(p.hit.id);
    else if (e.target === this.renderer.domElement) this.select(null);
  }

  // ---------- frame ----------

  tick() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    if (this.dirty) this.layout();

    if (this.selectedId) {
      const obj = this.objects.get(this.selectedId);
      if (obj) {
        const cam = this.camera;
        const aim = new THREE.Vector3(this.focusOffset.x, this.focusOffset.y, 0.5).unproject(cam).sub(cam.position).normalize();
        const dist = 0.38 + obj.size.h * 1.3;
        obj.target.pos.copy(cam.position).addScaledVector(aim, dist);
        obj.target.quat
          .copy(cam.quaternion)
          .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.14, 0, 0)))
          .multiply(yaw((obj.rtl ? 1.2 : -1.2) + this.inspectYaw));
      }
    }

    const k = 1 - Math.exp(-dt * 11);
    const kDrag = 1 - Math.exp(-dt * 22);
    for (const obj of this.objects.values()) obj.animate(obj.id === this.drag?.id ? kDrag : k);

    this.controls.update();
    this.clampTarget();
    this.render(dt);
  }
}
