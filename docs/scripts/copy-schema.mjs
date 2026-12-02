// Puts the package's JSON Schemas (schema/*.json: the IR's, schema/ir-1.json) into the site's public folder, at the path
// each $id has under the site's address, the package's homepage, so that the static export serves the schema at its
// $id: https://nevensky.github.io/fumadocs-fortran/schema/ir-1.json is public/schema/ir-1.json, and out/schema/ir-1.json
// after the build, which GitHub Pages serves under /fumadocs-fortran. The build runs it after the checks (prebuild,
// docs/package.json); public/schema/ is git-ignored. A schema whose $id is not under the site's address stops it
// (exit 1): it would not resolve.
//
//   node docs/scripts/copy-schema.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.dirname(site);

/** The site's address: the package's homepage, https://nevensky.github.io/fumadocs-fortran/. */
export function siteAddress() {
  const { homepage } = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
  return new URL(homepage.endsWith('/') ? homepage : `${homepage}/`);
}

/**
 * Copies each schema of `from` (the package's schema/) into `dir` (the site's public folder) at the path its $id has
 * under `home` (siteAddress()), making its folders. Throws an Error for a schema whose $id is not a file under `home`.
 * @param {{ from?: string, dir?: string, home?: URL }} [options]
 * @returns {Array<{ file: string, path: string, id: string }>} each schema's file name, the path of its copy under
 *   `dir` (with /), and its $id, in the files' order
 */
export function copySchemas(options = {}) {
  const { from = path.join(repo, 'schema'), dir = path.join(site, 'public'), home = siteAddress() } = options;
  const copies = [];
  for (const file of fs.readdirSync(from).filter((f) => f.endsWith('.json')).sort()) {
    const text = fs.readFileSync(path.join(from, file), 'utf8');
    const id = JSON.parse(text).$id;
    let url = null;
    try {
      url = new URL(id);
    } catch {
      // no URL: the message below says so
    }
    const under = url && url.origin === home.origin && url.pathname.startsWith(home.pathname) && !url.search
      && !url.hash;
    const rel = under ? decodeURIComponent(url.pathname.slice(home.pathname.length)) : '';
    if (!rel || rel.endsWith('/') || rel.split('/').includes('..')) {
      throw new Error(`${file}: its $id, ${id}, is not a file under the site's address, ${home.href}`);
    }
    const to = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, text);
    copies.push({ file, path: rel, id });
  }
  return copies;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try {
    for (const c of copySchemas()) console.log(`copy-schema: schema/${c.file} to public/${c.path}, served at ${c.id}`);
  } catch (e) {
    console.error(`copy-schema: ${e.message}`);
    process.exit(1);
  }
}
