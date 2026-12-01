#!/usr/bin/env node
// Whether a split kept every anchor (SPEC §1.1): every #anchor of the pages of the first folder, a reference generated
// whole (`--split none`), must be on the page of the same URL in the second, the same reference generated split: as a
// heading's anchor (a page that did not split, or a section heading of an index page) or as an element's id (an index
// page's row); and an index page's row must link to a heading of that anchor on its part. What is missing is printed,
// a line each, then a count.
//
//   node scripts/scale/compare-anchors.mjs <unsplit dir> <split dir>
//
// A page is an .mdx file, named by its path in its folder without .mdx (an index.mdx by its folder's path). A
// heading's anchor is its explicit one, `### name [#anchor]`, else the slug of its text, as fumadocs makes it. Exit 0:
// every anchor found; 1: one missing; 2: a mistake on the command line, or no such folder.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FRONT = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}#{1,6}[ \t]+(.*?)[ \t]*$/;
const HEADING_ID = /[ \t]*\[#([^\]\s]+)\]$/;
// an element's id, as the generator writes it: <span id="anchor" />
const ELEMENT_ID = /<[A-Za-z][\w.:-]*(?:\s[^<>]*?)?\sid="([^"]*)"/g;
// an index row: the old anchor's span, then the link to the entity on its part
const INDEX_ROW = /^\|\s*<span id="([^"]*)" \/>\[[^\]]*\]\(([^)\s]*)\)/;

/**
 * A heading's slug as fumadocs makes it (github-slugger): its text in lower case, without punctuation, each blank a
 * `-`; a slug the page has already gets `-1`, then `-2`, and so on.
 */
function slugger() {
  const occurrences = new Map();
  return (text) => {
    const original = text.replace(/`([^`]*)`/g, '$1').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
      .replace(/ /g, '-');
    let slug = original;
    while (occurrences.has(slug)) {
      occurrences.set(original, occurrences.get(original) + 1);
      slug = `${original}-${occurrences.get(original)}`;
    }
    occurrences.set(slug, 0);
    return slug;
  };
}

/**
 * The anchors of a page's MDX, outside code blocks: its headings' and its elements' ids; and its index rows, each the
 * id of its span and the URL its link goes to.
 * @param {string} text
 * @returns {{ anchors: Set<string>, rows: Array<{ id: string, href: string }> }}
 */
export function pageAnchors(text) {
  const anchors = new Set();
  const rows = [];
  const slug = slugger();
  let fence = null;
  for (const line of String(text).replace(FRONT, '').split(/\r?\n/)) {
    if (fence) {
      if (fence.test(line)) fence = null;
      continue;
    }
    const f = FENCE.exec(line);
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = new RegExp(`^ {0,3}\\${f[1][0]}{${f[1].length},}[ \\t]*$`);
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      const id = HEADING_ID.exec(h[1]);
      anchors.add(id ? id[1] : slug(h[1]));
      continue;
    }
    for (const m of line.matchAll(ELEMENT_ID)) anchors.add(m[1]);
    const row = INDEX_ROW.exec(line);
    if (row) rows.push({ id: row[1], href: row[2] });
  }
  return { anchors, rows };
}

/**
 * The pages of a folder, by their path in it without .mdx (`a/index.mdx` is `a`, the top `index.mdx` is ''), each
 * with pageAnchors' anchors and rows. Dot files and symbolic links are left out.
 * @param {string} dir
 * @returns {Map<string, { anchors: Set<string>, rows: Array<{ id: string, href: string }> }>}
 */
export function readPages(dir) {
  const pages = new Map();
  const visit = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const sub = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) visit(sub);
      else if (e.isFile() && e.name.endsWith('.mdx')) {
        const url = sub.slice(0, -4).replace(/(?:^|\/)index$/, '');
        pages.set(url, pageAnchors(fs.readFileSync(path.join(dir, sub), 'utf8')));
      }
    }
  };
  visit('');
  return pages;
}

/**
 * Every anchor of `whole`'s pages looked for in `split`'s (readPages' maps): on the page of the same URL, and, for an
 * index row, as a heading on the part it links to. Each problem is a line: `<url>#<anchor>: …`.
 * @returns {{ problems: string[], pages: number, anchors: number }}
 */
export function compareAnchors(whole, split) {
  const problems = [];
  let anchors = 0;
  const shown = (url, id) => `${url || '(top)'}#${id}`;
  for (const [url, page] of whole) {
    const there = split.get(url);
    for (const id of page.anchors) {
      anchors++;
      if (!there) problems.push(`${shown(url, id)}: the split folder has no page ${url || 'index'}`);
      else if (!there.anchors.has(id)) problems.push(`${shown(url, id)}: no such anchor on the split folder's page`);
    }
    // an index row: its link goes to the part, a page of the folder, whose heading has the anchor
    for (const row of there?.rows ?? []) {
      const [where, hash = ''] = row.href.split('#');
      const at = where.lastIndexOf(`/${url}/`);
      const part = at >= 0 && url ? `${url}/${where.slice(at + url.length + 2)}` : null;
      if (!part || !split.has(part)) problems.push(`${shown(url, row.id)}: its row links to ${row.href}, no page of the split folder`);
      else if (hash !== row.id || !split.get(part).anchors.has(hash)) {
        problems.push(`${shown(url, row.id)}: its row links to ${row.href}, which has no heading ${row.id}`);
      }
    }
  }
  return { problems, pages: whole.size, anchors };
}

const USAGE = 'usage: node scripts/scale/compare-anchors.mjs <unsplit dir> <split dir>';

/**
 * Runs the comparison: exit 0 when every anchor is found, 1 when one is missing, 2 for a mistake on the command line or
 * no such folder.
 * @param {string[]} argv the arguments after the script
 * @param {{ cwd?: string, stdout?: { write(s: string): unknown }, stderr?: { write(s: string): unknown } }} [io]
 * @returns {number}
 */
export function main(argv, { cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr } = {}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  const unknown = argv.find((a) => a.startsWith('-') && a !== '-');
  if (unknown || argv.length !== 2) {
    stderr.write(`compare-anchors: ${unknown ? `unknown option ${unknown}` : 'two folders are needed'}\n${USAGE}\n`);
    return 2;
  }
  const dirs = argv.map((d) => path.resolve(cwd, d));
  for (const [k, dir] of dirs.entries()) {
    let isFolder = false;
    try {
      isFolder = fs.statSync(dir).isDirectory();
    } catch {
      // no such folder
    }
    if (!isFolder) {
      stderr.write(`compare-anchors: no folder ${argv[k]}\n`);
      return 2;
    }
  }
  const { problems, pages, anchors } = compareAnchors(readPages(dirs[0]), readPages(dirs[1]));
  for (const p of problems) stdout.write(`${p}\n`);
  const n = (x) => x.toLocaleString('en-GB');
  if (problems.length) {
    stdout.write(`compare-anchors: ${n(problems.length)} ${problems.length === 1 ? 'problem' : 'problems'} among the `
      + `${n(anchors)} anchors of ${n(pages)} pages\n`);
    return 1;
  }
  stdout.write(`compare-anchors: all ${n(anchors)} anchors of ${n(pages)} pages found\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
