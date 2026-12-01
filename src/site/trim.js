// trim-export's plan (SPEC §1.9). A static export of a Next site (next build with output: 'export' and trailingSlash)
// writes each page as a folder: its index.html, and the payload its client navigation and prefetching fetch, index.txt
// (the RSC payload) and __next.*.txt (its segments: __next._full.txt, __next._tree.txt, __next._index.txt, the
// layouts' and the page's own). Without those files a page still loads: a link into it fetches index.txt, gets a 404
// and loads the page as a new document, and a prefetch of it fails with a 404.
//
// This module reads the export and plans what goes: in each page folder under a route (a folder with an index.html,
// the route's own folder included), index.txt and every __next.*.txt, never anything at the export's root. It deletes
// nothing; src/cli/trim-export.js does.

import fs from 'node:fs';
import path from 'node:path';

/** Whether a file of a page folder, by its name, is one of Next's payload files: index.txt or __next.*.txt. */
export const isPayloadFile = (name) => name === 'index.txt' || /^__next\..+\.txt$/.test(name);

/**
 * A route's folders under the export: `/docs/api/` and `docs/api` → ['docs', 'api'], `/` → []. A route is a path of
 * the site without its base path, as the site's links write it after the base path. Null for no route: an empty one,
 * one with a `.` or `..` part (which could leave the export), a backslash or a NUL character.
 * @param {string} route
 * @returns {string[] | null}
 */
export function routeSegments(route) {
  if (typeof route !== 'string' || !route.trim() || /[\\\0]/.test(route)) return null;
  const parts = route.split('/').filter(Boolean);
  return parts.some((p) => p === '.' || p === '..') ? null : parts;
}

/** A route as the command line prints it: `/docs/api`, `/` for the export's root. */
export const routeText = (segments) => `/${segments.join('/')}`;

/**
 * The folder of a route in the export, or null when the export has none: each of its folders must be a folder, not a
 * symbolic link, so that nothing outside the export is planned.
 * @param {string} out the export's folder
 * @param {string[]} segments
 * @returns {string | null}
 */
export function routeFolder(out, segments) {
  let dir = path.resolve(out);
  for (const s of segments) {
    dir = path.join(dir, s);
    let st;
    try {
      st = fs.lstatSync(dir);
    } catch {
      return null;
    }
    if (!st.isDirectory()) return null;
  }
  return dir;
}

const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * The page folders under a folder (itself included, unless it is the export's root) and their payload files, in the
 * order of their paths; and the pages written as `name.html` files, as an export without trailingSlash writes them,
 * which have no page folder. Symbolic links are not followed.
 * @param {string} dir
 * @param {string} root the export's folder, whose own files are never planned
 * @param {{ pages: number, flat: number, files: Array<{ path: string, bytes: number }> }} found
 */
function walk(dir, root, found) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort(byName);
  if (dir !== root) {
    if (entries.some((e) => e.isFile() && e.name === 'index.html')) {
      found.pages++;
      for (const e of entries) {
        if (!e.isFile() || !isPayloadFile(e.name)) continue;
        const file = path.join(dir, e.name);
        found.files.push({ path: file, bytes: fs.lstatSync(file).size });
      }
    }
    found.flat += entries.filter((e) => e.isFile() && e.name !== 'index.html' && e.name.endsWith('.html')).length;
  }
  for (const e of entries) if (e.isDirectory()) walk(path.join(dir, e.name), root, found);
}

/**
 * @typedef {object} TrimFile
 * @property {string} path the file's absolute path
 * @property {number} bytes its size
 */

/**
 * @typedef {object} TrimRoute
 * @property {string} route the route as the command line prints it: `/docs/api`
 * @property {string[]} segments its folders under the export
 * @property {string | null} dir its folder in the export (absolute), or null when the export has none
 * @property {string} [within] the route given that covers it (equal to it, or a route above it): its files are planned
 *   there
 * @property {number} pages the page folders under it (with an index.html), the export's root left out
 * @property {TrimFile[]} files the payload files of those pages: index.txt and __next.*.txt
 * @property {number} bytes their sizes together
 * @property {number} flat the pages under it written as `name.html` (an export without trailingSlash), whose files
 *   are not planned
 */

/**
 * The plan of trim-export: for each route, its folder in the export (null when there is none) and, in each page folder
 * under it (a folder with an index.html, the route's own folder included, the export's root never), the payload files
 * with their sizes. A route equal to or under another route given is covered by it (`within`), so each file is planned
 * once. Reads the export and deletes nothing.
 * @param {string} out the export's folder
 * @param {string[]} routes the routes, without the base path (each one that routeSegments reads)
 * @returns {{ routes: TrimRoute[], pages: number, files: TrimFile[], bytes: number }}
 */
export function planTrim(out, routes) {
  const root = path.resolve(out);
  const items = routes.map((route) => {
    const segments = routeSegments(route);
    if (!segments) throw new TypeError(`not a route: ${JSON.stringify(route)}`);
    return { route: routeText(segments), segments, dir: routeFolder(root, segments), pages: 0, files: [], bytes: 0,
      flat: 0 };
  });
  const under = (inner, outer) => outer.segments.length <= inner.segments.length
    && outer.segments.every((s, i) => s === inner.segments[i]);
  for (const [i, r] of items.entries()) {
    if (!r.dir) continue;
    const by = items.find((o, j) => o.dir && j !== i && under(r, o) && (o.segments.length < r.segments.length || j < i));
    if (by) {
      r.within = by.route;
      continue;
    }
    walk(r.dir, root, r);
    r.bytes = r.files.reduce((n, f) => n + f.bytes, 0);
  }
  const planned = items.filter((r) => r.dir && !r.within);
  return {
    routes: items,
    pages: planned.reduce((n, r) => n + r.pages, 0),
    files: planned.flatMap((r) => r.files),
    bytes: planned.reduce((n, r) => n + r.bytes, 0),
  };
}
