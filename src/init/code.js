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
// a value that is a string and no more, unlike '/docs' + version: its quote and its text, which has no value in it as a
// template string's can, and a type after it
const STRING = /^\s*(['"`])((?:(?!\$\{)[^'"`\n])*)\1\s*(?:(?:as|satisfies)\b[^+]*)?$/;
// a function up to its body, or to the value of an arrow
const FUNCTION = new RegExp(['\\bfunction\\b[\\s*\\w$]*PARAMS(?=\\{)', '(?:PARAMS|[\\w$]+\\s*)=>\\s*'].join('|')
  .replaceAll('PARAMS', '\\([^()]*\\)\\s*(?::[^={;]*)?'), 'g');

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

/** A file's code with a ; also where a statement ends without one: after a value, before a word on another line. */
const statementsOf = (plain) => plain.replace(/(?<=[\w$"')\]}!])\s+(?=[\w$@{])/g,
  (gap) => (gap.includes('\n') ? `;${gap.slice(1)}` : gap));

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

const isIn = ([from, to], at) => at >= from && at < to;

/** The brackets of each call of `name` in a file's code. */
export const callsOf = (code, name) => [...code.matchAll(new RegExp(`\\b${name}\\s*\\(`, 'g'))]
  .map((m) => blockOf(code, m.index + m[0].length - 1));

/**
 * The options that an object in a file's code sets, the range being its brackets or those of the call it is given to:
 * each with its `name`, but for a spread or a key in quotes or brackets; where it starts, `at`, and ends, `end`; where
 * its value starts, `value`, which is its end for a shorthand or a method; and where the object ends, `close`. An empty
 * list for a call of nothing, and null for anything but such an object, or for one that init cannot read.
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
    const m = /^(\s*)(?:\.{3}|(?:"+|\[.*?\])\s*:|(?:async\s+)?([\w$]+)\s*(?:(:)\s*|\(|$)|$)/.exec(entry);
    // what is none after an option is more of that, as the text of a tag in it can have a comma
    if (!m && !entries.length) return null;
    const [head, space, name, colon] = m ?? [];
    const value = at + (colon ? head : entry).length;
    if (m && entry) entries.push({ name, at: at + space.length, value, end: at + entry.length });
  } while (code[end] === ',');
  // after it a type can stand, as in loader({ … } satisfies LoaderOptions)
  const after = plain.slice(end + 1, to).replace(/^\s*(?:as|satisfies)\b[^,()]*/, '');
  return /^[\s,)]*$/.test(after) ? entries.map((e) => ({ ...e, close: end })) : null;
}

/**
 * What reads a file's code by way of its constants and its functions: `plain`, the code without its type arguments;
 * `valueOf`, for a name, the range of the value that it has at a place; and `optionsOf`, for the range of an
 * expression, the options of the object that it gives, as entriesOf lists them, or null where the file does not tell
 * that object. Those of an object that it spreads are in the place of the spread, which stays where the file does not
 * tell them.
 */
function readerOf(code) {
  const plain = untyped(code);
  const statements = statementsOf(plain);
  const valueAt = (at) => {
    const end = endOf(statements, at, ';');
    return [at, end < 0 ? code.length : end];
  };
  // each with what stands before its value, and that value's range
  const functions = [...plain.matchAll(FUNCTION)]
    .map((m) => ({ at: m.index, head: m[0], range: valueAt(m.index + m[0].length) }));
  // the block around a place: its brackets, or the whole file
  const around = (at) => {
    for (let i = at, due = 0; i--;) {
      if (code[i] === '}') due++;
      else if (code[i] === '{' && !due--) return blockOf(code, i);
    }
    return [-1, code.length + 1];
  };

  // the value of the constant, or the function, of that name in the innermost block around `at` that has one; null for
  // none, and for a parameter of a function around `at`
  const valueOf = (name, at) => {
    const word = new RegExp(`(?<![\\w$.])${name}(?![\\w$])`);
    if (functions.some((f) => isIn(f.range, at) && word.test(f.head))) return null;
    const values = [...plain.matchAll(new RegExp(`\\bconst\\s+${name}\\s*(?::(?:=>|[^=;])*)?=\\s*(?:async\\b\\s*)?`
      + `|(?=\\bfunction\\b[\\s*]*${name}\\s*\\()`, 'g'))]
      .map((m) => ({ block: around(m.index), from: m.index + m[0].length })).filter(({ block }) => isIn(block, at));
    const inner = Math.max(...values.map((v) => v.block[0]));
    const value = values.findLast((v) => v.block[0] === inner);
    return value ? valueAt(value.from) : null;
  };

  // what the function that starts at `at` returns: an arrow's value, or that of the return in no block of its body
  const returned = (at) => {
    const { range } = functions.find((f) => f.at === at) ?? {};
    if (!range || code[range[0]] !== '{') return range;
    for (let end = range[0]; end === range[0] || statements[end] === ';';) {
      const from = end + 1;
      end = endOf(statements, from, ';');
      const word = /^\s*return\b/.exec(plain.slice(from, end));
      if (word) return [from + word[0].length, end];
    }
    return null;
  };

  // the brackets of the object that an expression gives, itself or by way of names and calls; null for another
  const objectOf = ([from, to], depth) => {
    const start = from + /^(?:[\s(]|await\b)*/.exec(plain.slice(from, to))[0].length;
    const [head, name, call] = /^(?:\{|([\w$]+)\s*(\()?)/.exec(plain.slice(start, to)) ?? [];
    if (!head) return null;
    const end = name && !call ? start + head.length : blockOf(plain, start + head.length - 1)[1];
    if (!/^[\s,)!]*(?:(?:as|satisfies)\b[^]*)?$/.test(plain.slice(end, to))) return null;
    if (!name) return [start, end];
    const value = depth < 9 ? valueOf(name, start) : null;
    const range = value && call ? returned(value[0]) : value;
    return range ? objectOf(range, depth + 1) : null;
  };

  const optionsOf = (range, depth = 0) => {
    if (!code.slice(...range).trim()) return [];
    const object = objectOf(range, depth);
    return (object && entriesOf(code, object, plain))?.flatMap((e) =>
      (code.startsWith('...', e.at) ? optionsOf([e.at + 3, e.end], depth + 1) ?? e : e)) ?? null;
  };
  return { plain, valueOf, optionsOf };
}

/** The string that is the whole of a value, or null. */
const stringOf = (value) => STRING.exec(value)?.[2] ?? null;

/** The string that a file's text sets a constant to (`export const docsRoute = '/docs';`), as `at` sees it, or null. */
export function constant(text, name, at = text?.length) {
  const range = text ? readerOf(codeOf(text)).valueOf(name, at) : null;
  return range ? stringOf(text.slice(...range)) : null;
}

/**
 * What an entry of an object in a file's text is set to: `string`, its own or that of the file's constant whose `name`
 * it gives, as a shorthand does, also in `name as string` or `name ?? '/docs'`; and else null, as without an entry.
 */
export function givenOf(text, entry) {
  const given = entry ? text.slice(entry.value, entry.end).trimEnd() || entry.name : '';
  const name = /^[\w$]+(?=\s*!?\s*(?:$|\?\?|\|\||(?:as|satisfies)\b[^+]*$))/.exec(given)?.[0];
  return { name, string: stringOf(given) ?? (name ? constant(text, name, entry.at) : null) };
}

/** The entry of an object, as entriesOf lists them, that sets `name`: the last, as in JavaScript. */
export const entryOf = (entries, name) => entries?.findLast((e) => e.name === name);

/** Whether the entries of an object tell if it sets `name`, and to what: a spread after the last can set it too. */
export function tells(entries, name) {
  const last = entries?.findLast((e) => !e.name || e.name === name);
  return !!entries && (!last || !!last.name);
}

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
 * The docs collection of a file: `entries`, its options, as entriesOf lists them; `place`, the call as the edits name
 * it; `dir`, its folder; and `told`, whether nothing else there can set it. It is the `{ … }` of `docs` in the
 * defineDocs for content/docs, or else in the one named docs, or in the first; without defineDocs, the
 * defineCollections of type 'doc' for content/docs, or else the one named docs, or the only one of that type. The
 * entries are null, and `dir` undefined, when no collection is told.
 */
export function docsOf(text, code = codeOf(text)) {
  // const docs = …, or const { docs, meta } = …, and not the { docs: blog } of another collection
  const named = /\b(?:const|let|var)\s+(?:docs\b|\{(?:[^{}=]*,)?\s*docs\s*[,}])[^=;]*=\s*\w+\s*$/;
  const { plain, optionsOf } = readerOf(code);
  const calls = (name, folder) => callsOf(plain, name).map((range) => {
    const entries = optionsOf([range[0] + 1, range[1] - 1]);
    const entry = entryOf(entries, 'dir');
    const { string } = givenOf(text, entry);
    return {
      range,
      named: named.test(plain.slice(0, range[0])),
      type: givenOf(text, entryOf(entries, 'type')).string,
      given: entry && /^.*$/.exec(text.slice(entry.at, entry.end).trimEnd())?.[0],
      dir: entry ? (string || undefined)?.replace(/^\.\//, '').replace(/\/+$/, '') : folder,
      told: tells(entries, 'dir'),
    };
  });
  const docsAmong = (list) => list.find((c) => c.dir === 'content/docs') ?? list.find((c) => c.named);
  const defined = calls('defineDocs', 'content/docs');
  const collections = calls('defineCollections');
  if (!defined.length && collections.length) {
    const docs = collections.filter((c) => c.type === 'doc');
    const own = docsAmong(docs) ?? (docs.length === 1 ? docs[0] : undefined);
    return { entries: own ? entriesOf(code, own.range) : null,
      place: `defineCollections({ ${own?.given ?? "type: 'doc'"}, … })`, dir: own?.dir, told: own?.told };
  }
  const own = docsAmong(defined) ?? defined[0];
  const given = own ? entriesOf(code, own.range) : [];
  const docs = entryOf(given, 'docs');
  const entries = docs ? code[docs.value] === '{' && entriesOf(code, [docs.value, docs.end])
    : given?.every((e) => e.name) && [];
  // of several calls, the one with this folder, or with this name
  const [folder, name] = defined.length > 1 ? [own.given, own.named] : [];
  return { entries: entries || null, dir: own?.dir, told: own?.told,
    place: folder ? `defineDocs({ ${folder}, docs: { … } })` : `${name ? 'docs = ' : ''}defineDocs({ docs: { … } })` };
}

/**
 * The docs' loader() or dynamicLoader() in a file's code, the one that Fumadocs names source, by way of a function of
 * the file too, or else the first: `place`, the call as the edits name it; and `entries`, its options, which are its
 * last argument, as readerOf reads them.
 */
export function loaderOf(code) {
  const { plain, valueOf, optionsOf } = readerOf(code);
  const calls = callsOf(plain, '(?:dynamicLoader|loader)');
  const callIn = (range) => (range ? calls.find(([open]) => isIn(range, open)) : undefined);
  const source = valueOf('source', code.length);
  const called = source ? plain.slice(...source).match(/[\w$]+(?=\s*\()/g) ?? [] : [];
  const made = callIn(source) ?? called.map((name) => callIn(valueOf(name, code.length))).find(Boolean);
  const [open, close] = made ?? calls[0] ?? [];
  if (!close) return { place: 'loader({ … })', entries: [] };
  const comma = endOf(plain, open + 1, ',');
  const second = code[comma] === ',' && /\S/.test(code.slice(comma + 1, close - 1));
  const [name] = /\w+(?=\s*$)/.exec(plain.slice(0, open));
  const entries = optionsOf([second ? comma + 1 : open + 1, close - 1]);
  // of several loaders and none for source, the first can be another's: a spread after its options, for tells()
  return { place: `${made && calls.length > 1 ? 'source = ' : ''}${name}(${second ? '…, ' : ''}{ … })`,
    entries: made || calls.length < 2 ? entries : entries && [...entries, { at: close, end: close }] };
}
