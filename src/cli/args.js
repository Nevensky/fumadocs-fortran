// The command line's options: their specs, those generated from the configuration's KEYS (every option that sets a
// configuration key), and the parser that reads a command line by them.

import { KEYS } from '../config/defaults.js';
import { deepMerge, isPlain } from '../config/merge.js';

/**
 * An option of a command.
 * @typedef {object} OptionSpec
 * @property {string} flag the option as written: `--out`; a short option alone (`-D`) also takes its value attached
 *   (`-DNAME`)
 * @property {string} [alias] its short form: `-o`
 * @property {string} [key] the configuration key it sets (a row of KEYS): its value is `flags[key]`, and
 *   resolveOptions puts it into the command line's layer of the configuration
 * @property {string} [name] for an option without a key, its value's name in `flags`; default: the long flag in camel
 *   case (`--from-ir` → `fromIr`)
 * @property {string} [value] the value's name in the help (`DIR`); without one, the option is a switch, `true` when
 *   given
 * @property {boolean} [repeat] it may be given more than once, and the values add: lists join, objects merge (without
 *   it, the last one counts)
 * @property {Array<string|number>} [choices] the values it takes, when it has no `parse`
 * @property {(text: string) => unknown} [parse] its text to its value; throws an Error whose message says what it takes
 * @property {'reading'|'config'} [group] the help's group: the reading options or the config options; none for a
 *   command's own
 * @property {string} summary what it does, as the help says it
 */

/** An error of the command line: an unknown command or option, a missing or bad value. Exit 2. */
export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
    this.code = 'usage';
  }
}

/** `a`, `a or b`, `a, b or c`. */
export const or = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}` : xs.join(''));
/** `a`, `a and b`, `a, b and c`. */
export const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(''));

/** The name of an option's value in `flags`: its key, its name, or its long flag in camel case. */
export const nameOf = (spec) => spec.key ?? spec.name
  ?? spec.flag.replace(/^-+/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase());

// ---------------------------------------------------------------- the options generated from KEYS

const READING_GROUPS = new Set(['sources', 'cpp', 'fypp']);
const CONFIG_KEYS = new Set(['config', 'ford', 'root', 'strict']);

/** The order of the help; an option not named here comes after these, in the order of KEYS. */
const ORDER = ['-D', '-I', '--all-branches', '--cpp', '--fypp', '--form', '--fixed-length', '--exclude', '--config',
  '--ford', '--root', '--strict', '--out', '--base-url', '--title', '--description', '--default-open', '--display',
  '--repo', '--rev', '--math', '--languages', '--source', '--source-max-lines', '--graphs', '--split', '--search',
  '--library-cards', '--links'];
const rank = (spec) => {
  const i = ORDER.indexOf(spec.flag);
  return i < 0 ? ORDER.length : i;
};

/** A KEYS row's option: its flag, alias, value, repeat, choices and parse, and its summary. */
function fromKey(row) {
  const group = READING_GROUPS.has(row.key.split('.')[0]) ? 'reading' : CONFIG_KEYS.has(row.key) ? 'config' : undefined;
  const spec = { flag: row.flag, key: row.key, summary: row.summary };
  if (row.alias) spec.alias = row.alias;
  if (row.value) spec.value = row.value;
  if (row.repeat) spec.repeat = true;
  if (row.parse) spec.parse = row.parse;
  else if (row.choices) spec.choices = row.choices;
  else if (row.type === 'string[]') spec.parse = (t) => [t];
  if (group) spec.group = group;
  return spec;
}

/** Every option that sets a configuration key, in the help's order. */
export const KEY_OPTIONS = Object.freeze(KEYS.filter((k) => k.flag).map(fromKey)
  .map((s, i) => [s, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([s]) => Object.freeze(s)));

/** The reading options (the sources, cpp and fypp): dump's and generate's. */
export const READING = Object.freeze(KEY_OPTIONS.filter((s) => s.group === 'reading'));
/** The config options: `--config`, `--ford`, `--root`, and `--strict`. */
export const CONFIG = Object.freeze(KEY_OPTIONS.filter((s) => s.group === 'config'));
/** The options of the generated pages (output, hpc and repo keys): generate's own. */
export const OUTPUT = Object.freeze(KEY_OPTIONS.filter((s) => !s.group));

/** The options every command takes. */
export const GLOBAL = Object.freeze([
  Object.freeze({ flag: '--help', alias: '-h', summary: 'show this help' }),
  Object.freeze({ flag: '--version', alias: '-v', summary: 'print the version' }),
]);

// ---------------------------------------------------------------- the parser

/** The specs by each way of writing them, the first spec of a spelling winning. */
function spellings(specs) {
  const out = new Map();
  for (const s of specs) {
    for (const f of [s.flag, s.alias]) if (f && !out.has(f)) out.set(f, s);
  }
  return out;
}

/** A short option alone (`-D`, `-I`), whose value may be attached. */
const isShort = (flag) => /^-[^-]$/.test(flag);

/**
 * An argument read as an option: its spec, the flag as written before any `=`, and its value when the argument holds
 * it (`--flag=value`, `-DNAME`); null for an operand, which does not start with `-`.
 */
function optionOf(arg, table) {
  if (!arg.startsWith('-')) return null;
  if (arg.startsWith('--')) {
    const eq = arg.indexOf('=');
    const flag = eq > 0 ? arg.slice(0, eq) : arg;
    return { spec: table.get(flag), flag, inline: eq > 0 ? arg.slice(eq + 1) : undefined };
  }
  const spec = table.get(arg);
  if (spec) return { spec, flag: arg, inline: undefined };
  const short = table.get(arg.slice(0, 2));
  if (short && short.value && isShort(short.flag) && arg.slice(0, 2) === short.flag) {
    return { spec: short, flag: short.flag, inline: arg.slice(2) };
  }
  return { spec: undefined, flag: arg, inline: undefined };
}

/**
 * An argument read by some options' specs: `{ spec, flag, inline }` as the parser reads it (`spec` undefined when no
 * option is written so), or null for an operand.
 * @param {string} arg
 * @param {OptionSpec[]} specs
 */
export function findOption(arg, specs) {
  return optionOf(arg, spellings(specs));
}

/**
 * The index of the first operand of a command line (the command), or -1: the arguments are read by `specs`, so that an
 * option's value is no operand.
 * @param {string[]} argv
 * @param {OptionSpec[]} specs
 */
export function firstOperand(argv, specs) {
  const table = spellings(specs);
  for (let i = 0; i < argv.length; i++) {
    const o = optionOf(argv[i], table);
    if (!o) return i;
    if (o.spec?.value && o.inline === undefined) i++;
  }
  return -1;
}

/** Two values of a repeated option together: lists join, objects merge; any other value replaces. */
const combine = (a, b) => (Array.isArray(a) && Array.isArray(b) ? [...a, ...b]
  : isPlain(a) && isPlain(b) ? deepMerge(a, b) : b);

/**
 * Reads a command line by its options' specs: `--flag value` and `--flag=value`, a short option's value attached
 * (`-DNAME`, `-Iinclude`), switches; any other argument is an operand, in `flags._`. Each value is checked and read as
 * its spec says. Throws a UsageError at the first mistake.
 * @param {string[]} argv
 * @param {OptionSpec[]} specs
 * @param {{ command?: string, owners?: (arg: string) => { names: string[], flag: string|null } }} [context] the command
 *   being read, and the other commands that take an option it lacks (with the flag as they read it), for the message
 * @returns {Record<string, unknown> & { _: string[] }} each option's value by nameOf(spec), and the operands
 */
export function parseArgs(argv, specs, { command, owners } = {}) {
  const table = spellings(specs);
  const flags = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const o = optionOf(arg, table);
    if (!o) {
      flags._.push(arg);
      continue;
    }
    const { spec, flag, inline } = o;
    if (!spec) {
      const others = command && owners ? owners(arg) : null;
      throw new UsageError(others?.names.length ? `${others.flag} is an option of ${and(others.names)}, not of ${command}`
        : `unknown option ${flag}`);
    }
    let value = true;
    if (spec.value) {
      let text = inline;
      if (text === undefined) {
        if (i + 1 >= argv.length) throw new UsageError(`${arg} needs a value`);
        text = argv[++i];
      }
      if (spec.parse) {
        try {
          value = spec.parse(text);
        } catch (e) {
          throw new UsageError(e.message);
        }
      } else if (spec.choices) {
        if (!spec.choices.map(String).includes(text)) throw new UsageError(`${spec.flag} takes ${or(spec.choices)}`);
        value = text;
      } else value = text;
    } else if (inline !== undefined) throw new UsageError(`${flag} takes no value`);
    const name = nameOf(spec);
    flags[name] = spec.repeat && flags[name] !== undefined ? combine(flags[name], value) : value;
  }
  return flags;
}
