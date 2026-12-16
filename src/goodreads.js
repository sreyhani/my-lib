// Goodreads library export (My Books → Import and export → Export Library)
// → book records for the store.

/** RFC 4180 CSV parser: handles quoted fields, "" escapes and newlines in quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

// Goodreads writes ISBNs as ="0441172717" so spreadsheets keep leading zeros.
const cleanIsbn = (s = '') => s.replace(/[="\s-]/g, '');
// Goodreads dates look like 2023/05/14.
const cleanDate = (s = '') => (s.trim() ? s.trim().replace(/\//g, '-') : '');

const STATUS = { read: 'read', 'currently-reading': 'reading', 'to-read': 'to-read' };

/** Returns { books, shelves: {shelfName: count}, owned } or throws on a non-Goodreads file. */
export function parseGoodreads(text) {
  const [header, ...rows] = parseCsv(text);
  const col = Object.fromEntries((header || []).map((h, i) => [h.trim(), i]));
  if (col['Title'] === undefined || col['Exclusive Shelf'] === undefined) {
    throw new Error("This doesn't look like a Goodreads export (no Title / Exclusive Shelf columns).");
  }
  const get = (r, name) => (col[name] === undefined ? '' : (r[col[name]] || '').trim());

  const books = rows.map((r) => {
    const shelf = get(r, 'Exclusive Shelf');
    const tags = get(r, 'Bookshelves')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !STATUS[s]);
    return {
      goodreadsId: get(r, 'Book Id'),
      title: get(r, 'Title'),
      author: get(r, 'Author'),
      isbn: cleanIsbn(get(r, 'ISBN13')) || cleanIsbn(get(r, 'ISBN')),
      pages: parseInt(get(r, 'Number of Pages'), 10) || null,
      year: parseInt(get(r, 'Original Publication Year') || get(r, 'Year Published'), 10) || null,
      rating: parseInt(get(r, 'My Rating'), 10) || 0,
      dateRead: cleanDate(get(r, 'Date Read')),
      status: STATUS[shelf] || 'to-read',
      review: get(r, 'My Review').replace(/<br\s*\/?>/gi, '\n'),
      notes: get(r, 'Private Notes'),
      tags,
      owned: parseInt(get(r, 'Owned Copies'), 10) > 0,
      shelf,
    };
  });

  const shelves = {};
  for (const b of books) shelves[b.shelf] = (shelves[b.shelf] || 0) + 1;
  return { books, shelves, owned: books.filter((b) => b.owned).length };
}
