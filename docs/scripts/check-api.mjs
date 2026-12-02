// Checks the pages of the JavaScript API against the package's entry points and the types they declare (types/*.d.ts).
// The pages are read as one, each with the Markdown partials it includes: JavaScript API (reference/javascript.mdx),
// Low-level API and model (agents/api.mdx) and Configuration (reference/configuration.mdx), whose key table
// gen-examples.mjs generates from KEYS. It checks:
// - each entry's exports are the names its .d.ts declares, and each export has a section of its own on one of the
//   pages: an ### (or ##) heading of its name, whose ts block imports it from that entry and declares it as the .d.ts
//   does. The exports are the module's own, imported; a module that imports a peer dependency that is not installed
//   where this runs (React, Pele or fumadocs-core, which a site installs, and which the repository's top folder lacks
//   in CI's Docs job) is read from its source instead: its export function, class, const, let and var, export { … }
//   and export default. Wherever a module can be imported, the names read from its source must be its own, so that
//   the reading is held to the module; any other error of an import is a problem;
// - each option of generate() (ExtractOptions, PageOptions and out) is a row of Configuration's key table, as a key
//   of the configuration gives it (src/config/index.js's flatten), or has a section under "Reading options" or "Page
//   options" (the ## headings with the ids reading-options and page-options), whose line gives its type as the .d.ts
//   does, its default (the value the .d.ts gives, where it gives one) and its flags, those of the keys that give it
//   where it has some; a section is checked wherever there is one;
// - the Config interface is the key table: a row for each of its keys, with its type;
// - each other interface and type the .d.ts files export is on the pages: as a table headed by its name, a row a
//   member with its type (options), or declared in a ts block (results, the model), member for member; a component's
//   props (FortranBadgeProps for FortranBadge) are Components' "Props of" tables, which check-docs holds to them; an
//   option object whose members are all rows of the key table is there;
// - a member of an option object written out in a function's parameters is named in that function's section.
//
//   node scripts/check-api.mjs
//
// It exits 1 when it finds a problem, printing one line per problem with its page's line.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { codeSpans, linkText, readBlocks, readHelp, repo, sections, site, inlineCode, withIncludes } from './check-cli.mjs';

export const apiPage = path.join(site, 'content', 'docs', 'reference', 'javascript.mdx');
/** The pages read as one with JavaScript API: Low-level API and model, and Configuration with its key table. */
export const apiPages = [apiPage, path.join(site, 'content', 'docs', 'agents', 'api.mdx'),
  path.join(site, 'content', 'docs', 'reference', 'configuration.mdx')];
/** Components, whose "Props of" tables hold the components' props (check-docs checks them). */
const componentsPage = path.join(site, 'content', 'docs', 'reference', 'components.mdx');

// ---------------------------------------------------------------- the declarations

/** The text with its comments blanked out (positions kept), and the doc comments with where they end. */
function uncomment(text) {
  let code = '';
  const docs = [];
  for (let i = 0; i < text.length;) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2) + 2;
      if (text.startsWith('/**', i)) docs.push({ end, text: text.slice(i + 3, end - 2).replace(/^\s*\* ?/gm, '').trim() });
      code += text.slice(i, end).replace(/[^\n]/g, ' ');
      i = end;
    } else if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      code += ' '.repeat(stop - i);
      i = stop;
    } else if (text[i] === "'" || text[i] === '"') {
      const j = text.indexOf(text[i], i + 1);
      code += text.slice(i, j + 1);
      i = j + 1;
    } else code += text[i++];
  }
  return { code, docs };
}

/** Where the bracket opened at `from` closes, (), [], {} and <> (not the > of =>) counted. */
function closing(code, from) {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === "'" || c === '"') i = code.indexOf(c, i + 1);
    else if ('([{<'.includes(c)) depth++;
    else if (')]}'.includes(c) || (c === '>' && code[i - 1] !== '=')) {
      if (--depth === 0) return i;
    }
  }
  return -1;
}

/** Splits at a separator outside brackets and strings. */
export function splitTop(code, sep) {
  const out = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "'" || c === '"') i = code.indexOf(c, i + 1);
    else if ('([{<'.includes(c)) depth++;
    else if (')]}'.includes(c) || (c === '>' && code[i - 1] !== '=')) depth--;
    else if (c === sep && depth === 0) {
      out.push(code.slice(last, i));
      last = i + 1;
    }
  }
  out.push(code.slice(last));
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Where a declaration that starts at `from` ends: its ; outside brackets. */
function statementEnd(code, from) {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === "'" || c === '"') i = code.indexOf(c, i + 1);
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ';' && depth === 0) return i;
  }
  return code.length;
}

/** A type written without its blanks, so that two ways of laying it out compare equal. */
export const tight = (t) => String(t).replace(/\s+/g, '').replace(/;(?=[}\]])/g, '').replace(/,(?=[)\]}>])/g, '')
  .replace(/^\|/, '').replace(/;$/, '');

/**
 * The declarations of a .d.ts file: interfaces (with their members), functions, consts and type aliases (with their
 * text as written, `export` and `declare` taken off), and re-exports. The exported declarations of a file it
 * re-exports with `export * from` are its own (types/index.d.ts re-exports types/{extract,pages,model,config}.d.ts),
 * and so are the re-exports of that file; `export { … } from` names its re-exports, each with the file it is from.
 */
export function parseDts(file, seen = new Set([path.resolve(file)])) {
  const text = fs.readFileSync(file, 'utf8');
  const { code, docs } = uncomment(text);
  const decls = new Map();
  const exported = new Set();
  const reexports = [];
  for (const m of code.matchAll(/(^|\n)[ \t]*(export\s+)?(?:declare\s+)?(interface|function|const|type)\s+(\w+)/g)) {
    const kind = m[3];
    const name = m[4];
    const start = m.index + m[1].length;
    if (m[2]) exported.add(name);
    if (kind === 'interface') {
      const open = code.indexOf('{', start);
      const close = closing(code, open);
      decls.set(name, { kind, name, members: parseMembersOf(code, docs, open + 1, close), exported: !!m[2] });
    } else {
      const end = statementEnd(code, start);
      const decl = code.slice(start, end).replace(/^\s*export\s+/, '').replace(/^declare\s+/, '').trim();
      const prev = decls.get(name);
      // a function's overloads: every declaration
      decls.set(name, { kind, name, text: prev?.kind === kind ? `${prev.text};${decl}` : decl, exported: !!m[2] });
    }
  }
  for (const m of code.matchAll(/export\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
    const names = m[1].split(',').map((x) => x.trim()).filter(Boolean);
    reexports.push({ names, from: m[2], file: path.resolve(path.dirname(file), m[2].replace(/\.js$/, '.d.ts')) });
    for (const n of names) exported.add(n);
  }
  for (const m of code.matchAll(/export\s*\*\s*from\s*'([^']+)'/g)) {
    const sub = path.resolve(path.dirname(file), m[1].replace(/\.js$/, '.d.ts'));
    if (seen.has(sub)) continue;
    seen.add(sub);
    const d = parseDts(sub, seen);
    for (const [name, decl] of d.decls) if (decl.exported && !decls.has(name)) decls.set(name, decl);
    for (const n of d.exported) exported.add(n);
    reexports.push(...d.reexports);
  }
  return { file, decls, exported, reexports };
}

/** The members of an interface whose body runs from `from` to `to`, each with the doc comment before it. */
function parseMembersOf(code, docs, from, to) {
  const out = [];
  let depth = 0;
  let start = from;
  const take = (end) => {
    const raw = code.slice(start, end);
    const t = raw.trim();
    if (t) {
      const at = start + raw.indexOf(t);
      const doc = docs.filter((d) => d.end <= at && /^\s*$/.test(code.slice(d.end, at))).at(-1)?.text ?? '';
      out.push({ ...member(t), doc });
    }
    start = end + 1;
  };
  for (let i = from; i < to; i++) {
    const c = code[i];
    if (c === "'" || c === '"') i = code.indexOf(c, i + 1);
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ';' && depth === 0) take(i);
  }
  take(to);
  return out.filter((x) => x.name);
}

/** One member of an object type, as written: name, optional, type; a method's type is its signature. */
export function member(t) {
  const method = /^(\w+)(\??)\s*(?=[(<])/.exec(t);
  const prop = /^(?:readonly\s+)?(\w+|\[[^\]]+\])(\??)\s*:\s*([\s\S]+)$/.exec(t);
  if (method && (!prop || t.search(/[(<]/) < t.indexOf(':'))) {
    return { name: method[1], optional: !!method[2], type: t.slice(method[0].length).trim(), method: true };
  }
  if (prop) return { name: prop[1], optional: !!prop[2], type: prop[3].trim() };
  return { name: null };
}

/** The members of an inline object type `{ a?: string; b: number }`, or null for another type. */
export function inlineMembers(type) {
  const t = type.trim();
  if (!t.startsWith('{') || closing(t, 0) !== t.length - 1) return null;
  return splitTop(t.slice(1, -1), ';').map(member).filter((x) => x.name);
}

/** The value a doc comment gives as a default, where it gives one as code, a quoted string or a number. */
export function docDefault(doc) {
  const pats = [
    /Default:?\s*`([^`]+)`/, /Default:?\s*"([^"]+)"/, /Default:?\s*'([^']+)'/, /Default:?\s*(-?\d+(?:\.\d+)?)\b/,
    /`([^`]+)` (?:by default|\((?:the )?default(?:\)| when\b))/, /\b(\d+(?:\.\d+)?|true|false) \((?:the )?default\)/,
    /\(default (\d+(?:\.\d+)?|true|false)\b/,
  ];
  for (const p of pats) {
    const m = p.exec(doc);
    if (m) return m[1];
  }
  return null;
}

/** A value as code, without the quotes of a string. */
const bare = (s) => String(s).trim().replace(/^(['"])(.*)\1$/, '$2');

// ---------------------------------------------------------------- the modules' exports

/**
 * The names a module's source exports, each statement at the start of a line: export function (async, or a
 * generator), class, const, let and var, export { a, b as c } (from another module or not) and export default; null
 * for a form this does not read, such as export * or export const { a } = …, whose names it cannot list.
 */
export function sourceExports(js) {
  const names = [];
  for (const m of String(js).matchAll(/^export\b/gm)) {
    const rest = js.slice(m.index + 'export'.length);
    // a name, and not the first of a list (export let a, b), whose others this would miss
    const one = /^\s+(?:(?:async\s+)?function\b\s*\*?\s*([\w$]+)|(?:class|const|let|var)\s+([\w$]+)(?![\w$])(?!\s*,)|(default)\b)/
      .exec(rest);
    const list = /^\s*\{([^}]*)\}/.exec(rest);
    if (one) names.push(one[1] ?? one[2] ?? one[3]);
    else if (list) {
      names.push(...list[1].split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.split(/\s+as\s+/).at(-1)));
    } else return null;
  }
  return names;
}

/**
 * What a module of the package exports: { names } imported, with fromSource, the names its source gives (null where
 * this cannot read them); { names: fromSource, missing } where the import stops at `missing`, a package of `peers` that
 * is not installed here; or { error } where it stops otherwise.
 */
async function moduleExports(file, peers) {
  const fromSource = sourceExports(fs.readFileSync(file, 'utf8'));
  try {
    return { names: Object.keys(await import(pathToFileURL(file).href)), fromSource };
  } catch (error) {
    // Node.js names the package, not the path in it: Cannot find package 'fumadocs-core' imported from …
    const pkg = error?.code === 'ERR_MODULE_NOT_FOUND'
      ? /^Cannot find package '([^']+)'/.exec(error.message)?.[1] : null;
    if (pkg && peers.includes(pkg)) return { names: fromSource, missing: pkg };
    return { error };
  }
}

// ---------------------------------------------------------------- the check

async function main() {
  const problems = [];
  const rel = (file) => path.relative(process.cwd(), file);
  // the pages, read as one: each block knows the page and line it comes from (a partial's, where it is included)
  const blocks = [];
  const secs = [];
  for (const file of apiPages) {
    if (!fs.existsSync(file)) {
      problems.push(`${rel(file)}: missing`);
      continue;
    }
    const page = withIncludes(file);
    const own = readBlocks(page.text).map((b) => ({ ...b, page: file, where: (n) => page.where(n ?? b.line) }));
    blocks.push(...own);
    secs.push(...sections(own));
  }
  const whereOf = (b, line) => (b ? b.where(line ?? b.line) : `${rel(apiPage)}:1`);
  const at = (b, msg, line) => problems.push(`${whereOf(b, line)}: ${msg}`);

  // ---- the entry points, their declarations and their exports
  const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
  // the packages a site installs for the entry points that import them, which the package does not install
  const peers = Object.keys(pkg.peerDependencies ?? {});
  const entries = [];
  for (const [key, target] of Object.entries(pkg.exports)) {
    if (typeof target !== 'object' || !target.types) continue;
    const name = key === '.' ? pkg.name : `${pkg.name}/${key.slice(2)}`;
    const dts = parseDts(path.join(repo, target.types));
    const src = path.join(repo, target.default);
    const read = await moduleExports(src, peers);
    const list = (names) => [...names].sort().join(', ');
    if (read.error) {
      problems.push(`${name}: ${rel(src)} cannot be imported: ${String(read.error.message).split('\n')[0]}`);
    } else if (read.missing && !read.names) {
      problems.push(`${name}: ${rel(src)} imports ${read.missing}, which is not installed here, and its exports cannot `
        + 'be read from its source: change sourceExports in check-api.mjs');
    } else if (!read.missing && read.fromSource && list(read.fromSource) !== list(read.names)) {
      problems.push(`${name}: its source reads as exporting ${list(read.fromSource)}, where ${rel(src)} exports `
        + `${list(read.names)}: change sourceExports in check-api.mjs, which reads it where a peer is not installed`);
    }
    entries.push({ key, name, dts, runtime: read.names ? [...read.names].sort() : null, missing: read.missing });
  }
  // a re-exported name: its declaration where it is declared
  const declOf = (entry, name) => {
    if (entry.dts.decls.has(name)) return entry.dts.decls.get(name);
    for (const r of entry.dts.reexports) {
      if (!r.names.includes(name)) continue;
      return parseDts(r.file).decls.get(name);
    }
    return null;
  };
  for (const e of entries) {
    const declared = [...e.dts.exported].filter((n) => e.dts.decls.get(n)?.kind !== 'interface' && e.dts.decls.get(n)?.kind !== 'type').sort();
    if (e.runtime && declared.join(' ') !== e.runtime.join(' ')) {
      problems.push(`${e.name}: exports ${e.runtime.join(', ')}, where its types declare ${declared.join(', ')}`);
    }
    e.values = declared;
  }

  // ---- each export's section: a ts block that imports it and declares it as the .d.ts does
  const signature = new Map();
  for (const s of secs) {
    const ts = s.blocks.find((b) => b.type === 'code' && /^tsx?$/.test(b.lang));
    const imp = ts && /^import\s*\{\s*(\w+)\s*\}\s*from\s*'([^']+)';?\s*$/.exec(ts.body.find((l) => l.trim()) ?? '');
    if (!imp) continue;
    const first = signature.get(s.heading.text);
    if (first) at(s.heading, `${s.heading.text}: a second section of it, besides ${whereOf(first.section.heading)}`);
    else signature.set(s.heading.text, { section: s, block: ts, name: imp[1], from: imp[2] });
  }
  let exportCount = 0;
  for (const e of entries) {
    for (const name of e.values) {
      exportCount++;
      const sig = signature.get(name);
      if (!sig) {
        at(null, `${name} (${e.name}) has no section: ### ${name}, with a ts block that imports it`);
        continue;
      }
      const from = entries.find((x) => x.name === sig.from);
      if (!from || !from.values.includes(name)) {
        at(sig.block, `${sig.from} does not export ${name}`, sig.block.line + 1);
        continue;
      }
      if (sig.name !== name) at(sig.block, `the section of ${name} imports ${sig.name}`, sig.block.line + 1);
      const want = declOf(from, name);
      const said = sig.block.body.slice(sig.block.body.findIndex((l) => l.trim().startsWith('import')) + 1).join('\n');
      const decls = splitTop(uncomment(said).code, ';').filter((d) => new RegExp(`^(?:function|const)\\s+${name}\\b`).test(d));
      const got = decls.map((d) => tight(d)).join(';');
      if (!want) at(sig.block, `${name}: no declaration in ${e.dts.file}`);
      else if (got !== tight(want.text)) {
        at(sig.block, `${name} is declared ${want.text.replace(/\s+/g, ' ')}, not ${decls.join('; ').replace(/\s+/g, ' ') || '(nothing)'}`,
          sig.block.line + 1);
      }
      // the members of an object written out in its parameters are named in the section
      const params = /^function\s+\w+\s*(?:<[^(]*>)?\s*\(([\s\S]*)\)\s*:/.exec(want?.text ?? '');
      if (params) {
        // a span that names it: `name`, or `name: value` as an example writes it
        const named = new Set(inlineCode(sig.section.blocks).map((c) => c.split(/[:=.\s]/)[0]));
        for (const p of splitTop(params[1], ',')) {
          const type = p.replace(/^\w+\??\s*:\s*/, '');
          for (const part of splitTop(type, '&')) {
            for (const mem of inlineMembers(part) ?? []) {
              if (!named.has(mem.name)) at(sig.section.heading, `${name}: the section does not name the option \`${mem.name}\``);
            }
          }
        }
      }
    }
  }
  for (const [title, sig] of signature) {
    if (!entries.some((e) => e.values.includes(title))) at(sig.section.heading, `### ${title}: no entry exports ${title}`);
  }

  // ---- Configuration's key table, and the options of generate() each key gives (src/config/index.js's flatten)
  const configPage = apiPages[2];
  const keyTable = blocks.find((b) => b.page === configPage && b.type === 'table' && /^key$/i.test(b.header[0]));
  const tableKeys = new Map();
  if (!keyTable) {
    problems.push(`${rel(configPage)}: no key table (| Key | Type | … |), which gen-examples writes into `
      + 'docs/snippets/generated/config-keys.mdx for the page to include');
  } else {
    const typeCol = keyTable.header.findIndex((h) => /^type$/i.test(h));
    for (const r of keyTable.rows) {
      const k = codeSpans(r.cells[0])[0];
      if (k) tableKeys.set(k, { type: codeSpans(r.cells[typeCol] ?? '')[0] ?? '', line: r.line });
    }
  }
  const { KEYS, setPath } = await import(pathToFileURL(path.join(repo, 'src/config/defaults.js')).href);
  const { flatten } = await import(pathToFileURL(path.join(repo, 'src/config/index.js')).href);
  // a value of a key's type, to see which option of generate() the key becomes
  const sample = (row) => (row.default !== undefined ? structuredClone(row.default) : /\[\]$|^Array</.test(row.type) ? []
    : /^boolean/.test(row.type) ? true : /^number/.test(row.type) ? 1 : /^(Record|Partial|LinkProviders|\{)/.test(row.type)
      ? {} : 'x');
  const optionKeys = new Map();
  for (const row of KEYS) {
    if (row.cliOnly) continue;
    const config = {};
    setPath(config, row.key, sample(row));
    let names = Object.keys(flatten(config));
    const group = row.key.includes('.') ? row.key.split('.')[0] : null;
    // an object of generate() that flatten keeps only with another of its keys (fypp's command, repo's url)
    for (const other of names.length || !group ? [] : KEYS.filter((k) => k.key.startsWith(`${group}.`) && k !== row)) {
      const both = structuredClone(config);
      setPath(both, other.key, sample(other));
      const got = Object.keys(flatten(both));
      if (got.includes(group)) {
        names = [group];
        break;
      }
    }
    for (const n of names) optionKeys.set(n, [...(optionKeys.get(n) ?? []), row.key]);
  }
  const index = entries.find((e) => e.key === '.');
  // the Config interface is the key table: its keys, a group's to one level (output.project is one key), and types
  const configDecl = index.dts.decls.get('Config');
  if (configDecl && keyTable) {
    const paths = new Map();
    for (const m of configDecl.members) {
      const inner = inlineMembers(m.type);
      if (inner) for (const sub of inner) paths.set(`${m.name}.${sub.name}`, sub.type);
      else paths.set(m.name, m.type);
    }
    for (const [k, type] of paths) {
      const row = tableKeys.get(k);
      if (!row) at(keyTable, `Config's ${k} (types/config.d.ts) has no row in the key table`);
      else if (tight(row.type) !== tight(type)) at(keyTable, `${k}: type ${type.replace(/\s+/g, ' ')} in Config, not ${row.type}`, row.line);
    }
    for (const [k, row] of tableKeys) if (!paths.has(k)) at(keyTable, `${k}: Config (types/config.d.ts) has no such key`, row.line);
  }

  // ---- the options of generate(): ExtractOptions and PageOptions, a row of the key table or a section each, and out
  const groups = { 'reading-options': 'ExtractOptions', 'page-options': 'PageOptions' };
  const generateDecl = index.dts.decls.get('generate')?.text ?? '';
  const outMember = inlineMembers(/\{\s*out[^}]*\}/.exec(generateDecl)?.[0] ?? '') ?? [];
  const optionSections = new Map();
  for (const s of secs) {
    const group = groups[s.h2?.id];
    if (s.heading.depth !== 3 || !group) continue;
    const first = s.blocks[0]?.type === 'para' ? s.blocks[0] : null;
    const line = first ? linkText(first.text.replace(/\n/g, ' ')) : '';
    const parts = line.split(' · ');
    if (optionSections.has(s.heading.text)) at(s.heading, `### ${s.heading.text}: a second section of the option`);
    optionSections.set(s.heading.text, {
      section: s, group, first: first ?? s.heading, text: line,
      type: /^Type `/.test(parts[0] ?? '') ? codeSpans(parts[0])[0] : undefined,
      default: /^default:\s*(.*)$/.exec(parts[1] ?? '')?.[1],
      flags: /^flags?:\s*(.*)$/.exec(parts[2] ?? '')?.[1],
    });
  }
  const optionMembers = [];
  for (const [id, iface] of Object.entries(groups)) {
    const d = index.dts.decls.get(iface);
    if (!d) {
      problems.push(`types/index.d.ts declares no ${iface}`);
      continue;
    }
    const members = iface === 'PageOptions' ? [...outMember.map((m) => ({ ...m, doc: 'generate' })), ...d.members] : d.members;
    for (const m of members) optionMembers.push({ ...m, iface, group: id });
  }
  const inTable = (name) => (optionKeys.get(name) ?? []).some((k) => tableKeys.has(k));
  let tabled = 0;
  for (const m of optionMembers) {
    const s = optionSections.get(m.name);
    if (!s) {
      if (inTable(m.name)) tabled++;
      else {
        at(null, `${m.iface}.${m.name} is no row of Configuration's key table and has no section under the ${m.group} `
          + `heading: ### ${m.name} [#${m.name.toLowerCase()}]`);
      }
      continue;
    }
    if (s.group !== m.iface) at(s.section.heading, `${m.name} is an option of ${m.iface}, not of ${s.group}`);
    if (!s.section.heading.id) at(s.section.heading, `### ${m.name}: no explicit [#id]`);
    if (s.type === undefined || s.default === undefined || s.flags === undefined) {
      at(s.first, `${m.name}: the line under the heading reads "Type \`TYPE\` · default: VALUE · flag: FLAGS", not ${JSON.stringify(s.text.slice(0, 100))}`);
      continue;
    }
    const inline = inlineMembers(m.type);
    if (inline ? s.type !== 'object' : tight(s.type) !== tight(m.type)) {
      at(s.first, `${m.name}: type ${inline ? 'object' : m.type.replace(/\s+/g, ' ')}, not ${s.type}`);
    }
    const lit = docDefault(m.doc);
    if (lit !== null && !codeSpans(s.default).map(bare).includes(bare(lit))) {
      at(s.first, `${m.name}: default ${lit}, as its type's doc says, not ${s.default}`);
    }
    s.member = m;
  }
  for (const [name, s] of optionSections) {
    if (!s.member) at(s.section.heading, `### ${name}: no option of ${s.group} (types/index.d.ts)`);
  }

  // ---- the flags: those of the keys that give the option; an option no key gives names flags the helps have
  const help = await readHelp();
  const helpFlags = new Set(help.options.flatMap((o) => o.flags));
  const aliasOf = new Map(help.options.flatMap((o) => (o.flags.length > 1 ? [[o.flags[0], o.flags.at(-1)]] : [])));
  const canon = (f) => aliasOf.get(f) ?? f;
  const flagOf = new Map(KEYS.filter((k) => k.flag).map((k) => [k.key, k.flag]));
  for (const [name, s] of optionSections) {
    if (!s.member || s.flags === undefined) continue;
    const said = [...new Set(codeSpans(s.flags).filter((f) => f.startsWith('-')).map((f) => canon(f.split(' ')[0])))].sort();
    if (optionKeys.has(name)) {
      const want = [...new Set(optionKeys.get(name).map((k) => flagOf.get(k)).filter(Boolean))].sort();
      if (said.join(' ') !== want.join(' ')) at(s.first, `${name}: the flags ${said.join(', ') || 'none'}, where its keys have ${want.join(', ') || 'none'}`);
    } else {
      for (const f of said) if (!helpFlags.has(f)) at(s.first, `${name}: ${f} is no option of the helps`);
    }
  }

  // ---- the other interfaces and types: a table of each option type, a ts block of each other one
  const tables = new Map();
  for (const b of blocks) {
    if (b.type !== 'table') continue;
    const head = codeSpans(b.header[0])[0];
    if (head) tables.set(head, b);
  }
  const blockDecls = new Map();
  for (const b of blocks) {
    if (b.type !== 'code' || !/^tsx?$/.test(b.lang)) continue;
    const { code } = uncomment(b.body.join('\n'));
    for (const m of code.matchAll(/(^|\n)\s*(interface|type)\s+(\w+)/g)) {
      const start = m.index + m[1].length;
      if (m[2] === 'interface') {
        const open = code.indexOf('{', start);
        blockDecls.set(m[3], { kind: 'interface', members: splitTop(code.slice(open + 1, closing(code, open)), ';').map(member), block: b });
      } else {
        blockDecls.set(m[3], { kind: 'type', text: code.slice(start, statementEnd(code, start)).trim(), block: b });
      }
    }
  }
  const inlineTypes = new Map();
  for (const m of optionMembers) {
    const inl = inlineMembers(m.type);
    if (inl) inlineTypes.set(m.name, inl.map((x) => ({ ...x, doc: '' })));
  }
  const typeNames = [];
  for (const e of entries) {
    for (const [n, d] of e.dts.decls) if (d.exported && (d.kind === 'interface' || d.kind === 'type') && !groups[n]) typeNames.push([n, d]);
  }
  for (const [n] of inlineTypes) typeNames.push([n, { kind: 'interface', members: inlineTypes.get(n), inline: true }]);
  // a component's props: its "Props of" table on Components, which check-docs holds to them
  const components = fs.existsSync(componentsPage) ? fs.readFileSync(componentsPage, 'utf8') : '';
  const propsOf = new Map();
  for (const e of entries) {
    for (const d of e.dts.decls.values()) {
      const m = d.kind === 'function' ? /^function\s+(\w+)\s*\(\s*props\s*:\s*(\w+)\s*\)/.exec(d.text) : null;
      if (m) propsOf.set(m[2], m[1]);
    }
  }
  const onComponents = (name) => propsOf.has(name)
    && new RegExp(`^#{2,4}\\s+Props of ${propsOf.get(name)}(?:\\s+\\[#[^\\]]+\\])?\\s*$`, 'm').test(components);
  // an option object of generate() whose members are each a key of the table (cpp, repo, HpcPageOptions)
  const optionOf = new Map();
  for (const m of optionMembers) {
    if (inlineMembers(m.type)) optionOf.set(m.name, m.name);
    else if (/^\w+$/.test(m.type.trim())) optionOf.set(m.type.trim(), m.name);
  }
  // (or the object one key gives whole, such as output.project, whose type the table shows)
  const keyed = (name, d) => {
    const opt = optionOf.get(name);
    const keys = optionKeys.get(opt) ?? [];
    if (keys.length === 1) return tableKeys.has(keys[0]);
    const mems = (d.members ?? []).filter((m) => !m.name.startsWith('['));
    return !!opt && mems.length > 0 && mems.every((m) => keys.some((k) => k.split('.').at(-1) === m.name && tableKeys.has(k)));
  };
  const compareMembers = (name, want, got, b, what) => {
    for (const w of want) {
      const g = got.find((x) => x.name === w.name);
      if (!g) at(b, `${name}.${w.name} is not in its ${what}`);
      else if (tight(g.type) !== tight(w.type) || !!g.optional !== !!w.optional) {
        at(b, `${name}.${w.name}${w.optional ? '?' : ''}: ${w.type.replace(/\s+/g, ' ')}, not ${g.name}${g.optional ? '?' : ''}: ${g.type}`, g.line);
      }
    }
    for (const g of got) if (!want.some((w) => w.name === g.name)) at(b, `${name} has no member ${g.name}`, g.line);
  };
  let elsewhere = 0;
  for (const [name, d] of typeNames) {
    if (name === 'ExtractOptions' || name === 'PageOptions') continue;
    const table = tables.get(name);
    const block = blockDecls.get(name);
    if (!table && !block) {
      if (name === 'Config' && keyTable) elsewhere++;
      else if (onComponents(name) || keyed(name, d)) elsewhere++;
      else at(null, `${name} (${d.inline ? 'an option object' : d.kind}) is not on the pages: a table headed \`${name}\`, or a ts block`);
      continue;
    }
    if (table) {
      const col = (re) => table.header.findIndex((h) => re.test(h));
      const typeCol = col(/^type$/i);
      const defCol = col(/^default$/i);
      if (typeCol < 0) {
        at(table, `the table of ${name} has no Type column`);
        continue;
      }
      const got = table.rows.map((r) => {
        const cell = codeSpans(r.cells[0])[0] ?? r.cells[0];
        return { name: cell.replace(/\?$/, ''), optional: cell.endsWith('?'), type: codeSpans(r.cells[typeCol])[0] ?? r.cells[typeCol], line: r.line, def: r.cells[defCol] ?? '' };
      });
      const want = d.kind === 'interface' ? d.members : [];
      // an index signature has no row
      compareMembers(name, want.filter((m) => !m.name.startsWith('[')), got, table, 'table');
      for (const w of want) {
        const lit = docDefault(w.doc ?? '');
        const g = got.find((x) => x.name === w.name);
        if (lit !== null && g && defCol >= 0 && !codeSpans(g.def).map(bare).includes(bare(lit))) at(table, `${name}.${w.name}: default ${lit}, as its doc says`, g.line);
      }
    }
    if (block) {
      if (d.kind === 'type') {
        if (tight(block.text) !== tight(d.text)) at(block.block, `type ${name} is ${d.text.replace(/\s+/g, ' ')}, not ${block.text.replace(/\s+/g, ' ')}`);
      } else compareMembers(name, d.members, block.members, block.block, 'ts block');
    }
  }
  for (const [name, b] of blockDecls) {
    if (!typeNames.some(([n]) => n === name) && !['ExtractOptions', 'PageOptions'].includes(name)) at(b.block, `${name}: the .d.ts files declare no such type`);
  }

  for (const p of problems) console.log(p);
  // the entries read from their source, and the peers whose absence made it so
  const fromSource = entries.filter((e) => e.missing && e.runtime);
  const absent = [...new Set(fromSource.map((e) => e.missing))];
  const and = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  const note = fromSource.length ? ` (${and(fromSource.map((e) => e.name))} read from their source, as `
    + `${and(absent)} ${absent.length === 1 ? 'is' : 'are'} not installed here)` : '';
  console.log(`check-api: ${exportCount} exports of ${entries.length} entry points${note}, `
    + `${optionMembers.length} options of generate() (${tabled} of them in Configuration's key table alone) and `
    + `${typeNames.length} other types and option objects (${elsewhere} on Components or in the key table) checked in `
    + `${apiPages.map(rel).join(', ')}; ${problems.length} problems`);
  process.exitCode = problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) await main();
