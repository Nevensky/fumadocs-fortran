#!/usr/bin/env node
// The weekly external link check (SPEC §3.5), as .github/workflows/links.yml runs it: every external URL of the
// generated showcases (the pages under docs/content/docs/showcase, once docs/scripts/gen-showcase.mjs has written them)
// and of the HPC registry (each entry's links, for every provider the --links option can choose), each once, without
// its fragment.
//
//   node scripts/links/check-external.mjs [--pages DIR]… [--no-registry] [--skip PREFIX]… [--summary FILE] [--list]
//
// Each URL gets a HEAD request, then a GET when the HEAD is answered 403 or 405 (and 404 or 410, so that a server that
// answers HEAD wrongly fails nothing); 8 requests at a time, at most 2 to one host; a 20 s timeout; 2 retries, after a
// pause (Retry-After, at most 60 s), on 429 and 5xx. Then each URL is
// - ok: a 2xx answer, after redirects;
// - accepted: 403 from intel.com or mpich.org, which answer scripts so (PLAN §13);
// - failed: 404 or 410, or a host name that does not resolve: the run exits 1;
// - unchecked: anything else (401, another host's 403, 429 or 5xx after the retries, a timeout, a refused
//   connection): listed, not failing, as it says nothing of the link.
// It prints the failures as they come and a line every 500 URLs; the summary, Markdown appended to --summary FILE (the
// job summary), counts each verdict and lists the failed and the unchecked URLs by host, with a page or registry entry
// that has each. --list prints the URLs, a line each with where one is from, and requests nothing. --skip leaves out
// the URLs that start with PREFIX (the workflow skips the repository's own while it is private).
//
// Exit 0: nothing failed; 1: a URL failed; 2: a mistake on the command line, or a pages folder that does not exist.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { load, lookup } from '../../registry/read.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PAGES = path.join(ROOT, 'docs/content/docs/showcase');

/** The hosts whose 403 is accepted, with their subdomains (PLAN §13). */
export const ACCEPT_403 = Object.freeze(['intel.com', 'mpich.org']);
/** SPEC §3.5's limits. */
export const LIMITS = Object.freeze({ concurrency: 8, perHost: 2, timeout: 20000, retries: 2 });
const USER_AGENT = 'Mozilla/5.0 (compatible; external-link-check)';
/** The error codes of a host name that does not resolve (EAI_AGAIN, a resolver's hiccup, after the retries). */
const DNS = new Set(['ENOTFOUND', 'EAI_NONAME', 'EAI_FAIL', 'EAI_AGAIN']);

const firstLine = (x) => String(x?.message ?? x ?? '').split('\n')[0].trim();
const number = (n) => n.toLocaleString('en-GB');
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------- the URLs of a page

// a URL as GFM autolinks one, or as a link destination or an attribute value holds it: it ends at white space, a quote,
// <, >, a backtick, a brace, a bracket, | ^ or a backslash
const URL_TEXT = /(?<![\w@/.-])(?:https?:\/\/|www\.)[^\s<>"'`{}[\]|^\\]+/gi;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
// an inline code span: a run of backticks, its text, and a run as long
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g;

/** GFM's end of an autolink: trailing punctuation, and a ) that does not pair, are not part of it. */
function trimUrl(u) {
  for (;;) {
    const c = u[u.length - 1];
    if ("?!.,:;*_~'".includes(c)) u = u.slice(0, -1);
    else if (c === ')' && u.split(')').length > u.split('(').length) u = u.slice(0, -1);
    else return u;
  }
}

/** Backslash escapes undone, and the character references a page may write decoded. */
function plain(s) {
  return s.replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Hosts no link check asks: this machine, and the names reserved for examples and tests (RFC 2606, RFC 6761). */
function reserved(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0') return true;
  if (/\.(?:localhost|test|example|invalid)$/.test(h)) return true;
  return /(?:^|\.)example\.(?:com|net|org)$/.test(h);
}

/**
 * A URL as it is requested: www. given http://, its fragment dropped, and null for one that does not parse, or whose
 * host is reserved.
 * @param {string} text
 */
export function normalUrl(text) {
  let u;
  try {
    u = new URL(/^www\./i.test(text) ? `http://${text}` : text);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname || reserved(u.hostname)) return null;
  u.hash = '';
  return u.href;
}

/**
 * The external URLs of a page's text (MDX or Markdown), in order of appearance, each once: link destinations,
 * attribute values (href, and the JSON of a component's props) and bare URLs, outside fenced code and inline code,
 * escapes undone; each normalised (normalUrl).
 * @param {string} text
 * @returns {string[]}
 */
export function urlsOf(text) {
  const out = new Set();
  let fence = null;
  for (const line of text.split(/\r?\n/)) {
    const mark = FENCE.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
      continue;
    }
    if (mark && !(mark[1][0] === '`' && mark[2].includes('`'))) {
      fence = mark[1];
      continue;
    }
    const prose = plain(line.replace(CODE_SPAN, ' '));
    for (const m of prose.matchAll(URL_TEXT)) {
      const url = normalUrl(trimUrl(m[0]));
      if (url) out.add(url);
    }
  }
  return [...out];
}

/** Every file under a folder with one of the extensions, in name order (symbolic links are not followed). */
function filesUnder(dir, exts) {
  const out = [];
  const visit = (d) => {
    const entries = fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => byText(a.name, b.name));
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.isFile() && exts.some((x) => e.name.endsWith(x))) out.push(p);
    }
  };
  visit(dir);
  return out;
}

/** A path for a message: relative to the repository's top folder when it is under it. */
function shown(p) {
  const rel = path.relative(ROOT, p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : p;
}

/**
 * The URLs of the pages (.mdx and .md) under the folders, with the first page that has each.
 * @param {string[]} dirs
 * @returns {Map<string, string>} URL → page
 */
export function pageUrls(dirs) {
  const out = new Map();
  for (const dir of dirs) {
    for (const file of filesUnder(dir, ['.mdx', '.md'])) {
      for (const url of urlsOf(fs.readFileSync(file, 'utf8'))) if (!out.has(url)) out.set(url, shown(file));
    }
  }
  return out;
}

// ---------------------------------------------------------------- the registry's URLs

/** The sections of each registry file whose entries have links (registry/read.mjs's lookup takes them). */
export const REGISTRY_SECTIONS = Object.freeze({
  lapack: ['entries'],
  scalapack: ['entries'],
  mpi: ['entries', 'types'],
  openmp: ['directives', 'clauses', 'routines', 'env', 'types', 'constants'],
  openacc: ['directives', 'clauses', 'routines', 'env'],
  intrinsics: ['entries'],
});

/** The whole URLs among a value's strings (not the templates, which hold a `{`). */
function staticUrls(value, out = []) {
  if (typeof value === 'string') {
    if (/^https?:\/\//.test(value) && !value.includes('{')) out.push(value);
  } else if (value && typeof value === 'object') for (const v of Object.values(value)) staticUrls(v, out);
  return out;
}

/**
 * The registry's URLs: each entry's links, for every provider (lookup), and the whole URLs of each file's `links`
 * (index pages, fallbacks), with the first entry that has each.
 * @returns {Map<string, string>} URL → `registry <file> <name> (<provider>)`
 */
export function registryUrls() {
  const out = new Map();
  const add = (text, from) => {
    const url = normalUrl(text);
    if (url && !out.has(url)) out.set(url, from);
  };
  for (const [id, sections] of Object.entries(REGISTRY_SECTIONS)) {
    const reg = load(id);
    for (const url of staticUrls(reg.links)) add(url, `registry ${id} (links)`);
    for (const section of sections) {
      for (const key of Object.keys(reg[section] ?? {})) {
        const entry = lookup(id, key, { section });
        for (const [provider, url] of Object.entries(entry?.links ?? {})) {
          if (typeof url === 'string') add(url, `registry ${id} ${key} (${provider})`);
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- the requests

const hostOf = (url) => new URL(url).hostname.toLowerCase();
const under = (host, domain) => host === domain || host.endsWith(`.${domain}`);
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** An error's code, as Node's fetch nests it (`fetch failed`, its cause `getaddrinfo ENOTFOUND host`). */
function errorCode(e) {
  return e?.cause?.code ?? e?.code ?? e?.cause?.errors?.[0]?.code ?? null;
}

const isTimeout = (e) => e?.name === 'TimeoutError' || e?.cause?.name === 'TimeoutError'
  || /^UND_ERR_(?:CONNECT|HEADERS|BODY)_TIMEOUT$/.test(String(errorCode(e)));

/** The pause before a retry: the answer's Retry-After (seconds or a date), at most 60 s, else 5 s and then 15 s. */
function pause(res, attempt) {
  const said = res?.headers?.get?.('retry-after');
  if (said) {
    const s = /^\d+$/.test(said.trim()) ? Number(said) : (Date.parse(said) - Date.now()) / 1000;
    if (Number.isFinite(s) && s >= 0) return Math.min(s, 60) * 1000;
  }
  return attempt === 0 ? 5000 : 15000;
}

/**
 * What an answer, or an error, means for a link (the header's rules).
 * @param {string} url
 * @param {{ status?: number, error?: string, dns?: boolean, timeout?: boolean, retried?: number }} r
 * @returns {{ verdict: 'ok'|'accepted'|'failed'|'unchecked', reason: string }}
 */
export function verdict(url, r) {
  if (r.error !== undefined) {
    if (r.dns) return { verdict: 'failed', reason: `no such host (${r.error})` };
    return { verdict: 'unchecked', reason: r.timeout ? 'no answer in time' : r.error };
  }
  const s = r.status;
  if (s >= 200 && s < 400) return { verdict: 'ok', reason: String(s) };
  if (s === 404 || s === 410) return { verdict: 'failed', reason: String(s) };
  if (s === 403 && ACCEPT_403.some((d) => under(hostOf(url), d))) return { verdict: 'accepted', reason: '403' };
  return { verdict: 'unchecked', reason: s === 429 || s >= 500 ? `${s} after ${r.retried ?? 0} retries` : String(s) };
}

/**
 * Checks one URL: HEAD, then GET on 403, 405, 404 or 410; each request retried on 429 and 5xx (and a resolver's
 * EAI_AGAIN). The body of an answer is never read.
 * @param {string} url
 * @param {{ fetch?: typeof fetch, timeout?: number, retries?: number, sleep?: (ms: number) => Promise<void> }} [how]
 * @returns {Promise<{ url: string, host: string, method: string, status?: number, error?: string,
 *   verdict: string, reason: string }>}
 */
export async function checkUrl(url, { fetch: get = globalThis.fetch, timeout = LIMITS.timeout,
  retries = LIMITS.retries, sleep = delay } = {}) {
  const request = async (method) => {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await get(url, {
          method, redirect: 'follow', headers: { 'user-agent': USER_AGENT, accept: '*/*' },
          signal: AbortSignal.timeout(timeout),
        });
      } catch (e) {
        const code = errorCode(e);
        if (code === 'EAI_AGAIN' && attempt < retries) {
          await sleep(pause(null, attempt));
          continue;
        }
        return { error: code ?? (isTimeout(e) ? 'timeout' : firstLine(e)), dns: DNS.has(code), timeout: isTimeout(e) };
      }
      try {
        await res.body?.cancel?.();
      } catch {
        // nothing to cancel
      }
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await sleep(pause(res, attempt));
        continue;
      }
      return { status: res.status, retried: attempt };
    }
  };
  let method = 'HEAD';
  let r = await request(method);
  if ([403, 405, 404, 410].includes(r.status)) {
    method = 'GET';
    r = await request(method);
  }
  const v = verdict(url, r);
  return {
    url, host: hostOf(url), method, ...(r.status === undefined ? { error: r.error } : { status: r.status }), ...v,
  };
}

/**
 * Checks URLs, at most `concurrency` at a time and `perHost` to one host, the hosts taken in turn.
 * @param {string[]} urls
 * @param {{ concurrency?: number, perHost?: number, onResult?: (r: object, done: number) => void } &
 *   Parameters<typeof checkUrl>[1]} [how]
 * @returns {Promise<Array<Awaited<ReturnType<typeof checkUrl>>>>} in the order of the URLs
 */
export function checkUrls(urls, { concurrency = LIMITS.concurrency, perHost = LIMITS.perHost, onResult, ...how } = {}) {
  const queues = new Map();
  urls.forEach((url, i) => {
    const host = hostOf(url);
    if (!queues.has(host)) queues.set(host, []);
    queues.get(host).push(i);
  });
  const hosts = [...queues.keys()];
  const busy = new Map(hosts.map((h) => [h, 0]));
  const results = new Array(urls.length);
  let cursor = 0;
  let running = 0;
  let done = 0;
  return new Promise((resolve, reject) => {
    const next = () => {
      if (done === urls.length) {
        resolve(results);
        return;
      }
      while (running < concurrency) {
        let picked = -1;
        for (let k = 0; k < hosts.length; k++) {
          const h = hosts[(cursor + k) % hosts.length];
          if (queues.get(h).length && busy.get(h) < perHost) {
            picked = (cursor + k) % hosts.length;
            break;
          }
        }
        if (picked < 0) return;
        const host = hosts[picked];
        cursor = (picked + 1) % hosts.length;
        const i = queues.get(host).shift();
        busy.set(host, busy.get(host) + 1);
        running++;
        checkUrl(urls[i], how).then((r) => {
          results[i] = r;
          busy.set(host, busy.get(host) - 1);
          running--;
          done++;
          onResult?.(r, done);
          next();
        }, reject);
      }
    };
    next();
  });
}

// ---------------------------------------------------------------- the summary

/**
 * The summary in Markdown: the counts of each verdict, then the failed and the unchecked URLs by host (the hosts with
 * the most first; at most 20 URLs a host), each with where it is from.
 * @param {Array<{ url: string, host: string, verdict: string, reason: string }>} results
 * @param {{ from?: Map<string, string>, pages?: number, registry?: number, skipped?: number }} [about]
 */
export function formatSummary(results, { from = new Map(), pages = 0, registry = 0, skipped = 0 } = {}) {
  const count = (v) => results.filter((r) => r.verdict === v).length;
  const lines = ['## External links', ''];
  const left = skipped ? `; ${number(skipped)} skipped` : '';
  lines.push(`${number(results.length)} URLs (${number(pages)} from the showcases' pages, ${number(registry)} from the `
    + `registry${left}): ${number(count('ok'))} ok, ${number(count('accepted'))} accepted (403 from `
    + `${ACCEPT_403.join(' or ')}), ${number(count('unchecked'))} unchecked, ${number(count('failed'))} failed.`);
  for (const [v, title] of [['failed', 'Failed'], ['unchecked', 'Unchecked']]) {
    const these = results.filter((r) => r.verdict === v);
    if (!these.length) continue;
    const byHost = new Map();
    for (const r of these) byHost.set(r.host, [...(byHost.get(r.host) ?? []), r]);
    lines.push('', `### ${title}, by host`, '');
    for (const [host, list] of [...byHost].sort((a, b) => b[1].length - a[1].length || byText(a[0], b[0]))) {
      lines.push(`- **${host}** (${number(list.length)})`);
      for (const r of list.slice(0, 20)) {
        lines.push(`  - ${r.reason}: ${r.url}${from.has(r.url) ? ` (${from.get(r.url)})` : ''}`);
      }
      if (list.length > 20) lines.push(`  - … and ${number(list.length - 20)} more`);
    }
  }
  return `${lines.join('\n')}\n\n`;
}

// ---------------------------------------------------------------- the command line

const USAGE = 'usage: node scripts/links/check-external.mjs [--pages DIR]… [--no-registry] [--skip PREFIX]… '
  + '[--summary FILE] [--list]';

class UsageError extends Error {}

function parseArgs(argv) {
  const out = { pages: [], registry: true, skip: [], summary: null, list: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const flag = eq > 0 ? arg.slice(0, eq) : arg;
    const value = () => {
      const v = eq > 0 ? arg.slice(eq + 1) : argv[++i];
      if (v === undefined) throw new UsageError(`${flag} needs a value`);
      return v;
    };
    if (flag === '--help' || flag === '-h') out.help = true;
    else if (flag === '--pages') out.pages.push(value());
    else if (flag === '--skip') out.skip.push(value());
    else if (flag === '--summary') out.summary = value();
    else if (flag === '--no-registry' || flag === '--list') {
      if (eq > 0) throw new UsageError(`${flag} takes no value`);
      if (flag === '--list') out.list = true;
      else out.registry = false;
    } else throw new UsageError(arg.startsWith('-') ? `unknown option ${flag}` : `unexpected argument ${arg}`);
  }
  return out;
}

/**
 * Runs the check.
 * @param {string[]} argv the arguments after the script
 * @param {{ cwd?: string, stdout?: { write(s: string): unknown }, stderr?: { write(s: string): unknown },
 *   fetch?: typeof fetch, sleep?: (ms: number) => Promise<void> }} [io]
 * @returns {Promise<number>} the exit code
 */
export async function main(argv, {
  cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr, ...how
} = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    stderr.write(`check-external: ${e.message}\n${USAGE}\n`);
    return 2;
  }
  if (args.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  const dirs = args.pages.length ? args.pages.map((d) => path.resolve(cwd, d)) : [PAGES];
  for (const d of dirs) {
    if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) {
      stderr.write(`check-external: no folder ${d}\n`);
      return 2;
    }
  }
  const fromPages = pageUrls(dirs);
  const fromRegistry = args.registry ? registryUrls() : new Map();
  const from = new Map([...fromPages, ...[...fromRegistry].filter(([u]) => !fromPages.has(u))]);
  let skipped = 0;
  const urls = [...from.keys()].filter((u) => {
    const skip = args.skip.some((p) => u.startsWith(p));
    if (skip) skipped++;
    return !skip;
  }).sort(byText);
  if (args.list) {
    for (const u of urls) stdout.write(`${u}\t${from.get(u)}\n`);
    stdout.write(`${number(urls.length)} URLs${skipped ? `, ${number(skipped)} skipped` : ''}\n`);
    return 0;
  }
  const t0 = Date.now();
  const left = skipped ? `; ${number(skipped)} skipped` : '';
  stdout.write(`checking ${number(urls.length)} URLs (${number(fromPages.size)} from ${dirs.map(shown).join(', ')}, `
    + `${number(from.size - fromPages.size)} more from the registry${left})\n`);
  const results = await checkUrls(urls, {
    ...how,
    onResult: (r, done) => {
      if (r.verdict === 'failed') stderr.write(`check-external: failed: ${r.reason}: ${r.url} (${from.get(r.url)})\n`);
      if (done % 500 === 0 || done === urls.length) {
        const s = Math.round((Date.now() - t0) / 1000);
        stdout.write(`checked ${number(done)} of ${number(urls.length)} in ${s} s\n`);
      }
    },
  });
  const summary = formatSummary(results, {
    from, pages: fromPages.size, registry: from.size - fromPages.size, skipped,
  });
  stdout.write(summary);
  if (args.summary) fs.appendFileSync(path.resolve(cwd, args.summary), summary);
  return results.some((r) => r.verdict === 'failed') ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
