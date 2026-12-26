// What init reads in a Fumadocs site's TypeScript, without a parser: its calls, the docs collection and the docs'
// loader. detect.js and edits.js both go by it, so that the config and the edits are for the same collection.

// what holds brackets and names that are no code: comments, strings, template strings and regular expressions
const NOT_CODE = new RegExp([
  // not the // of a URL nor the apostrophe of a word, which JSX can have in its text
  /(?<!:)\/\/.*|\/\*[^]*?\*\//,
  /("|(?<!\w)')(?:\\[^]|(?!\1)[^\\\n])*\1/,
  // a template string, with those in its ${ … }, each of which the lookahead takes whole: with a second way through
  // every one, a string that does not close would take exponential time
  /`(?:\\[^]|(?=(?<part>\$\{(?:[^`{}]|\{[^`{}]*\}|`(?:\\[^]|[^\\`])*`)*\}|[^\\`]))\k<part>)*`/,
  /(?<=(?:[(,=:[!&|?{;>]|\breturn)\s*)\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^\\/[\n])+\/\w*/,
].map((r) => r.source).join('|'), 'g');
// type arguments and parameters that hold no others: a < beside a name, which a comparison has blanks around
const TYPES = /(?:(?<=[\w$])<|<(?=\w))(?:=>|[^<>()\n]|\([^()\n]*\))*>/g;
// a string: its quote and its text, which has no value in it as a template string's can
const STRING = /(['"`])((?:(?!\$\{)[^'"`\n])*)\1/.source;

const blank = (s) => s.replace(/[^\n]/g, ' ');
const isComment = (s) => /^\/[/*]/.test(s);

/** A file's text with its comments blank, so that each character keeps its place. */
export const uncommented = (text) => text.replace(NOT_CODE, (s) => (isComment(s) ? blank(s) : s));

/** A file's code: its text so, and with a " for each character of the strings and of the rest that is no code. */
export const codeOf = (text) => text.replace(NOT_CODE, (s) => (isComment(s) ? blank(s) : s.replace(/[^\n]/g, '"')));

/** A file's code with its type arguments blank too, as the commas in them end no option. */
function untyped(code) {
  // where the brackets do not pair, it is a JSX tag up to the > of an arrow or a comparison in it
  const own = (s) => (endOf(`${s}}`, 0) === s.length ? blank(s) : s);
  for (let last; last !== code;) [last, code] = [code, code.replace(TYPES, own)];
  return code;
}

const CLOSING = { '(': ')', '[': ']', '{': '}' };

/**
 * Where the bracket around `at` closes in a file's code, or before that the first `stop` in no other; -1 for none, and
 * for brackets that do not pair, as a regular expression after a comment, which codeOf leaves, can have them.
 */
export function endOf(code, at, stop) {
  const due = [];
  for (let i = at; i < code.length; i++) {
    const c = code[i];
    if (CLOSING[c]) due.push(CLOSING[c]);
    else if (!due.length && (c === stop || ')]}'.includes(c))) return i;
    else if (')]}'.includes(c) && due.pop() !== c) return -1;
  }
  return -1;
}

/** The brackets at `open` of a file's code, as [start, end]. */
const blockOf = (code, open) => [open, endOf(code, open + 1) + 1 || code.length];

/** The brackets of each call of `name` in a file's code. */
export const callsOf = (code, name) => [...code.matchAll(new RegExp(`\\b${name}\\s*\\(`, 'g'))]
  .map((m) => blockOf(code, m.index + m[0].length - 1));

/**
 * The options that an object in a file's code sets, the range being its brackets or those of the call it is given to:
 * each with its `name`, but for a spread or a key in quotes; where it starts, `at`, and ends, `end`; and where its
 * value starts, `value`, which is its end for a shorthand or a method. `close`, of the list, is where the object ends.
 * An empty list for a call of nothing, and null for anything but such an object, or for one that init cannot read.
 * `plain`: the code without its type arguments, for a caller with many objects of one file.
 */
export function entriesOf(code, [from, to], plain = untyped(code)) {
  const entries = [];
  if (!code.slice(from + 1, to - 1).trim()) return entries;
  let end = from + code.slice(from).search(/[^\s(]/);
  if (code[end] !== '{') return null;
  do {
    const at = end + 1;
    end = endOf(plain, at, ',');
    if (end < 0) return null;
    const entry = code.slice(at, end).trimEnd();
    const m = /^(\s*)(?:\.{3}|"+\s*:|(?:async\s+)?([\w$]+)\s*(?:(:)\s*|\(|$)|$)/.exec(entry);
    if (!m) return null;
    const [head, space, name, colon] = m;
    const value = at + (colon ? head : entry).length;
    if (entry) entries.push({ name, at: at + space.length, value, end: at + entry.length });
  } while (code[end] === ',');
  // after it a type can stand, as in loader({ … } satisfies LoaderOptions)
  const after = plain.slice(end + 1, to).replace(/^\s*(?:as|satisfies)\b[^,()]*/, '');
  return /^[\s,)]*$/.test(after) ? Object.assign(entries, { close: end }) : null;
}

/** The string that a file's text sets a constant to (`export const docsRoute = '/docs';`), or null. */
export const constant = (text, name) => new RegExp(
  `\\b(?:const|let|var)\\s+${name}\\s*(?::[^=]+)?=\\s*${STRING}`,
).exec(uncommented(text ?? ''))?.[2] ?? null;

/**
 * What an entry of an object in a file's text is set to: `string`, its own or that of the file's constant whose `name`
 * it gives, as a shorthand does, also in `name as string` or `name ?? '/docs'`; and else null, as without an entry.
 */
export function givenOf(text, entry) {
  const given = entry ? text.slice(entry.value, entry.end).trimEnd() || entry.name : '';
  const name = /^[\w$]+(?=\s*(?:$|!(?!=)|\?\?|\|\||(?:as|satisfies)\b))/.exec(given)?.[0];
  return { name, string: new RegExp(`^${STRING}`).exec(given)?.[2] ?? (name ? constant(text, name) : null) };
}

/** The entry of an object, as entriesOf lists them, that sets `name`. */
export const entryOf = (entries, name) => entries?.find((e) => e.name === name);

/** Whether an object sets `name`, or may: one that init cannot read, or that spreads another, as its file names it. */
export const maySet = (entries, name, text) => !!entryOf(entries, name)
  || (!entries?.every((e) => e.name) && new RegExp(`\\b${name}\\b`).test(text));

/** The options of a file's defineConfig(), as entriesOf lists them; an empty list without one. */
export function configOf(text) {
  const code = codeOf(text);
  const [call] = callsOf(code, 'defineConfig');
  return call ? entriesOf(code, call) : [];
}

/**
 * The entry that sets `name` in the object in `range` of a file's code, as entriesOf lists them. Where init cannot read
 * that object, the first option of that name in it, or else the first shorthand or method.
 */
function optionOf(code, [from, to], name, plain = untyped(code)) {
  const entries = entriesOf(code, [from, to], plain);
  const m = entries ? null : [`\\b${name}\\s*:\\s*`, `(?<=[{,]\\s*)${name}\\s*(?=[,}(])`]
    .map((option) => new RegExp(option).exec(code.slice(from, to))).find(Boolean);
  if (!m) return entryOf(entries, name);
  const at = from + m.index;
  const value = at + m[0].length;
  const end = endOf(plain, value, ',');
  return { name, at, value, end: value + code.slice(value, end < 0 ? to : end).trimEnd().length };
}

/**
 * The docs collection of a file: `entries`, its options, as entriesOf lists them; `place`, the call as the edits name
 * it; and `dir`, its folder. It is the `{ … }` of `docs` in the defineDocs for content/docs, or else in the one named
 * docs, or in the first; without defineDocs, the defineCollections of type 'doc' for content/docs, or else the one
 * named docs, or the only one of that type. The entries are null, and `dir` undefined, when no collection is told.
 */
export function docsOf(text, code = codeOf(text)) {
  // const docs = …, or const { docs, meta } = …, and not the { docs: blog } of another collection
  const named = /\b(?:const|let|var)\s+(?:docs\b|\{(?:[^{}=]*,)?\s*docs\s*[,}])[^=;]*=\s*\w+\s*$/;
  const calls = (name, folder) => callsOf(code, name).map((range) => {
    const entry = optionOf(code, range, 'dir');
    const { string } = givenOf(text, entry);
    return {
      range,
      named: named.test(code.slice(0, range[0])),
      given: entry && /^.*$/.exec(text.slice(entry.at, entry.end).trimEnd())?.[0],
      dir: entry ? (string || undefined)?.replace(/^\.\//, '').replace(/\/+$/, '') : folder,
    };
  });
  const docsAmong = (list) => list.find((c) => c.dir === 'content/docs') ?? list.find((c) => c.named);
  const defined = calls('defineDocs', 'content/docs');
  const collections = calls('defineCollections');
  if (!defined.length && collections.length) {
    const docs = collections.filter((c) => givenOf(text, optionOf(code, c.range, 'type')).string === 'doc');
    const own = docsAmong(docs) ?? (docs.length === 1 ? docs[0] : undefined);
    return { entries: own ? entriesOf(code, own.range) : null,
      place: `defineCollections({ ${own?.given ?? "type: 'doc'"}, … })`, dir: own?.dir };
  }
  const own = docsAmong(defined) ?? defined[0];
  const given = own ? entriesOf(code, own.range) : [];
  const docs = entryOf(given, 'docs');
  const entries = docs ? code[docs.value] === '{' && entriesOf(code, [docs.value, docs.end])
    : given?.every((e) => e.name) && [];
  // of several calls, the one with this folder, or with this name
  const [folder, name] = defined.length > 1 ? [own.given, own.named] : [];
  return { entries: entries || null, dir: own?.dir, place: folder ? `defineDocs({ ${folder}, docs: { … } })`
    : `${name ? 'docs = ' : ''}defineDocs({ docs: { … } })` };
}

/**
 * The docs' loader() in a file's code, the one that Fumadocs names source, or else the first: `place`, the call as the
 * edits name it, and `entries`, its options, as entriesOf lists them, which are its last argument. Where they are not
 * all written there, as in loader({ ...options }), baseUrl and plugins are those of the constants that the call names,
 * or that these name; or else of the object, outside the file's other loaders, that sets the most of a loader's
 * options, at least two. Where the file calls none, they are the first there.
 */
export function loaderOf(code) {
  const calls = callsOf(code, 'loader');
  const [source] = callsOf(code, '(?:(?:const|let|var)\\s+source\\s*:[^=;]*|source\\s*)=\\s*loader');
  const call = source ?? calls[0];
  const comma = call ? endOf(untyped(code), call[0] + 1, ',') : -1;
  const second = code[comma] === ',' && /\S/.test(code.slice(comma + 1, call[1] - 1));
  const place = `${source && calls.length > 1 ? 'source = ' : ''}loader(${second ? '…, ' : ''}{ … })`;
  const range = second ? [comma + 1, call[1]] : call ?? [0, code.length];
  const entries = entriesOf(code, range);
  if (entries?.every((e) => e.name)) return { place, entries };
  const rest = calls.reduce((s, [from, to]) => s.slice(0, from) + blank(s.slice(from, to)) + s.slice(to), code);
  const plain = untyped(rest);
  const known = (block) => ['source', 'baseUrl', 'plugins'].filter((name) => optionOf(rest, block, name, plain)).length;
  const objects = [...rest.matchAll(/(?:([\w$]+)\s*(?::[^={}\n]*)?=\s*)?\{/g)]
    .map((m) => ({ name: m[1], block: blockOf(rest, m.index + m[0].length - 1) }));
  const wordsOf = ([from, to]) => code.slice(from, to).match(/[\w$]+/g) ?? [];
  const names = new Set(wordsOf(range));
  const named = [];
  for (const name of names) { // also of those that it adds
    for (const { block } of objects.filter((o) => o.name === name)) {
      named.push(block);
      wordsOf(block).forEach((word) => names.add(word));
    }
  }
  const own = named.some(known) ? named : objects.map((o) => o.block)
    .filter((block) => entriesOf(rest, block, plain) && known(block) > 1)
    .sort((a, b) => known(b) - known(a)).slice(0, 1);
  const others = ['baseUrl', 'plugins'].filter((name) => !entryOf(entries, name)).map((name) =>
    optionOf(code, range, name) ?? own.map((block) => optionOf(rest, block, name, plain)).find(Boolean));
  return { place, entries: [...(entries ?? []), ...others.filter(Boolean)] };
}
