// A TOML 1.0 reader for fpm.toml: tables, arrays of tables, dotted and quoted keys, the four string forms, integers,
// floats, booleans, arrays (over several lines too), inline tables, and dates and times, which are kept as the strings
// they are written as. Anything else is an error that names the file and the line.

import { setOwn } from './merge.js';

/** An error in a TOML file: `file:line: reason`. */
export class TomlError extends Error {
  constructor(reason, file, line) {
    super(`${file ?? 'TOML'}:${line}: ${reason}`);
    this.name = 'TomlError';
    this.file = file;
    this.line = line;
    this.reason = reason;
  }
}

const BARE_KEY = /[A-Za-z0-9_-]/;
const DATE = /^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?/;
const TIME = /^\d{2}:\d{2}:\d{2}(?:\.\d+)?/;
const INTEGER = /^[+-]?(?:0|[1-9](?:_?\d)*)$/;
const RADIX = /^0(?:x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*|o[0-7](?:_?[0-7])*|b[01](?:_?[01])*)$/;
const FLOAT = /^[+-]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?$/;
const SPECIAL = /^[+-]?(?:inf|nan)$/;

/**
 * Parses TOML text into plain objects and arrays. `file` names it in errors.
 * @param {string} text
 * @param {string} [file]
 * @returns {Record<string, any>}
 */
export function parseToml(text, file) {
  return new Reader(String(text), file).document();
}

class Reader {
  constructor(text, file) {
    this.s = text.replace(/^﻿/, '');
    this.file = file;
    this.i = 0;
    this.line = 1;
    this.root = {};
    // tables a [header] defined, tables that dotted keys made, and values that can take no more keys (inline tables
    // and arrays written as values)
    this.headed = new WeakSet();
    this.dotted = new WeakSet();
    this.closed = new WeakSet();
    this.implicit = new WeakSet();
  }

  fail(reason, line = this.line) {
    throw new TomlError(reason, this.file, line);
  }

  peek(n = 0) {
    return this.s[this.i + n];
  }

  eof() {
    return this.i >= this.s.length;
  }

  /** Blanks and tabs. */
  blanks() {
    while (this.peek() === ' ' || this.peek() === '\t') this.i++;
  }

  /** A comment, to the end of the line. */
  comment() {
    if (this.peek() !== '#') return;
    while (!this.eof() && this.peek() !== '\n' && !(this.peek() === '\r' && this.peek(1) === '\n')) {
      const c = this.s.charCodeAt(this.i);
      if ((c < 0x20 && c !== 0x09) || c === 0x7f) this.fail('a control character in a comment');
      this.i++;
    }
  }

  /** The end of a line: a newline or the end of the text. */
  newline() {
    if (this.peek() === '\n') {
      this.i++;
      this.line++;
      return true;
    }
    if (this.peek() === '\r' && this.peek(1) === '\n') {
      this.i += 2;
      this.line++;
      return true;
    }
    return false;
  }

  /** Blanks, comments and newlines, as between the values of an array. */
  space() {
    for (;;) {
      this.blanks();
      this.comment();
      if (!this.newline()) return;
    }
  }

  /** What may follow a statement on its line: blanks and a comment, then the line's end. */
  endOfLine() {
    this.blanks();
    this.comment();
    if (!this.eof() && !this.newline()) {
      this.fail(`unexpected ${this.describe()} after the value; one key or table per line`);
    }
  }

  describe() {
    const c = this.peek();
    if (c === undefined) return 'end of file';
    if (c === '\n' || c === '\r') return 'end of line';
    return JSON.stringify(c);
  }

  document() {
    let table = this.root;
    for (;;) {
      this.space();
      if (this.eof()) return this.root;
      if (this.peek() === '[') table = this.header();
      else {
        this.keyValue(table);
        this.endOfLine();
      }
    }
  }

  /** `[a.b]` or `[[a.b]]`: the table the following keys go into. */
  header() {
    const line = this.line;
    const array = this.peek(1) === '[';
    this.i += array ? 2 : 1;
    this.blanks();
    const keys = this.key();
    this.blanks();
    if (array ? !(this.peek() === ']' && this.peek(1) === ']') : this.peek() !== ']') {
      this.fail(`expected ${array ? ']]' : ']'} to close the table header, not ${this.describe()}`);
    }
    this.i += array ? 2 : 1;
    this.endOfLine();
    const name = keys.join('.');
    let t = this.root;
    for (const k of keys.slice(0, -1)) t = this.descend(t, k, name, line);
    const last = keys.at(-1);
    if (array) {
      if (!Object.hasOwn(t, last)) {
        setOwn(t, last, []);
      } else if (!Array.isArray(t[last]) || this.closed.has(t[last])) {
        this.fail(`[[${name}]]: ${name} is already defined as a value`, line);
      }
      const item = {};
      t[last].push(item);
      this.headed.add(item);
      return item;
    }
    if (Object.hasOwn(t, last)) {
      const v = t[last];
      if (!isTable(v) || this.closed.has(v)) this.fail(`[${name}]: ${name} is already defined as a value`, line);
      if (this.headed.has(v) || this.dotted.has(v)) this.fail(`[${name}]: the table is defined twice`, line);
      this.headed.add(v);
      this.implicit.delete(v);
      return v;
    }
    const v = {};
    setOwn(t, last, v);
    this.headed.add(v);
    return v;
  }

  /** The table under `k` in `t` on the way to a header's table: made, or the last table of an array of tables. */
  descend(t, k, name, line) {
    if (!Object.hasOwn(t, k)) {
      const v = {};
      setOwn(t, k, v);
      this.implicit.add(v);
      return v;
    }
    const v = t[k];
    if (Array.isArray(v) && !this.closed.has(v)) return v.at(-1);
    if (!isTable(v) || this.closed.has(v)) this.fail(`[${name}]: ${k} is already defined as a value`, line);
    return v;
  }

  /** A dotted key: its parts. */
  key() {
    const parts = [this.simpleKey()];
    for (;;) {
      this.blanks();
      if (this.peek() !== '.') return parts;
      this.i++;
      this.blanks();
      parts.push(this.simpleKey());
    }
  }

  simpleKey() {
    const c = this.peek();
    if (c === '"') {
      if (this.s.startsWith('"""', this.i)) this.fail('a key cannot be a multi-line string');
      return this.basicString();
    }
    if (c === "'") {
      if (this.s.startsWith("'''", this.i)) this.fail('a key cannot be a multi-line string');
      return this.literalString();
    }
    const start = this.i;
    while (!this.eof() && BARE_KEY.test(this.peek())) this.i++;
    if (this.i === start) this.fail(`expected a key, not ${this.describe()}`);
    return this.s.slice(start, this.i);
  }

  /** `a.b = value` into `table`. */
  keyValue(table) {
    const line = this.line;
    const keys = this.key();
    this.blanks();
    if (this.peek() !== '=') this.fail(`expected = after the key ${keys.join('.')}, not ${this.describe()}`);
    this.i++;
    this.blanks();
    const value = this.value();
    let t = table;
    for (const k of keys.slice(0, -1)) {
      if (!Object.hasOwn(t, k)) {
        const v = {};
        setOwn(t, k, v);
        this.dotted.add(v);
        t = v;
        continue;
      }
      const v = t[k];
      if (!isTable(v) || this.closed.has(v) || this.headed.has(v) || this.implicit.has(v)) {
        this.fail(`${keys.join('.')}: ${k} is already defined`, line);
      }
      t = v;
    }
    const last = keys.at(-1);
    if (Object.hasOwn(t, last)) this.fail(`${keys.join('.')} is defined twice`, line);
    setOwn(t, last, value);
  }

  value() {
    const c = this.peek();
    if (c === '"') return this.s.startsWith('"""', this.i) ? this.multilineBasic() : this.basicString();
    if (c === "'") return this.s.startsWith("'''", this.i) ? this.multilineLiteral() : this.literalString();
    if (c === '[') return this.array();
    if (c === '{') return this.inlineTable();
    if (this.s.startsWith('true', this.i) && !BARE_KEY.test(this.peek(4) ?? '')) {
      this.i += 4;
      return true;
    }
    if (this.s.startsWith('false', this.i) && !BARE_KEY.test(this.peek(5) ?? '')) {
      this.i += 5;
      return false;
    }
    const rest = this.s.slice(this.i, this.i + 64);
    const date = DATE.exec(rest) ?? TIME.exec(rest);
    if (date && !/[\w:.+-]/.test(rest[date[0].length] ?? '')) {
      checkDate(date[0], (reason) => this.fail(reason));
      this.i += date[0].length;
      return date[0];
    }
    return this.number();
  }

  number() {
    const start = this.i;
    while (!this.eof() && /[\w.+-]/.test(this.peek())) this.i++;
    const t = this.s.slice(start, this.i);
    if (!t) this.fail(`expected a value, not ${this.describe()}`);
    if (INTEGER.test(t) || RADIX.test(t)) {
      const digits = t.replace(/_/g, '');
      const sign = digits.startsWith('-') ? -1 : 1;
      const body = digits.replace(/^[+-]/, '');
      const radix = { x: 16, o: 8, b: 2 }[body[1]];
      const n = sign * (/^0[xob]/.test(body) ? Number.parseInt(body.slice(2), radix) : Number(body));
      if (!Number.isSafeInteger(n)) this.fail(`the integer ${t} is too large`);
      return n;
    }
    if (FLOAT.test(t)) return Number(t.replace(/_/g, ''));
    if (SPECIAL.test(t)) return t.endsWith('nan') ? Number.NaN : t.startsWith('-') ? -Infinity : Infinity;
    return this.fail(`${JSON.stringify(t)} is not a TOML value (a string needs quotes)`);
  }

  basicString() {
    this.i++;
    let out = '';
    for (;;) {
      const c = this.peek();
      if (c === undefined || c === '\n' || c === '\r') this.fail('a string is not closed on its line');
      this.i++;
      if (c === '"') return out;
      if (c === '\\') out += this.escape();
      else {
        if (isControl(c)) this.fail('a control character in a string');
        out += c;
      }
    }
  }

  literalString() {
    this.i++;
    const end = this.s.indexOf("'", this.i);
    const nl = this.s.slice(this.i, end < 0 ? undefined : end).search(/[\r\n]/);
    if (end < 0 || nl >= 0) this.fail('a string is not closed on its line');
    const out = this.s.slice(this.i, end);
    if ([...out].some((c) => isControl(c))) this.fail('a control character in a string');
    this.i = end + 1;
    return out;
  }

  multilineBasic() {
    const line = this.line;
    this.i += 3;
    this.newline();
    let out = '';
    for (;;) {
      if (this.eof()) this.fail('a multi-line string is not closed', line);
      if (this.s.startsWith('"""', this.i)) {
        // up to two quotes may stand next to the closing delimiter
        let n = 3;
        while (this.peek(n) === '"' && n < 5) n++;
        out += '"'.repeat(n - 3);
        this.i += n;
        return out;
      }
      const c = this.peek();
      if (c === '\\') {
        this.i++;
        // a backslash at the end of a line joins it to the next, without the blanks and newlines between them
        const save = this.i;
        this.blanks();
        if (this.newline()) {
          // blanks and newlines only: a # after them is the string's
          do this.blanks();
          while (this.newline());
          continue;
        }
        this.i = save;
        out += this.escape();
        continue;
      }
      if (this.newline()) {
        out += '\n';
        continue;
      }
      if (isControl(c)) this.fail('a control character in a string');
      out += c;
      this.i++;
    }
  }

  multilineLiteral() {
    const line = this.line;
    this.i += 3;
    this.newline();
    let out = '';
    for (;;) {
      if (this.eof()) this.fail('a multi-line string is not closed', line);
      if (this.s.startsWith("'''", this.i)) {
        let n = 3;
        while (this.peek(n) === "'" && n < 5) n++;
        out += "'".repeat(n - 3);
        this.i += n;
        return out;
      }
      if (this.newline()) {
        out += '\n';
        continue;
      }
      const c = this.peek();
      if (isControl(c)) this.fail('a control character in a string');
      out += c;
      this.i++;
    }
  }

  /** The character of an escape, after its backslash. */
  escape() {
    const c = this.peek();
    this.i++;
    const simple = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' }[c];
    if (simple !== undefined) return simple;
    if (c === 'u' || c === 'U') {
      const n = c === 'u' ? 4 : 8;
      const hex = this.s.slice(this.i, this.i + n);
      if (!new RegExp(`^[0-9A-Fa-f]{${n}}$`).test(hex)) this.fail(`\\${c} takes ${n} hexadecimal digits`);
      const code = Number.parseInt(hex, 16);
      if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) this.fail(`\\${c}${hex} is not a Unicode scalar value`);
      this.i += n;
      return String.fromCodePoint(code);
    }
    return this.fail(`unknown escape \\${c ?? ''}`);
  }

  array() {
    const line = this.line;
    this.i++;
    const out = [];
    for (;;) {
      this.space();
      if (this.eof()) this.fail('an array is not closed', line);
      if (this.peek() === ']') break;
      out.push(this.value());
      this.space();
      if (this.peek() === ',') {
        this.i++;
        continue;
      }
      if (this.peek() === ']') break;
      this.fail(`expected , or ] in an array, not ${this.describe()}`);
    }
    this.i++;
    this.closed.add(out);
    return out;
  }

  inlineTable() {
    this.i++;
    const out = {};
    this.blanks();
    if (this.peek() === '}') {
      this.i++;
      this.closed.add(out);
      return out;
    }
    for (;;) {
      this.blanks();
      if (this.peek() === '\n' || this.peek() === '\r') this.fail('an inline table must stay on one line');
      this.keyValue(out);
      this.blanks();
      if (this.peek() === ',') {
        this.i++;
        this.blanks();
        if (this.peek() === '}') this.fail('no comma after the last value of an inline table');
        continue;
      }
      if (this.peek() === '}') break;
      if (this.peek() === '\n' || this.peek() === '\r' || this.eof()) this.fail('an inline table must stay on one line');
      this.fail(`expected , or } in an inline table, not ${this.describe()}`);
    }
    this.i++;
    // an inline table is complete: no header or dotted key adds to it, nor to the tables in it
    const close = (t) => {
      this.closed.add(t);
      for (const v of Object.values(t)) if (isTable(v)) close(v);
    };
    close(out);
    return out;
  }
}

const isTable = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isControl = (c) => {
  const n = c.charCodeAt(0);
  return (n < 0x20 && n !== 0x09) || n === 0x7f;
};

/** A date or time's fields in range: month 1-12, day 1-31, hour 0-23, minute 0-59, second 0-60. */
function checkDate(text, fail) {
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (d && (+d[2] < 1 || +d[2] > 12 || +d[3] < 1 || +d[3] > 31)) fail(`${text} is not a date`);
  const t = /(?:^|[Tt ])(\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (t && (+t[1] > 23 || +t[2] > 59 || +t[3] > 60)) fail(`${text} is not a time`);
  const z = /([+-])(\d{2}):(\d{2})$/.exec(text.slice(10));
  if (z && (+z[2] > 23 || +z[3] > 59)) fail(`${text} has no such offset`);
}
