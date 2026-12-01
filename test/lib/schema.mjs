// A validator of JSON Schema 2020-12 that knows the keywords schema/ir-1.json uses, and only those: the tests check
// every model against the schema with it (test/ir.test.mjs), and so does the nightly run of the corpora. The package
// depends on no validator; a keyword this one does not know throws when the schema is read, so that a schema using
// one is never half checked.
//
//   import { validate } from './lib/schema.mjs';
//   const errors = validate(schema, value); // [] when the value is valid; else [{ path, message }]
//
// `path` is the JSON Pointer of the failing value (`/entities/module:m~1procedure:s/line`; `~1` stands for a `/`
// in a key, `~0` for a `~`), '' for the value itself.

/** The keywords that only annotate, and those that are checked. */
const ANNOTATIONS = new Set(['$schema', '$id', '$comment', '$defs', 'title', 'description']);
const ASSERTIONS = new Set(['type', 'enum', 'const', 'pattern', 'minimum', 'properties', 'required',
  'additionalProperties', 'items', 'anyOf', '$ref']);

/** Every keyword this validator knows. */
export const KEYWORDS = Object.freeze([...ANNOTATIONS, ...ASSERTIONS]);

const TYPES = new Set(['null', 'boolean', 'object', 'array', 'number', 'integer', 'string']);

/** A JSON Pointer's token: `~` as `~0`, `/` as `~1`. */
const token = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

/** A JSON value's type, as `type` names it; a number with no fraction is an integer (and a number). */
function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
}

const hasType = (v, t) => (t === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeOf(v) === t);

/** JSON's equality: the same type and value, arrays item by item, objects key by key. */
function equal(a, b) {
  if (a === b) return true;
  if (typeOf(a) !== typeOf(b) || typeof a !== 'object' || a === null) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

/**
 * Reads a schema: every subschema's keywords are checked against KEYWORDS, and each $ref must point inside the schema
 * (`#/$defs/Name`). Returns the function that validates a value. Throws on a keyword it does not know, a $ref it cannot
 * follow or a keyword's value of the wrong form.
 * @param {object} schema
 * @returns {(value: unknown) => Array<{ path: string, message: string }>}
 */
export function compile(schema) {
  const resolve = (ref, at) => {
    if (typeof ref !== 'string' || !ref.startsWith('#')) throw new Error(`${at}: $ref ${ref} is not inside the schema`);
    let s = schema;
    for (const t of ref.slice(1).split('/').slice(1)) {
      s = s?.[t.replace(/~1/g, '/').replace(/~0/g, '~')];
    }
    if (!s || typeof s !== 'object') throw new Error(`${at}: $ref ${ref} points at nothing`);
    return s;
  };
  // the keywords of every subschema, once each
  const seen = new Set();
  const check = (s, at) => {
    if (typeof s === 'boolean') return;
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error(`${at}: a schema is an object or a boolean`);
    if (seen.has(s)) return;
    seen.add(s);
    for (const k of Object.keys(s)) {
      if (!ANNOTATIONS.has(k) && !ASSERTIONS.has(k)) {
        throw new Error(`${at}: the keyword ${k} is not one this validator knows (${KEYWORDS.join(', ')})`);
      }
    }
    const types = s.type === undefined ? [] : Array.isArray(s.type) ? s.type : [s.type];
    for (const t of types) if (!TYPES.has(t)) throw new Error(`${at}: type ${t} is no JSON type`);
    if (s.enum !== undefined && !Array.isArray(s.enum)) throw new Error(`${at}: enum is a list`);
    if (s.required !== undefined && !(Array.isArray(s.required) && s.required.every((x) => typeof x === 'string'))) {
      throw new Error(`${at}: required is a list of names`);
    }
    if (s.minimum !== undefined && typeof s.minimum !== 'number') throw new Error(`${at}: minimum is a number`);
    if (s.pattern !== undefined) new RegExp(s.pattern, 'u');
    if (s.anyOf !== undefined && !(Array.isArray(s.anyOf) && s.anyOf.length)) throw new Error(`${at}: anyOf is a list`);
    if (s.$ref !== undefined) check(resolve(s.$ref, at), s.$ref);
    for (const [k, sub] of Object.entries(s.properties ?? {})) check(sub, `${at}/properties/${token(k)}`);
    for (const [k, sub] of Object.entries(s.$defs ?? {})) check(sub, `${at}/$defs/${token(k)}`);
    if (s.additionalProperties !== undefined) check(s.additionalProperties, `${at}/additionalProperties`);
    if (s.items !== undefined) check(s.items, `${at}/items`);
    (s.anyOf ?? []).forEach((sub, i) => check(sub, `${at}/anyOf/${i}`));
  };
  check(schema, '#');

  const patterns = new Map();
  const regex = (p) => {
    if (!patterns.has(p)) patterns.set(p, new RegExp(p, 'u'));
    return patterns.get(p);
  };
  const run = (s, v, path, errors) => {
    if (s === true) return;
    if (s === false) {
      errors.push({ path, message: 'is not allowed here' });
      return;
    }
    if (s.$ref !== undefined) run(resolve(s.$ref, '#'), v, path, errors);
    if (s.type !== undefined) {
      const types = Array.isArray(s.type) ? s.type : [s.type];
      if (!types.some((t) => hasType(v, t))) {
        errors.push({ path, message: `must be ${types.join(' or ')}, not ${typeOf(v)}` });
        return;
      }
    }
    if (s.enum !== undefined && !s.enum.some((x) => equal(x, v))) {
      const one = s.enum.map((x) => JSON.stringify(x)).join(', ');
      errors.push({ path, message: `must be one of ${one}, not ${JSON.stringify(v)}` });
    }
    if (s.const !== undefined && !equal(s.const, v)) {
      errors.push({ path, message: `must be ${JSON.stringify(s.const)}, not ${JSON.stringify(v)}` });
    }
    if (s.pattern !== undefined && typeof v === 'string' && !regex(s.pattern).test(v)) {
      errors.push({ path, message: `must match ${s.pattern}, not ${JSON.stringify(v)}` });
    }
    if (s.minimum !== undefined && typeof v === 'number' && v < s.minimum) {
      errors.push({ path, message: `must be at least ${s.minimum}, not ${v}` });
    }
    if (s.anyOf !== undefined && !s.anyOf.some((sub) => {
      const mine = [];
      run(sub, v, path, mine);
      return !mine.length;
    })) {
      errors.push({ path, message: `must match one of anyOf's ${s.anyOf.length} schemas` });
    }
    if (typeOf(v) === 'object') {
      for (const k of s.required ?? []) {
        if (!Object.hasOwn(v, k)) errors.push({ path, message: `must have ${k}` });
      }
      const props = s.properties ?? {};
      for (const [k, x] of Object.entries(v)) {
        const at = `${path}/${token(k)}`;
        if (Object.hasOwn(props, k)) run(props[k], x, at, errors);
        else if (s.additionalProperties === false) errors.push({ path: at, message: `is no field of this object` });
        else if (s.additionalProperties !== undefined) run(s.additionalProperties, x, at, errors);
      }
    }
    if (Array.isArray(v) && s.items !== undefined) v.forEach((x, i) => run(s.items, x, `${path}/${i}`, errors));
  };
  return (value) => {
    const errors = [];
    run(schema, value, '', errors);
    return errors;
  };
}

/**
 * Validates a value against a schema (compile, then the check): the errors, each with the JSON Pointer of the failing
 * value and what is wrong; none when the value is valid.
 * @param {object} schema
 * @param {unknown} value
 * @returns {Array<{ path: string, message: string }>}
 */
export function validate(schema, value) {
  return compile(schema)(value);
}
