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
// a function up to its body, or to the value of an arrow; a method too, and no if (…) or the like before a block
const FUNCTION = new RegExp(['\\bfunction\\b[\\s*\\w$]*PARAMS(?=\\{)', '(?:PARAMS|[\\w$]+\\s*)=>\\s*',
  '(?<![\\w$])(?!(?:if|for|while|switch|catch|with|await)\\b)[\\w$]+\\s*PARAMS(?=\\{)'].join('|')
  .replaceAll('PARAMS', '\\([^()]*\\)\\s*(?::\\s*[^\\s={;][^={;]*)?'), 'g');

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
 * `valueOf`, for a name, the range of the value that it is given in the declaration that a place sees, null for a
 * declaration that gives it none and undefined without one; `optionsOf`, for the range of an expression, the options of
 * the object that it gives, as entriesOf lists them, or null where the file does not tell that object; `placesOf`, where
 * such a range names a word; and `usesOf`, for such options, what finds where one of them does. Those of an object that
 * it spreads are in the place of the spread, with that as `by`; it stays there itself where the file does not tell them.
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

  // what const { … } = … and the like take apart
  const patterns = [...plain.matchAll(/\b(?:const|let|var)\s*(?=[{[])/g)]
    .map((m) => blockOf(plain, m.index + m[0].length));

  // of the declarations of a name, that in the innermost block around `at`: a constant or a function has a value, and
  // no let, no name in a pattern and no parameter of the function that `at` is in
  const valueOf = (name, at) => {
    const word = new RegExp(`${START}${name}(?![\\w$])`);
    if (functions.some((f) => isIn([f.at, f.range[1]], at) && word.test(f.head))) return null;
    const declared = [...plain.matchAll(new RegExp(`\\b(const|let|var)\\s+${name}(?![\\w$])`
      + '(\\s*(?::(?:=>|[^=;])*)?=\\s*(?:async\\b\\s*)?)?'
      + `|(?=\\bfunction\\b[\\s*]*${name}\\s*\\()`, 'g'))]
      .map((m) => ({ at: m.index, from: (m[1] === 'const' && m[2]) || !m[0] ? m.index + m[0].length : null }));
    // a name in a pattern beside its declaration is the key of another
    const values = [...patterns.filter((p) => word.test(plain.slice(...p))).map((p) => ({ at: p[0], from: null })),
      ...declared].map((v) => ({ ...v, block: around(v.at) })).filter(({ block }) => isIn(block, at));
    const inner = Math.max(...values.map((v) => v.block[0]));
    const value = values.findLast((v) => v.block[0] === inner);
    return value && (value.from === null ? null : valueAt(value.from));
  };

  // whether the file sets a member of the object of that name after all: its value does not tell the object
  const isChanged = (name) => new RegExp(`\\bObject\\s*\\.\\s*assign\\s*\\(\\s*${name}(?![\\w$])|`
    + `${START}${name}(?:\\s*\\.\\s*[\\w$]+|\\s*\\[[^\\]]*\\])+\\s*[-+*/%&|?^]*=(?![=>])`).test(plain);

  // whether what starts at `at` hangs on the brackets of an if or a loop before it, or on an else or a do
  const isConditional = (at) => {
    let to = plain.slice(0, at).trimEnd().length;
    let due = 0;
    do due += { ')': 1, '(': -1 }[plain[to - 1]] ?? 0; while (due && --to);
    return /\b(?:if|for|while|with|await|else|do)[\s(]*$/.test(plain.slice(0, to));
  };

  // what the function that starts at `at` returns: an arrow's value, or that of the first return of its body; null
  // where that stands in a block there or on a condition, as another return can then give the value
  const returned = (at) => {
    const { range } = functions.find((f) => f.at === at) ?? {};
    if (!range || code[range[0]] !== '{') return range;
    const [from, to] = blockOf(code, range[0]);
    const others = functions.filter((f) => f.at > from && f.at < to);
    const first = [...plain.slice(from, to).matchAll(/\breturn\b/g)].map((m) => from + m.index)
      .find((i) => !others.some((f) => isIn(f.range, i)));
    if (first === undefined || around(first)[0] !== from || isConditional(first)) return null;
    const start = first + 'return'.length;
    return [start, endOf(statements, start, ';')];
  };

  // the brackets of the object that an expression gives, itself or by way of names and calls; null for another
  const objectOf = ([from, to], depth) => {
    const start = from + /^(?:[\s(]|await\b)*/.exec(plain.slice(from, to))[0].length;
    const [head, name, call] = /^(?:\{|([\w$]+)\s*(\()?)/.exec(plain.slice(start, to)) ?? [];
    if (!head) return null;
    const end = name && !call ? start + head.length : blockOf(plain, start + head.length - 1)[1];
    if (!NO_MORE.test(plain.slice(end, to))) return null;
    if (!name) return [start, end];
    const value = depth < 9 && !isChanged(name) ? valueOf(name, start) : null;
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

  // what the file has a word as: that; and where it declares none of that name, as of a package's export, also what an
  // import has it `as`, and the member of an import of the whole module, as in fortran.withFortran
  const renamed = linksOf(code, code).filter((l) => l.kind === 'import' && l.as !== l.name);
  const whole = [...plain.matchAll(/\bimport\s*(?:[\w$]+\s*,\s*)?\*\s*as\s+([\w$]+)/g)].map((m) => m[1]);
  const namesOf = (word) => (valueOf(word, code.length) !== undefined ? [word] : [word,
    ...renamed.filter((l) => l.name === word).map((l) => l.as), ...whole.map((all) => `${all}.${word}`)]);

  // where an expression names a word, itself or by way of the constants and functions that it names; of an object among
  // these, only the member that it takes counts
  const placesOf = (range, word, names = namesOf(word), seen = new Set()) =>
    [...plain.matchAll(NAMES)].flatMap(({ index, 1: name, 2: member }) => {
      if (!isIn(range, index)) return [];
      if (names.includes(name) || names.includes(`${name}.${member}`)) return [index];
      const value = valueOf(name, index);
      const own = value && member ? optionsOf(value) : null;
      const next = own && sets(own, member) ? rangeOf(entryOf(own, member)) : value;
      return next && !seen.has(next[0]) ? placesOf(next, word, names, seen.add(next[0])) : [];
    });
  // for an option's name; null where the file does not tell what sets it
  const usesOf = (options) => (name, word) =>
    (sets(options, name) === false ? [] : sets(options, name) && placesOf(rangeOf(entryOf(options, name)), word));
  return { plain, valueOf, optionsOf, namesOf, placesOf, usesOf };
}

/**
 * The calls of `name`, as the file has it, at `places` in its code: the brackets of each, `range`; the `options` it is
 * given; and `uses` and `names`, what finds a word in these and in the call, as configOf has them.
 */
export function givenTo(code, name, places) {
  const { plain, optionsOf, namesOf, placesOf, usesOf } = readerOf(code);
  return namesOf(name).flatMap((own) => callsOf(plain, own)
    .filter(([open]) => places.some((at) => plain.slice(at, open).trimEnd() === own)))
    .map((range) => {
      const options = optionsOf([range[0] + 1, range[1] - 1]);
      return { range, options, uses: usesOf(options), names: (word) => placesOf(range, word) };
    });
}

/** Whether a file's code has a value named `name`: not only an option's key, a member, a type or `name as other`. */
export const hasValue = (code, name) => new RegExp(`${START}(?<!\\btype\\s+)(?<![{,]\\s*(?=${name}\\s*:))${name}`
  + '(?![\\w$]|\\s+as\\b)').test(code.replace(/\bimport\s+type\b[^;]*?\bfrom\b/g, blank));

/** Where an entry's value stands; the whole entry for a shorthand or a method. */
const rangeOf = (entry) => [entry.value < entry.end ? entry.value : entry.at, entry.end];

/**
 * What a value in a file's text gives: `string`, its own or that of the file's constant that it names, also in
 * `name as string` or `name ?? '/docs'`, and null for any other; and `name`, where the file declares none of that name.
 */
function stringIn(text, [from, to], depth = 0) {
  const [, lead, quoted, name] = VALUE.exec(untyped(codeOf(text.slice(from, to)))) ?? [];
  if (!quoted) {
    const string = name && depth < 9 ? constant(text, name, from, depth + 1) : null;
    return { string: string ?? null, name: string === undefined ? name : undefined };
  }
  const at = from + lead.length;
  return { string: STRING.exec(text.slice(at, at + quoted.length))?.[2] ?? null };
}

/**
 * The string that a file's text sets a constant to (`export const docsRoute = '/docs';`), as `at` sees it; null for
 * another value, and undefined where it declares none of that name.
 */
export function constant(text, name, at = text.length, depth = 0) {
  const range = readerOf(codeOf(text)).valueOf(name, at);
  return range && stringIn(text, range, depth).string;
}

/**
 * What a file imports by name, and what it exports so or from another module: `kind`, import or export; `as`, the name
 * that this gives it; `name`, what it is called where it comes from; and `from`, that module, or null for the file
 * itself. An export * has a * for its names.
 */
export function linksOf(text, code = codeOf(text)) {
  const links = /\b(import|export)\s*(?:[\w$]+\s*,\s*)?(?:\{([^{}]*)\}|(\*)(?!\s*as\b))\s*(?:from\s*("+))?/g;
  return [...code.matchAll(links)].flatMap((m) => {
    const end = m.index + m[0].length;
    const from = m[4] ? text.slice(end - m[4].length + 1, end - 1) : null;
    return (m[3] ?? m[2]).split(',').map((s) => /^\s*([\w$]+|\*)(?:\s+as\s+([\w$]+))?\s*$/.exec(s))
      .filter(Boolean).map(([, name, as = name]) => ({ kind: m[1], as, name, from }));
  });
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

/** The options of one of several calls, which are a guess: with a spread after them, at `at`, for tells(). */
const unsureOf = (options, at) => options && [...options, { at, end: at }];

/** Where a file's code, `plain`, calls `name`. */
const allOf = (plain, name) => callsOf(plain, name).map(([open]) => plain.lastIndexOf(name, open));

/**
 * A file's defineConfig(), or its call of another `name`: its `options`, as readerOf reads them, or none; what finds
 * where one of them names a word, `uses`, null for one that is not told; and `names`, what finds where the call names a
 * word, in whichever option.
 */
export function configOf(text, name = 'defineConfig') {
  const { plain, optionsOf, placesOf, usesOf } = readerOf(codeOf(text));
  const [call, another] = callsOf(plain, name);
  const own = call ? optionsOf([call[0] + 1, call[1] - 1]) : [];
  const options = another ? unsureOf(own, call[1] - 1) : own;
  return { options, uses: usesOf(options), names: (word) => (call ? placesOf(call, word) : []) };
}

/**
 * The docs collection of a file, the `{ … }` of `docs` in a defineDocs or, without defineDocs, a defineCollections of
 * type 'doc': `options`, its own, as readerOf reads them; `compiler`, the string that they set; `uses` and `names`,
 * what finds a word in them and in the call, as configOf has them; `place`, the call as the edits name it; `dir`, its
 * folder; `told`, whether the files tell that; `isRead`, whether the docs' loader reads one of the file, null where
 * they do not tell; and `rank`, which is the higher of two files' for the one that has the docs. The options are null,
 * and `dir` undefined, when the file has several and no sign which one it is.
 *
 * It is the collection that the docs' loader reads: `reads`, as loaderOf gives it, tells that of constants, which are
 * those of the loader's own file with `own`. Of several such, and of all where it reads none, it is the one named docs
 * for content/docs, and so is one alone in the loader's file that this does not read. One alone in another file that it
 * does not read has that folder or that name: any other can be a blog's, beside docs from elsewhere. Else one with
 * that folder or that name is a guess, which is told only where the site has no loader that tells what it reads and no
 * other has the other of the two. A defineCollections alone in the loader's file that has neither can be a blog's where
 * the file shows no loader, as with a function of the site's own that makes one: another module can hold the docs'.
 */
export function docsOf(text, reads, own) {
  const { plain, valueOf, optionsOf, placesOf, usesOf } = readerOf(codeOf(text));
  // the names that another file imports a constant by: those that this one exports it as, or something made of it, as
  // docs.toFumadocsSource()
  const exported = [...linksOf(text).filter((l) => l.kind === 'export' && !l.from),
    ...[...plain.matchAll(/\bexport\s+(?:(default)|const|(?:async\s+)?function)\s+([\w$]+)/g)]
      .map(([, as, name]) => ({ name, as: as ?? name }))];
  const exportsOf = (constants) => exported.filter(({ name }) => constants.includes(name) || constants
    .some((constant) => placesOf(valueOf(name, plain.length) ?? [0, 0], constant, [constant]).length)).map((l) => l.as);
  const calls = (name, folder) => callsOf(plain, name).map(([open, close]) => {
    const options = optionsOf([open + 1, close - 1]);
    const entry = entryOf(options, 'dir');
    const { string } = givenOf(text, entry);
    // const docs = …, or const { docs, meta } = …, and not the { docs: blog } of another collection
    const [, out, left] = /(\bexport\s+)?\b(?:const|let|var)\s+([\w$]+|\{[^{}=]*\})[^=;]*=\s*\w+\s*$/
      .exec(plain.slice(0, open)) ?? [];
    const constants = left?.match(/[\w$]+(?=\s*(?:[,}]|$))/g) ?? [];
    const names = own ? constants : [...(out ? constants : []), ...exportsOf(constants)];
    return {
      range: [open, close],
      options,
      constants,
      isRead: reads && constants.length ? reads(names, own) : null,
      type: givenOf(text, entryOf(options, 'type')).string,
      given: entry && /^.*$/.exec(text.slice(entry.at, entry.end).trimEnd())?.[0],
      dir: entry ? (string || undefined)?.replace(/^\.\//, '').replace(/\/+$/, '') : folder,
      told: tells(options, 'dir'),
    };
  });
  // a defineDocs, unless the loader reads a defineCollections and none of these, as with a blog's
  const isRead = (c) => c.isRead;
  const [ofDocs, collections] = [calls('defineDocs', 'content/docs'), calls('defineCollections')];
  const defined = collections.some((c) => c.type === 'doc' && c.isRead) && !ofDocs.some(isRead) ? [] : ofDocs;
  const others = defined.length ? [] : collections;
  const all = defined.length ? defined : others.filter((c) => c.type === 'doc');
  const read = all.filter(isRead);
  const list = read.length ? read : all;
  const inDocs = list.filter((c) => c.dir === 'content/docs');
  const named = list.filter((c) => c.constants.includes('docs'));
  const alone = list.length === 1 && !(list[0].isRead === false ? own || !(inDocs.length || named.length)
    : own && !reads && !defined.length);
  const [both] = alone ? list : inDocs.filter((c) => named.includes(c));
  const docs = both ?? inDocs[0] ?? named[0];
  const sure = !!both || (!reads && !inDocs.length !== !named.length);

  let place = `defineCollections({ ${docs?.given ?? "type: 'doc'"}, … })`;
  let options = docs?.options ?? null;
  if (!others.length) {
    const entry = entryOf(options, 'docs');
    options = !defined.length ? [] : !tells(options, 'docs') ? null : entry ? optionsOf(rangeOf(entry)) : [];
    // of several calls, the one with this folder, or with this name
    const [folder, name] = defined.length > 1 && docs ? [docs.given, docs.constants[0]] : [];
    place = folder ? `defineDocs({ ${folder}, docs: { … } })`
      : `${name ? `${name} = ` : ''}defineDocs({ docs: { … } })`;
  }
  // a word in each of the calls that can be the docs', or anywhere in a file that has none of these calls
  const from = [docs ? [docs] : all, others].find((calls) => calls.length);
  const names = (word) => {
    const places = from ? from.map((c) => placesOf(c.range, word)) : [allOf(plain, word)];
    return places.every((p) => p.length) ? places.flat() : [];
  };
  return {
    options,
    compiler: givenOf(text, entryOf(options, 'compiler')).string,
    uses: usesOf(sure ? options : null),
    names,
    place,
    dir: docs?.dir,
    told: sure && docs.told,
    isRead: read.length > 0 || (list.some((c) => c.isRead === null) ? null : false),
    rank: read.length ? 4 : docs?.dir === 'content/docs' ? 3 : defined.length ? 2 : others.length ? 1 : 0,
  };
}

/**
 * The docs' loader() or dynamicLoader() in a file's code, the one that Fumadocs names source, by way of a function of
 * the file too, or else the first: `place`, the call as the edits name it; `options`, its last argument, as readerOf
 * reads them; `uses` and `names`, what finds a word in these and in the call, as configOf has them; and `reads`,
 * whether the loader's source names one of some constants: of this file (`own`), or that it imports, by their names
 * there. It tells null for one that it names where another loader or a spread can give another source, and is null
 * itself where the file tells of none.
 */
export function loaderOf(code) {
  const { plain, valueOf, optionsOf, placesOf, usesOf } = readerOf(code);
  const calls = callsOf(plain, '(?:dynamicLoader|loader)');
  const callsIn = (range) => (range ? calls.filter(([open]) => isIn(range, open)) : []);
  const source = valueOf('source', code.length);
  const called = source ? plain.slice(...source).match(/[\w$]+(?=\s*\()/g) ?? [] : [];
  const made = [source, ...called.map((name) => valueOf(name, code.length))].map(callsIn).find((c) => c.length);
  // of several it is only a guess: the first can be another's, or that of one of two cases
  const [[open, close] = [], another] = made ?? calls;
  if (!close) {
    return { place: 'loader({ … })', options: [], uses: () => null, names: (word) => allOf(plain, word), reads: null };
  }
  const comma = endOf(plain, open + 1, ',');
  const second = code[comma] === ',' && /\S/.test(code.slice(comma + 1, close - 1));
  const [name] = /\w+(?=\s*$)/.exec(plain.slice(0, open));
  const own = optionsOf([second ? comma + 1 : open + 1, close - 1]);
  const options = another ? unsureOf(own, close) : own;
  const entry = entryOf(options, 'source');
  const from = second ? [open + 1, comma] : entry && rangeOf(entry);
  const sure = !another && (second || tells(options, 'source'));
  const imports = linksOf(code, code).filter((l) => l.kind === 'import');
  const reads = (constants, here) => (here ? constants : imports.filter((l) => constants.includes(l.name))
    .map((l) => l.as)).some((as) => placesOf(from, as, [as]).length) && (sure || null);
  return { place: `${made && calls.length > 1 ? 'source = ' : ''}${name}(${second ? '…, ' : ''}{ … })`, options,
    uses: usesOf(options), names: (word) => placesOf([open, close], word), reads: from ? reads : null };
}
