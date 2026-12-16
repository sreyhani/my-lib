// Real covers (and sometimes real sizes) from Open Library — free, no API key.
// Lookups are queued gently so a big Goodreads import doesn't hammer the API.

const OL = 'https://openlibrary.org';

export function coverSrc(book, size = 'M') {
  if (book.coverUrl) return book.coverUrl;
  if (book.coverId) return `https://covers.openlibrary.org/b/id/${book.coverId}-${size}.jpg`;
  return '';
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

/** "20.3 x 13.3 x 2.5 centimeters" → { h, w, t } in metres. */
export function parseDimensions(s) {
  if (!s) return null;
  const nums = (s.match(/\d+(\.\d+)?/g) || []).map(Number);
  if (nums.length < 3) return null;
  const unit = /inch|in\b|"/i.test(s) ? 0.0254 : /mm|millim/i.test(s) ? 0.001 : 0.01;
  const [h, w, t] = nums.slice(0, 3).sort((a, b) => b - a).map((n) => n * unit);
  if (h < 0.08 || h > 0.45 || t < 0.002) return null; // obviously wrong data
  return { h, w, t };
}

/** Returns a patch for the book: always sets coverId (0 = nothing found). */
export async function lookupBook(book) {
  const patch = { coverId: 0 };
  if (book.isbn) {
    try {
      // The exact edition: its cover matches the copy on your shelf.
      const ed = await getJson(`${OL}/isbn/${encodeURIComponent(book.isbn)}.json`);
      const cover = (ed.covers || []).find((c) => c > 0);
      if (cover) patch.coverId = cover;
      if (!book.pages && ed.number_of_pages) patch.pages = ed.number_of_pages;
      const dims = parseDimensions(ed.physical_dimensions);
      if (dims) patch.dimensions = dims;
    } catch {
      /* fall through to search */
    }
  }
  if (!patch.coverId && book.title) {
    try {
      const q = new URLSearchParams({
        title: book.title.replace(/\s*\(.*?\)\s*$/, ''), // drop Goodreads "(Series, #2)"
        fields: 'cover_i,author_name,number_of_pages_median,first_publish_year',
        limit: '5',
      });
      if (book.author) q.set('author', book.author);
      const res = await getJson(`${OL}/search.json?${q}`);
      const hit = (res.docs || []).find((d) => d.cover_i) || res.docs?.[0];
      if (hit?.cover_i) patch.coverId = hit.cover_i;
      if (!book.pages && !patch.pages && hit?.number_of_pages_median) patch.pages = hit.number_of_pages_median;
      if (!book.author && hit?.author_name?.[0]) patch.author = hit.author_name[0];
      if (!book.year && hit?.first_publish_year) patch.year = hit.first_publish_year;
    } catch (err) {
      console.warn('Open Library lookup failed for', book.title, err);
      return null; // network problem: try again next time
    }
  }
  return patch;
}

// ---------- polite queue ----------

const queue = [];
let active = 0;
let total = 0;
let done = 0;
const progressListeners = new Set();

export function onLookupProgress(fn) {
  progressListeners.add(fn);
}

function report() {
  for (const fn of progressListeners) fn({ done, total, active: queue.length + active });
}

export function queueLookup(book, onResult) {
  if (queue.some((j) => j.book.id === book.id)) return;
  queue.push({ book, onResult });
  total++;
  report();
  pump();
}

function pump() {
  while (active < 2 && queue.length) {
    const job = queue.shift();
    active++;
    lookupBook(job.book)
      .then((patch) => patch && job.onResult(patch))
      .finally(() => {
        active--;
        done++;
        if (!queue.length && !active) total = done = 0;
        report();
        setTimeout(pump, 250);
      });
  }
}

// ---------- images ----------

const imageCache = new Map();

/** Loads an image usable as a WebGL texture (CORS). Resolves null on failure. */
export function loadImage(src) {
  if (!src) return Promise.resolve(null);
  if (!imageCache.has(src)) {
    imageCache.set(
      src,
      new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img.naturalWidth > 1 ? img : null);
        img.onerror = () => resolve(null);
        img.src = src;
      }),
    );
  }
  return imageCache.get(src);
}

/** Shrinks an uploaded photo and returns it as a JPEG data URL. */
export function fileToDataUrl(file, maxW, maxH) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxW / img.width, maxH / img.height);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = reject;
    img.src = url;
  });
}
