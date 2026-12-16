import './style.css';
import * as store from './store.js';
import { Library3D } from './library3d.js';
import { createUI } from './ui.js';
import { queueLookup, onLookupProgress } from './covers.js';

let ui;
const lib3d = new Library3D(document.getElementById('scene'), {
  onSelect: (id) => ui.showBook(id),
  onBookmark: (bookId, markId) => ui.openBookmark(bookId, markId),
  onToast: (text) => ui.toast(text),
});
ui = createUI({ lib3d });

// Books without a known cover get looked up on Open Library, once each.
const requested = new Set();
function findMissingCovers() {
  for (const book of store.getLibrary().books) {
    if (book.coverId !== null || book.coverUrl || requested.has(book.id)) continue;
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

store.load();
