// Real covers (and sometimes real sizes): Open Library first, then Google
// Books, which knows more Persian and other non-English editions. Both are
// free and need no key. Lookups are queued gently so a big Goodreads import
// doesn't hammer them.

const OL = 'https://openlibrary.org';
const GB = 'https://www.googleapis.com/books/v1/volumes';
const RTL_SCRIPT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LATIN = /[a-z]/i;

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
/** True when the author is written in another script there (e.g. Latin on Goodreads, Persian on Google). */
const otherScript = (names = [], last) => !!names.length && LATIN.test(last) && !names.some((n) => LATIN.test(n));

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
      const a = authorMatches(d.author_name, last) || otherScript(d.author_name, last);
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
export const LOOKUP_VERSION = 4;

// ---------- Google Books ----------

async function googleSearch(q, max = 10) {
  const params = new URLSearchParams({ q, maxResults: String(max), printType: 'books' });
  return (await getJson(`${GB}?${params}`))?.items || [];
}

/** Candidate image URLs for a Google Books volume, largest first. */
export function googleCoverUrls(item) {
  const links = item.volumeInfo?.imageLinks;
  const raw = links?.thumbnail || links?.smallThumbnail;
  if (!raw) return [];
  const base = raw.replace(/^http:/, 'https:').replace(/&edge=curl/, '');
  return [base.replace(/&zoom=\d/, '&zoom=1') + '&fife=w480-h720', base];
}

const fullTitle = (vi = {}) => (vi.subtitle ? `${vi.title}: ${vi.subtitle}` : vi.title || '');

/** The first URL the browser may use as a texture (CORS) and that is a real picture. */
async function usableUrl(urls) {
  for (const url of urls) if (await canUseImage(url)) return url;
  return null;
}

export async function canUseImage(url) {
  const img = await loadImage(url);
  if (!img || img.naturalWidth < 60) return false; // missing, or a "no image" stub
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 1, 1);
    ctx.getImageData(0, 0, 1, 1); // throws if the site doesn't allow it
    return true;
  } catch {
    return false;
  }
}

/** Best Google Books match with a usable cover: { url, pages, year } or null. */
async function googleBest(book) {
  const short = shortTitle(book.title);
  const last = lastName(book.author);
  const rtl = RTL_SCRIPT.test(book.title);
  const attempts = [
    book.isbn && { q: `isbn:${book.isbn}` },
    { q: `intitle:${short}${last && !rtl ? ` inauthor:${last}` : ''}`, needTitle: true },
    { q: `intitle:${short}`, needTitle: true, needAuthor: true },
  ].filter(Boolean);
  const tried = new Set();
  for (const { q, needTitle, needAuthor } of attempts) {
    if (tried.has(q)) continue;
    tried.add(q);
    for (const item of await googleSearch(q)) {
      const vi = item.volumeInfo || {};
      const t = titleMatches(vi.title, book.title) || titleMatches(fullTitle(vi), book.title);
      const a = authorMatches(vi.authors, last) || otherScript(vi.authors, last);
      if ((needTitle && !t) || (needAuthor && last && !a)) continue;
      const url = await usableUrl(googleCoverUrls(item));
      if (url) return { url, pages: vi.pageCount || null, year: parseInt(vi.publishedDate, 10) || null };
    }
  }
  return null;
}

/** Google Books results for the cover picker (shown as plain images; checked when chosen). */
export async function searchGoogleCovers(query) {
  const items = await googleSearch(query, 20);
  return items
    .map((item) => ({
      url: googleCoverUrls(item)[0],
      urls: googleCoverUrls(item),
      title: fullTitle(item.volumeInfo),
      author: item.volumeInfo?.authors?.[0] || '',
      year: (item.volumeInfo?.publishedDate || '').slice(0, 4),
      pages: item.volumeInfo?.pageCount || null,
    }))
    .filter((r) => r.url);
}

/** For the picker: the first of these Google URLs the app can actually use. */
export const firstUsable = usableUrl;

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
    if (!patch.coverId && book.title) {
      const g = await googleBest(book);
      if (g) {
        patch.coverUrl = g.url;
        if (!book.pages && !patch.pages && g.pages) patch.pages = g.pages;
        if (!book.year && g.year) patch.year = g.year;
      }
    }
    if (!patch.coverId && !patch.coverUrl) console.info(`[covers] nothing found for “${book.title}” on Open Library or Google Books`);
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
