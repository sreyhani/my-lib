// Real covers (and sometimes real sizes) from Open Library — free, no API key.
// Lookups are queued gently so a big Goodreads import doesn't hammer the API.

const OL = 'https://openlibrary.org';

export function coverSrc(book, size = 'M') {
  if (book.coverUrl) return book.coverUrl;
  if (book.coverId) return `https://covers.openlibrary.org/b/id/${book.coverId}-${size}.jpg`;
  return '';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** JSON from Open Library; null when it isn't in the catalogue. Backs off when rate-limited. */
async function getJson(url, retries = 3) {
  for (let i = 0; ; i++) {
    let res;
    try {
      res = await fetch(url);
    } catch (err) {
      if (i >= retries) throw err;
      await sleep(1500 * 2 ** i);
      continue;
    }
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    if ((res.status === 429 || res.status >= 500) && i < retries) {
      await sleep(2000 * 2 ** i);
      continue;
    }
    throw new Error(`${res.status} ${url}`);
  }
}

// ---------- matching titles and authors loosely ----------

/**
 * Lowercase, no accents or punctuation: "Brontë's  Jane-Eyre!" → "brontes jane eyre".
 * Letters of every script are kept, so Persian, Cyrillic, etc. titles still compare.
 */
export const norm = (s = '') =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Drops Goodreads' trailing "(Series, #2)" and similar. */
export const cleanTitle = (t = '') => t.replace(/\s*\([^()]*\)\s*$/, '').trim();
/** The title without its subtitle: "Sapiens: A Brief History…" → "Sapiens". */
export const shortTitle = (t = '') => cleanTitle(t).split(/:|\s[-–—]\s/)[0].trim();
/** Surname, so "J.R.R. Tolkien" and "J. R. R. Tolkien" both become "tolkien". */
export const lastName = (a = '') => {
  const words = norm(a).split(' ').filter((w) => !/^(jr|sr|ii|iii|iv|phd)$/.test(w));
  return words[words.length - 1] || '';
};

export function titleMatches(found = '', wanted = '') {
  const a = norm(shortTitle(found));
  const b = norm(shortTitle(wanted));
  if (!a || !b) return false;
  return a === b || a.startsWith(b + ' ') || b.startsWith(a + ' ') || norm(found) === norm(wanted);
}

const authorMatches = (names = [], last) => !!last && names.some((n) => norm(n).split(' ').includes(last));

const SEARCH_FIELDS = 'key,title,author_name,cover_i,number_of_pages_median,first_publish_year,edition_count';

async function search(params, limit = 10) {
  const q = new URLSearchParams({ ...params, fields: SEARCH_FIELDS, limit: String(limit) });
  return (await getJson(`${OL}/search.json?${q}`))?.docs || [];
}

/** Tries progressively looser searches; returns the best doc with a cover, or null. */
async function searchBest(book) {
  const full = cleanTitle(book.title);
  const short = shortTitle(book.title);
  const last = lastName(book.author);
  const attempts = [
    { params: { title: full, ...(last && { author: last }) } },
    { params: { title: short, ...(last && { author: last }) } },
    { params: { q: `${short} ${last}`.trim() }, needTitle: true },
    { params: { title: short }, needTitle: true, needAuthor: true },
  ];
  const tried = new Set();
  for (const { params, needTitle, needAuthor } of attempts) {
    const key = JSON.stringify(params);
    if (tried.has(key)) continue;
    tried.add(key);
    let best = null;
    let bestScore = -1;
    for (const d of await search(params)) {
      if (!d.cover_i) continue;
      const t = titleMatches(d.title, book.title);
      const a = authorMatches(d.author_name, last);
      if ((needTitle && !t) || (needAuthor && last && !a)) continue;
      const score = (t ? 2 : 0) + (a ? 1 : 0);
      if (score > bestScore) [best, bestScore] = [d, score];
    }
    if (best) return best;
  }
  return null;
}

// ---------- for choosing a cover by hand ----------

/** Works matching a free-text search, each with a cover. */
export async function searchCovers(query) {
  const docs = await search({ q: query }, 30);
  return docs
    .filter((d) => d.cover_i)
    .map((d) => ({
      coverId: d.cover_i,
      title: d.title,
      author: d.author_name?.[0] || '',
      year: d.first_publish_year || '',
      workKey: d.key,
      editions: d.edition_count || 0,
    }));
}

/** Every distinct edition cover of one work, to find the copy on your shelf. */
export async function editionCovers(workKey) {
  const res = await getJson(`${OL}${workKey}/editions.json?limit=200`);
  const seen = new Set();
  const out = [];
  for (const e of res?.entries || []) {
    const coverId = (e.covers || []).find((c) => c > 0);
    if (!coverId || seen.has(coverId)) continue;
    seen.add(coverId);
    out.push({
      coverId,
      title: e.title,
      publisher: e.publishers?.[0] || '',
      year: (e.publish_date || '').match(/\d{4}/)?.[0] || '',
      pages: e.number_of_pages || null,
      dimensions: parseDimensions(e.physical_dimensions),
    });
  }
  return out;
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

/** Bump when the lookup gets smarter: books it missed before are tried again. */
export const LOOKUP_VERSION = 3;

/** Returns a patch for the book: always sets coverId (0 = nothing found), or null on network trouble. */
export async function lookupBook(book) {
  const patch = { coverId: 0, lookupVersion: LOOKUP_VERSION };
  try {
    if (book.isbn) {
      // The exact edition: its cover matches the copy on your shelf.
      const ed = await getJson(`${OL}/isbn/${encodeURIComponent(book.isbn)}.json`);
      if (ed) {
        const cover = (ed.covers || []).find((c) => c > 0);
        if (cover) patch.coverId = cover;
        if (!book.pages && ed.number_of_pages) patch.pages = ed.number_of_pages;
        const dims = parseDimensions(ed.physical_dimensions);
        if (dims) patch.dimensions = dims;
        // No photo of this edition: use the book's main cover instead.
        if (!patch.coverId && ed.works?.[0]?.key) {
          const work = await getJson(`${OL}${ed.works[0].key}.json`);
          const workCover = (work?.covers || []).find((c) => c > 0);
          if (workCover) patch.coverId = workCover;
        }
      }
    }
    if (!patch.coverId && book.title) {
      const hit = await searchBest(book);
      if (hit) {
        patch.coverId = hit.cover_i;
        if (!book.pages && !patch.pages && hit.number_of_pages_median) patch.pages = hit.number_of_pages_median;
        if (!book.author && hit.author_name?.[0]) patch.author = hit.author_name[0];
        if (!book.year && hit.first_publish_year) patch.year = hit.first_publish_year;
      }
    }
  } catch (err) {
    console.warn('Open Library lookup failed for', book.title, err);
    return null; // network trouble: try again next visit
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
