# My Library

A 3D room holding my physical books. Books stand on wooden shelves and can be
dragged around, laid on the desk, and picked up to see reading status, dates,
rating and notes. Bookmarks stick out of the pages; clicking one opens the
passage I marked (only my excerpts are stored, never the book's text).

## Run it

```sh
npm install
npm run dev      # http://localhost:5173
```

## Using it

- **Move books:** drag a book along a shelf, to another shelf, or onto the desk
  (it lies down there; books dropped on each other stack).
- **Pick a book up:** click it. Drag it in your hand to turn it around. Esc or
  click empty space to put it back.
- **Bookmarks:** "+ Add bookmark" in the book's panel. Use the page number so
  the slip sits at the right depth in the book.
- **Look around:** drag empty space to slide, scroll to zoom, right-drag to turn.
- **Arrange…** re-shelves everything by author, title, date read, colour or height.

## Covers and spines

Covers come from [Open Library](https://openlibrary.org) first, then
[Google Books](https://books.google.com), which has more Persian and other
non-English editions. Neither needs a key. With an ISBN the app looks for your
exact edition; otherwise it searches by title and author. Open Library
sometimes also provides the real page count and dimensions, which set the
book's 3D size.

When nothing is found, pick the book → **Choose or paste a cover**: search
both sources, browse every edition, or copy a cover image from any website
(right-click → *Copy image*) and press Ctrl+V.

No public database has spine images, so each spine is designed from the
cover's main colour with the title and author. For a perfect match, upload a
photo of the real spine (book panel → *Cover & spine*).

Persian (and other right-to-left) books are bound on the right, so they are
mirrored: the front cover faces the other way on the shelf and the spine
lettering is turned accordingly. Persian text uses the Vazirmatn font.

## Import from Goodreads

1. goodreads.com → **My Books** → (left sidebar, *Tools*) **Import and export**
   → **Export Library**, then download the CSV.
2. In the app: **Import** → *Choose Goodreads CSV…* → pick which shelves to bring in.

Re-importing later is safe: books already in the library keep their place,
look and bookmarks; only status, dates and rating are refreshed.

## Data

Everything is saved in the browser (IndexedDB). **Export** downloads the whole
library, uploaded photos included, as one JSON file. Use it as a backup;
**Import → backup JSON** restores it.

## Putting it on a website

`npm run build` makes a static site in `dist/` that any host can serve (GitHub
Pages, Netlify, your own server). Visitors see `public/library.json`, so
before building, replace that file with your exported library. If the site
lives in a sub-folder, build with `npx vite build --base=/that-folder/`.
