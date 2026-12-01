// Drift: the files generate would write, as buildOutputs builds them in memory, against the files on disk. A file is
// changed when its text on disk differs (or its bytes, for a file copied as it is, such as an image of FORD's pages or
// media), missing when it is not there, and stale when the manifest on disk of one of the output folders lists it, the
// new manifest does not, and it is still there, so that generate would delete it. check compares nothing in prebuild
// mode, whose pages are not committed.

import fs from 'node:fs';
import path from 'node:path';
import { MANIFEST } from '../emit/generate.js';
import { toPosix } from '../source/files.js';

/**
 * A file's text; null when there is none (a folder on the way is a file, too); undefined when something is there that
 * cannot be read, such as a folder.
 */
function textOf(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    return e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? null : undefined;
  }
}

/** A file's bytes, for a file copied as it is; null and undefined as for textOf. */
function bytesOf(file) {
  try {
    return fs.readFileSync(file);
  } catch (e) {
    return e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? null : undefined;
  }
}

/** Whether a copied file's bytes, as buildOutputs gives them, are those on disk. */
const sameBytes = (data, disk) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).equals(disk);

/** Whether a file, or a symbolic link, is at a path: what generate's writer can delete. */
function deletable(file) {
  try {
    return !fs.lstatSync(file).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The files a manifest's text lists, relative to its folder, as generate's writer reads them: none that would leave
 * the folder, and none when the text is no manifest.
 */
function listed(text) {
  let files = [];
  try {
    files = JSON.parse(text).files ?? [];
  } catch {
    // no manifest, or not one generate wrote
  }
  return Array.isArray(files) ? files.filter((f) => typeof f === 'string' && f && !f.includes('..')
    && !path.isAbsolute(f)) : [];
}

/** A text with \n line endings: a checkout that turns them into \r\n (git's autocrlf) is no drift. */
const lf = (text) => text.replace(/\r\n/g, '\n');

/**
 * The drift of the files generate would write against the disk.
 * @param {Map<string, string | Uint8Array>} files every file a run of generate writes, by its path relative to
 *   `root`, as buildOutputs builds them: the pages, the meta.json files and each output folder's manifest, as text,
 *   and the files copied as they are (FORD's pages' files and media), as bytes
 * @param {{ root?: string }} [options] the project's root, which the paths are relative to (default: the working
 *   folder)
 * @returns {{ changed: string[], missing: string[], stale: string[] }} paths relative to the root, written as `files`
 *   writes them: `changed` and `missing` in the order of `files`, `stale` in the order of the manifests on disk
 */
export function drift(files, { root = '.' } = {}) {
  const base = path.resolve(root);
  const at = (rel) => path.resolve(base, rel);
  const changed = [];
  const missing = [];
  for (const [rel, content] of files) {
    // a copied file is compared as bytes; a text with either line ending
    const copied = typeof content !== 'string';
    const disk = copied ? bytesOf(at(rel)) : textOf(at(rel));
    if (disk === null) missing.push(rel);
    else if (disk === undefined || (copied ? !sameBytes(content, disk) : lf(disk) !== lf(content))) changed.push(rel);
  }
  // the files an old manifest lists and the new one does not: generate deletes those still there, unless it writes
  // them as another folder's files
  const kept = new Set([...files.keys()].map(at));
  const stale = new Set();
  for (const [rel, text] of files) {
    if (path.posix.basename(toPosix(rel)) !== MANIFEST) continue;
    const dir = path.dirname(at(rel));
    const now = new Set(listed(text));
    for (const name of listed(textOf(at(rel)) ?? '')) {
      const file = path.join(dir, name);
      if (now.has(name) || kept.has(file) || !deletable(file)) continue;
      stale.add(toPosix(path.relative(base, file)));
    }
  }
  return { changed, missing, stale: [...stale] };
}
