// Checks the IR section of the page for agents and programs (content/docs/agents/api.mdx) against the model's schema,
// schema/ir-1.json (SPEC §3.1): the section is the ## heading whose id is ir (`## The model as JSON [#ir]`, whatever
// its title), up to the next ## heading. Each object the schema defines, the model itself under its title (FortranIR)
// and each entry of $defs that has fields (SourceFile, Entity, DocBlock, …), has a ### section of its name there,
// with a table whose rows name its fields, the field as inline code in the first column: every field the schema gives
// that object, and no other. A field of an object the schema writes out in place is named by its path: the model's
// `generator.name` and `options.macros`, an entity's `hpc.coarray`, `commons[].members` and `enumerators[].init`, a
// use's `only[].local`. Other ### sections of the IR section (the versioning rules, the freeze audit) are not checked.
//
//   node docs/scripts/check-ir.mjs
//
// check-docs calls checkIR(); this runs it alone. It exits 1 when it finds a problem, printing one line per problem
// with its file and line.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { codeSpans, readBlocks, repo, site } from './check-cli.mjs';

/** The page whose IR section is checked. */
export const irPage = path.join(site, 'content', 'docs', 'agents', 'api.mdx');
/** The model's schema. */
export const irSchema = path.join(repo, 'schema', 'ir-1.json');
/** The explicit id of the IR section's ## heading. */
export const IR_SECTION = 'ir';

/**
 * The objects a schema defines, each with its fields: the schema itself under its title, then each entry of $defs that
 * has fields, in their order. A field of an object written out in place follows its own, by its path (`generator.name`;
 * `commons[].line` for the objects of a list).
 * @param {object} schema
 * @returns {Array<{ name: string, fields: string[] }>}
 */
export function schemaObjects(schema) {
  const fieldsOf = (s, prefix, out) => {
    for (const [k, sub] of Object.entries(s?.properties ?? {})) {
      const p = `${prefix}${k}`;
      out.push(p);
      if (sub?.properties) fieldsOf(sub, `${p}.`, out);
      else if (sub?.items?.properties) fieldsOf(sub.items, `${p}[].`, out);
    }
    return out;
  };
  const defs = Object.entries(schema.$defs ?? {}).filter(([, d]) => d?.properties);
  return [[schema.title ?? 'FortranIR', schema], ...defs].map(([name, s]) => ({ name, fields: fieldsOf(s, '', []) }));
}

/**
 * Checks the IR section of `page` against `schema` (paths of files); returns the problems found, each with its file
 * (relative to the repository) and line. `problems.counts` says how many objects and fields were checked.
 * @param {{ page?: string, schema?: string }} [options]
 * @returns {string[] & { counts: { objects: number, fields: number } }}
 */
export function checkIR({ page = irPage, schema = irSchema } = {}) {
  const problems = Object.assign([], { counts: { objects: 0, fields: 0 } });
  const rel = (file) => path.relative(repo, file).split(path.sep).join('/');
  const where = rel(page);
  const say = (line, message) => problems.push(`${where}${line ? `:${line}` : ''}: ${message}`);
  let objects;
  try {
    objects = schemaObjects(JSON.parse(fs.readFileSync(schema, 'utf8')));
  } catch (e) {
    const why = e?.code === 'ENOENT' ? 'missing' : `not read: ${String(e?.message ?? e).split('\n')[0]}`;
    problems.push(`${rel(schema)}: ${why}`);
    return problems;
  }
  let text;
  try {
    text = fs.readFileSync(page, 'utf8');
  } catch {
    say(0, 'missing');
    return problems;
  }
  const blocks = readBlocks(text);
  const start = blocks.findIndex((b) => b.type === 'heading' && b.depth === 2 && b.id === IR_SECTION);
  if (start < 0) {
    say(0, `no ## section with the id ${IR_SECTION} (## … [#${IR_SECTION}]), for the fields of ${rel(schema)}`);
    return problems;
  }
  const head = blocks[start];
  const after = blocks.slice(start + 1);
  const end = after.findIndex((b) => b.type === 'heading' && b.depth <= 2);
  const section = end < 0 ? after : after.slice(0, end);
  // its ### sections, each with its blocks up to the next ### heading
  const subs = new Map();
  let cur = null;
  for (const b of section) {
    if (b.type === 'heading' && b.depth === 3) {
      cur = { heading: b, blocks: [] };
      if (!subs.has(b.text)) subs.set(b.text, cur);
    } else if (cur && !(b.type === 'heading' && b.depth < 3)) cur.blocks.push(b);
  }
  for (const { name, fields } of objects) {
    problems.counts.objects++;
    problems.counts.fields += fields.length;
    const sub = subs.get(name);
    if (!sub) {
      say(head.line, `no ### ${name} in the IR section, for the fields of ${name} in ${rel(schema)}`);
      continue;
    }
    const tables = sub.blocks.filter((b) => b.type === 'table');
    if (!tables.length) {
      say(sub.heading.line, `### ${name} has no table of its fields`);
      continue;
    }
    const rows = new Map();
    for (const row of tables.flatMap((t) => t.rows)) {
      const field = codeSpans(row.cells[0] ?? '')[0];
      if (!field) say(row.line, `### ${name}: a row without its field as code in the first column`);
      else if (rows.has(field)) say(row.line, `### ${name} lists ${field} twice`);
      else rows.set(field, row.line);
    }
    for (const f of fields) {
      if (!rows.has(f)) say(sub.heading.line, `### ${name} lacks ${f}, which ${name} has in ${rel(schema)}`);
    }
    for (const [f, line] of rows) {
      if (!fields.includes(f)) say(line, `### ${name} has ${f}, which ${name} lacks in ${rel(schema)}`);
    }
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const problems = checkIR();
  for (const p of problems) console.log(p);
  const c = problems.counts;
  console.log(`check-ir: ${c.objects} objects and ${c.fields} fields of schema/ir-1.json against `
    + `${path.relative(site, irPage).split(path.sep).join('/')}; ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}
