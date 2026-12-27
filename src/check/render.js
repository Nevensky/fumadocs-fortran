// Rendering the generated pages as a Fumadocs site's build renders them, without the site (SPEC §2.5): each page is
// compiled and evaluated with @mdx-js/mdx, with remark-gfm, which the index tables need, and with remark-math where the
// site has it, which the maths needs, and rendered with react-dom/server, with fortranComponents and stand-ins for
// fumadocs-ui's Callout, Cards and Card and for Mermaid, which each ```mermaid block becomes, as fumadocs-core's
// remarkMdxMermaid makes it. Every package comes from the site's folder, the nearest one with a package.json above the
// output folder, as the site imports them: in Get started's layout the working folder is the project's top folder,
// which has none of them. Where the site has no @mdx-js/mdx or remark-gfm of its own, they are Fumadocs'. The
// components are the site's own fumadocs-fortran/react, or this package's where the site has none.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { remarkMermaid } from '../../remark/mermaid.js';
import { codeSpans, fenceOf } from '../docs/markdown.js';

/** What rendering imports from the site's folder, each with the package that has it. */
const NEEDED = [['react', 'react'], ['react/jsx-runtime', 'react'], ['react-dom/server', 'react-dom'],
  ['@mdx-js/mdx', '@mdx-js/mdx'], ['remark-gfm', 'remark-gfm']];

/**
 * Those of them that are dependencies of FUMADOCS, so that a site need not name them in its package.json: pnpm and Yarn
 * then keep them where only FUMADOCS find them.
 */
const THROUGH_FUMADOCS = ['@mdx-js/mdx', 'remark-gfm'];
const FUMADOCS = ['fumadocs-mdx', 'fumadocs-core'];

/** This package's components, for a site that does not have the package. */
const OWN_COMPONENTS = fileURLToPath(new URL('../../react/index.js', import.meta.url));

/** The first line of an error's message, or of anything else as text. */
const firstLine = (x) => String(x?.message ?? x ?? '').split('\n')[0].trim();

/** `a`, `a and b`, `a, b and c`. */
const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(''));

/**
 * Pages cannot be rendered from a folder: `missing` names the packages that cannot be found from it (`dir`); without
 * any, the message says what cannot be imported.
 */
export class RenderSetupError extends Error {
  /**
   * @param {string} message
   * @param {{ dir: string, missing?: string[] }} where
   */
  constructor(message, { dir, missing = [] }) {
    super(message);
    this.name = 'RenderSetupError';
    this.code = 'render-setup';
    this.dir = dir;
    this.missing = missing;
  }
}

/**
 * The site's folder: the nearest folder at or above `dir` that holds a package.json; null when there is none.
 * @param {string} dir the output folder, which need not exist yet
 */
export function siteFolder(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    try {
      if (fs.statSync(path.join(d, 'package.json')).isFile()) return d;
    } catch {
      // none here
    }
    if (path.dirname(d) === d) return null;
  }
}

/**
 * A page without its front matter, which fumadocs reads apart: its lines are left blank, so that the line of an error
 * in the body is the line in the file.
 * @param {string} text
 */
export function bodyOf(text) {
  const front = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return front ? front[0].replace(/[^\n]/g, '') + text.slice(front[0].length) : text;
}

/**
 * Whether a page holds maths, as the generator writes it for remark-math: a $ that no backslash escapes, in the body's
 * prose, outside fenced code, inline code and JSX tags (whose attributes may hold one).
 * @param {string} text
 */
export function holdsMaths(text) {
  let fence = null;
  for (const line of bodyOf(text).split(/\r?\n/)) {
    if (fence) {
      if (fence.close.test(line)) fence = null;
      continue;
    }
    fence = fenceOf(line);
    if (fence) continue;
    let prose = line;
    for (const [from, to] of codeSpans(line).reverse()) prose = prose.slice(0, from) + prose.slice(to);
    prose = prose.replace(/<\/?[A-Za-z][^<>]*>/g, '');
    if (/(?:^|[^\\])(?:\\\\)*\$/.test(prose)) return true;
  }
  return false;
}

/**
 * What stopped a page, to write after its path: `:LINE:COLUMN: MESSAGE` when the error has a place in the page (MDX's
 * own errors), else `: MESSAGE`, its kind first unless it is a plain Error (`ReferenceError: x is not defined`). The
 * message's first line, and its cause's first line, which says what the parser met (MDX's "Could not parse expression
 * with acorn"), in brackets.
 * @param {unknown} error
 */
export function failureText(error) {
  const e = /** @type {any} */ (error);
  const place = Number.isInteger(e?.line) ? `:${e.line}:${e.column ?? 1}` : '';
  // a VFileMessage's name is its place; another error's name is its kind
  const kind = typeof e?.reason !== 'string' && typeof e?.name === 'string' && e.name && e.name !== 'Error'
    ? `${e.name}: ` : '';
  const text = typeof e?.reason === 'string' ? firstLine(e.reason) : firstLine(e);
  const cause = e?.cause?.message ? ` (${firstLine(e.cause)})` : '';
  return `${place}: ${kind}${text}${cause}`;
}

/** A file imported by its path: an ES module, or CommonJS, whose module.exports is its default export. */
const importFile = (file) => import(pathToFileURL(file).href);

/** A file's real path, through symbolic links; the path itself when it cannot be read. */
function real(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
}

/**
 * Stand-ins for the components a site's MDX has from fumadocs-ui and the generated pages use, Callout, Cards and Card,
 * and for Mermaid, which draws a diagram with Pele where a site has it: each writes its props and children as plain
 * HTML.
 * @param {Function} h React's createElement
 */
function standIns(h) {
  return {
    Callout: ({ type, title, children }) => h('div', { role: 'note', 'data-callout': type ?? 'info' },
      title ? h('p', null, title) : null, children),
    Cards: ({ children }) => h('div', { 'data-cards': '' }, children),
    Card: ({ title, description, href, children }) => h(href ? 'a' : 'div', { 'data-card': '', href },
      h('h3', null, title), description ? h('p', null, description) : null, children),
    Mermaid: ({ chart }) => h('pre', { 'data-mermaid': '' }, String(chart ?? '')),
  };
}

/**
 * Runs `fn` with console.error and console.warn silent: React's development build warns there about what its
 * production build, which a site's build runs, does not check.
 */
function quietly(fn) {
  const { error, warn } = console;
  console.error = () => {};
  console.warn = () => {};
  try {
    return fn();
  } finally {
    console.error = error;
    console.warn = warn;
  }
}

/**
 * Loads what renders the pages, from a folder: React, react-dom/server, @mdx-js/mdx and remark-gfm, which it needs;
 * remark-math, which it takes where it is there; and the components, the folder's fumadocs-fortran/react, else this
 * package's. Where the folder itself has no @mdx-js/mdx or remark-gfm, they are Fumadocs'. Throws a RenderSetupError
 * naming the packages it needs that cannot be found from there, or when one cannot be imported, or when the components
 * would import another copy of React than the folder's.
 * @param {string} dir the folder to import from: the site's (siteFolder), or the output folder where there is none
 * @returns {Promise<{ math: boolean, render: (page: { path: string, mdx: string }) => Promise<string> }>} `math`:
 *   whether remark-math is there; `render` compiles, evaluates and renders a page (its absolute `path` and its text)
 *   and returns its HTML, or throws what stopped it
 */
export async function loadRenderer(dir) {
  const need = createRequire(path.join(path.resolve(dir), 'package.json'));
  const resolve = (spec, from) => {
    try {
      return from.resolve(spec);
    } catch {
      return null;
    }
  };
  const fumadocs = FUMADOCS.map((name) => resolve(`${name}/package.json`, need)).filter(Boolean)
    .map((file) => createRequire(file));
  const find = (spec) => {
    for (const from of THROUGH_FUMADOCS.includes(spec) ? [need, ...fumadocs] : [need]) {
      const file = resolve(spec, from);
      if (file) return file;
    }
    return null;
  };
  const missing = [...new Set(NEEDED.filter(([spec]) => !find(spec)).map(([, pkg]) => pkg))];
  if (missing.length) throw new RenderSetupError(`${and(missing)} cannot be found from ${dir}`, { dir, missing });

  // the components' hooks (useId) run in the renderer's React, so they must import the site's
  const componentsFile = find('fumadocs-fortran/react') ?? OWN_COMPONENTS;
  let theirs = null;
  try {
    theirs = real(createRequire(componentsFile).resolve('react'));
  } catch {
    throw new RenderSetupError(`fumadocs-fortran's components (${componentsFile}) cannot import react`, { dir });
  }
  const ours = real(find('react'));
  if (theirs !== ours) {
    throw new RenderSetupError(`fumadocs-fortran's components (${componentsFile}) import another copy of React `
      + `(${theirs}) than ${dir} has (${ours}): a page renders with one`, { dir });
  }

  const load = async (spec, how) => {
    try {
      return await how();
    } catch (e) {
      throw new RenderSetupError(`cannot import ${spec} from ${dir}: ${firstLine(e)}`, { dir });
    }
  };
  const React = await load('react', () => need('react'));
  const runtime = await load('react/jsx-runtime', () => need('react/jsx-runtime'));
  const server = await load('react-dom/server', () => need('react-dom/server'));
  const mdx = await load('@mdx-js/mdx', () => importFile(find('@mdx-js/mdx')));
  const gfm = (await load('remark-gfm', () => importFile(find('remark-gfm')))).default;
  const mathFile = find('remark-math');
  const math = mathFile ? (await load('remark-math', () => importFile(mathFile))).default : null;
  const { fortranComponents } = await load('fumadocs-fortran/react', () => importFile(componentsFile));
  const toHtml = server.renderToStaticMarkup ?? server.default?.renderToStaticMarkup;
  const h = React.createElement;

  const processor = mdx.createProcessor({
    remarkPlugins: [gfm, ...(math ? [math] : []), remarkMermaid],
    outputFormat: 'function-body',
    development: false,
  });
  const components = { ...standIns(h), ...fortranComponents };
  const { Fragment, jsx, jsxs } = runtime;
  return {
    math: math !== null,
    async render(page) {
      const code = String(await processor.process({ value: bodyOf(page.mdx), path: page.path }));
      const { default: Content } = await mdx.run(code, { Fragment, jsx, jsxs, baseUrl: pathToFileURL(page.path).href });
      return quietly(() => toHtml(h(Content, { components })));
    },
  };
}
