// The intermediate representation (IR): every documented entity under a stable ID, the files read, and diagnostics.
// Frozen at 1.0: types/model.d.ts and schema/ir-1.json describe it field for field. A 1.x minor version only adds
// optional fields; readIR takes any 1.x, ignores the fields it does not know and refuses another major version.
//
// IDs are lower-case paths of kind-tagged segments, such as module:json_value_module/type:json_core/binding:add_by_path.
// They hold no line numbers, so they survive edits. Unnamed interfaces and enums are numbered within their parent
// (`interface:@1`); external procedures that clash across files take an `@path` suffix, and clashes within one parent
// (two cpp branches defining the same name) a `~2` suffix.

export const IR_VERSION = '1.0';

/** The major version this reader takes. */
const MAJOR = 1;

/** An error of readIR: `code` is `ir-version` (another major version) or `ir-invalid` (no model). */
function irError(code, message, cause) {
  const e = new Error(message, cause ? { cause } : undefined);
  e.code = code;
  return e;
}

/** A plain object: not null, not a list. */
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Reads a model, as dump writes it or another producer of IR 1.x does: its JSON text, or the object that text parses
 * to. It checks the version (any 1.x; `1.0-draft`, which 0.1 wrote, is a 1.x too) and that the model has its lists,
 * and returns the model as it is: fields it does not know stay, and nothing reads them. Throws an error whose `code` is
 * `ir-version` for another major version, or `ir-invalid` for text that is not JSON, or JSON that is no model.
 * @param {string | object} json
 * @returns {object} the model
 */
export function readIR(json) {
  let ir = json;
  if (typeof json === 'string') {
    try {
      ir = JSON.parse(json);
    } catch (e) {
      throw irError('ir-invalid', `not an IR: the text is not JSON (${String(e?.message ?? e).split('\n')[0]})`, e);
    }
  }
  if (!isObject(ir)) throw irError('ir-invalid', 'not an IR: a JSON object is expected');
  const version = ir.irVersion;
  if (typeof version !== 'string' || !version) throw irError('ir-invalid', 'not an IR: it has no irVersion');
  const major = /^(\d+)\./.exec(version)?.[1];
  if (major === undefined || Number(major) !== MAJOR) {
    throw irError('ir-version', `IR version ${version} is not supported (this reader takes ${MAJOR}.x)`);
  }
  const want = [['files', 'a list', Array.isArray], ['entities', 'an object', isObject],
    ['diagnostics', 'a list', Array.isArray]];
  for (const [key, what, is] of want) {
    if (!is(ir[key])) throw irError('ir-invalid', `not an IR: ${key} should be ${what}`);
  }
  return ir;
}

const SEG = { blockdata: 'blockdata' };

function segment(e, ordinals) {
  const lc = (e.name || '').toLowerCase();
  if (e.kind === 'submodule') return `submodule:${(e.ancestor || '').toLowerCase()}:${lc}`;
  if (lc) return `${SEG[e.kind] ?? e.kind}:${lc}`;
  const n = (ordinals.get(e.kind) ?? 0) + 1;
  ordinals.set(e.kind, n);
  return `${e.kind}:@${n}`;
}

const SKIP = new Set(['kind', 'name', 'parent', 'file', 'line', 'lineEnd', 'cond', 'access', 'accessAttr', 'doc', 'children']);

/**
 * Assembles the IR from parsed files. With `ctx.explain`, the doc blocks keep their `rule` and `mark`, and their `file`
 * where it is not their entity's, and the IR gets `unattached`: the doc comments the parser attached to nothing, each
 * with its reason, in the order of the files and lines (SPEC §2.13). Without it, none of these is there.
 * @param {Array<{ info: object, roots: object[], conds: { get(id: number): string[] }, unattached?: object[] }>} units
 *   one per source file
 * @param {{ rel(index: number): string, diagnostics: object[], generator: object, options?: object, explain?: boolean }} ctx
 */
export function buildIR(units, ctx) {
  // explain: a block's file, as a path, only where it is not its entity's
  const blocks = ctx.explain ? (list, owner) => list.map((b) => {
    if (b.file === undefined) return b;
    const { file, ...rest } = b;
    return file === owner ? rest : { ...rest, file: ctx.rel(file) };
  }) : (list) => list;
  // top-level IDs: a name defined in more than one file takes the file as a suffix
  const seen = new Map();
  const tops = [];
  for (const u of units) {
    const ordinals = new Map();
    for (const r of u.roots) {
      const seg = segment(r, ordinals);
      tops.push({ u, r, seg });
      const files = seen.get(seg) ?? new Set();
      files.add(r.file);
      seen.set(seg, files);
    }
  }
  const entities = {};
  const used = new Set();
  const unique = (id) => {
    if (!used.has(id)) { used.add(id); return id; }
    let k = 2;
    while (used.has(`${id}~${k}`)) k++;
    used.add(`${id}~${k}`);
    return `${id}~${k}`;
  };
  const walk = (e, id, parentId, u) => {
    const out = { id, kind: e.kind, name: e.name };
    if (parentId) out.parent = parentId;
    out.file = ctx.rel(e.file);
    out.line = e.line;
    if (e.lineEnd !== e.line) out.lineEnd = e.lineEnd;
    if (e.cond) out.cond = u.conds.get(e.cond);
    if (e.access) out.access = e.access;
    // the doc blocks of the entity and of its arguments, result, type parameters and enumerators
    const own = (list) => blocks(list, e.file);
    for (const k of Object.keys(e)) {
      if (SKIP.has(k)) continue;
      const v = e[k];
      if (v === undefined) continue;
      out[k] = convert(k, v, u, own);
    }
    if (e.doc) out.doc = { blocks: own(e.doc) };
    entities[id] = out;
    if (e.children.length) {
      const ordinals = new Map();
      out.children = e.children.map((c) => {
        const cid = unique(`${id}/${segment(c, ordinals)}`);
        walk(c, cid, id, u);
        return cid;
      });
    }
  };
  for (const { u, r, seg } of tops) {
    const id = seen.get(seg).size > 1 ? `${seg}@${ctx.rel(r.file)}` : seg;
    walk(r, unique(id), null, u);
  }
  return {
    irVersion: IR_VERSION,
    generator: ctx.generator,
    ...(ctx.options ? { options: ctx.options } : {}),
    files: units.map((u) => u.info),
    entities,
    diagnostics: ctx.diagnostics.map((d) => ({ ...d, file: typeof d.file === 'number' ? ctx.rel(d.file) : d.file })),
    ...(ctx.explain ? { unattached: unattached(units, ctx) } : {}),
  };
}

/**
 * The doc comments attached to nothing, as the parser recorded them (`{ f, dir?, n, e, lines, inline?, mark, reason }`),
 * each as `{ file, dir?, line, end?, lines, inline?, mark, reason }`, sorted by file (in the order they were read) and
 * line.
 */
function unattached(units, ctx) {
  const all = units.flatMap((u) => u.unattached ?? []);
  all.sort((a, b) => a.f - b.f || a.n - b.n || a.e - b.e);
  return all.map((x) => ({
    file: ctx.rel(x.f), ...(x.dir ? { dir: x.dir } : {}), line: x.n, ...(x.e !== x.n ? { end: x.e } : {}),
    lines: x.lines, ...(x.inline ? { inline: true } : {}), mark: x.mark, reason: x.reason,
  }));
}

function convert(key, v, u, blocks) {
  const cond = (c) => (c ? u.conds.get(c) : undefined);
  const item = (x) => {
    if (!x || typeof x !== 'object') return x;
    const out = { ...x };
    if (typeof x.cond === 'number') out.cond = cond(x.cond);
    if (out.cond === undefined) delete out.cond;
    if (x.doc) out.doc = { blocks: blocks(x.doc) };
    delete out.accessAttr;
    return out;
  };
  switch (key) {
    case 'args': case 'params': case 'enumerators': case 'uses': case 'calls':
      return v.map(item);
    case 'result':
      return item(v);
    case 'hpc': {
      const out = { ...v };
      if (v.directives) out.directives = v.directives.map(item);
      return out;
    }
    default:
      return v;
  }
}
