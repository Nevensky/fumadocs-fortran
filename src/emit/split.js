// The page budget and the split (SPEC §1.1): a unit's page, or a page of external procedures, whose MDX is over the
// budget becomes a folder of an index page, at the page's URL, and part pages, each holding a run of its headed
// entities; a page of one entity stays whole. This file holds the pure part of it: the budget an option gives, which
// pages split, the packing of the entities' sections into parts, the rule for slugs (the units' and the parts'), the
// parts' titles and the index's summaries. pages.js renders the sections, measures the pages and writes the index and
// part pages. Pure: no I/O, and no model.

/** The default page budget: 262,144 bytes (256 KiB) of MDX, about 6 MB of HTML on a fumadocs site. */
export const MAX_BYTES = 262_144;

/**
 * What a part keeps free for what its page holds besides its entities' sections and their lines in the front matter's
 * `toc`: the front matter's title, description and other keys, the banner, the "Part of" line and the `##` headings.
 * The entities are packed up to `maxBytes - RESERVE`.
 */
export const RESERVE = 2048;

/** The most passes that render a reference's pages: the whole pages, the parts, and up to three packings again. */
export const MAX_PASSES = 5;

/** Over this many entities, an index page's tables leave out the Summary column. */
export const SUMMARY_LIMIT = 2000;

/** The most code points of an index row's summary, the ellipsis included. */
export const SUMMARY_LENGTH = 160;

/**
 * The page budget `PageOptions.split` gives: its `maxBytes` (default 262,144), or null for `false` (never split).
 * `true` and `undefined` take the default. Throws a TypeError for anything else.
 * @param {unknown} split
 * @returns {number | null}
 */
export function budgetOf(split) {
  if (split === false) return null;
  if (split === undefined || split === true) return MAX_BYTES;
  if (!split || typeof split !== 'object' || Array.isArray(split)) {
    throw new TypeError(`split takes false or { maxBytes }, not ${JSON.stringify(split)}`);
  }
  const { maxBytes = MAX_BYTES } = /** @type {{ maxBytes?: unknown }} */ (split);
  if (!Number.isInteger(maxBytes) || /** @type {number} */ (maxBytes) <= 0) {
    throw new TypeError(`split.maxBytes takes a number of bytes, not ${JSON.stringify(maxBytes)}`);
  }
  return /** @type {number} */ (maxBytes);
}

/**
 * Whether a whole page splits: when its MDX is over the budget and it holds two entities or more. A page of one entity
 * stays whole, as a part of one entity is never split again: no split makes it smaller, and an index page of one row
 * would cost a click. Such a page is reported (page-over-budget) as such a part is. With no budget (null) nothing
 * splits.
 * @param {number} entities the headed entities the page holds
 * @param {number} size the page's bytes of MDX
 * @param {number | null} budget budgetOf's
 */
export function splits(entities, size, budget) {
  return budget !== null && entities > 1 && size > budget;
}

/**
 * Packs items, in their order, into parts of at most `capacity` (the sum of their sizes), greedily: an item joins the
 * part before it when it still fits, else it starts a part. An item over `capacity` has a part of its own.
 * @param {number[]} sizes
 * @param {number} capacity
 * @returns {number[][]} each part's items, by their index in `sizes`
 */
export function pack(sizes, capacity) {
  const parts = [];
  let part = null;
  let used = 0;
  sizes.forEach((n, i) => {
    if (part && used + n <= capacity) {
      part.push(i);
      used += n;
    } else {
      part = [i];
      parts.push(part);
      used = n;
    }
  });
  return parts;
}

/**
 * The slugs of a folder's pages, as fumadocs-fortran names them: a name in lower case, its other characters runs of
 * `-`; the second of a name takes its kind (`miniweather-program`), the later ones a number after that, behind an
 * underscore (`miniweather-program_2`), never one number after another. A slug that has its kind already takes only the
 * number. `index`, the folder's own page, takes its kind first (`module-index`), and a name that ends in `-<digits>`
 * takes its kind too (`fft-2-procedures`): fumadocs' search gives a page's records the ids `<url>-0`, `<url>-1`, …, so
 * such a page could share its id with another page's record, and the site's build would stop. An empty name is named
 * by its kind.
 * @param {Set<string>} [used] the slugs the folder has already
 * @returns {(name: string, kind: string) => string} gives each slug once
 */
export function slugger(used = new Set()) {
  return (name, kind) => {
    let s = (name || kind).toLowerCase().replace(/[^a-z0-9_]+/g, '-');
    if (s === 'index') s = `${kind}-index`;
    else if ((used.has(s) || /-\d+$/.test(s)) && s !== kind) s = `${s}-${kind}`;
    const base = s;
    for (let k = 2; used.has(s); k++) s = `${base}_${k}`;
    used.add(s);
    return s;
  };
}

/**
 * A part page's range, `<first> to <last>`, or the name alone for a part of one entity (or of entities that share
 * their names).
 * @param {string} first
 * @param {string} last
 * @param {number} count the entities on the part
 */
export function rangeOf(first, last, count) {
  return count > 1 && first !== last ? `${first} to ${last}` : first;
}

/**
 * At most `max` code points of a plain text, the ellipsis included: cut at a word when one ends in its second half,
 * with `…` after it. White space is one blank.
 * @param {string} text
 * @param {number} [max]
 */
export function clipText(text, max = SUMMARY_LENGTH) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  const cps = Array.from(s);
  if (cps.length <= max) return s;
  const cut = cps.slice(0, Math.max(0, max - 1)).join('');
  const sp = cut.lastIndexOf(' ');
  return `${(sp > cut.length / 2 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}
