// trim-export (SPEC §1.9): deletes Next's payload files, index.txt and __next.*.txt, from the pages of a static export
// under the reference's routes, for a site that would otherwise exceed its host's size limit (GitHub Pages: 1 GB). Each
// page keeps its index.html: a link into it becomes a full page load. src/site/trim.js plans; this file deletes and
// reports.
//
// Exit 0: trimmed (or, with --dry-run, planned); also with no folder <out> (a postbuild runs after builds that are not
// exports too) and when the default route is not in the export, each with a note. Exit 2: a mistake on the command
// line, a --route given that the export does not have, a file that cannot be deleted, or a configuration error.

import fs from 'node:fs';
import path from 'node:path';
import { UsageError } from './args.js';
import { resolveOptions } from './config.js';
import { processIO, say, shown } from './report.js';
import { planTrim, routeFolder, routeSegments, routeText } from '../site/trim.js';

/** The route of the reference when the configuration names none (output.baseUrl's default). */
const DEFAULT_ROUTE = '/docs/api';

/** A number as the command line prints it: 1,647,312,000. */
const number = (n) => n.toLocaleString('en-GB');
const files = (n) => `${number(n)} ${n === 1 ? 'file' : 'files'}`;
const pages = (n) => `${number(n)} ${n === 1 ? 'page' : 'pages'}`;

/** --route's value: one route, or several, comma-separated. */
function routesOf(text) {
  const routes = String(text).split(',').map((r) => r.trim()).filter(Boolean);
  if (!routes.length || routes.some((r) => !routeSegments(r))) {
    throw new Error(`--route takes a path of the site, such as /docs/api, not ${text.trim() ? text : 'an empty value'}`);
  }
  return routes;
}

/** Whether a path is a folder (through a symbolic link, as `out` may be one). */
function isFolder(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** The file system's reason, as it says it: `EACCES: permission denied, unlink '…'` → `permission denied`. */
const reasonOf = (e) => /^[A-Z]+: (.+?)(?:, \w+(?: '.*')?)?$/.exec(e?.message ?? '')?.[1] ?? String(e?.message ?? e);

const trimExport = {
  name: 'trim-export',
  summary: "delete the payload files (index.txt and __next.*.txt) of the reference's pages from a static export",
  usage: 'trim-export <out>',
  options: [
    {
      flag: '--route', value: 'PATH', repeat: true, parse: routesOf,
      summary: 'trim the pages under this route of the site, written without the base path (default: output.baseUrl, '
        + '/docs/api); repeatable, or comma-separated',
    },
    { flag: '--dry-run', summary: 'print what would be deleted, and delete nothing' },
  ],
  notes: [
    '<out> is the folder of a static export (next build with output: \'export\' and trailingSlash: true). In each page '
      + 'folder under a route (a folder with an index.html, the route\'s own included), index.txt and every '
      + '__next.*.txt go: the payload Next fetches for a client navigation and for prefetching. Every index.html '
      + 'stays, and nothing at the export\'s root is deleted. A link into a trimmed page then loads it as a new '
      + 'document, and a prefetch of it fails with a 404: give links into those routes prefetch={false}.',
    'With no folder <out>, or a default route that the export does not have, it prints a note and exits 0, so that it '
      + 'can run as a postbuild script after builds that are not exports; a --route that the export does not have '
      + 'exits 2.',
  ],
  /**
   * Exit 0: trimmed, or nothing to trim (no folder <out>, no default route: a note); 2: a usage or setup error, a
   * --route given that the export does not have, a file that cannot be deleted.
   * @param {Record<string, unknown> & { _: string[], route?: string[], dryRun?: boolean }} flags
   * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
   */
  async run(flags, io = processIO()) {
    const [folder, ...more] = flags._;
    if (folder === undefined) throw new UsageError('trim-export needs the folder of a static export, such as out');
    if (more.length) throw new UsageError(`trim-export takes one folder, not ${flags._.length}`);
    const out = path.resolve(io.cwd, folder);
    const at = (segments) => shown(path.join(out, ...segments), io.cwd);
    if (!isFolder(out)) {
      io.stdout.write(`nothing to trim: no folder ${shown(out, io.cwd)}\n`);
      return 0;
    }
    const given = Array.isArray(flags.route) ? flags.route : [];
    let routes = given;
    if (!given.length) {
      const config = await resolveOptions(trimExport, flags, io);
      const route = config.generate.baseUrl ?? DEFAULT_ROUTE;
      const segments = routeSegments(route);
      if (!segments || !routeFolder(out, segments)) {
        io.stdout.write(`nothing to trim: ${segments ? `no folder ${at(segments)} for the default route `
          + `${routeText(segments)} (output.baseUrl)` : `output.baseUrl ${route} is no route of the export`}; --route `
          + "names the reference's routes\n");
        return 0;
      }
      routes = [route];
    }

    const plan = planTrim(out, routes);
    const missing = plan.routes.filter((r, i) => !r.dir && plan.routes.findIndex((o) => o.route === r.route) === i);
    if (missing.length) {
      for (const r of missing) {
        // a route written with the base path: the export's folders start after it
        const rest = r.segments.slice(1);
        const hint = rest.length && routeFolder(out, rest) ? ` (a route leaves out the base path: ${routeText(rest)})`
          : '';
        say(io, `--route ${r.route}: no folder ${at(r.segments)}${hint}`);
      }
      return 2;
    }

    const dry = flags.dryRun === true;
    const done = [];
    for (const r of plan.routes.filter((x) => !x.within)) {
      const result = { route: r.route, pages: r.pages, files: 0, bytes: 0 };
      done.push(result);
      for (const f of r.files) {
        if (!dry) {
          try {
            fs.unlinkSync(f.path);
          } catch (e) {
            if (e?.code === 'ENOENT') continue;
            const removed = done.reduce((n, x) => n + x.files, 0);
            say(io, `cannot delete ${shown(f.path, io.cwd)}: ${reasonOf(e)} (${files(removed)} deleted before it)`);
            return 2;
          }
        }
        result.files++;
        result.bytes += f.bytes;
      }
    }
    const verb = dry ? 'would remove' : 'removed';
    const line = (name, x) => `${name}: ${pages(x.pages)}; ${verb} ${files(x.files)}, ${number(x.bytes)} bytes\n`;
    for (const x of done) io.stdout.write(line(x.route, x));
    if (done.length > 1) {
      const sum = (k) => done.reduce((n, x) => n + x[k], 0);
      io.stdout.write(line('in all', { pages: sum('pages'), files: sum('files'), bytes: sum('bytes') }));
    }
    // an export without trailingSlash: its pages are name.html files, with no folder of their own to trim
    for (const r of plan.routes.filter((x) => !x.within && !x.pages && x.flat)) {
      say(io, `warning: ${r.route} has no page folders (with an index.html) but ${pages(r.flat)} written as name.html: `
        + 'trim-export takes an export built with trailingSlash: true');
    }
    return 0;
  },
};

export default trimExport;
