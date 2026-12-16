import '@fontsource-variable/vazirmatn';
import './style.css';
import * as store from './store.js';
import { Library3D } from './library3d.js';
import { createUI } from './ui.js';
import { queueLookup, onLookupProgress, LOOKUP_VERSION } from './covers.js';

let ui;
const lib3d = new Library3D(document.getElementById('scene'), {
  onSelect: (id) => ui.showBook(id),
  onBookmark: (bookId, markId) => ui.openBookmark(bookId, markId),
  onToast: (text) => ui.toast(text),
});
ui = createUI({ lib3d });

// Books without a known cover get looked up on Open Library. Books an older,
// simpler search missed (coverId 0) get one more try with the current one.
const requested = new Set();
const needsLookup = (b) =>
  !b.coverUrl && (b.coverId === null || (b.coverId === 0 && b.lookupVersion < LOOKUP_VERSION));
function findMissingCovers() {
  for (const book of store.getLibrary().books) {
    if (!needsLookup(book) || requested.has(book.id)) continue;
    requested.add(book.id);
    queueLookup(book, (patch) => {
      requested.delete(book.id);
      if (store.getBook(book.id)) store.updateBook(book.id, patch);
    });
  }
}

onLookupProgress(({ done, total, active }) => {
  ui.setStatus(active ? `Finding covers on Open Library… ${done} / ${total}` : null);
});

store.onChange((detail) => {
  lib3d.syncAll();
  ui.refresh(detail);
  findMissingCovers();
});

// Spines and covers are drawn once into textures, so the Persian font must be
// ready first; give up waiting after a few seconds rather than show nothing.
const fontsReady = Promise.all(
  ['400 32px "Vazirmatn Variable"', '700 32px "Vazirmatn Variable"'].map((f) => document.fonts.load(f, 'کتاب Book')),
);
Promise.race([fontsReady, new Promise((r) => setTimeout(r, 3000))])
  .catch(() => {})
  .then(() => store.load());
