// Checks the Command line page (content/docs/reference/cli.mdx) against the command it describes, bin/fumadocs-fortran.js
// and its commands (src/cli/). The page is read with the Markdown partials it includes (<include>….mdx</include>), such
// as the generated tables of docs/snippets/generated/:
// - the help partial the page includes (snippets/cli/help.txt) is what `fumadocs-fortran --help` prints; `--write`
//   rewrites it from there;
// - each command of the help has a section (## dump, ## trim-export), and no code on the page names another command;
// - each option of the commands' helps (`fumadocs-fortran <command> --help`: its Options, Reading options and Config
//   options) has a section of its own, an ### heading that writes the option as the help does, with an explicit id,
//   and the page has no option section the helps lack. The line under the heading names the commands whose help lists
//   the option (or "any command"; and "repeatable" where the help says so), its default (the help's own where the help
//   gives one, or what a run shows, for the paths and the title) and the configuration key it sets, linked to its row
//   on Configuration (`config: [`output.dir`](/docs/reference/configuration#output-dir)`), or `config: none`;
// - the values an option takes (its choices, the providers of --links in src/emit/library.js) and the extensions a
//   folder is searched for (src/source/form.js);
// - every option a fumadocs-fortran command on the page uses is one the helps list, and each output the page quotes in
//   a text block after such a command is what the command prints, run in a scratch folder whose src/ holds
//   examples/modern/src (times masked);
// - the exit codes and messages: each message the commands can write after `fumadocs-fortran: ` (the literals of
//   src/cli/'s UsageError and say(io, …), the options' parse messages, the configuration's errors) and each message the
//   runs of RUNS print has a row in the messages table, and each row is one of them; the exit codes of those runs are
//   those of the exit code table; the diagnostic line generate writes has the form the page gives;
// - the diagnostic codes src/ writes are those of the diagnostics table, and a code's row gives each message src/
//   writes with it, and no other;
// - the environment variables bin/ and src/ read are those the page names.
//
//   node scripts/check-cli.mjs [--write]
//
// It exits 1 when it finds a problem, printing one line per problem with the page's line (or the partial's). check-docs,
// check-api, check-ir and gen-examples read the help, the page's blocks and src/'s messages through the functions
// exported here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const site = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const repo = path.dirname(site);
export const bin = path.join(repo, 'bin', 'fumadocs-fortran.js');
export const cliPage = path.join(site, 'content', 'docs', 'reference', 'cli.mdx');
/** The Configuration page's path on the site, whose generated table has a row, with its own id, for each key. */
export const CONFIG_ROUTE = '/docs/reference/configuration';

/** The id of a configuration key's row on Configuration: `output.baseUrl` is `output-baseurl`. */
export const keyId = (key) => key.toLowerCase().replace(/[^a-z0-9]+/g, '-');

// ---------------------------------------------------------------- a page's blocks

/**
 * An inline code span, as CommonMark reads one: a run of backticks, then the text up to the next run of as many, no
 * more and no fewer, so that `` ```mermaid `` and ` ```mermaid ` are one span each; it never crosses a blank line.
 */
export const CODE_SPAN = /(?<!`)(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?[^`])(?<!`)\1(?!`)/g;

/** The contents of the inline code spans of some Markdown text, in order. */
export function codeSpans(text) {
  const out = [];
  for (const m of String(text).matchAll(CODE_SPAN)) {
    let s = m[2].replace(/\n/g, ' ');
    if (/^ .* $/.test(s)) s = s.slice(1, -1);
    out.push(s);
  }
  return out;
}

/** Markdown links as their text. */
export const linkText = (text) => String(text).replace(/\[((?:[^\]`]|`[^`]*`)*)\]\([^)]*\)/g, '$1');

/** A table row's cells, split at the pipes that are not escaped, with `\|` read as `|`. */
export function cells(row) {
  const inner = row.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

/**
 * A page's text with the Markdown partials it includes put in place: a line that holds only `<include>FILE</include>`,
 * without a lang attribute, whose FILE ends in .md or .mdx (relative to the page), is replaced by that file's text,
 * without its front matter and its MDX comments' lines, and with its own includes put in place. `where(n)` gives the
 * file and line a line of the result comes from (`content/docs/reference/cli.mdx:12`, or the partial's), for messages,
 * relative to `base`; `includes` lists the partials (absolute paths), and `missing` the includes that name no file.
 * @param {string} file
 * @param {{ base?: string, text?: string }} [options]
 */
export function withIncludes(file, { base = process.cwd(), text } = {}) {
  const lines = [];
  const from = [];
  const includes = [];
  const missing = [];
  const rel = (f) => path.relative(base, f).split(path.sep).join('/');
  const walk = (f, t, depth) => {
    t.split('\n').forEach((line, i) => {
      const m = /^\s*<include>([^<>]+\.mdx?)(?:#[^<]*)?<\/include>\s*$/.exec(line);
      if (m && depth < 5) {
        const target = path.resolve(path.dirname(f), m[1].trim());
        let body = null;
        try {
          body = fs.readFileSync(target, 'utf8');
        } catch {
          missing.push({ at: `${rel(f)}:${i + 1}`, file: target });
        }
        if (body !== null) {
          includes.push(target);
          // the partial's front matter and its comment lines, such as the generator's banner, are no part of the page
          const front = /^---\n[\s\S]*?\n---\n/.exec(body)?.[0] ?? '';
          const rest = body.slice(front.length);
          const skip = front.split('\n').length - 1;
          const shown = rest.split('\n').map((l) => (/^\s*\{\/\*.*\*\/\}\s*$/.test(l) ? '' : l)).join('\n');
          walk(target, shown, depth + 1);
          // the lines it took have the partial's numbers, past its front matter
          for (let k = from.length - 1; k >= 0 && from[k].file === target && from[k].shift === undefined; k--) {
            from[k].line += skip;
            from[k].shift = true;
          }
          return;
        }
      }
      lines.push(line);
      from.push({ file: f, line: i + 1 });
    });
  };
  walk(file, text ?? fs.readFileSync(file, 'utf8'), 0);
  return {
    text: lines.join('\n'), includes, missing,
    where: (n) => {
      const w = from[n - 1];
      return w ? `${rel(w.file)}:${w.line}` : `${rel(file)}:${n}`;
    },
  };
}

/**
 * The blocks of an MDX page, each with its line: headings (with their explicit [#id]), fenced code, tables, JSX and
 * paragraphs. The front matter is skipped.
 */
export function readBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  let i = lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t) {
      i++;
      continue;
    }
    // a backtick fence's info string holds no backtick (CommonMark), so ```` ```math ```` in a line is inline code
    const fence = /^(`{3,}|~{3,})(.*)$/.exec(t);
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      const start = i;
      const close = new RegExp(`^${fence[1][0] === '`' ? '`' : '~'}{${fence[1].length},}$`);
      const body = [];
      for (i++; i < lines.length && !close.test(lines[i].trim()); i++) body.push(lines[i]);
      i++;
      const [lang = '', ...meta] = fence[2].trim().split(/\s+/);
      blocks.push({ type: 'code', lang, meta: meta.join(' '), body, line: start + 1 });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)(?:\s+\[#([^\]]+)\])?\s*$/.exec(t);
    if (heading) {
      blocks.push({ type: 'heading', depth: heading[1].length, text: heading[2], id: heading[3] ?? null, line: i + 1 });
      i++;
      continue;
    }
    if (t.startsWith('|')) {
      const start = i;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(lines[i++]);
      const [head, , ...rest] = rows;
      blocks.push({
        type: 'table', header: cells(head), rows: rest.map((r, k) => ({ cells: cells(r), line: start + 3 + k })),
        text: rest.join('\n'), line: start + 1,
      });
      continue;
    }
    const start = i;
    const para = [];
    const opens = (l) => /^(#{1,6}\s|\|)/.test(l) || (/^(`{3,}|~{3,})/.test(l) && !/^`{3,}.*`/.test(l));
    while (i < lines.length && lines[i].trim() && (i === start || !opens(lines[i].trim()))) para.push(lines[i++]);
    blocks.push({ type: t.startsWith('<') ? 'jsx' : 'para', text: para.join('\n'), line: start + 1 });
  }
  return blocks;
}

/** The sections under the ## and ### headings: each heading with its blocks up to the next such heading. */
export function sections(blocks) {
  const out = [];
  let h2 = null;
  let cur = null;
  for (const b of blocks) {
    if (b.type === 'heading' && b.depth <= 3) {
      if (b.depth === 2) h2 = b;
      cur = { heading: b, h2: b.depth === 3 ? h2 : null, blocks: [] };
      out.push(cur);
    } else if (cur) cur.blocks.push(b);
  }
  return out;
}

/** The inline code of some blocks' text (paragraphs, JSX and tables; not code blocks). */
export const inlineCode = (blocks) => blocks.flatMap((b) => (b.type === 'code' || b.type === 'heading' ? [] : codeSpans(b.text)));

// ---------------------------------------------------------------- the help

/** The help, as the command prints it: `fumadocs-fortran --help`, or a command's with `command`. */
export function realHelp(command) {
  const r = spawnSync(process.execPath, [bin, ...(command ? [command] : []), '--help'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`fumadocs-fortran ${command ? `${command} ` : ''}--help exited with ${r.status}: ${r.stderr}`);
  return r.stdout;
}

/** A help's block titles: the commands, a command's own options, and the reading and config options. */
const TITLE = /^(Commands|Options|Reading options|Config options)(?: \((.*)\))?:$/;
/** The groups of the options, by the title of their block in a help (the untitled block of -h and -v is ''). */
const GROUPS = { Options: 'own', 'Reading options': 'reading', 'Config options': 'config', '': 'global' };

/**
 * One help as the command prints it: its commands (the main help's: each with its usage, its name and its description,
 * continuation lines joined), and its options, each with its spec as the help writes it (`-o, --out DIR`), its flags,
 * its value's name, its description (continuation lines joined), the default its description gives, whether it is
 * repeatable, and its group: `own`, `reading`, `config` or `global` (-h and -v).
 */
export function parseHelp(help) {
  const lines = help.split('\n');
  const commands = [];
  const options = [];
  // the column the descriptions start in: the most common end of the gap after a spec
  const starts = lines.map((l) => /^ {2}\S.*?\S {2,}(?=\S)/.exec(l)?.[0].length).filter(Boolean);
  const count = (n) => starts.filter((x) => x === n).length;
  const col = [...starts].sort((a, b) => count(b) - count(a))[0];
  // the block of rows the line is in: a title's, '' for the untitled one (-h and -v), null outside the blocks
  let block = null;
  let last = null;
  let blank = true;
  for (const line of lines) {
    if (!line.trim()) {
      blank = true;
      last = null;
      continue;
    }
    const title = TITLE.exec(line);
    if (title) {
      block = title[1];
      blank = false;
      continue;
    }
    // a line at the left edge is the usage, the summary or a note
    if (/^\S/.test(line)) {
      block = null;
      last = null;
      blank = false;
      continue;
    }
    // a row right after a blank line, with no title before it, opens the untitled block
    if (blank && /^ {2}\S/.test(line)) block = '';
    blank = false;
    if (/^ {2}\S/.test(line)) {
      const spec = line.slice(0, col).trim();
      const text = line.slice(col).trim();
      if (block === 'Commands') {
        last = { name: spec.split(/\s+/)[0], spec, description: text, paths: /\[paths…\]/.test(spec) };
        commands.push(last);
        continue;
      }
      const m = /^((?:-\w|--[\w-]+)(?:, (?:-\w|--[\w-]+))*)(?: (\S+))?$/.exec(spec);
      if (m && block !== null) {
        last = {
          spec, flags: m[1].split(', '), value: m[2] ?? null, description: text, first: text,
          group: GROUPS[block] ?? 'own',
        };
        options.push(last);
        continue;
      }
    }
    if (last && /^ {3,}\S/.test(line)) last.description += ` ${line.trim()}`;
  }
  // the default its first line gives: (default X), or X (default) where X is one of its values; a later line's names
  // another value's default (--links: mpi: openmpi (default))
  for (const o of options) {
    o.default = /\(default ([^):]+)\)/.exec(o.first)?.[1] ?? /(\S+) \(default\)/.exec(o.first)?.[1] ?? null;
    o.repeatable = /\(repeatable\)|\brepeatable\b/.test(o.description);
    delete o.first;
  }
  return { commands, options };
}

/**
 * Every command's help read as one: the commands of the main help, in its order, each with its own help's text; and
 * every option of the commands' helps, merged by its spec, with the commands whose help lists it (`any` for -h and -v,
 * which every command takes) and, where the command's spec sets a configuration key, that key (src/cli's specs, made
 * from KEYS) and the values it takes. `main` is the main help's text.
 */
export async function readHelp() {
  const main = realHelp();
  const parsed = parseHelp(main);
  const { COMMANDS } = await import(pathToFileURL(path.join(repo, 'src/cli/index.js')).href);
  const { optionText } = await import(pathToFileURL(path.join(repo, 'src/cli/help.js')).href);
  const { KEY } = await import(pathToFileURL(path.join(repo, 'src/config/defaults.js')).href);
  const options = new Map();
  const commands = [];
  for (const c of parsed.commands) {
    const text = realHelp(c.name);
    commands.push({ ...c, help: text });
    const own = COMMANDS.find((x) => x.name === c.name);
    for (const o of parseHelp(text).options) {
      const spec = own?.options.find((s) => optionText(s) === o.spec);
      const have = options.get(o.spec);
      if (have) {
        if (!have.commands.includes(c.name)) have.commands.push(c.name);
        have.default ??= o.default;
        have.repeatable ||= o.repeatable;
        have.key ??= spec?.key ?? null;
        continue;
      }
      const row = spec?.key ? KEY.get(spec.key) : null;
      options.set(o.spec, {
        ...o, commands: [c.name], key: spec?.key ?? null,
        choices: (spec?.choices ?? row?.choices ?? null)?.map(String) ?? null,
      });
    }
  }
  // the main help's own: -h and -v, which every command takes
  for (const o of parsed.options) {
    if (!options.has(o.spec)) options.set(o.spec, { ...o, commands: [], key: null, choices: null });
  }
  for (const o of options.values()) {
    if (o.flags.includes('--help') || o.flags.includes('--version')) o.commands = ['any'];
  }
  return { main, commands, options: [...options.values()] };
}

// ---------------------------------------------------------------- the page's option sections

/**
 * The option sections of the Command line page: the ### headings that write an option (they start with -) and the
 * Paths heading, each with the line under it split at ' · ': the commands (or "any command", and "repeatable"), the
 * default (`default: …`) and the configuration key (`config: …`, a code span linked to its row on Configuration, or
 * `config: none`).
 */
export function pageOptions(text) {
  const out = [];
  for (const s of sections(readBlocks(text))) {
    const h = s.heading;
    if (h.depth !== 3 || !(h.text.startsWith('-') || h.text === 'Paths')) continue;
    const first = s.blocks[0]?.type === 'para' ? s.blocks[0] : null;
    const raw = first ? first.text.replace(/\n/g, ' ') : '';
    const line = linkText(raw);
    const parts = line.split(' · ');
    const rawParts = raw.split(' · ');
    const words = codeSpans(parts[0] ?? '');
    const def = /^default:\s*(.*)$/.exec(parts[1] ?? '')?.[1];
    const config = /^config:\s*(.*)$/.exec(parts[2] ?? '')?.[1];
    out.push({
      heading: h.text, id: h.id, line: h.line, lineAt: first?.line ?? h.line, lineText: line, parts,
      commands: /^any command\b/.test(parts[0] ?? '') ? ['any'] : words.filter((w) => /^[a-z][a-z-]*$/.test(w)),
      usage: h.text === 'Paths' ? words.find((w) => w.startsWith('[')) ?? null : h.text,
      repeatable: /\brepeatable\b/.test(parts[0] ?? ''),
      default: def === undefined ? undefined : /^`/.test(def.trim()) ? codeSpans(def)[0] : def.trim(),
      config: config === undefined ? undefined : config.trim() === 'none' ? null : codeSpans(config)[0] ?? config.trim(),
      configLink: /\]\(([^)\s]+)\)/.exec(rawParts[2] ?? '')?.[1] ?? null,
      section: s,
    });
  }
  return out;
}

// ---------------------------------------------------------------- messages

/**
 * Whether a message the page gives, with its changing parts in capitals, is one a template of the code writes: the
 * template's fixed parts, those around its ${…}, in order, the first at the start and the last at the end.
 */
export function holds(said, template) {
  const parts = template.split(/\$\{[^}]*\}/);
  if (parts.length === 1) return said === template;
  if (!said.startsWith(parts[0]) || !said.endsWith(parts.at(-1))) return false;
  let from = parts[0].length;
  for (const part of parts.slice(1, -1)) {
    const k = said.indexOf(part, from);
    if (k < 0) return false;
    from = k + part.length;
  }
  return from <= said.length - parts.at(-1).length;
}

/** Where a string literal, template literal or bracket that opens at `i` of JavaScript source ends (its last index). */
function skipJs(src, i) {
  const c = src[i];
  if (c === "'" || c === '"') {
    for (let j = i + 1; j < src.length; j++) {
      if (src[j] === '\\') j++;
      else if (src[j] === c || src[j] === '\n') return j;
    }
    return src.length - 1;
  }
  if (c === '`') {
    for (let j = i + 1; j < src.length; j++) {
      if (src[j] === '\\') j++;
      else if (src[j] === '`') return j;
      else if (src[j] === '$' && src[j + 1] === '{') j = skipJs(src, j + 1);
    }
    return src.length - 1;
  }
  const close = { '(': ')', '[': ']', '{': '}' }[c];
  if (!close) return i;
  for (let j = i + 1; j < src.length; j++) {
    const d = src[j];
    if (d === close) return j;
    if ("'\"`([{".includes(d)) j = skipJs(src, j);
    else if (d === '/' && src[j + 1] === '/') j = src.indexOf('\n', j) < 0 ? src.length : src.indexOf('\n', j);
    else if (d === '/' && src[j + 1] === '*') j = src.indexOf('*/', j + 2) + 1;
  }
  return src.length - 1;
}

/** A template literal's text, each ${…} as ${}; a string literal's text. */
function literalText(lit) {
  if (lit[0] !== '`') return lit.slice(1, -1).replace(/\\(.)/g, '$1');
  let out = '';
  for (let j = 1; j < lit.length - 1; j++) {
    if (lit[j] === '\\') out += lit[++j];
    else if (lit[j] === '$' && lit[j + 1] === '{') {
      j = skipJs(lit, j + 1);
      out += '${}';
    } else out += lit[j];
  }
  return out;
}

/** The arguments of the call whose ( is at `open`: each top-level argument's source, trimmed. */
export function callArgs(src, open) {
  const end = skipJs(src, open);
  const args = [];
  let from = open + 1;
  for (let j = open + 1; j < end; j++) {
    const c = src[j];
    if ("'\"`([{".includes(c)) j = skipJs(src, j);
    else if (c === '/' && src[j + 1] === '/') j = src.indexOf('\n', j);
    else if (c === ',') {
      args.push(src.slice(from, j).trim());
      from = j + 1;
    }
  }
  args.push(src.slice(from, end).trim());
  return args.filter(Boolean);
}

/**
 * The messages an expression can give, as templates: its string and template literals at the top level (not inside a
 * call, a bracket or a ${…}), those joined by + as one, the others (? :, ??, ||) as alternatives; a part that is no
 * literal, joined by +, is ${}. An expression with no literal gives none.
 */
export function messagesOf(expr) {
  const out = [];
  let cur = null;
  let plus = false;
  const flush = () => {
    if (cur !== null && /[A-Za-z]/.test(cur.replace(/\$\{\}/g, ''))) out.push(cur);
    cur = null;
  };
  for (let j = 0; j < expr.length; j++) {
    const c = expr[j];
    if (/\s/.test(c)) continue;
    if (c === "'" || c === '"' || c === '`') {
      const end = skipJs(expr, j);
      const text = literalText(expr.slice(j, end + 1));
      if (plus && cur !== null) cur += text;
      else {
        flush();
        cur = text;
      }
      plus = false;
      j = end;
    } else if (c === '+') plus = true;
    else if ('?:|&'.includes(c)) {
      flush();
      plus = false;
    } else if ('([{'.includes(c)) j = skipJs(expr, j);
    else {
      // a name or a call: part of a joined message, or another value
      const m = /^[\w$.?]+/.exec(expr.slice(j));
      const len = m ? m[0].length : 1;
      let k = j + len;
      while (expr[k] === '(' || expr[k] === '[' || expr[k] === '.') {
        k = expr[k] === '.' ? k + 1 + (/^[\w$]+/.exec(expr.slice(k + 1))?.[0].length ?? 0) : skipJs(expr, k) + 1;
      }
      if (plus && cur !== null) cur += '${}';
      else flush();
      plus = false;
      j = k - 1;
    }
  }
  flush();
  return out;
}

/** The JavaScript files under a folder, recursively. */
export function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? jsFiles(p) : /\.m?js$/.test(e.name) ? [p] : [];
  });
}

/** Each match of `re` in `src` whose last character is a call's (, with the call's arguments. */
function calls(src, re) {
  return [...src.matchAll(re)].map((m) => ({ m, args: callArgs(src, m.index + m[0].length - 1) }));
}

/**
 * The messages the commands write after `fumadocs-fortran: `, as templates with their file: the literals of src/cli's
 * UsageError and say(io, …); the parse messages of the options (the Errors thrown in src/config/defaults.js, in
 * src/cli/ and by src/emit/library.js's linkProviders); and the configuration's errors (ConfigError, src/config/).
 */
export function cliMessages(root = repo) {
  const out = [];
  const add = (file, expr) => {
    for (const t of messagesOf(expr)) out.push({ template: t, file: path.relative(root, file).split(path.sep).join('/') });
  };
  for (const file of jsFiles(path.join(root, 'src/cli'))) {
    const src = fs.readFileSync(file, 'utf8');
    for (const { args } of calls(src, /\bnew UsageError\(/g)) add(file, args[0] ?? '');
    for (const { args } of calls(src, /\bsay\(/g)) if (args[0] === 'io') add(file, args[1] ?? '');
    // an option's parse message: a thrown Error whose text names the option
    for (const { args } of calls(src, /\bthrow new Error\(/g)) {
      if (messagesOf(args[0] ?? '').some((t) => /^-/.test(t))) add(file, args[0]);
    }
  }
  for (const rel of ['src/config/defaults.js', 'src/emit/library.js']) {
    const file = path.join(root, rel);
    const src = fs.readFileSync(file, 'utf8');
    for (const { args } of calls(src, /\bthrow new Error\(/g)) add(file, args[0] ?? '');
  }
  for (const file of jsFiles(path.join(root, 'src/config'))) {
    const src = fs.readFileSync(file, 'utf8');
    for (const { args } of calls(src, /\bnew ConfigError\(/g)) add(file, args[1] ?? '');
  }
  return out;
}

/**
 * The diagnostic codes src/ writes, each with its messages (templates) and severities: a diag('code', …) call, whose
 * message is the first argument after the code that gives one (a severity's literal passed over), or an object with
 * `code: 'code'`, whose message is its message property, or, where that is a parameter of the function the object is
 * made in (`const note = (line, message) => …({ code, message })`), the argument the function's calls give it. What a
 * link's resolver answers, `{ unresolved: '…' }`, has a message of link-unresolved. A severity is the object's or the
 * call's, or else the one the file's diag function gives by default.
 */
export function diagnosticCodes(root = repo) {
  const codes = new Map();
  const of = (code) => {
    if (!codes.has(code)) codes.set(code, { code, messages: [], severities: new Set(), files: new Set() });
    return codes.get(code);
  };
  const SEVERITY = /^'(error|warning|info)'$/;
  for (const file of jsFiles(path.join(root, 'src'))) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file).split(path.sep).join('/');
    // the severity a diag helper of the file gives when its call names none
    const fallback = /\bdiag\b[^\n]*?severity(?:\s*=\s*|:\s*)'(\w+)'/.exec(src)?.[1] ?? null;
    for (const { args } of calls(src, /\bdiag\(/g)) {
      const code = /^'([\w-]+)'$/.exec(args[0] ?? '')?.[1];
      if (!code || code === 'code') continue;
      const d = of(code);
      d.files.add(rel);
      const sev = args.slice(1).find((a) => SEVERITY.test(a));
      d.severities.add(sev ? SEVERITY.exec(sev)[1] : fallback ?? 'warning');
      for (const a of args.slice(1)) {
        if (SEVERITY.test(a)) continue;
        const ms = messagesOf(a);
        if (ms.length) {
          d.messages.push(...ms);
          break;
        }
      }
    }
    for (const m of src.matchAll(/\bunresolved: (?=['`])/g)) {
      const at = m.index + m[0].length;
      of('link-unresolved').messages.push(...messagesOf(src.slice(at, skipJs(src, at) + 1)));
    }
    for (const m of src.matchAll(/\bcode: '([\w-]+)'/g)) {
      // the object the property is in: back to its unmatched {, then to its }
      let depth = 0;
      let open = -1;
      for (let j = m.index - 1; j >= 0; j--) {
        if (src[j] === '}') depth++;
        else if (src[j] === '{') {
          if (depth === 0) {
            open = j;
            break;
          }
          depth--;
        }
      }
      if (open < 0) continue;
      const body = src.slice(open + 1, skipJs(src, open));
      const props = callArgs(`(${body})`, 0);
      const d = of(m[1]);
      d.files.add(rel);
      const sev = props.map((p) => /^severity:\s*'(\w+)'$/.exec(p)?.[1]).find(Boolean);
      if (sev) d.severities.add(sev);
      const message = props.find((p) => /^message\b/.test(p));
      const value = message?.replace(/^message\s*:?\s*/, '') ?? '';
      if (value && value !== 'message') d.messages.push(...messagesOf(value));
      else if (message) {
        // the message is a parameter: the calls of the function the object is made in give it
        const head = src.slice(0, open);
        const fn = [...head.matchAll(/(?:const|let)\s+(\w+)\s*=\s*\(([^)]*)\)\s*=>/g)].at(-1);
        const param = fn ? fn[2].split(',').map((x) => x.trim()).indexOf('message') : -1;
        if (fn && param >= 0) {
          for (const { args } of calls(src, new RegExp(`\\b${fn[1]}\\(`, 'g'))) {
            d.messages.push(...messagesOf(args[param] ?? ''));
          }
        }
      }
    }
  }
  for (const d of codes.values()) d.messages = [...new Set(d.messages)];
  return codes;
}

/**
 * The command lines the check runs, in a scratch folder (scratchFolder()), each with the exit code it must give: the
 * help, the version, the mistakes of a command line, a setup error and a failed run of each kind.
 */
export const RUNS = [
  [[], 2], [['--help'], 0], [['--version'], 0], [['frob'], 2], [['dump', '--frob'], 2], [['dump', '-I'], 2],
  [['dump', '--title', 'X'], 2], [['generate', '--clean=yes'], 2], [['generate', '--math', 'tex'], 2],
  [['generate', '--graphs', 'dot'], 2], [['generate', '--library-cards', 'off'], 2], [['generate', '--links', 'mpi'], 2],
  [['generate', '--links', 'pvm=x'], 2], [['generate', '--links', 'mpi=lam'], 2], [['generate', '--split', 'big'], 2],
  [['generate', '--fixed-length', '80'], 2], [['generate', '-D', '1X'], 2], [['dump', '--summary', 'tiny'], 0],
  [['generate', 'tiny', '--title=X', '-o', 'titled'], 0], [['generate', 'tiny/one.f90', '-o', 'tiny/one.f90/out'], 2],
  [['generate', 'open.f90', '-o', 'strict', '--strict'], 1], [['check', 'tiny', '-o', 'unwritten'], 1],
  [['dump', '--explain', 'tiny/one.f90:99'], 1], [['generate', '--from-ir', 'missing.json'], 2],
  [['generate', '--from-ir', 'ir.json', '--watch'], 2], [['trim-export'], 2], [['trim-export', 'missing'], 0],
  [['trim-export', 'tiny', '--route', '/nope'], 2], [['init', '--root', 'tiny'], 2],
];

/**
 * A new scratch folder for RUNS and the page's commands: tiny/one.f90 (a module and a subroutine), open.f90 (a module
 * without its end, a warning), ir.json (dump's model of tiny), and example/src, a copy of examples/modern/src. Returns
 * the folder and a function that runs the command line there (or in `cwd`); the folder goes when the process exits.
 */
export function scratchFolder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fdf-cli-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (args, cwd = dir) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });
  fs.mkdirSync(path.join(dir, 'tiny'));
  fs.writeFileSync(path.join(dir, 'tiny', 'one.f90'), 'module one\ncontains\n  subroutine s()\n  end subroutine s\nend module one\n');
  fs.writeFileSync(path.join(dir, 'open.f90'), 'module open\n');
  run(['dump', 'tiny', '-o', 'ir.json']);
  fs.cpSync(path.join(repo, 'examples/modern/src'), path.join(dir, 'example', 'src'), { recursive: true });
  return { dir, run };
}

/** A run's messages: the lines of its standard error that start `fumadocs-fortran: `, without it. */
export const messagesIn = (stderr) => String(stderr).split('\n').filter((l) => l.startsWith('fumadocs-fortran: '))
  .map((l) => l.slice('fumadocs-fortran: '.length).trimEnd());

// ---------------------------------------------------------------- shell words

/** A shell command's words: blanks split them, quotes keep them together. */
export function shellWords(command) {
  const words = [];
  let cur = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (c === "'" || c === '"') {
      const j = command.indexOf(c, i + 1);
      cur = (cur ?? '') + command.slice(i + 1, j < 0 ? command.length : j);
      i = j < 0 ? command.length : j;
    } else if (/\s/.test(c)) {
      if (cur !== null) words.push(cur);
      cur = null;
    } else cur = (cur ?? '') + c;
  }
  if (cur !== null) words.push(cur);
  return words;
}

/** The arguments of the fumadocs-fortran command a shell line runs, or null when it runs none. */
export function cliArgs(line) {
  const words = shellWords(line.trim());
  const at = words.indexOf('fumadocs-fortran');
  return at < 0 ? null : words.slice(at + 1);
}

// ---------------------------------------------------------------- the check

async function main() {
  const write = process.argv.includes('--write');
  const problems = [];
  const rel = (file) => path.relative(process.cwd(), file);
  const page = withIncludes(cliPage);
  const text = page.text;
  const at = (line, msg) => problems.push(`${page.where(line)}: ${msg}`);
  for (const m of page.missing) problems.push(`${m.at}: the include names ${rel(m.file)}, which is not there`);
  const blocks = readBlocks(text);
  const secs = sections(blocks);

  // ---- the help partial
  const helps = await readHelp();
  const help = helps.main;
  const include = /<include\b[^>]*>([^<]+\.txt)<\/include>/.exec(text);
  if (!include) at(1, 'no help partial included (<include lang="text">…/snippets/cli/help.txt</include>)');
  else {
    const partial = path.resolve(path.dirname(cliPage), include[1].trim());
    let shown = null;
    try {
      shown = fs.readFileSync(partial, 'utf8');
    } catch {
      // written below with --write
    }
    if (write && shown !== help) {
      fs.mkdirSync(path.dirname(partial), { recursive: true });
      fs.writeFileSync(partial, help);
      console.log(`check-cli: wrote ${rel(partial)}`);
      shown = help;
    }
    if (shown === null) problems.push(`${rel(partial)}: missing; node scripts/check-cli.mjs --write writes it`);
    else if (shown !== help) {
      const a = shown.split('\n');
      const b = help.split('\n');
      const k = a.findIndex((l, n) => l !== b[n]);
      problems.push(`${rel(partial)}:${k + 1}: --help prints ${JSON.stringify(b[k] ?? '(no line)')} here, not `
        + `${JSON.stringify(a[k] ?? '(no line)')}; node scripts/check-cli.mjs --write rewrites the partial`);
    }
  }

  // ---- the commands
  const names = helps.commands.map((c) => c.name);
  for (const c of names) {
    if (!secs.some((s) => s.heading.depth === 2 && s.heading.text === c)) at(1, `the command ${c} has no section (## ${c})`);
  }
  for (const s of secs) {
    if (s.heading.depth === 2 && /^[a-z][a-z-]*$/.test(s.heading.text) && !names.includes(s.heading.text)) {
      at(s.heading.line, `## ${s.heading.text}: the help has no command ${s.heading.text}`);
    }
  }
  const code = [];
  for (const b of blocks) {
    if (b.type === 'code') b.body.forEach((l, k) => code.push({ text: l, line: b.line + 1 + k }));
    else if (b.type !== 'heading') for (const span of codeSpans(b.text)) code.push({ text: span, line: b.line });
  }
  for (const c of code) {
    // a command as a shell line or a code span writes it: fumadocs-fortran first, or after npx or npm exec's --
    for (const m of c.text.matchAll(/(?:^\s*|\bnpx\s+|\s--\s+)fumadocs-fortran\s+([a-z][\w-]*)/g)) {
      if (!names.includes(m[1])) at(c.line, `fumadocs-fortran ${m[1]}: no such command (the help has ${names.join(', ')})`);
    }
  }

  // ---- the option sections against the helps, and the defaults a run shows
  const opts = pageOptions(text);
  const { dir: scratch, run } = scratchFolder();
  const tiny = path.join(scratch, 'tiny');
  const derived = new Map();
  if (/^1 file,/m.test(run(['dump', '--summary'], tiny).stdout)) derived.set('Paths', 'the current folder');
  const gen = run(['generate'], tiny);
  try {
    derived.set('--title TEXT', JSON.parse(fs.readFileSync(path.join(tiny, 'content/docs/api/meta.json'), 'utf8')).title);
  } catch {
    problems.push(`generate without options wrote no content/docs/api/meta.json: ${gen.stderr.split('\n')[0]}`);
  }
  const takesPaths = helps.commands.filter((c) => c.paths).map((c) => c.name);
  for (const o of helps.options) {
    const found = opts.filter((p) => p.heading === o.spec);
    if (!found.length) at(1, `the option ${o.spec} (${o.commands.join(', ')}) has no section: ### ${o.spec} [#id]`);
    else if (found.length > 1) at(found[1].line, `### ${o.spec}: a second section of the option`);
  }
  for (const p of opts) {
    const o = helps.options.find((x) => x.spec === p.heading);
    if (p.heading === 'Paths') {
      if (p.usage !== '[paths…]') at(p.lineAt, `Paths: the line names ${p.usage ?? 'no paths'}, the help [paths…]`);
      if (p.commands.join(' ') !== takesPaths.join(' ')) {
        at(p.lineAt, `Paths: the commands ${p.commands.join(', ') || '(none)'}, not ${takesPaths.join(', ')}, those that `
          + 'take [paths…]');
      }
    } else if (!o) {
      at(p.line, `### ${p.heading}: not an option of the helps (${helps.options.map((x) => x.spec).join('; ')})`);
      continue;
    }
    if (!p.id) at(p.line, `### ${p.heading}: no explicit [#id]`);
    if (p.parts.length !== 3 || p.default === undefined || p.config === undefined) {
      at(p.lineAt, `### ${p.heading}: the line under the heading reads "COMMANDS · default: VALUE · config: KEY" (the `
        + `key linked to its row on Configuration, or none), not ${JSON.stringify(p.lineText.slice(0, 100))}`);
      continue;
    }
    // the configuration key: the option's, or for Paths sources.dirs, linked to its row on Configuration
    const key = p.heading === 'Paths' ? 'sources.dirs' : o.key;
    if ((p.config ?? null) !== key) {
      at(p.lineAt, `${p.heading}: config ${p.config ?? 'none'}, where the option sets ${key ?? 'no key (config: none)'}`);
    } else if (key && p.configLink !== `${CONFIG_ROUTE}#${keyId(key)}`) {
      at(p.lineAt, `${p.heading}: link the key to its row, ${CONFIG_ROUTE}#${keyId(key)}, not ${p.configLink ?? 'nothing'}`);
    }
    if (o) {
      const want = o.commands.join(' ');
      if (p.commands.join(' ') !== want) {
        at(p.lineAt, `${o.spec}: the commands ${p.commands.join(', ') || '(none)'}, where the helps have ${o.commands.join(', ')}`);
      }
      if (o.repeatable && !p.repeatable) at(p.lineAt, `${o.spec}: the help says it is repeatable, the page does not`);
      if (o.default !== null && p.default !== o.default) {
        at(p.lineAt, `${o.spec}: default ${JSON.stringify(p.default)}, where the help has ${JSON.stringify(o.default)}`);
      }
      // the values it takes, each as code in its section
      const said = new Set(inlineCode(p.section.blocks));
      for (const v of o.choices ?? []) if (!said.has(v)) at(p.line, `${o.spec}: the section does not name the value \`${v}\``);
    }
    const d = derived.get(p.heading);
    if (d !== undefined && p.default !== d) at(p.lineAt, `${p.heading}: default ${JSON.stringify(p.default)}, where a run shows ${JSON.stringify(d)}`);
  }

  // ---- the --links providers and the extensions
  const { LINK_PROVIDERS } = await import(pathToFileURL(path.join(repo, 'src/emit/library.js')).href);
  for (const [lib, provs] of Object.entries(LINK_PROVIDERS)) {
    for (const prov of provs) if (!help.includes(prov) && !helps.commands.some((c) => c.help.includes(prov))) {
      problems.push(`fumadocs-fortran --help: --links: the help does not name ${lib}'s provider ${prov}`);
    }
  }
  const links = opts.find((x) => x.heading.startsWith('--links'));
  const providers = links?.section.blocks.find((b) => b.type === 'table' && /^library$/i.test(b.header[0]));
  if (!providers) at(links?.line ?? 1, '--links: no table of the libraries and providers (| Library | Providers | Default |)');
  else {
    const seen = new Map();
    for (const r of providers.rows) seen.set(codeSpans(r.cells[0])[0], r);
    for (const [lib, r] of seen) {
      const want = LINK_PROVIDERS[lib];
      if (!want) {
        at(r.line, `--links: no library ${lib} (the libraries are ${Object.keys(LINK_PROVIDERS).join(', ')})`);
        continue;
      }
      const got = codeSpans(r.cells[1]);
      if (got.join(' ') !== want.join(' ')) at(r.line, `--links: ${lib} takes ${want.join(', ')}, not ${got.join(', ')}`);
      // the first provider is the default; "as `lapack`" names a library with the same providers
      const def = r.cells[2] ?? '';
      const as = /^as `(\w+)`/.exec(def)?.[1];
      if (as ? LINK_PROVIDERS[as]?.join(' ') !== want.join(' ') : !codeSpans(def).includes(want[0])) {
        at(r.line, `--links: ${lib}'s default is ${want[0]}`);
      }
    }
    for (const lib of Object.keys(LINK_PROVIDERS)) if (!seen.has(lib)) at(providers.line, `--links: the table lacks ${lib}`);
  }
  const { EXTENSIONS, formFromPath } = await import(pathToFileURL(path.join(repo, 'src/source/form.js')).href);
  const pathsSection = opts.find((x) => x.heading === 'Paths');
  const extTable = pathsSection?.section.blocks.find((b) => b.type === 'table' && /^form$/i.test(b.header[0]));
  if (!extTable) at(pathsSection?.line ?? 1, 'Paths: no table of the extensions a folder is searched for (| Form | Extensions |)');
  else {
    const want = new Map();
    for (const e of EXTENSIONS) {
      const form = formFromPath(`x.${e}`) ?? 'text';
      want.set(form, [...(want.get(form) ?? []), `.${e}`]);
    }
    for (const r of extTable.rows) {
      const form = /^(fixed|free)$/.test(r.cells[0]) ? r.cells[0] : 'text';
      const got = codeSpans(r.cells[1]);
      const exp = want.get(form) ?? [];
      if (got.join(' ') !== exp.join(' ')) at(r.line, `Paths: ${r.cells[0]}: ${exp.join(', ')}, not ${got.join(', ')}`);
      want.delete(form);
    }
    for (const [form, exts] of want) at(extTable.line, `Paths: the table lacks the ${form} extensions ${exts.join(', ')}`);
  }

  // ---- the commands the page shows, and the outputs it quotes
  const flags = new Map(helps.options.flatMap((o) => o.flags.map((f) => [f, o])));
  const example = path.join(scratch, 'example');
  const mask = (s) => s.replace(/\b\d+ ms\b/g, 'N ms').replace(/[ \t]+$/gm, '').trim();
  let shells = 0;
  let quoted = 0;
  for (let k = 0; k < blocks.length; k++) {
    const b = blocks[k];
    if (b.type !== 'code' || !['bash', 'sh', 'shell'].includes(b.lang)) continue;
    shells++;
    const cmd = b.body.find((l) => l.trim() && !l.trim().startsWith('#'));
    const args = cmd ? cliArgs(cmd) : null;
    if (!args) continue;
    for (let n = 0; n < args.length; n++) {
      const a = args[n];
      if (!a.startsWith('-') || /^-[DI]./.test(a)) continue;
      const o = flags.get(a.split('=')[0]);
      if (!o) at(b.line + 1, `${a}: not an option of the helps`);
      else if (o.value && !a.includes('=') && ++n >= args.length) at(b.line + 1, `${a} needs a value`);
    }
    if (args[0] && !args[0].startsWith('-') && !names.includes(args[0])) at(b.line + 1, `${args[0]}: no such command`);
    // a text block before the next code block quotes what this command prints
    const next = blocks.slice(k + 1).find((x) => x.type === 'code');
    if (next && next.lang === 'text' && !next.meta) {
      quoted++;
      const r = run(args, example);
      const said = mask(next.body.join('\n')).split('\n');
      const got = mask(`${r.stdout}${r.stderr}`).split('\n');
      const n = said.findIndex((l, i) => l !== got[i]);
      if (n >= 0 || said.length !== got.length) {
        const i = n >= 0 ? n : Math.min(said.length, got.length);
        at(next.line + 1 + i, `\`fumadocs-fortran ${args.join(' ')}\` prints ${JSON.stringify(got[i] ?? '(no line)')} here, `
          + `not ${JSON.stringify(said[i] ?? '(no line)')}`);
      }
    }
  }

  // ---- exit codes and messages
  const tableOf = (first) => blocks.find((b) => b.type === 'table' && b.header[0].toLowerCase() === first);
  const exitTable = tableOf('exit code');
  const msgTable = tableOf('message');
  const diagTable = tableOf('code');
  if (!exitTable) at(1, 'no exit code table (| Exit code | When |)');
  if (!msgTable) at(1, 'no messages table (| Message | Cause |)');
  if (!diagTable) at(1, 'no diagnostics table (| Code | Message | … |)');
  const PLACEHOLDERS = /\b([A-Z][A-Z_]*[A-Z])\b/g;
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rows = (msgTable?.rows ?? []).map((r) => {
    const said = codeSpans(r.cells[0])[0] ?? '';
    return { said, re: new RegExp(`^${escape(said).replace(PLACEHOLDERS, '(.+?)').replace(/…/g, '.*')}$`), line: r.line, used: false };
  });
  // the messages the code can write: a row gives each
  const templates = cliMessages();
  for (const t of templates) {
    const row = rows.filter((r) => holds(r.said, t.template));
    for (const r of row) r.used = true;
    if (!row.length) at(msgTable?.line ?? 1, `no row for the message ${JSON.stringify(t.template.replace(/\$\{\}/g, '…'))} of ${t.file}`);
  }
  const exits = new Map();
  for (const [args, want] of RUNS) {
    const r = run(args);
    exits.set(r.status, [...(exits.get(r.status) ?? []), args.join(' ') || '(no arguments)']);
    if (r.status !== want) problems.push(`fumadocs-fortran ${args.join(' ')} exited with ${r.status}, not ${want}`);
    for (const msg of messagesIn(r.stderr)) {
      const row = rows.find((x) => x.re.test(msg) || holds(x.said, msg));
      if (row) row.used = true;
      else at(msgTable?.line ?? 1, `no row for the message of \`fumadocs-fortran ${args.join(' ')}\`: ${msg}`);
    }
  }
  for (const r of rows) if (!r.used) at(r.line, `${r.said}: a message the commands do not give`);
  if (exitTable) {
    const listed = exitTable.rows.map((r) => ({ code: Number(codeSpans(r.cells[0])[0] ?? r.cells[0]), line: r.line }));
    for (const [c, args] of exits) if (!listed.some((x) => x.code === c)) at(exitTable.line, `no row for exit code ${c} (${args.join('; ')})`);
    for (const x of listed) if (!exits.has(x.code)) at(x.line, `exit code ${x.code}: no run gives it`);
  }
  const form = inlineCode(blocks).find((s) => /^FILE:LINE: /.test(s));
  if (!form) at(1, 'the page gives no form of a diagnostic line (`FILE:LINE: …`)');
  else {
    const line = run(['generate', 'open.f90', '-o', 'open']).stderr.split('\n')[0];
    const re = new RegExp(`^${escape(form).replace(/\b(FILE|LINE|SEVERITY|MESSAGE|CODE)\b/g, '(.+?)')}$`);
    if (!re.test(line)) at(1, `a diagnostic line reads ${JSON.stringify(line)}, not as ${form}`);
  }

  // ---- the diagnostic codes src/ writes
  const codes = diagnosticCodes();
  if (diagTable) {
    const msgCol = Math.max(1, diagTable.header.findIndex((h) => /^messages?$/i.test(h)));
    const listed = diagTable.rows.map((r) => ({ code: codeSpans(r.cells[0])[0], said: codeSpans(r.cells[msgCol] ?? ''), line: r.line }));
    for (const c of codes.keys()) if (!listed.some((x) => x.code === c)) at(diagTable.line, `the diagnostic ${c} (src/) has no row`);
    for (const x of listed) if (!codes.has(x.code)) at(x.line, `${x.code}: src/ writes no such diagnostic`);
    // the messages of each code, as src/ writes them: a message of the row holds the fixed parts of each, in order,
    // and each message of the row is one of them
    for (const x of listed) {
      const ts = codes.get(x.code)?.messages ?? [];
      for (const t of ts) {
        if (!x.said.some((s) => holds(s, t))) at(x.line, `${x.code}: the row does not give the message ${JSON.stringify(t.replace(/\$\{\}/g, '…'))}`);
      }
      if (!ts.length) continue;
      for (const s of x.said) if (!ts.some((t) => holds(s, t))) at(x.line, `${x.code}: src/ writes no message ${JSON.stringify(s)}`);
    }
  }

  // ---- environment variables
  const env = new Set();
  for (const f of [...jsFiles(path.join(repo, 'bin')), ...jsFiles(path.join(repo, 'src'))]) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/process\.env(?:\.(\w+)|\[['"](\w+)['"]\])/g)) env.add(m[1] ?? m[2]);
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bconst \w+_ENV = '(\w+)'/g)) env.add(m[1]);
  }
  const envSection = secs.find((s) => /^environment variables$/i.test(s.heading.text));
  if (!envSection) at(1, 'no Environment variables section');
  else {
    const said = new Set(inlineCode(envSection.blocks));
    for (const v of env) if (!said.has(v)) at(envSection.heading.line, `the command reads ${v}, which the section does not name`);
  }

  for (const p of problems) console.log(p);
  console.log(`check-cli: ${names.length} commands, ${helps.options.length} options, ${codes.size} diagnostic codes, `
    + `${templates.length} message templates and ${rows.length} message rows, ${RUNS.length} runs, ${shells} shell `
    + `blocks and ${quoted} quoted outputs in ${rel(cliPage)}; ${problems.length} problems`);
  process.exitCode = problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) await main();
