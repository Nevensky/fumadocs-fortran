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
// what can follow a value that is no more than itself, unlike '/docs' + version: the end of brackets around it, a !,
// and as or satisfies with a type of names, strings and objects
const TYPE = '(?:typeof\\s+)?(?:[\\w$.]+|"+|\\{[^{}]*\\})(?:\\s*\\[[^\\]]*\\])*';
const REST = `(?:[\\s,)!]|\\b(?:as|satisfies)\\s+${TYPE}(?:\\s*[|&]\\s*${TYPE})*)*`;
const NO_MORE = new RegExp(`^${REST}$`);
// such a value: a string, or a name, also with another after a ?? or ||, but not in the condition of a ? :
const VALUE = new RegExp(`^([\\s(]*)(?:("+)${REST}|([\\w$]+)${REST}(?:(?:\\?\\?|\\|\\|)(?:[^?]|\\?[?.])*)?)$`);
// a string's text, with no value in it, as a template string can have, and no escape
const STRING = /^(['"`])((?:(?!\$\{)[^'"`\\\n])*)\1$/;
// before a name: neither more of a word nor the dot of a member, which the three of a spread are not
const START = '(?<![\\w$]|[^.]\\.)';
// what an expression names, with its member after a dot; not the key of an option
const NAMES = new RegExp(`${START}(?<![{,]\\s*(?=[\\w$]+\\s*:))([A-Za-z_$][\\w$]*)(?:\\s*\\??\\.\\s*([\\w$]+))?`,
  'g');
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
export function untyped(code) {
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
 * Where the bracket around `at` closes in a file's code, or before that the first of the characters `stops` in no
 * other; -1 for none, and for brackets that do not pair, as a regular expression after a comment, which codeOf leaves,
 * can have them.
 */
export function endOf(code, at, stops = '') {
  const due = [];
  for (let i = at; i < code.length; i++) {
    const c = code[i];
    if (CLOSING[c]) due.push(CLOSING[c]);
    else if (!due.length && (stops.includes(c) || ')]}'.includes(c))) return i;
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
 * The options that an object in a file's code sets, the range being its brackets: each with its `name`, but for a spread
 * or a key in quotes or brackets; where it starts, `at`, and ends, `end`; where its value starts, `value`, which is its
 * end for a shorthand or a method; and where the object ends, `close`. Null for an object that init cannot read.
 * `plain`: the code without its type arguments, for a caller with many objects of one file.
 */
export function entriesOf(code, [from, to], plain = untyped(code)) {
  const entries = [];
  if (!code.slice(from + 1, to - 1).trim()) return entries;
  let end = from;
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
  return entries.map((e) => ({ ...e, close: end }));
}

/**
 * What reads a file's code by way of its constants and its functions: `plain`, the code without its type arguments;
 * `valueOf`, for a name, the range of the value that it has at a place; `optionsOf`, for the range of an expression,
 * the options of the object that it gives, as entriesOf lists them, or null where the file does not tell that object;
 * and `usesOf`, for such options, what finds where one of them names a word. Those of an object that it spreads are in
 * the place of the spread, with that as `by`; it stays there itself where the file does not tell them.
 */
function readerOf(code) {
  const plain = untyped(code);
  const statements = statementsOf(plain);
  const valueAt = (at) => {
    const end = endOf(statements, at, ';,');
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
  // none, and for a parameter of the function that `at` is in
  const valueOf = (name, at) => {
    const word = new RegExp(`${START}${name}(?![\\w$])`);
    if (functions.some((f) => isIn([f.at, f.range[1]], at) && word.test(f.head))) return null;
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
    if (!NO_MORE.test(plain.slice(end, to))) return null;
    if (!name) return [start, end];
    const value = depth < 9 ? valueOf(name, start) : null;
    const range = value && call ? returned(value[0]) : value;
    return range ? objectOf(range, depth + 1) : null;
  };

  const optionsOf = (range, depth = 0) => {
    if (!code.slice(...range).trim()) return [];
    const object = objectOf(range, depth);
    return (object && entriesOf(code, object, plain))?.flatMap((e) =>
      (code.startsWith('...', e.at) && optionsOf([e.at + 3, e.end], depth + 1)?.map((x) => ({ ...x, by: e.at }))) || e)
      ?? null;
  };

  // where an expression names a word, itself or by way of the constants and functions that it names; of an object among
  // these, only the member that it takes counts
  const placesOf = (range, word, seen = new Set()) =>
    [...plain.matchAll(NAMES)].flatMap(({ index, 1: name, 2: member }) => {
      if (!isIn(range, index)) return [];
      if (name === word) return [index];
      const value = valueOf(name, index);
      const own = value && member ? optionsOf(value) : null;
      const next = own && sets(own, member) ? rangeOf(entryOf(own, member)) : value;
      return next && !seen.has(next[0]) ? placesOf(next, word, seen.add(next[0])) : [];
    });
  // for an option's name; null where the file does not tell what sets it
  const usesOf = (options) => (name, word) =>
    (sets(options, name) === false ? [] : sets(options, name) && placesOf(rangeOf(entryOf(options, name)), word));
  return { plain, valueOf, optionsOf, usesOf };
}

/**
 * The calls of `name` in a file's code, those at `places` or else all: the brackets of each, `range`, and the `options`
 * that it is given, as readerOf reads them.
 */
export function givenTo(code, name, places) {
  const { plain, optionsOf } = readerOf(code);
  return callsOf(plain, name)
    .filter(([open]) => !places || places.some((at) => plain.slice(at, open).trimEnd() === name))
    .map(([open, close]) => ({ range: [open, close], options: optionsOf([open + 1, close - 1]) }));
}

/** Where an entry's value stands; the whole entry for a shorthand or a method. */
const rangeOf = (entry) => [entry.value < entry.end ? entry.value : entry.at, entry.end];

/**
 * What a value in a file's text gives: `string`, its own or that of the file's constant that it names, also in
 * `name as string` or `name ?? '/docs'`, and null for any other; and that `name`.
 */
function stringIn(text, [from, to], depth = 0) {
  const [, lead, quoted, name] = VALUE.exec(untyped(codeOf(text.slice(from, to)))) ?? [];
  if (!quoted) return { name, string: name && depth < 9 ? constant(text, name, from, depth + 1) : null };
  const at = from + lead.length;
  return { string: STRING.exec(text.slice(at, at + quoted.length))?.[2] ?? null };
}

/** The string that a file's text sets a constant to (`export const docsRoute = '/docs';`), as `at` sees it, or null. */
export function constant(text, name, at = text?.length, depth = 0) {
  const range = text ? readerOf(codeOf(text)).valueOf(name, at) : null;
  return range ? stringIn(text, range, depth).string : null;
}

/** The string that an entry of an object in a file's text is set to, as stringIn gives it; null without an entry. */
export const givenOf = (text, entry) => (entry ? stringIn(text, rangeOf(entry)) : { string: null });

/** The entry of an object, as entriesOf lists them, that sets `name`: the last, as in JavaScript. */
export const entryOf = (entries, name) => entries?.findLast((e) => e.name === name);

/** Whether the entries of an object tell if it sets `name`, and to what: a spread after the last can set it too. */
export function tells(entries, name) {
  const last = entries?.findLast((e) => !e.name || e.name === name);
  return !!entries && (!last || !!last.name);
}

/** Whether an object sets `name`; null where its file does not tell. */
export const sets = (entries, name) => (tells(entries, name) ? !!entryOf(entries, name) : null);

/** A file's defineConfig(): its `options`, as readerOf reads them, or none; and what finds a word in them, `uses`. */
export function configOf(text) {
  const { plain, optionsOf, usesOf } = readerOf(codeOf(text));
  const [call] = callsOf(plain, 'defineConfig');
  const options = call ? optionsOf([call[0] + 1, call[1] - 1]) : [];
  return { options, uses: usesOf(options) };
}

/**
 * The docs collection of a file: `options`, its own, as readerOf reads them, and what finds a word in them, `uses`,
 * null where init only guesses the collection; `place`, the call as the edits name it; `dir`, its folder; `told`,
 * whether nothing else there can set it; and `rank`, which is the higher of two files' for the one that has the docs. It
 * is the `{ … }` of `docs` in the defineDocs for content/docs, or else in the one named docs, or in the first; without
 * defineDocs, the defineCollections of type 'doc' for content/docs, or else the one named docs, or the only one of that
 * type. The options are null, and `dir` undefined, when no collection is told.
 */
export function docsOf(text, code = codeOf(text)) {
  // const docs = …, or const { docs, meta } = …, and not the { docs: blog } of another collection
  const named = /\b(?:const|let|var)\s+(?:docs\b|\{(?:[^{}=]*,)?\s*docs\s*[,}])[^=;]*=\s*\w+\s*$/;
  const { plain, optionsOf, usesOf } = readerOf(code);
  const calls = (name, folder) => callsOf(plain, name).map(([open, close]) => {
    const options = optionsOf([open + 1, close - 1]);
    const entry = entryOf(options, 'dir');
    const { string } = givenOf(text, entry);
    return {
      options,
      named: named.test(plain.slice(0, open)),
      type: givenOf(text, entryOf(options, 'type')).string,
      given: entry && /^.*$/.exec(text.slice(entry.at, entry.end).trimEnd())?.[0],
      dir: entry ? (string || undefined)?.replace(/^\.\//, '').replace(/\/+$/, '') : folder,
      told: tells(options, 'dir'),
    };
  });
  const docsAmong = (list) => list.find((c) => c.dir === 'content/docs') ?? list.find((c) => c.named)
    ?? (list.length === 1 ? list[0] : undefined);
  const found = (own, options, place, rank) => ({ options, uses: usesOf(options), place, dir: own?.dir, told: own?.told,
    rank: own?.dir === 'content/docs' ? 3 : rank });
  const defined = calls('defineDocs', 'content/docs');
  const collections = calls('defineCollections');
  if (!defined.length && collections.length) {
    const own = docsAmong(collections.filter((c) => c.type === 'doc'));
    return found(own, own?.options ?? null, `defineCollections({ ${own?.given ?? "type: 'doc'"}, … })`, 1);
  }
  const known = docsAmong(defined);
  const own = known ?? defined[0];
  const docs = entryOf(own?.options, 'docs');
  const options = !own ? [] : !tells(own.options, 'docs') ? null : docs ? optionsOf(rangeOf(docs)) : [];
  // of several calls, the one with this folder, or with this name
  const [folder, name] = defined.length > 1 ? [own.given, own.named] : [];
  const place = folder ? `defineDocs({ ${folder}, docs: { … } })`
    : `${name ? 'docs = ' : ''}defineDocs({ docs: { … } })`;
  return { ...found(own, options, place, own ? 2 : 0), ...(known ? null : { uses: () => null }) };
}

/**
 * The docs' loader() or dynamicLoader() in a file's code, the one that Fumadocs names source, by way of a function of
 * the file too, or else the first: `place`, the call as the edits name it; `options`, its last argument, as readerOf
 * reads them; and what finds a word in these, `uses`.
 */
export function loaderOf(code) {
  const { plain, valueOf, optionsOf, usesOf } = readerOf(code);
  const calls = callsOf(plain, '(?:dynamicLoader|loader)');
  const callIn = (range) => (range ? calls.find(([open]) => isIn(range, open)) : undefined);
  const source = valueOf('source', code.length);
  const called = source ? plain.slice(...source).match(/[\w$]+(?=\s*\()/g) ?? [] : [];
  const made = callIn(source) ?? called.map((name) => callIn(valueOf(name, code.length))).find(Boolean);
  const [open, close] = made ?? calls[0] ?? [];
  if (!close) return { place: 'loader({ … })', options: [], uses: () => null };
  const comma = endOf(plain, open + 1, ',');
  const second = code[comma] === ',' && /\S/.test(code.slice(comma + 1, close - 1));
  const [name] = /\w+(?=\s*$)/.exec(plain.slice(0, open));
  const own = optionsOf([second ? comma + 1 : open + 1, close - 1]);
  // of several loaders and none for source, the first can be another's: a spread after its options, for tells()
  const options = made || calls.length < 2 ? own : own && [...own, { at: close, end: close }];
  return { place: `${made && calls.length > 1 ? 'source = ' : ''}${name}(${second ? '…, ' : ''}{ … })`, options,
    uses: usesOf(options) };
}
