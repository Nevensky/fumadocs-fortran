// Lists the passages that two hand-written pages share word for word: runs of shingles of eight words (DOCS-PLAN §8,
// Batch C), a mechanical check of one home per fact (C2), which builders who write pages in parallel cannot make. It
// reads every page under docs/content/docs but the generated ones (the showcases' references and sources page) and the
// two that only include a file (changelog.mdx and contributing.mdx), and the README, docs/README.md and
// docs/CONTRIBUTING.md: their prose as check-docs counts it (paragraphs, list items, headings, deep dives, callouts),
// each cell of their tables, and, with --code, their code blocks. Words are compared in lower case, without the
// punctuation around them, and a shingle never runs from one paragraph, cell or block into the next. A passage is
// printed once for each two files that share it, the longest first, with the line where each has it; then the partials
// that two or more pages include.
//
//   node docs/scripts/report-repeats.mjs [--size N] [--code] [--words] [--json] [repository root]
//
// --size N  shingles of N words (8)
// --code    code blocks count too
// --words   then each file's prose words against its budget (DOCS-PLAN §3.1), counted as check-docs counts them
// --json    the report as JSON: { files, size, passages, includes, words }
//
// It needs no packages and exits 0: a repeat is for an editor to judge (a step a guide and its complete rules both
// name, a message quoted where it is fixed), not a failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUDGETS, SHARED_BUDGETS, generated, pagesUnder, proseOf, proseWords, scan } from './check-docs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CONTENT = 'docs/content/docs';
/** The pages that only include a file: the changelog records each release as written; the guide is read as itself. */
const WRAPPERS = new Set(['changelog.mdx', 'contributing.mdx']);
/** The files outside content/docs that the docs' editorial read covers. */
export const FILES = ['README.md', 'docs/README.md', 'docs/CONTRIBUTING.md'];
const INCLUDE = /^\s*<include\b[^>]*>([^<>]+?)(?:#[^<]*)?<\/include>\s*$/;

/** The hand-written files, as paths from the repository's top folder. */
export function handWritten(root = ROOT) {
  const pages = pagesUnder(path.join(root, CONTENT)).filter((p) => !generated(p) && !WRAPPERS.has(p));
  return [...pages.map((p) => `${CONTENT}/${p}`), ...FILES.filter((f) => fs.existsSync(path.join(root, f)))];
}

/** A word as the shingles compare it: lower case, without the punctuation around it. */
const norm = (w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/**
 * The blocks of a page whose words the shingles run over: each paragraph, list item and heading of its prose, each
 * cell of its tables and, with `code`, each code block. A block is a list of words, each { w, n, line }: the word as
 * written, as compared, and its line.
 */
export function blocksOf(text, { code = false } = {}) {
  const { lines } = proseOf(text, { tables: true });
  const raw = text.split('\n');
  const blocks = [];
  const words = (s, line) => proseWords(s).map((w) => ({ w, n: norm(w), line })).filter((x) => x.n);
  let para = null;
  lines.forEach((l, k) => {
    const t = l.trim();
    if (!t) {
      para = null;
      return;
    }
    if (/^\s*\|/.test(raw[k])) {
      para = null;
      for (const cell of l.split(/(?<!\\)\|/)) blocks.push(words(cell, k + 1));
      return;
    }
    if (/^#{1,6}\s/.test(t)) {
      para = null;
      blocks.push(words(l, k + 1));
      return;
    }
    if (!para || /^([-*+]|\d+\.)\s/.test(t)) {
      para = [];
      blocks.push(para);
    }
    para.push(...words(l, k + 1));
  });
  if (code) {
    let block = null;
    for (const { line, n, fence } of scan(text)) {
      if (fence === 'open') blocks.push(block = []);
      else if (fence === 'in' && block) {
        block.push(...line.split(/\s+/).map((w) => ({ w, n: norm(w), line: n })).filter((x) => x.n));
      } else block = null;
    }
  }
  return blocks.filter((b) => b.length);
}

/**
 * The passages that two files share: for each two of `docs` ({ rel, blocks }), the runs of shingles of `size` words
 * that both have, each as { words, text, a: { file, line }, b: { file, line } }, b's line where it first has the run's
 * first shingle; the longest first.
 */
export function repeats(docs, { size = 8 } = {}) {
  const key = (block, i) => block.slice(i, i + size).map((x) => x.n).join(' ');
  // each file's shingles, with the line where each first starts
  const index = docs.map(({ blocks }) => {
    const m = new Map();
    for (const b of blocks) for (let i = 0; i + size <= b.length; i++) if (!m.has(key(b, i))) m.set(key(b, i), b[i].line);
    return m;
  });
  const out = [];
  for (let a = 0; a < docs.length; a++) {
    for (let b = a + 1; b < docs.length; b++) {
      for (const block of docs[a].blocks) {
        let run = null;
        const flush = () => {
          if (run) {
            const ws = block.slice(run.from, run.to);
            out.push({ words: ws.length, text: ws.map((x) => x.w).join(' '), a: run.a, b: run.b });
          }
          run = null;
        };
        for (let i = 0; i + size <= block.length; i++) {
          const at = index[b].get(key(block, i));
          if (at === undefined) flush();
          else if (run) run.to = i + size;
          else {
            run = { from: i, to: i + size, a: { file: docs[a].rel, line: block[i].line }, b: { file: docs[b].rel, line: at } };
          }
        }
        flush();
      }
    }
  }
  return out.sort((x, y) => y.words - x.words || x.a.file.localeCompare(y.a.file) || x.a.line - y.a.line);
}

/** The partials that two or more files include: { file, by: ['page:line', …] }, by the path from the top folder. */
export function sharedIncludes(root, files) {
  const by = new Map();
  for (const rel of files) {
    scan(fs.readFileSync(path.join(root, rel), 'utf8')).forEach(({ line, n, fence }) => {
      const m = fence ? null : INCLUDE.exec(line);
      if (!m) return;
      const target = path.relative(root, path.resolve(path.dirname(path.join(root, rel)), m[1].trim()))
        .split(path.sep).join('/');
      by.set(target, [...(by.get(target) ?? []), `${rel}:${n}`]);
    });
  }
  return [...by].filter(([, at]) => new Set(at.map((w) => w.replace(/:\d+$/, ''))).size > 1)
    .map(([file, at]) => ({ file, by: at }));
}

/** Each file's prose words and deep dives' words, with its budget (DOCS-PLAN §3.1) where it has one. */
export function wordsOf(root, files) {
  const count = (ls) => ls.reduce((n, l) => n + proseWords(l).length, 0);
  const rows = files.map((rel) => {
    const key = rel.startsWith(`${CONTENT}/`) ? rel.slice(CONTENT.length + 1) : rel;
    const { lines, deep } = proseOf(fs.readFileSync(path.join(root, rel), 'utf8'));
    return { file: rel, words: count(lines), deep: count(deep), budget: BUDGETS[key] ?? null, key };
  });
  for (const group of SHARED_BUDGETS) {
    const words = rows.filter((r) => group.pages.includes(r.key)).reduce((n, r) => n + r.words, 0);
    rows.push({ file: group.name, words, deep: 0, budget: group.budget, key: null });
  }
  return rows.map(({ key, ...r }) => r);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(name);
  const sizeAt = args.indexOf('--size');
  const size = sizeAt >= 0 ? Number(args[sizeAt + 1]) : 8;
  if (!Number.isInteger(size) || size < 2) {
    console.error('report-repeats: --size takes a whole number of words, 2 or more');
    process.exit(2);
  }
  const rootArg = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--size');
  const root = path.resolve(rootArg ?? ROOT);
  const files = handWritten(root);
  const docs = files.map((rel) => ({ rel, blocks: blocksOf(fs.readFileSync(path.join(root, rel), 'utf8'),
    { code: flag('--code') }) }));
  const passages = repeats(docs, { size });
  const includes = sharedIncludes(root, files);
  const words = flag('--words') ? wordsOf(root, files) : null;
  if (flag('--json')) {
    console.log(JSON.stringify({ files, size, passages, includes, words }, null, 2));
    process.exit(0);
  }
  const short = (rel) => rel.replace(`${CONTENT}/`, '');
  console.log(`report-repeats: ${files.length} files (pages under ${CONTENT}, and ${FILES.join(', ')}); `
    + `${passages.length} passages of ${size} words or more that two files share${flag('--code') ? ', code included' : ''}`);
  for (const p of passages) {
    console.log(`\n${p.words} words: ${short(p.a.file)}:${p.a.line} and ${short(p.b.file)}:${p.b.line}\n  ${p.text}`);
  }
  console.log(`\n${includes.length} partials that two or more files include${includes.length ? ':' : ''}`);
  for (const i of includes) console.log(`  ${i.file}: ${i.by.map(short).join(', ')}`);
  if (words) {
    console.log('\nProse words against the budgets (DOCS-PLAN §3.1), as check-docs counts them:\n');
    console.log('| File | Words | In deep dives | Budget | Share |\n| --- | ---: | ---: | ---: | ---: |');
    for (const r of words) {
      const share = r.budget ? `${Math.round((r.words / r.budget) * 100)}%` : '';
      console.log(`| ${short(r.file)} | ${r.words} | ${r.deep || ''} | ${r.budget ?? ''} | ${share} |`);
    }
  }
}
