// The TOML reader (src/config/toml.js): the fpm.toml of stdlib, fpm, json-fortran and toml-f at their pinned commits
// (test/fixtures/config/README.md), each form TOML 1.0 has, and an error with the file and the line for anything else.
import fs from 'node:fs';
import path from 'node:path';
import { parseToml, TomlError } from '../src/config/toml.js';

export default function ({ ok, eq, here }) {
  const fixture = (name) => {
    const file = path.join(here, 'fixtures/config', name, 'fpm.toml');
    return parseToml(fs.readFileSync(file, 'utf8'), file);
  };

  // ---- the four manifests
  const stdlib = fixture('stdlib');
  eq([stdlib.name, stdlib.version, stdlib.license, stdlib.author, stdlib.maintainer, stdlib.copyright],
    ['stdlib', 'VERSION', 'MIT', 'stdlib contributors', '@fortran-lang/stdlib', '2019-2024 stdlib contributors'],
    "stdlib's package keys");
  eq(stdlib.install, { library: true }, "stdlib's [install]");
  eq(stdlib['dev-dependencies'], { 'test-drive': { git: 'https://github.com/fortran-lang/test-drive', tag: 'v0.6.1' } },
    "stdlib's dotted keys in [dev-dependencies]");
  eq(stdlib.preprocess, { cpp: { suffixes: ['.F90', '.f90'], macros: ['MAXRANK=7'] } },
    "stdlib's [preprocess] and [preprocess.cpp]");

  const fpm = fixture('fpm');
  eq([fpm.name, fpm.version, fpm.description, fpm.homepage], ['fpm', '0.14.0', 'Fortran Package Manager',
    'https://fpm.fortran-lang.org/'], "fpm's package keys");
  eq(fpm.preprocess.cpp.macros, ['FPM_RELEASE_VERSION={version}'], "fpm's macros, written without blanks around =");
  eq(Object.keys(fpm.dependencies), ['toml-f', 'M_CLI2', 'fortran-regex', 'jonquil', 'fortran-shlex'],
    "fpm's dependencies, in order");
  eq(fpm.dependencies['fortran-regex'], { git: 'https://github.com/perazz/fortran-regex', tag: '1.1.2' },
    'dotted keys with blanks before the =');
  eq(fpm.features, { openmp: { dependencies: { openmp: '*' } } }, "fpm's [features.openmp.dependencies]");
  eq(fpm.test.map((t) => `${t.name}:${t['source-dir']}:${t.main}`), ['cli-test:test/cli_test:cli_test.f90',
    'new-test:test/new_test:new_test.f90', 'fpm-test:test/fpm_test:main.f90', 'help-test:test/help_test:help_test.f90'],
  "fpm's four [[test]] tables");

  const jf = fixture('json-fortran');
  eq([jf.name, jf.license, jf.description, jf.categories, jf.keywords], ['json-fortran', 'BSD',
    'A Modern Fortran JSON API', ['io'], ['JSON']], "json-fortran's package keys");
  eq(jf.copyright, 'Copyright (c) 2014-2026, Jacob Williams', 'a key aligned with blanks before its =');
  eq(jf.build, { 'external-modules': 'ifcore', 'auto-executables': true, 'auto-examples': true, 'auto-tests': true },
    "json-fortran's [build], booleans");
  eq(jf.library, { 'source-dir': 'src' }, "json-fortran's [library]");

  const tf = fixture('toml-f');
  eq([tf.maintainer, tf.author, tf.keywords], [['@awvwgk'], ['Sebastian Ehlert'], ['toml', 'io', 'serde']],
    "toml-f's arrays");
  eq(tf.test, [{ name: 'tftest', 'source-dir': 'test/unit',
    dependencies: { 'test-drive': { git: 'https://github.com/fortran-lang/test-drive.git' } } }],
  "toml-f's [[test]] and the [test.dependencies] table of its last element");
  eq(tf.executable.map((e) => e.name), ['toml2json', 'json2toml'], "toml-f's [[executable]] tables");
  eq(tf.extra.ford.src_dir, ['./src'], "toml-f's [extra.ford]");
  eq([tf.extra.ford.source, tf.extra.ford.graph, tf.extra.ford.docmark], [true, true, '<'], 'its booleans and strings');
  eq(tf.extra.ford.extra_mods,
    { iso_fortran_env: 'https://gcc.gnu.org/onlinedocs/gfortran/ISO_005fFORTRAN_005fENV.html' },
    "toml-f's [extra.ford.extra_mods], a table under a table");

  // ---- the forms of TOML 1.0
  const t = parseToml([
    '# a comment',
    'bare_key-1 = 1',
    '"quoted key" = 2',
    "'literal key' = 3",
    'site."google.com" = true',
    ' fruit . color = "red"  # dotted, with blanks',
    'fruit.shape = "round"',
    '1234 = "a numeric key"',
    '3.14 = "two keys"',
    'basic = "tab\\there \\"quoted\\" \\u00e9 \\U0001F600 back\\\\slash"',
    "literal = 'C:\\Users\\nobody'",
    'multi = """',
    'Roses are red',
    'Violets are blue"""',
    'joined = """\\',
    '    The quick \\',
    '    # not a comment',
    '    fox."""',
    'quotes = """""two quotes inside"""""',
    "raw = '''",
    'The first newline is',
    "trimmed in raw strings.'''",
    'ints = [ +99, 42, 0, -17, 1_000, 0xDEAD_beef, 0o755, 0b1101 ]',
    'floats = [ +1.0, 3.1415, -0.01, 5e+22, 1e06, -2E-2, 6.626e-34, 224_617.445_991, inf, -inf ]',
    'nan = nan',
    'bools = [ true, false ]',
    'dates = [ 1979-05-27T07:32:00Z, 1979-05-27T00:32:00.999999-07:00, 1979-05-27 07:32:00Z,',
    '  1979-05-27T07:32:00, 1979-05-27, 07:32:00, 00:32:00.999999, ]  # a trailing comma',
    'nested = [ [ 1, 2 ], ["a", \'b\'], [ { x = 1 } ] ]',
    'inline = { first = "Tom", last = "Preston-Werner", point.x = 1, point.y = 2 }',
    'empty = {}',
    '',
    '[table]',
    'key = "value"',
    '[table.sub]',
    'deep.er = 1',
    '[ dotted . "and quoted" ]',
    'k = 1',
    '[[products]]',
    'name = "Hammer"',
    '[[products]]',
    '[[products]]',
    'name = "Nail"',
    '[products.details]',
    'size = 3',
    '[a.b.c]',
    'z = 1',
    '[a]',
    'y = 2',
  ].join('\n'), 'forms.toml');
  eq([t['bare_key-1'], t['quoted key'], t['literal key'], t.site], [1, 2, 3, { 'google.com': true }],
    'bare, quoted and literal keys, and a quoted part of a dotted key');
  eq(t.fruit, { color: 'red', shape: 'round' }, 'dotted keys with blanks around the dots');
  eq([t['1234'], t['3'], t['3']['14']], ['a numeric key', { 14: 'two keys' }, 'two keys'],
    'numeric keys, and 3.14 as two keys');
  eq(t.basic, 'tab\there "quoted" é 😀 back\\slash', 'basic strings and their escapes');
  eq(t.literal, 'C:\\Users\\nobody', 'literal strings keep backslashes');
  eq(t.multi, 'Roses are red\nViolets are blue', 'multi-line basic strings: the newline after """ is trimmed');
  eq(t.joined, 'The quick # not a comment\n    fox.',
    'a backslash at the end of a line joins the next, without the blanks between, and a # after it is the string\'s');
  eq(t.quotes, '""two quotes inside""', 'two quotes next to each delimiter');
  eq(t.raw, 'The first newline is\ntrimmed in raw strings.', 'multi-line literal strings');
  eq(t.ints, [99, 42, 0, -17, 1000, 0xdeadbeef, 0o755, 0b1101], 'integers: signs, underscores, hex, octal, binary');
  eq(t.floats, [1, 3.1415, -0.01, 5e22, 1e6, -0.02, 6.626e-34, 224617.445991, Infinity, -Infinity], 'floats');
  ok(Number.isNaN(t.nan), 'nan');
  eq(t.bools, [true, false], 'booleans');
  eq(t.dates, ['1979-05-27T07:32:00Z', '1979-05-27T00:32:00.999999-07:00', '1979-05-27 07:32:00Z',
    '1979-05-27T07:32:00', '1979-05-27', '07:32:00', '00:32:00.999999'],
  'offset and local dates and times, kept as the strings written, in an array over two lines');
  eq(t.nested, [[1, 2], ['a', 'b'], [{ x: 1 }]], 'nested arrays, and an inline table in one');
  eq(t.inline, { first: 'Tom', last: 'Preston-Werner', point: { x: 1, y: 2 } }, 'an inline table with dotted keys');
  eq(t.empty, {}, 'an empty inline table');
  eq(t.table, { key: 'value', sub: { deep: { er: 1 } } }, 'tables and sub-tables');
  eq(t.dotted, { 'and quoted': { k: 1 } }, 'a header with blanks and a quoted key');
  eq(t.products, [{ name: 'Hammer' }, {}, { name: 'Nail', details: { size: 3 } }],
    'arrays of tables, an empty one, and a sub-table of the last');
  eq(t.a, { b: { c: { z: 1 } }, y: 2 }, 'a table defined after a sub-table of it');

  // ---- anything else is an error with the file and its line
  const error = (text) => {
    try {
      parseToml(text, 'bad.toml');
      return null;
    } catch (e) {
      return e instanceof TomlError ? `${e.file}:${e.line}` : `not a TomlError: ${e.message}`;
    }
  };
  const errors = {
    'a = 1979-05-27T07:32': 'a local date-time without seconds (TOML 1.1)',
    'a = 1\nb = { c = 1,\n d = 2 }': 'an inline table over two lines (TOML 1.1)',
    'a = 1\nb = "\\e"': 'the \\e escape (TOML 1.1)',
    'a = 1\n\nkey = yes': 'a bare word as a value',
    'a = 1\na = 2': 'a key defined twice',
    '[t]\nx = 1\n[t]\ny = 2': 'a table defined twice',
    'fruits = []\n[[fruits]]': 'an array of tables over a static array',
    'a = { b = 1 }\n[a.c]': 'a table added to an inline table',
    '[f]\napple.color = "red"\n[f.apple]': 'a table defined by dotted keys, then by a header',
    'x = "open\ny = 1': 'a string not closed on its line',
    'x = """\nnever closed': 'a multi-line string not closed (its first line)',
    'x = 012': 'a leading zero',
    'x = .5': 'a float without a digit before its point',
    'x = 1 y = 2': 'two values on one line',
    'x = [1 2]': 'an array without its comma',
    '[a]]': 'a header with an extra bracket',
    'x = 1979-13-01': 'a month 13',
    'x = 99999999999999999999': 'an integer larger than a double holds exactly',
  };
  const lines = { 'a = 1979-05-27T07:32': 1, 'a = 1\nb = { c = 1,\n d = 2 }': 2, 'a = 1\nb = "\\e"': 2,
    'a = 1\n\nkey = yes': 3, 'a = 1\na = 2': 2, '[t]\nx = 1\n[t]\ny = 2': 3, 'fruits = []\n[[fruits]]': 2,
    'a = { b = 1 }\n[a.c]': 2, '[f]\napple.color = "red"\n[f.apple]': 3, 'x = "open\ny = 1': 1,
    'x = """\nnever closed': 1, 'x = 012': 1, 'x = .5': 1, 'x = 1 y = 2': 1, 'x = [1 2]': 1, '[a]]': 1,
    'x = 1979-13-01': 1, 'x = 99999999999999999999': 1 };
  for (const [text, what] of Object.entries(errors)) {
    eq(error(text), `bad.toml:${lines[text]}`, `an error with the file and line: ${what}`);
  }
  let message = '';
  try {
    parseToml('name = "x"\nversion = 1.2.3\n', '/somewhere/fpm.toml');
  } catch (e) {
    message = e.message;
  }
  ok(/^\/somewhere\/fpm\.toml:2: /.test(message) && message.includes('1.2.3'),
    `the message starts with file:line and names what it could not read: ${message}`);
}
