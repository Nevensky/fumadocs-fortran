// The hpc page (SPEC §3.6): hpc.mdx, after the overview in the sidebar, which lists where the code uses each HPC
// feature. Per directive family (OpenMP, OpenACC, CUDA Fortran) the constructs and the entities that use them; the
// MPI, BLAS, LAPACK and ScaLAPACK routines called (and OpenMP's and OpenACC's), each with its card, LAPACK's and BLAS's
// with their precision family, and their callers; the project's wrappers of a library (hpc.wrappers) and theirs; the
// HPC modules used and include 'mpif.h'; the coarray users. pages.js finds the uses, with the pages' final URLs, and
// this file gathers and writes them. Pure: no I/O.

import { attr, escapeText, inlineCode, yamlString } from './mdx.js';

/** The page's sections, in order: their key and title. */
export const HPC_SECTIONS = Object.freeze([
  ['omp', 'OpenMP'], ['acc', 'OpenACC'], ['cuda', 'CUDA Fortran'], ['mpi', 'MPI'], ['blas', 'BLAS'],
  ['lapack', 'LAPACK'], ['scalapack', 'ScaLAPACK'], ['coarray', 'Coarrays'],
]);

/** The page's slug and title. */
export const HPC_SLUG = 'hpc';
export const HPC_TITLE = 'HPC';

// the order of the kinds of item within a section
const KINDS = ['directive', 'routine', 'wrapper', 'module', 'include', 'user'];

/**
 * @typedef {object} HpcUse one use of an HPC feature, as pages.js finds it
 * @property {string} section a key of HPC_SECTIONS
 * @property {'directive'|'routine'|'wrapper'|'module'|'include'|'user'} kind a directive's construct, a library routine
 *   called, a project's wrapper of the library called (hpc.wrappers), a module used, an include line, or (coarrays) the
 *   user alone
 * @property {string} label what the item shows as code: `!$omp parallel do`, `dgesv`, `use mpi_f08`; '' for `user`
 * @property {{ href?: string, title?: string, detail?: string, note?: string } | null} [card] the item's card (a
 *   FortranRef around its code), or null
 * @property {string} [href] where the item links, without a card (a wrapper's heading)
 * @property {string} [family] a BLAS or LAPACK routine's family line (`?gesv: s [d] c z; ds zc`)
 * @property {string} [aside] a few words after the item: `wrapper`, `deprecated: use mpi_f08`
 * @property {{ name: string, url: string, qualifier?: string }} user the entity that uses it, at its heading or page;
 *   `qualifier` tells the copies of a name several units of one kind share apart (its folder: `name · folder`), and
 *   the entities inside them (`refine` · solvers)
 * @property {string} [cond] the cpp condition the use stands under, as the pages write one (USE_MPI), or ''
 */

/**
 * The page's sections from the uses: the sections that have any, in HPC_SECTIONS' order; in each, its items by kind
 * (directives, routines, wrappers, modules, includes) and then by their code, without regard to case; each item's
 * users once, in the order the uses come, with the condition all of a user's uses of it stand under (none when they
 * differ or one has none).
 * @param {HpcUse[]} uses
 * @returns {Array<{ key: string, title: string, items: Array<{ kind: string, label: string, card: object | null,
 *   href?: string, family?: string, aside?: string, users: Array<{ name: string, url: string, qualifier?: string,
 *   cond: string }> }> }>}
 */
export function hpcSections(uses) {
  const sections = new Map();
  for (const u of uses) {
    if (!u?.user?.url) continue;
    if (!sections.has(u.section)) sections.set(u.section, new Map());
    const items = sections.get(u.section);
    const key = `${u.kind}\0${u.label.toLowerCase()}`;
    if (!items.has(key)) {
      items.set(key, { kind: u.kind, label: u.label, card: u.card ?? null, href: u.href, family: u.family,
        aside: u.aside, users: new Map() });
    }
    const item = items.get(key);
    const ukey = `${u.user.url}\0${u.user.name}`;
    if (!item.users.has(ukey)) {
      item.users.set(ukey, { name: u.user.name, url: u.user.url, qualifier: u.user.qualifier, conds: new Set() });
    }
    item.users.get(ukey).conds.add(u.cond ?? '');
  }
  const out = [];
  for (const [key, title] of HPC_SECTIONS) {
    const items = sections.get(key);
    if (!items) continue;
    const list = [...items.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)
      || a.label.toLowerCase().localeCompare(b.label.toLowerCase()) || a.label.localeCompare(b.label))
      .map((item) => ({
        ...item,
        users: [...item.users.values()].map(({ name, url, qualifier, conds }) => ({
          name, url, ...(qualifier ? { qualifier } : {}), cond: conds.size === 1 && !conds.has('') ? [...conds][0] : '',
        })),
      }));
    out.push({ key, title, items: list });
  }
  return out;
}

/** A card around a name's code, as the "Calls:" lines write one; the code alone without a card. */
function refOf(card, code) {
  if (!card) return code;
  return `<FortranRef${attr('href', card.href)}${attr('title', card.title)}${attr('detail', card.detail)}`
    + `${attr('note', card.note)}>${code}</FortranRef>`;
}

/**
 * A user's link, and its condition: [`norm2_parallel`](…#norm2_parallel) when USE_MPI; a copy of a shared name with its
 * qualifier, [`driver` · tests](…).
 */
const userText = (u) => `[${inlineCode(u.name)}${u.qualifier ? ` · ${escapeText(u.qualifier, { links: false })}` : ''}]`
  + `(${u.url})${u.cond ? ` when ${escapeText(u.cond)}` : ''}`;

/** An item's line in its section's list. */
function itemLine(item) {
  const users = item.users.map(userText).join(', ');
  if (item.kind === 'user') return `- ${users}`;
  const code = inlineCode(item.label);
  const head = item.href ? `[${code}](${item.href})` : refOf(item.card, code);
  const more = [item.family && inlineCode(item.family), item.aside && escapeText(item.aside, { links: false })]
    .filter(Boolean);
  return `- ${head}${more.length ? ` (${more.join('; ')})` : ''}: ${users}`;
}

/** `a, b and c`. */
const andList = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list.join(''));

/**
 * The hpc page as a draft for pages.js, or null when the code uses no HPC feature: `hpc.mdx` at `<base>/hpc`, titled
 * HPC, its description naming the sections it has; under each section's `##` heading a list, an item a line: its code
 * (in its card), a BLAS or LAPACK routine's family line, then who uses it, each linked to its heading or page. Its
 * front matter's `fortran` has the search level only, as the overview's: it is no unit's page.
 * @param {HpcUse[]} uses
 * @param {{ base: string }} options base: the output folder's URL
 * @returns {{ path: string, url: string, title: string, description: string, front: (level: string) => string,
 *   mdx: string } | null}
 */
export function hpcPage(uses, { base }) {
  const sections = hpcSections(uses);
  if (!sections.length) return null;
  const description = `Where the code uses ${andList(sections.map((s) => s.title.replace(/^Coarrays$/, 'coarrays')))}.`;
  const body = sections.map((s) => `## ${s.title}\n\n${s.items.map(itemLine).join('\n')}`).join('\n\n');
  return {
    path: `${HPC_SLUG}.mdx`,
    url: `${base}/${HPC_SLUG}`,
    title: HPC_TITLE,
    description,
    front: (level) => `---\ntitle: ${yamlString(HPC_TITLE)}\ndescription: ${yamlString(description)}\n`
      + `fortran:\n  search: ${yamlString(level)}\n---\n`,
    mdx: `{/* Generated by fumadocs-fortran. Do not edit. */}\n\n${body}\n`,
  };
}
