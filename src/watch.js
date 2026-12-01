// generate --watch: what a run of generate reads, watched, and the loop that runs generate again when it changes.
//
// A change to a source, to a file of an include folder, of pages.dir or of pages.media, or to a file the last run read
// (an include, wherever it lies, or a file a FORD {!file!} line took in) runs generate again once nothing has changed
// for 50 ms; a change to the config, FORD or fpm.toml file reloads the configuration first. What is watched follows
// the configuration and the last run's model and {!file!} lines. fs.watch watches a folder with its sub-folders where
// Node does so reliably: on macOS and Windows, and on Linux from Node 24 (Node 18 has no recursive watch on Linux, and
// Node 20's and 22's stop seeing a file once an atomic save, a rename over it, has replaced it). Elsewhere, or when
// fs.watch fails (too many folders to watch, say), the files' modification times are polled every 500 ms and the
// folders searched again every 2 s. Nothing is cached between runs: each run reads and builds everything again, and
// the writer skips the files whose text is unchanged.

import fs from 'node:fs';
import path from 'node:path';
import { EXTENSIONS } from './source/form.js';
import { preprocessors } from './source/command.js';
import { CONFIG_FILES } from './config/index.js';
import { sourceFiles } from './extract.js';

/** How long a change waits for the next one before generate runs, in ms. */
export const DEBOUNCE_MS = 50;
/** How often polling reads the watched files' modification times, in ms. */
export const POLL_MS = 500;
/** How often polling searches the watched folders again for files added or removed, in ms. */
export const RESCAN_MS = 2000;

/**
 * Whether fs.watch watches a folder with its sub-folders reliably on a platform and Node version: on macOS and Windows;
 * on Linux from Node 24. Node 18 has no recursive watch on Linux; Node 20's and 22's watch each file, and lose one that
 * an atomic save (a rename over it) replaced, as editors save.
 * @param {string} [platform] process.platform
 * @param {string} [version] process.versions.node
 */
export function recursiveWatch(platform = process.platform, version = process.versions.node) {
  if (platform === 'darwin' || platform === 'win32') return true;
  return platform === 'linux' && Number(String(version).split('.')[0]) >= 24;
}

// ---------------------------------------------------------------- what is watched

/** Whether `file` is `dir` or under it. */
const within = (file, dir) => file === dir || file.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

/** A name discovery skips: a dot file or folder, node_modules. */
const skipped = (name) => name.startsWith('.') || name === 'node_modules';
/** An editor's backup or autosave file: `x~`, `#x#`. */
const scratch = (name) => name.startsWith('#') || name.endsWith('~');

const statOf = (p) => {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
};
const isFolder = (p) => statOf(p)?.isDirectory() === true;

/**
 * What a run of generate reads, as its configuration and the model of its last run say.
 * @typedef {object} WatchTargets
 * @property {string} root the project's root
 * @property {object} options generate's options (the configuration's `generate`), which discovery reads
 * @property {Array<{ path: string, any: boolean }>} trees each watched with what is under it: the paths given as
 *   sources (`any` false: a file there counts when discovery reads it), the include folders, pages.dir and pages.media
 *   (`any` true: every file counts)
 * @property {Set<string>} config the config, FORD and fpm.toml files, and where a config file (in the working folder) or
 *   fpm.toml (at the root) not there yet would be found: a change reloads the configuration
 * @property {Set<string>} sources the sources the last run read
 * @property {Set<string>} read those, the files they include, and the files its FORD {!file!} lines took in
 * @property {Set<string>} folders the folders that hold a file of `read`, and the folders above them
 * @property {string[]} ignore the output folders and the site's public folder, which the runs write
 * @property {Set<string>} extensions the extensions discovery reads, without dots
 */

/**
 * What a run of generate reads: the trees, files and folders to watch, from its configuration and from the model its
 * last run built (null before the first run). Every path is absolute.
 * @param {{ generate: object, pages?: { dir?: string, media?: string, out?: string },
 *   files?: { config?: string, ford?: string, fpm?: string } }} config a resolved configuration (loadConfig)
 * @param {{ files: Array<{ path: string, includes?: string[] }> } | null} [ir]
 * @param {{ cwd?: string, included?: string[] }} [where] the working folder, where a config file would be found; and
 *   the files the last run's FORD {!file!} lines took in (buildOutputs' `included`, absolute)
 * @returns {WatchTargets}
 */
export function watchTargets(config, ir = null, { cwd = process.cwd(), included = [] } = {}) {
  const options = config.generate ?? {};
  const root = path.resolve(options.root ?? '.');
  const at = (p) => path.resolve(root, p);
  const pages = options.pages ?? config.pages ?? {};
  const fypp = preprocessors(options)?.fypp;
  const extensions = new Set([...(options.extensions ?? EXTENSIONS).map((e) => String(e).replace(/^\./, '')),
    ...(fypp?.extensions ?? [])]);
  const trees = [
    ...(options.sources ?? ['.']).map((p) => ({ path: at(p), any: false })),
    ...(options.cpp?.includeDirs ?? []).map((p) => ({ path: at(p), any: true })),
    ...[pages.dir, pages.media].filter(Boolean).map((p) => ({ path: at(p), any: true })),
  ];
  const sources = new Set((ir?.files ?? []).map((f) => at(f.path)));
  const read = new Set(sources);
  for (const f of ir?.files ?? []) for (const i of f.includes ?? []) read.add(at(i));
  for (const f of included ?? []) read.add(path.resolve(f));
  const folders = new Set();
  for (const f of read) {
    for (let d = path.dirname(f); !folders.has(d); d = path.dirname(d)) {
      folders.add(d);
      if (path.dirname(d) === d) break;
    }
  }
  const files = config.files ?? {};
  const watched = new Set([files.config, files.ford, files.fpm].filter(Boolean).map((f) => path.resolve(f)));
  if (!files.config) for (const name of CONFIG_FILES) watched.add(path.resolve(cwd, name));
  if (!files.fpm) watched.add(path.join(root, 'fpm.toml'));
  const ignore = [options.out, pages.out, options.public].filter(Boolean).map(at);
  return { root, options, trees, config: watched, sources, read, folders, ignore, extensions };
}

/**
 * What a change at `file` asks for: `reload` (the configuration, then a run), `run`, `rescan` (a file discovery may
 * now read, or no longer: the sources are searched again, and generate runs if they differ from the last run's), or
 * null (nothing generate reads). A change fs.watch names no file for (null) reloads.
 * @param {WatchTargets} t
 * @param {string | null} file absolute
 * @returns {'reload' | 'run' | 'rescan' | null}
 */
export function changeKind(t, file) {
  if (file === null) return 'reload';
  if (t.ignore.some((d) => within(file, d))) return null;
  if (t.config.has(file)) return 'reload';
  if (t.read.has(file)) return 'run';
  let kind = null;
  for (const tree of t.trees) {
    // a folder above a tree's path, made, removed or renamed
    if (tree.path !== file && within(tree.path, file)) {
      kind = 'rescan';
      continue;
    }
    if (!within(file, tree.path)) continue;
    const names = path.relative(tree.path, file).split(path.sep).filter(Boolean);
    if (names.some(skipped)) continue;
    if (tree.any) {
      if (names.length && scratch(names.at(-1))) continue;
      return 'run';
    }
    const there = statOf(file);
    // a folder of files the last run read, removed or renamed
    if (t.folders.has(file) && !there) return 'run';
    if (t.extensions.has(path.extname(file).slice(1)) || there?.isDirectory()) kind = 'rescan';
  }
  return kind;
}

/** The sources discovery finds now, as extract() finds them (sourceFiles): absolute paths. */
const sourcesOf = (t) => sourceFiles(t.options);

// ---------------------------------------------------------------- fs.watch

/** The nearest folder that is there: `p` itself or one above it; null when none is. `cache` keeps the answers. */
function nearestFolder(p, cache) {
  for (let d = p; ; d = path.dirname(d)) {
    if (!cache.has(d)) cache.set(d, isFolder(d));
    if (cache.get(d)) return d;
    if (path.dirname(d) === d) return null;
  }
}

/**
 * fs.watch's watches for targets, by key: each tree that is a folder, with its sub-folders (a tree under another shares
 * its watch); for each other path (a file, or a path not there yet), the nearest folder that is there, alone, unless a
 * tree's watch covers it.
 */
function plan(t) {
  const cache = new Map();
  const folder = (p) => {
    if (!cache.has(p)) cache.set(p, isFolder(p));
    return cache.get(p);
  };
  const trees = [...new Set(t.trees.map((x) => x.path))].filter(folder);
  const tops = trees.filter((d) => !trees.some((o) => o !== d && within(d, o)));
  const covered = (d) => tops.some((o) => within(d, o));
  const out = new Map(tops.map((dir) => [`r ${dir}`, { dir, recursive: true }]));
  const points = [...t.trees.map((x) => x.path).filter((p) => !trees.includes(p)), ...t.config, ...t.read];
  for (const p of points) {
    const dir = nearestFolder(path.dirname(p), cache);
    if (dir && !covered(dir)) out.set(`n ${dir}`, { dir, recursive: false });
  }
  return out;
}

/** An error of a path that is not there (any more). */
const gone = (e) => ['ENOENT', 'ENOTDIR', 'EPERM'].includes(e?.code);

/**
 * Watches targets with fs.watch, as plan() says, and calls onPath with each changed path (null when fs.watch names
 * none). A watch whose folder is removed ends, with a change there; any other failure calls onFail.
 */
function nativeWatcher({ onPath, onFail }) {
  const handles = new Map();
  return {
    set(t) {
      const want = plan(t);
      for (const [k, h] of handles) {
        if (!want.has(k)) {
          h.close();
          handles.delete(k);
        }
      }
      for (const [k, { dir, recursive }] of want) {
        if (handles.has(k)) continue;
        let h;
        try {
          h = fs.watch(dir, { recursive }, (type, name) => onPath(name == null ? null : path.join(dir, String(name))));
        } catch (e) {
          // removed since: the next arm watches the folder above it
          if (gone(e) && !isFolder(dir)) continue;
          throw e;
        }
        h.on('error', (e) => {
          h.close();
          handles.delete(k);
          if (isFolder(dir)) onFail(e);
          else onPath(dir);
        });
        handles.set(k, h);
      }
    },
    close() {
      for (const h of handles.values()) h.close();
      handles.clear();
    },
  };
}

// ---------------------------------------------------------------- polling

/** A file's modification time, size and inode, or '' when it is not there. */
function signature(file) {
  const st = statOf(file);
  return st ? `${st.mtimeMs}:${st.size}:${st.ino}` : '';
}

/**
 * Every file under a tree's path (the path itself when it is a file), but under a name discovery skips or under one of
 * `ignore`, and an editor's scratch files; symbolic links are not followed, as discovery follows none.
 */
function walk(top, ignore, add) {
  const visit = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (skipped(e.name)) continue;
      const p = path.join(dir, e.name);
      if (ignore.some((d) => within(p, d))) continue;
      if (e.isDirectory()) visit(p);
      else if (e.isFile() && !scratch(e.name)) add(p);
    }
  };
  const st = statOf(top);
  if (st?.isDirectory()) visit(top);
  else if (st?.isFile()) add(top);
}

/** The files polling reads the times of: those the last run read, the config files, the sources, the trees' files. */
function pollList(t) {
  const out = new Set([...t.read, ...t.config]);
  for (const f of sourcesOf(t)) out.add(f);
  for (const tree of t.trees) if (tree.any) walk(tree.path, t.ignore, (f) => out.add(f));
  return out;
}

/**
 * Polls the files of pollList(): their times every `interval` ms, the list itself every `rescan` ms. A file whose time,
 * size or inode changed, or that went, is a change; so is a file the list gains, unless the last run read it (it is
 * newly listed, not new) or the list is being made for the first time.
 */
function pollWatcher({ onPath, interval, rescan }) {
  let sigs = new Map();
  let t = null;
  let n = 0;
  const every = Math.max(1, Math.round(rescan / interval));
  const tick = () => {
    for (const [f, s] of sigs) {
      const now = signature(f);
      if (now !== s) {
        sigs.set(f, now);
        onPath(f);
      }
    }
  };
  const relist = (initial) => {
    const next = new Map();
    for (const f of pollList(t)) {
      if (sigs.has(f)) next.set(f, sigs.get(f));
      else {
        next.set(f, signature(f));
        if (!initial && !t.read.has(f) && !t.config.has(f)) onPath(f);
      }
    }
    sigs = next;
  };
  const timer = setInterval(() => {
    if (!t) return;
    tick();
    if (++n % every === 0) relist(false);
  }, interval);
  return {
    set(targets, { initial = false } = {}) {
      // what changed in the old list first: a file this run no longer lists may have gone just now
      tick();
      t = targets;
      relist(initial);
    },
    close() {
      clearInterval(timer);
    },
  };
}

// ---------------------------------------------------------------- the watcher

/**
 * Watches targets with fs.watch, or by polling; a failure of fs.watch switches to polling, with a note. arm() sets the
 * targets (again).
 */
function createWatcher({ poll, interval, rescan, onPath, onNote }) {
  let polling = poll;
  let closed = false;
  let current = null;
  let impl;
  const fallBack = (e, initial) => {
    if (polling || closed) return;
    impl.close();
    polling = true;
    onNote(`watching by polling every ${interval} ms: fs.watch failed (${e?.code ?? e?.message ?? e})`);
    impl = pollWatcher({ onPath, interval, rescan });
    if (current) impl.set(current, { initial: true });
    // a change may have gone unseen while fs.watch failed
    if (!initial) onPath(null);
  };
  impl = polling ? pollWatcher({ onPath, interval, rescan })
    : nativeWatcher({ onPath, onFail: (e) => fallBack(e, false) });
  return {
    get polling() {
      return polling;
    },
    arm(t, { initial = false } = {}) {
      if (closed) return;
      current = t;
      try {
        impl.set(t, { initial });
      } catch (e) {
        if (polling) throw e;
        fallBack(e, initial);
      }
    },
    close() {
      closed = true;
      impl.close();
    },
  };
}

// ---------------------------------------------------------------- the loop

/**
 * Runs generate, then again whenever what it reads changes, until `signal` aborts. What is watched is armed before the
 * first run, so that a change during it is seen; it follows each run's model and each reload. Changes wait `debounce`
 * ms for the next; runs never overlap, and a change during a run runs it again after. A reload or a run after the first
 * that throws calls onError, and the watch goes on: until a reload succeeds, changes other than the configuration's
 * wait.
 * @param {object} o
 * @param {object} o.config the configuration of the first run (loadConfig's)
 * @param {(config: object, how: { first: boolean, reloaded: boolean }) => Promise<{ ok?: boolean, ir?: object,
 *   included?: string[] }>} o.run one run of generate: it builds, writes and says what it did; `ir`: the model it read;
 *   `included`: the files its FORD {!file!} lines took in (buildOutputs' `included`, absolute), watched as its sources
 *   are; `ok` false: a setup error stopped it before it wrote anything (on the first run, the watch then ends). A run
 *   that gives no `ir` or no `included` keeps the last run's
 * @param {() => Promise<object>} o.load reads the configuration again, after its config, FORD or fpm.toml file changed
 * @param {AbortSignal} [o.signal] ends the watch, after the run in progress
 * @param {(how: { polling: boolean }) => void} [o.onReady] after the first run, as the watch begins
 * @param {(error: unknown) => void} [o.onError] a reload, or a run after the first, threw
 * @param {(message: string) => void} [o.onNote] fs.watch failed, and polling takes over
 * @param {string} [o.cwd] the working folder, where a config file would be found
 * @param {boolean} [o.poll] poll, even where fs.watch watches reliably (recursiveWatch())
 * @param {number} [o.debounce] ms (DEBOUNCE_MS)
 * @param {number} [o.interval] polling's ms between reading the files' times (POLL_MS)
 * @param {number} [o.rescan] polling's ms between searching the folders again (RESCAN_MS)
 * @returns {Promise<boolean>} true when the signal ended the watch; false when a setup error stopped the first run.
 *   An error the first run throws is thrown, the watch ended.
 */
export async function watch({
  config, run, load, signal, onReady, onError = () => {}, onNote = () => {}, cwd = process.cwd(), poll = false,
  debounce = DEBOUNCE_MS, interval = POLL_MS, rescan = RESCAN_MS,
}) {
  let current = config;
  let ir = null;
  let included = [];
  let targets = watchTargets(current, null, { cwd });
  let pending = { reload: false, run: false, rescan: false };
  let timer = null;
  let busy = null;
  let again = false;
  let ready = false;
  let stopped = false;
  let broken = false;
  const report = (e) => {
    try {
      onError(e);
    } catch {
      // the caller's own failure: the watch goes on
    }
  };
  const note = (kind) => {
    if (!kind || stopped) return;
    pending[kind] = true;
    clearTimeout(timer);
    timer = setTimeout(flush, debounce);
  };
  const watcher = createWatcher({
    poll: poll || !recursiveWatch(), interval, rescan, onNote, onPath: (file) => note(changeKind(targets, file)),
  });
  const shut = () => {
    stopped = true;
    clearTimeout(timer);
    watcher.close();
  };
  const rearm = () => {
    if (stopped) return;
    targets = watchTargets(current, ir, { cwd, included });
    watcher.arm(targets);
  };
  // what a run says it read: its model, and the files its {!file!} lines took in
  const took = (result) => {
    if (result?.ir) ir = result.ir;
    if (Array.isArray(result?.included)) included = result.included;
  };

  /** One batch of changes: a reload, a run, or a search of the sources that may end in one. */
  async function cycle(batch) {
    if (batch.reload) {
      try {
        current = await load();
        broken = false;
      } catch (e) {
        broken = true;
        report(e);
        return;
      }
    } else if (broken) return;
    else if (!batch.run) {
      const now = sourcesOf(targets);
      if (now.length === targets.sources.size && now.every((f) => targets.sources.has(f))) {
        rearm();
        return;
      }
    }
    if (stopped) return;
    try {
      took(await run(current, { first: false, reloaded: batch.reload }));
    } catch (e) {
      report(e);
    }
    rearm();
  }

  function flush() {
    timer = null;
    if (!ready || stopped) return;
    if (busy) {
      again = true;
      return;
    }
    const batch = pending;
    pending = { reload: false, run: false, rescan: false };
    if (!batch.reload && !batch.run && !batch.rescan) return;
    busy = cycle(batch).catch(report).finally(() => {
      busy = null;
      if (again && !stopped) {
        again = false;
        flush();
      }
    });
  }

  let first;
  try {
    watcher.arm(targets, { initial: true });
    first = await run(current, { first: true, reloaded: false });
  } catch (e) {
    shut();
    throw e;
  }
  if (first?.ok === false) {
    shut();
    return false;
  }
  took(first);
  rearm();
  return new Promise((resolve) => {
    const end = () => {
      shut();
      Promise.resolve(busy).then(() => resolve(true));
    };
    if (signal?.aborted) {
      end();
      return;
    }
    signal?.addEventListener('abort', end, { once: true });
    ready = true;
    try {
      onReady?.({ polling: watcher.polling });
    } catch (e) {
      report(e);
    }
    if (pending.reload || pending.run || pending.rescan) flush();
  });
}
