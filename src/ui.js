import * as store from './store.js';
import { fileToDataUrl, searchCovers, searchGoogleCovers, firstUsable, editionCovers, cleanTitle, LOOKUP_VERSION } from './covers.js';
import { parseGoodreads } from './goodreads.js';
import { fallbackColor } from './textures.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const today = () => new Date().toISOString().slice(0, 10);
const STATUS_LABEL = { 'to-read': 'To read', reading: 'Reading', read: 'Read' };

export function createUI({ lib3d }) {
  const panel = $('#panel');
  let selectedId = null;
  let toastTimer = null;

  // ---------- small helpers ----------

  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 3500);
  }

  function setStatus(text) {
    const el = $('#status');
    el.hidden = !text;
    el.textContent = text || '';
  }

  function modal(html, { cls = 'dialog', onClose } = {}) {
    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';
    backdrop.innerHTML = `<div class="${cls}" role="dialog" aria-modal="true">${html}</div>`;
    $('#modal-root').append(backdrop);
    const box = backdrop.firstElementChild;
    const close = () => {
      backdrop.remove();
      onClose?.();
    };
    backdrop.addEventListener('pointerdown', (e) => e.target === backdrop && close());
    backdrop.close = close;
    box.querySelector('[autofocus]')?.focus();
    return { box, close, set: (h) => (box.innerHTML = h) };
  }

  function closeTopModal() {
    const all = $('#modal-root').children;
    if (!all.length) return false;
    all[all.length - 1].close();
    return true;
  }

  // ---------- book panel ----------

  function spineColorOf(book) {
    return book.spineColor || book.autoColor || fallbackColor(book);
  }

  function renderPanel() {
    const book = selectedId && store.getBook(selectedId);
    if (!book) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const open = [...panel.querySelectorAll('details')].map((d) => d.open);
    const scroll = panel.scrollTop;
    const marks = book.bookmarks
      .slice()
      .sort((a, b) => (parseInt(a.page, 10) || 0) - (parseInt(b.page, 10) || 0));
    panel.innerHTML = `
      <button class="close" data-act="close" aria-label="Put the book back">×</button>
      <textarea class="title-input" dir="auto" rows="1" data-f="title" aria-label="Title">${esc(book.title)}</textarea>
      <input class="author-input" dir="auto" data-f="author" value="${esc(book.author)}" placeholder="Author" aria-label="Author" />
      ${
        book.coverId === 0 && !book.coverUrl && book.lookupVersion >= LOOKUP_VERSION
          ? `<div class="notice">No cover found automatically. <button class="link" data-act="choose-cover">Choose or paste a cover</button>.</div>`
          : ''
      }

      <div class="section">
        <div class="label">Status</div>
        <div class="segmented">
          ${store.STATUSES.map((s) => `<button data-status="${s}" class="${book.status === s ? 'on' : ''}">${STATUS_LABEL[s]}</button>`).join('')}
        </div>
      </div>

      <div class="section grid2">
        <label class="field">Started<input type="date" data-f="dateStarted" value="${esc(book.dateStarted)}" /></label>
        <label class="field">Finished<input type="date" data-f="dateRead" value="${esc(book.dateRead)}" /></label>
      </div>

      <div class="section">
        <div class="label">My rating</div>
        <div class="stars">${[1, 2, 3, 4, 5].map((i) => `<button data-star="${i}" class="${i <= book.rating ? 'on' : ''}" aria-label="${i} stars">★</button>`).join('')}</div>
      </div>

      <div class="section">
        <div class="label">Bookmarks · ${marks.length}</div>
        <div class="marks">
          ${
            marks.length
              ? marks
                  .map(
                    (m) => `<button class="mark" data-mark="${m.id}">
                      <span class="ribbon" style="background:${esc(m.color)}"></span>
                      <span><span class="snippet" dir="auto">${esc(m.text)}</span>${m.page ? `<div class="page">p. ${esc(m.page)}</div>` : ''}</span>
                    </button>`,
                  )
                  .join('')
              : '<div class="empty">No bookmarks yet. Add a passage you marked while reading.</div>'
          }
        </div>
        <button data-act="add-mark" style="margin-top:10px">+ Add bookmark</button>
      </div>

      <div class="section">
        <label class="field">Notes<textarea rows="3" dir="auto" data-f="notes" placeholder="Your thoughts…">${esc(book.notes)}</textarea></label>
      </div>

      ${book.review ? `<details><summary>My Goodreads review</summary><div class="review" dir="auto">${esc(book.review)}</div></details>` : ''}

      <details>
        <summary>Book details</summary>
        <div class="grid2" style="margin-top:10px">
          <label class="field">Pages<input type="number" min="1" data-f="pages" value="${book.pages || ''}" /></label>
          <label class="field">Year<input type="number" data-f="year" value="${book.year || ''}" /></label>
        </div>
        <label class="field" style="margin-top:10px">ISBN<input data-f="isbn" value="${esc(book.isbn)}" /></label>
        ${book.tags.length ? `<div class="empty" style="margin-top:10px">Goodreads shelves: ${esc(book.tags.join(', '))}</div>` : ''}
      </details>

      <details>
        <summary>Cover &amp; spine</summary>
        <div class="row">
          <input type="color" data-color value="${esc(spineColorOf(book))}" aria-label="Spine colour" />
          <span>Spine colour</span>
          ${book.spineColor ? '<button data-act="auto-color">Use cover colour</button>' : ''}
        </div>
        <div class="row">
          <label class="file-btn">Spine photo…<input type="file" accept="image/*" data-upload="spine" /></label>
          ${book.spineImage ? '<button data-act="clear-spine">Remove photo</button>' : ''}
        </div>
        <div class="row">
          <label class="file-btn">Cover photo…<input type="file" accept="image/*" data-upload="cover" /></label>
          ${book.coverUrl ? '<button data-act="clear-cover">Remove this cover</button>' : ''}
        </div>
        <div class="row">
          <button data-act="choose-cover">Choose a cover…</button>
          ${book.coverUrl ? '' : '<button data-act="refind">Search again automatically</button>'}
        </div>
        <p class="empty">Covers come from Open Library. No database has photos of spines, so the
        spine is designed from the cover. For the real thing, photograph your book's spine
        straight on and upload it.</p>
      </details>

      <div class="row" style="margin-top:22px"><button class="danger" data-act="remove">Remove from library</button></div>
    `;
    const title = $('.title-input', panel);
    const grow = () => {
      title.style.height = 'auto';
      title.style.height = title.scrollHeight + 'px';
    };
    title.addEventListener('input', grow);
    requestAnimationFrame(grow);
    if (panel.dataset.book === book.id) {
      panel.querySelectorAll('details').forEach((d, i) => (d.open = open[i] ?? false));
      panel.scrollTop = scroll;
    }
    panel.dataset.book = book.id;
  }

  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.title-input, .author-input')) {
      e.preventDefault();
      e.target.blur();
    }
  });

  panel.addEventListener('change', async (e) => {
    const t = e.target;
    const id = selectedId;
    if (t.dataset.f) {
      let v = t.value.trim();
      if (t.type === 'number') v = parseInt(v, 10) || null;
      if (t.dataset.f === 'title' && !v) return renderPanel();
      if (t.dataset.f === 'isbn') v = v.replace(/[^0-9Xx]/g, '');
      store.updateBook(id, { [t.dataset.f]: v });
    } else if (t.dataset.color !== undefined) {
      store.updateBook(id, { spineColor: t.value });
    } else if (t.dataset.upload && t.files[0]) {
      try {
        if (t.dataset.upload === 'spine') {
          store.updateBook(id, { spineImage: await fileToDataUrl(t.files[0], 220, 1400) });
        } else {
          store.updateBook(id, { coverUrl: await fileToDataUrl(t.files[0], 700, 1050), autoColor: '', coverAspect: null });
        }
      } catch {
        toast("Couldn't read that image.");
      }
    }
  });

  panel.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const id = selectedId;
    const book = store.getBook(id);
    if (t.dataset.status) {
      const s = t.dataset.status;
      const patch = { status: s };
      if (s === 'reading' && !book.dateStarted) patch.dateStarted = today();
      if (s === 'read' && !book.dateRead) patch.dateRead = today();
      store.updateBook(id, patch);
    } else if (t.dataset.star) {
      const n = Number(t.dataset.star);
      store.updateBook(id, { rating: book.rating === n ? 0 : n });
    } else if (t.dataset.mark) {
      openBookmark(id, t.dataset.mark);
    } else {
      switch (t.dataset.act) {
        case 'close':
          lib3d.select(null);
          break;
        case 'add-mark':
          editBookmark(id, null);
          break;
        case 'auto-color':
          store.updateBook(id, { spineColor: '' });
          break;
        case 'clear-spine':
          store.updateBook(id, { spineImage: '' });
          break;
        case 'clear-cover':
          store.updateBook(id, { coverUrl: '', autoColor: '', coverAspect: null });
          break;
        case 'choose-cover':
          chooseCover(id);
          break;
        case 'refind':
          store.updateBook(id, { coverId: null, autoColor: '', coverAspect: null });
          toast('Looking for a cover…');
          break;
        case 'remove':
          if (confirm(`Remove “${book.title}” and its bookmarks from your library?`)) store.removeBook(id);
          break;
      }
    }
  });

  // ---------- bookmarks ----------

  function sortedMarks(book) {
    return book.bookmarks.slice().sort((a, b) => (parseInt(a.page, 10) || 0) - (parseInt(b.page, 10) || 0));
  }

  function openBookmark(bookId, markId) {
    const book = store.getBook(bookId);
    const marks = sortedMarks(book);
    let i = marks.findIndex((m) => m.id === markId);
    if (i < 0) return;
    const m = modal('', { cls: 'quote-card' });
    const draw = () => {
      const mark = marks[i];
      m.set(`
        <div class="tab" style="background:${esc(mark.color)}"></div>
        <blockquote dir="auto">${esc(mark.text)}</blockquote>
        ${mark.note ? `<div class="note" dir="auto">${esc(mark.note)}</div>` : ''}
        <div class="source" dir="auto">— ${esc(book.title)}${book.author ? `, ${esc(book.author)}` : ''}${mark.page ? ` · p. ${esc(mark.page)}` : ''}</div>
        <div class="buttons">
          ${marks.length > 1 ? `<button data-go="-1" aria-label="Previous bookmark">←</button><span class="empty">${i + 1} / ${marks.length}</span><button data-go="1" aria-label="Next bookmark">→</button>` : ''}
          <span style="flex:1"></span>
          <button data-act="edit">Edit</button>
          <button data-act="delete" class="danger">Delete</button>
          <button data-act="close" autofocus>Close</button>
        </div>`);
    };
    draw();
    m.box.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.go) {
        i = (i + Number(t.dataset.go) + marks.length) % marks.length;
        draw();
      } else if (t.dataset.act === 'close') m.close();
      else if (t.dataset.act === 'edit') {
        m.close();
        editBookmark(bookId, marks[i]);
      } else if (t.dataset.act === 'delete' && confirm('Delete this bookmark?')) {
        store.deleteBookmark(bookId, marks[i].id);
        m.close();
      }
    });
  }

  function editBookmark(bookId, mark) {
    const book = store.getBook(bookId);
    let color = mark?.color || store.BOOKMARK_COLORS[book.bookmarks.length % store.BOOKMARK_COLORS.length];
    const m = modal(`
      <h3>${mark ? 'Edit bookmark' : 'New bookmark'}</h3>
      <div class="empty" style="margin:-8px 0 14px">${esc(book.title)}</div>
      <label class="field">The passage you marked<textarea rows="6" dir="auto" data-k="text" autofocus>${esc(mark?.text || '')}</textarea></label>
      <div class="grid2">
        <label class="field">Page<input data-k="page" inputmode="numeric" value="${esc(mark?.page || '')}" /></label>
        <div class="field">Colour<div class="swatches">${store.BOOKMARK_COLORS.map((c) => `<button data-c="${c}" style="background:${c}" class="${c === color ? 'on' : ''}" aria-label="Colour ${c}"></button>`).join('')}</div></div>
      </div>
      <label class="field">Your note (optional)<textarea rows="2" dir="auto" data-k="note">${esc(mark?.note || '')}</textarea></label>
      <div class="buttons"><button data-act="cancel">Cancel</button><button class="primary" data-act="save">Save bookmark</button></div>
    `);
    m.box.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.c) {
        color = t.dataset.c;
        m.box.querySelectorAll('[data-c]').forEach((b) => b.classList.toggle('on', b === t));
      } else if (t.dataset.act === 'cancel') m.close();
      else if (t.dataset.act === 'save') {
        const val = (k) => m.box.querySelector(`[data-k="${k}"]`).value.trim();
        if (!val('text')) return toast('Write the passage first.');
        store.saveBookmark(bookId, { id: mark?.id, text: val('text'), page: val('page'), note: val('note'), color });
        m.close();
      }
    });
  }

  // ---------- choosing a cover by hand ----------

  /**
   * Pages where the cover of this exact book is likely to be. ketab.ir and
   * IranKetab have no documented search address, so those go through a Google
   * search limited to the site; the ISBN finds the exact edition.
   */
  function externalLinks(book) {
    const isbn = book.isbn;
    const words = `${cleanTitle(book.title)} ${book.author}`.trim();
    const google = (site, q) => `https://www.google.com/search?${new URLSearchParams({ q: `site:${site} ${q}` })}`;
    return [
      {
        label: 'Open on Goodreads',
        url: book.goodreadsId
          ? `https://www.goodreads.com/book/show/${encodeURIComponent(book.goodreadsId)}`
          : `https://www.goodreads.com/search?${new URLSearchParams({ q: isbn || words })}`,
      },
      { label: 'Search on ketab.ir', url: google('ketab.ir', isbn || cleanTitle(book.title)) },
      { label: 'Search on IranKetab', url: google('iranketab.ir', isbn || cleanTitle(book.title)) },
    ];
  }

  function chooseCover(bookId) {
    const book = store.getBook(bookId);
    const m = modal(
      `
      <h3>Choose a cover</h3>
      <form class="row picker-search">
        <input type="search" dir="auto" value="${esc(`${cleanTitle(book.title)} ${book.author}`.trim())}" aria-label="Search for covers" />
        <button class="primary">Search</button>
      </form>
      <div class="picker-body"></div>
      <div class="paste-zone">
        <b>Not here?</b> Open the book on one of these sites, right-click its cover and choose
        <b>Copy image</b>, then press <kbd>Ctrl</kbd>+<kbd>V</kbd> (<kbd>⌘</kbd>+<kbd>V</kbd> on a Mac) here.
        You can also drop an image file on this window.
        <div class="row ext-links">${externalLinks(book)
          .map((l) => `<a class="file-btn" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)} ↗</a>`)
          .join('')}</div>
      </div>
      <div class="buttons"><button data-act="cancel">Cancel</button></div>
    `,
      { cls: 'dialog wide', onClose: () => document.removeEventListener('paste', onPaste) },
    );

    async function useImage(file) {
      try {
        const coverUrl = await fileToDataUrl(file, 700, 1050);
        store.updateBook(bookId, { coverUrl, autoColor: '', coverAspect: null, lookupVersion: LOOKUP_VERSION });
        m.close();
        toast('Cover updated.');
      } catch {
        toast("Couldn't read that image.");
      }
    }
    function onPaste(e) {
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (!item) return; // ordinary text pasted into the search box
      e.preventDefault();
      useImage(item.getAsFile());
    }
    document.addEventListener('paste', onPaste);
    m.box.addEventListener('dragover', (e) => e.preventDefault());
    m.box.addEventListener('drop', (e) => {
      const file = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/'));
      if (!file) return;
      e.preventDefault();
      useImage(file);
    });
    const body = m.box.querySelector('.picker-body');
    const input = m.box.querySelector('input');
    let results = [];
    let lastQuery = '';

    const olSrc = (id) => `https://covers.openlibrary.org/b/id/${id}-M.jpg`;
    const tile = (r, i, extra) => `
      <button class="cover-tile" data-i="${i}" title="Use this cover">
        <img src="${esc(r.src)}" alt="" loading="lazy" referrerpolicy="no-referrer" />
        <span class="cap" dir="auto"><b>${esc(r.title || '')}</b>${extra}</span>
      </button>`;
    const grid = (from, to, caption) =>
      `<div class="cover-grid">${results
        .slice(from, to)
        .map((r, k) => tile(r, from + k, caption(r, from + k)))
        .join('')}</div>`;

    async function showResults(query) {
      lastQuery = query;
      body.innerHTML = '<div class="empty">Searching Open Library and Google Books…</div>';
      const [ol, gb] = await Promise.all([searchCovers(query).catch(() => null), searchGoogleCovers(query).catch(() => null)]);
      if (query !== lastQuery) return; // a newer search started
      const olRes = (ol || []).map((r) => ({ ...r, src: olSrc(r.coverId), source: 'ol' }));
      const gbRes = (gb || []).map((r) => ({ ...r, src: r.url, source: 'gb' }));
      results = [...olRes, ...gbRes];
      const n = olRes.length;
      const section = (title, count, failed, html) =>
        `<h4 class="picker-h">${title}</h4>${
          failed ? '<div class="empty">Could not be reached. Try again in a moment.</div>' : count ? html : '<div class="empty">No covers found.</div>'
        }`;
      body.innerHTML =
        '<p class="empty">Click a cover to use it. “Editions” shows every edition\'s cover, to find your copy.</p>' +
        section(
          'Open Library',
          n,
          !ol,
          grid(0, n, (r, i) =>
            `${esc(r.author)}${r.year ? ` · ${r.year}` : ''}${r.editions > 1 ? `<span class="link" data-editions="${i}">${r.editions} editions</span>` : ''}`,
          ),
        ) +
        section('Google Books', gbRes.length, !gb, grid(n, results.length, (r) => `${esc(r.author)}${r.year ? ` · ${r.year}` : ''}`));
    }

    async function showEditions(r) {
      body.innerHTML = '<div class="empty">Loading editions…</div>';
      let eds = [];
      try {
        eds = await editionCovers(r.workKey);
      } catch {
        /* shown as empty below */
      }
      results = eds.map((e) => ({ ...e, src: olSrc(e.coverId), source: 'ol' }));
      body.innerHTML = `
        <p><button class="link" data-act="back">← Back to results</button></p>
        ${
          results.length
            ? grid(0, results.length, (e) => `${esc(e.publisher)}${e.year ? ` · ${e.year}` : ''}${e.pages ? ` · ${e.pages} p.` : ''}`)
            : '<div class="empty">No edition photos for this book.</div>'
        }`;
    }

    async function choose(r) {
      const patch = { coverUrl: '', coverId: 0, autoColor: '', coverAspect: null, lookupVersion: LOOKUP_VERSION };
      if (r.source === 'ol') patch.coverId = r.coverId;
      else {
        toast('Checking that image…');
        const url = await firstUsable(r.urls);
        if (!url) {
          toast("Google won't let the app use this image directly. Right-click it, choose Copy image, then press Ctrl+V here.");
          return;
        }
        patch.coverUrl = url;
      }
      if (r.pages && !book.pages) patch.pages = r.pages;
      if (r.dimensions) patch.dimensions = r.dimensions;
      store.updateBook(bookId, patch);
      m.close();
      toast('Cover updated.');
    }

    m.box.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (input.value.trim()) showResults(input.value.trim());
    });
    m.box.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="cancel"]')) return m.close();
      if (e.target.closest('[data-act="back"]')) return showResults(input.value.trim());
      const ed = e.target.closest('[data-editions]');
      if (ed) return showEditions(results[Number(ed.dataset.editions)]);
      const t = e.target.closest('.cover-tile');
      if (t) choose(results[Number(t.dataset.i)]);
    });
    showResults(input.value.trim());
  }

  // ---------- add book ----------

  function addBookDialog() {
    const m = modal(`
      <h3>Add a book</h3>
      <label class="field">Title<input dir="auto" data-k="title" autofocus /></label>
      <label class="field">Author<input dir="auto" data-k="author" /></label>
      <div class="grid2">
        <label class="field">ISBN (optional)<input data-k="isbn" inputmode="numeric" /></label>
        <label class="field">Pages (optional)<input data-k="pages" type="number" min="1" /></label>
      </div>
      <label class="field">Status<select data-k="status">${store.STATUSES.map((s) => `<option value="${s}">${STATUS_LABEL[s]}</option>`).join('')}</select></label>
      <p class="empty">With the ISBN (on the back cover or copyright page), the app finds the cover of your exact edition.</p>
      <div class="buttons"><button data-act="cancel">Cancel</button><button class="primary" data-act="add">Add to shelf</button></div>
    `);
    m.box.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'cancel') m.close();
      if (act !== 'add') return;
      const val = (k) => m.box.querySelector(`[data-k="${k}"]`).value.trim();
      if (!val('title')) return toast('A title is needed.');
      const book = store.addBook({
        title: val('title'),
        author: val('author'),
        isbn: val('isbn').replace(/[^0-9Xx]/g, ''),
        pages: parseInt(val('pages'), 10) || null,
        status: val('status'),
      });
      m.close();
      lib3d.select(book.id);
    });
  }

  // ---------- import / export ----------

  function importDialog() {
    const m = modal(`
      <h3>Import</h3>
      <p><b>From Goodreads</b></p>
      <ol>
        <li>On goodreads.com, open <b>My Books</b>.</li>
        <li>In the left sidebar, under <b>Tools</b>, choose <b>Import and export</b>.</li>
        <li>Click <b>Export Library</b>, wait for the download link, and save the CSV file.</li>
      </ol>
      <label class="file-btn">Choose Goodreads CSV…<input type="file" accept=".csv,text/csv" data-kind="csv" /></label>
      <p style="margin-top:22px"><b>From a backup</b><br />A <code>.json</code> file saved with Export. It replaces the current library.</p>
      <label class="file-btn">Choose backup JSON…<input type="file" accept=".json,application/json" data-kind="json" /></label>
      <p style="margin-top:22px"><b>Start over</b><br />Removes every book, bookmark and photo saved here.
      <button class="link" data-act="backup">Export a backup</button> first if you might want them back.</p>
      <div class="row">
        <button class="danger" data-act="reset-empty">Empty the library</button>
        <button class="danger" data-act="reset-sample">Reset to sample books</button>
      </div>
      <div class="buttons"><button data-act="cancel">Cancel</button></div>
    `);
    m.box.addEventListener('click', async (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'cancel') m.close();
      if (act === 'backup') exportLibrary();
      if (act !== 'reset-empty' && act !== 'reset-sample') return;
      const n = store.getLibrary().books.length;
      const what = act === 'reset-empty' ? 'an empty library' : 'the sample books';
      if (!confirm(`Remove all ${n} book${n === 1 ? '' : 's'} and start over with ${what}? This can't be undone.`)) return;
      lib3d.select(null);
      const count = await store.startOver(act === 'reset-sample');
      m.close();
      toast(count ? `Started over with ${count} sample books.` : 'Started over with an empty library.');
    });
    m.box.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      if (e.target.dataset.kind === 'json') {
        try {
          const data = JSON.parse(text);
          if (!Array.isArray(data.books)) throw new Error();
          if (!confirm(`Replace your library (${store.getLibrary().books.length} books) with this backup (${data.books.length} books)?`)) return;
          lib3d.select(null);
          store.replaceLibrary(data);
          m.close();
          toast(`Restored ${data.books.length} books.`);
        } catch {
          toast("That file isn't a library backup.");
        }
        return;
      }
      try {
        goodreadsOptions(m, parseGoodreads(text));
      } catch (err) {
        toast(err.message);
      }
    });
  }

  function goodreadsOptions(m, parsed) {
    const names = { read: 'Read', 'currently-reading': 'Currently reading', 'to-read': 'Want to read' };
    const shelves = Object.entries(parsed.shelves);
    m.set(`
      <h3>Import from Goodreads</h3>
      <p>Found <b>${parsed.books.length}</b> books. Which ones go on your shelves?</p>
      <div class="checks">
        ${shelves.map(([s, n]) => `<label><input type="checkbox" data-shelf="${esc(s)}" ${s === 'to-read' ? '' : 'checked'} /> ${esc(names[s] || s)} (${n})</label>`).join('')}
        ${parsed.owned ? `<label><input type="checkbox" data-owned /> Only books marked “owned” on Goodreads (${parsed.owned})</label>` : ''}
      </div>
      <p class="empty">Books already in your library keep their place, look and bookmarks; their status, dates and rating are updated.
      Covers are fetched from Open Library afterwards — that takes a moment for a big library.</p>
      <div class="buttons"><button data-act="cancel">Cancel</button><button class="primary" data-act="go"></button></div>
    `);
    const chosen = () => {
      const on = new Set([...m.box.querySelectorAll('[data-shelf]:checked')].map((c) => c.dataset.shelf));
      const owned = m.box.querySelector('[data-owned]')?.checked;
      return parsed.books.filter((b) => on.has(b.shelf) && (!owned || b.owned));
    };
    const label = () => {
      const n = chosen().length;
      const btn = m.box.querySelector('[data-act="go"]');
      btn.textContent = `Import ${n} book${n === 1 ? '' : 's'}`;
      btn.disabled = !n;
    };
    label();
    m.box.addEventListener('change', label);
    m.box.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'cancel') m.close();
      if (act !== 'go') return;
      const books = chosen().map(({ owned, shelf, ...b }) => b);
      const { added, updated } = store.mergeBooks(books);
      m.close();
      toast(`Added ${added} book${added === 1 ? '' : 's'}${updated ? `, updated ${updated}` : ''}.`);
    });
  }

  function exportLibrary() {
    const blob = new Blob([JSON.stringify(store.getLibrary(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `my-library-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- arranging ----------

  const lastName = (a = '') => a.trim().split(/\s+/).pop()?.toLowerCase() || '~';
  const sortTitle = (t) => t.toLowerCase().replace(/^(the|a|an)\s+/, '');
  function hue(hex) {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (d < 0.08) return 400 + (1 - max) * 100; // greys & neutrals at the end, light to dark
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  }
  const ARRANGE = {
    author: (a, b) => lastName(a.author).localeCompare(lastName(b.author)) || sortTitle(a.title).localeCompare(sortTitle(b.title)),
    title: (a, b) => sortTitle(a.title).localeCompare(sortTitle(b.title)),
    dateRead: (a, b) => (a.dateRead || '9999').localeCompare(b.dateRead || '9999'),
    color: (a, b) => hue(spineColorOf(a)) - hue(spineColorOf(b)),
    height: (a, b) => store.bookSize(b).h - store.bookSize(a).h,
  };

  $('#arrange').addEventListener('change', (e) => {
    const how = e.target.value;
    const label = e.target.selectedOptions[0]?.text.toLowerCase();
    e.target.value = '';
    if (!how) return;
    const n = store.getLibrary().books.filter((b) => b.placement?.where === 'shelf').length;
    if (confirm(`Re-shelve all ${n} books ${label}? Books on the desk stay where they are.`)) {
      store.arrange(ARRANGE[how]);
    }
  });

  // ---------- search ----------

  const search = $('#search');
  let matches = [];
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    matches = q
      ? store.getLibrary().books.filter((b) => `${b.title} ${b.author} ${b.tags.join(' ')}`.toLowerCase().includes(q))
      : [];
    lib3d.setMatches(q ? new Set(matches.map((b) => b.id)) : null);
    $('#search-count').textContent = q ? `${matches.length}` : '';
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && matches[0]) lib3d.select(matches[0].id);
  });

  // ---------- toolbar & keys ----------

  $('#btn-add').addEventListener('click', addBookDialog);
  $('#btn-import').addEventListener('click', importDialog);
  $('#btn-export').addEventListener('click', exportLibrary);

  const hint = $('#hint');
  if (localStorage.getItem('my-lib:hint') === 'off') hint.hidden = true;
  hint.querySelector('button').addEventListener('click', () => {
    hint.hidden = true;
    localStorage.setItem('my-lib:hint', 'off');
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (closeTopModal()) return;
    if (document.activeElement?.matches('input, textarea')) return document.activeElement.blur();
    lib3d.select(null);
  });

  function placeFocus() {
    const wide = window.innerWidth > 760;
    lib3d.setFocusOffset(wide && selectedId ? -0.32 : 0, !wide && selectedId ? 0.45 : 0);
  }
  window.addEventListener('resize', placeFocus);

  // ---------- called from main ----------

  return {
    toast,
    setStatus,
    openBookmark,
    showBook(id) {
      selectedId = id;
      placeFocus();
      renderPanel();
      if (id) panel.scrollTop = 0;
    },
    refresh(detail = {}) {
      const n = store.getLibrary().books.length;
      $('#count').textContent = `· ${n} book${n === 1 ? '' : 's'}`;
      if (selectedId && !store.getBook(selectedId)) return lib3d.select(null);
      if (detail.id && detail.id !== selectedId) return;
      // Don't redraw under the user's cursor while they're typing.
      const typing = panel.contains(document.activeElement) && document.activeElement.matches('textarea, input:not([type=file]):not([type=color])');
      if (!typing) renderPanel();
    },
  };
}

