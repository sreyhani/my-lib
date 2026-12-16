// Library data: one JSON document, kept in IndexedDB (no size limit worries
// for uploaded spine/cover photos) and exportable as a single file.

export const SHELVES_PER_UNIT = 5;
export const STATUSES = ['to-read', 'reading', 'read'];
export const BOOKMARK_COLORS = ['#c0392b', '#e1a23b', '#2e86ab', '#3c8d5a', '#8e44ad', '#f4ede1'];

const DB_NAME = 'my-lib';
const DB_STORE = 'library';
const DB_KEY = 'main';

let library = { version: 1, books: [] };
const listeners = new Set();
let saveTimer = null;

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function getLibrary() {
  return library;
}

export function getBook(id) {
  return library.books.find((b) => b.id === id);
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(detail = {}) {
  for (const fn of listeners) fn(detail);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
}

// ---------- persistence ----------

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(DB_STORE).objectStore(DB_STORE).get(DB_KEY);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function save() {
  try {
    const db = await openDb();
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(JSON.parse(JSON.stringify(library)), DB_KEY);
  } catch (err) {
    console.error('Could not save library', err);
  }
}

export async function load() {
  let data = null;
  try {
    data = await dbGet();
  } catch (err) {
    console.warn('IndexedDB unavailable, starting from library.json', err);
  }
  if (!data) {
    // First visit (or the deployed site): start from the published library file.
    data = await fetchStarter();
  }
  library = normalize(data || { books: [] });
  emit({ type: 'load' });
}

/** The library published with the site (public/library.json), or null. */
async function fetchStarter() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}library.json`, { cache: 'no-store' });
    if (res.ok) return await res.json();
  } catch {
    /* no starter file */
  }
  return null;
}

/** Throw away the stored library: start empty, or from public/library.json. */
export async function startOver(withStarter) {
  const data = withStarter ? await fetchStarter() : null;
  replaceLibrary(data || { books: [] });
  return library.books.length;
}

export function replaceLibrary(data) {
  library = normalize(data);
  emit({ type: 'load' });
}

function normalize(data) {
  const books = (data.books || []).map((b) => ({
    id: b.id || uid(),
    title: b.title || 'Untitled',
    author: b.author || '',
    isbn: b.isbn || '',
    pages: b.pages || null,
    year: b.year || null,
    status: STATUSES.includes(b.status) ? b.status : 'to-read',
    dateStarted: b.dateStarted || '',
    dateRead: b.dateRead || '',
    rating: b.rating || 0,
    notes: b.notes || '',
    review: b.review || '',
    tags: b.tags || [],
    goodreadsId: b.goodreadsId || '',
    // Appearance
    coverUrl: b.coverUrl || '', // explicit cover (URL or uploaded data URL)
    coverId: b.coverId ?? null, // Open Library cover id; 0 = looked up, none found
    lookupVersion: b.lookupVersion || 0, // which version of the cover search last ran
    spineImage: b.spineImage || '', // uploaded spine photo (data URL)
    spineColor: b.spineColor || '', // manual colour override
    autoColor: b.autoColor || '', // colour sampled from the cover
    dimensions: b.dimensions || null, // {h, w, t} in metres, from Open Library
    coverAspect: b.coverAspect || null, // width / height of the cover image
    placement: b.placement || null,
    bookmarks: (b.bookmarks || []).map((m) => ({
      id: m.id || uid(),
      page: m.page || '',
      text: m.text || '',
      note: m.note || '',
      color: m.color || BOOKMARK_COLORS[0],
    })),
  }));
  const lib = { version: 1, books };
  // Any book without a place goes on the first shelf with room.
  for (const b of books) if (!b.placement) b.placement = firstFreeSpot(lib, b);
  return lib;
}

// ---------- right-to-left books ----------

const RTL_SCRIPT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
export const isRtlText = (s = '') => RTL_SCRIPT.test(s);
/**
 * Persian, Arabic and Hebrew books are bound on the right: on a shelf their
 * front cover faces the other way and their spine lettering runs differently.
 */
export const isRtlBook = (book) => isRtlText(book.title);

// ---------- book sizes & shelf space ----------

export const SHELF_INNER_WIDTH = 0.856;
export const BOOK_GAP = 0.0015;

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}
export { hash };

/** Physical size in metres: h = height, d = cover width, t = thickness. */
export function bookSize(book) {
  const r = hash(book.id + book.title);
  const dims = book.dimensions;
  const h = clamp(dims?.h || 0.19 + r * 0.05, 0.15, 0.31);
  const d = clamp(dims?.w || h * (book.coverAspect || 0.66), 0.1, 0.24);
  const pages = book.pages || 180 + Math.round(hash(book.title) * 260);
  const t = clamp(dims?.t || pages * 0.000072 + 0.004, 0.008, 0.08);
  return { h, d, t };
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function shelfBooks(lib, shelf, excludeId) {
  return lib.books
    .filter((b) => b.placement?.where === 'shelf' && b.placement.shelf === shelf && b.id !== excludeId)
    .sort((a, b) => a.placement.order - b.placement.order);
}

export function shelfUsed(lib, shelf, excludeId) {
  return shelfBooks(lib, shelf, excludeId).reduce((s, b) => s + bookSize(b).t + BOOK_GAP, 0.004);
}

export function shelfCount(lib) {
  let max = -1;
  for (const b of lib.books) if (b.placement?.where === 'shelf') max = Math.max(max, b.placement.shelf);
  return max + 1;
}

function firstFreeSpot(lib, book) {
  const t = bookSize(book).t + BOOK_GAP;
  for (let s = 0; ; s++) {
    if (shelfUsed(lib, s, book.id) + t <= SHELF_INNER_WIDTH) {
      return { where: 'shelf', shelf: s, order: shelfBooks(lib, s, book.id).length };
    }
  }
}

// ---------- mutations ----------

export function addBook(fields) {
  const [book] = normalize({ books: [{ ...fields, placement: null }] }).books;
  book.placement = firstFreeSpot(library, book);
  library.books.push(book);
  emit({ type: 'add', id: book.id });
  return book;
}

export function updateBook(id, patch, { silent = false } = {}) {
  const book = getBook(id);
  if (!book) return;
  Object.assign(book, patch);
  if (!silent) emit({ type: 'update', id });
}

export function removeBook(id) {
  library.books = library.books.filter((b) => b.id !== id);
  emit({ type: 'remove', id });
}

/** Put a book on a shelf at a given index. Returns false if it does not fit. */
export function moveToShelf(id, shelf, index) {
  const book = getBook(id);
  if (shelfUsed(library, shelf, id) + bookSize(book).t + BOOK_GAP > SHELF_INNER_WIDTH) return false;
  const others = shelfBooks(library, shelf, id);
  const oldShelf = book.placement?.where === 'shelf' ? book.placement.shelf : null;
  others.splice(Math.max(0, Math.min(index, others.length)), 0, book);
  book.placement = { where: 'shelf', shelf, order: 0 };
  others.forEach((b, i) => (b.placement.order = i));
  if (oldShelf !== null && oldShelf !== shelf) {
    shelfBooks(library, oldShelf).forEach((b, i) => (b.placement.order = i));
  }
  emit({ type: 'move', id });
  return true;
}

export function moveToDesk(id, x, z, rotY) {
  const book = getBook(id);
  const stack = Math.max(0, ...library.books.map((b) => (b.placement?.where === 'desk' ? b.placement.stack : 0)));
  book.placement = { where: 'desk', x, z, rotY, stack: stack + 1 };
  emit({ type: 'move', id });
}

/** Re-shelve every shelved book in a new order (desk books stay put). */
export function arrange(compare) {
  const shelved = library.books.filter((b) => b.placement?.where === 'shelf').sort(compare);
  let shelf = 0;
  let used = 0.004;
  let order = 0;
  for (const b of shelved) {
    const t = bookSize(b).t + BOOK_GAP;
    if (used + t > SHELF_INNER_WIDTH) {
      shelf++;
      used = 0.004;
      order = 0;
    }
    b.placement = { where: 'shelf', shelf, order: order++ };
    used += t;
  }
  emit({ type: 'arrange' });
}

export function saveBookmark(bookId, bookmark) {
  const book = getBook(bookId);
  const i = book.bookmarks.findIndex((m) => m.id === bookmark.id);
  if (i >= 0) book.bookmarks[i] = bookmark;
  else book.bookmarks.push({ ...bookmark, id: bookmark.id || uid() });
  emit({ type: 'update', id: bookId });
}

export function deleteBookmark(bookId, bookmarkId) {
  const book = getBook(bookId);
  book.bookmarks = book.bookmarks.filter((m) => m.id !== bookmarkId);
  emit({ type: 'update', id: bookId });
}

/**
 * Merge imported books: books already in the library (same Goodreads id,
 * ISBN, or title+author) get their reading data refreshed but keep their
 * place, look and bookmarks. Returns { added, updated }.
 */
export function mergeBooks(incoming) {
  const key = (b) => `${b.title}|${b.author}`.toLowerCase().replace(/[^a-z0-9|]/g, '');
  let added = 0;
  let updated = 0;
  for (const fields of incoming) {
    const existing = library.books.find(
      (b) =>
        (fields.goodreadsId && b.goodreadsId === fields.goodreadsId) ||
        (fields.isbn && b.isbn === fields.isbn) ||
        key(b) === key(fields),
    );
    if (existing) {
      for (const k of ['status', 'dateRead', 'dateStarted', 'rating', 'review', 'tags', 'goodreadsId', 'pages', 'year', 'isbn']) {
        if (fields[k]) existing[k] = fields[k];
      }
      updated++;
    } else {
      const [book] = normalize({ books: [{ ...fields, placement: null }] }).books;
      book.placement = firstFreeSpot(library, book);
      library.books.push(book);
      added++;
    }
  }
  emit({ type: 'load' });
  return { added, updated };
}
