// The help: `fumadocs-fortran --help` lists the commands and the options they share (the reading options, the config
// options and --strict); `fumadocs-fortran <command> --help` lists only the options that command takes. A help's
// descriptions start in one column and wrap at 120 characters.

import { GLOBAL, and } from './args.js';

const WIDTH = 120;

/** An option as the help writes it: `-o, --out DIR`, `-D NAME[=VALUE]`, `--strict`. */
export const optionText = (spec) => `${spec.alias ? `${spec.alias}, ` : ''}${spec.flag}${spec.value ? ` ${spec.value}` : ''}`;

/** Words in lines of at most `width` characters (a longer word has a line of its own). */
function wrap(text, width) {
  const lines = [];
  let cur = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (cur && cur.length + 1 + word.length > width) {
      lines.push(cur);
      cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * A help: its head lines, then each block that has rows (a title and its [term, description] rows, the descriptions
 * in one column), then its notes, each wrapped.
 */
function layout(head, blocks, notes = []) {
  const terms = blocks.flatMap((b) => b.rows.map(([t]) => t));
  const col = Math.max(0, ...terms.map((t) => t.length)) + 2;
  const out = [...head];
  for (const b of blocks) {
    if (!b.rows.length) continue;
    out.push('');
    if (b.title) out.push(b.title);
    for (const [term, text] of b.rows) {
      const [first = '', ...rest] = wrap(text, WIDTH - 2 - col);
      out.push(`  ${term.padEnd(col)}${first}`.trimEnd());
      for (const l of rest) out.push(`  ${' '.repeat(col)}${l}`);
    }
  }
  for (const n of notes) out.push('', ...wrap(n, WIDTH));
  return `${out.join('\n')}\n`;
}

const rows = (specs) => specs.map((s) => [optionText(s), s.summary]);
/** A summary as a sentence: its first letter in capitals, and a full stop. */
const sentence = (s) => `${s[0].toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? '' : '.'}`;

/**
 * The help of `fumadocs-fortran --help`: the commands, and the options several commands share, each group with the
 * commands that take it.
 * @param {Array<{ name: string, summary: string, usage: string, options: import('./args.js').OptionSpec[] }>} commands
 */
export function mainHelp(commands) {
  const group = (g) => {
    const seen = new Set();
    const specs = commands.flatMap((c) => c.options).filter((o) => o.group === g && !seen.has(o.flag) && seen.add(o.flag));
    const takers = commands.filter((c) => c.options.some((o) => o.group === g)).map((c) => c.name);
    return { specs, takers: and(takers) };
  };
  const reading = group('reading');
  const config = group('config');
  return layout(['Usage: fumadocs-fortran <command> [options]'], [
    { title: 'Commands:', rows: commands.map((c) => [c.usage, c.summary]) },
    { title: `Reading options (${reading.takers}):`, rows: rows(reading.specs) },
    { title: `Config options (${config.takers}):`, rows: rows(config.specs) },
    { rows: rows(GLOBAL) },
  ], ["A command's own options: fumadocs-fortran <command> --help."]);
}

/**
 * The help of `fumadocs-fortran <command> --help`: its usage, what it does, and only the options it takes, its own
 * first, then the reading and the config options; then its notes.
 * @param {{ name: string, summary: string, usage: string, options: import('./args.js').OptionSpec[], notes?: string[] }} command
 */
export function commandHelp(command) {
  const of = (g) => command.options.filter((o) => o.group === g);
  const head = [`Usage: fumadocs-fortran ${command.usage}${command.options.length ? ' [options]' : ''}`, '',
    ...wrap(sentence(command.summary), WIDTH)];
  return layout(head, [
    { title: 'Options:', rows: rows(of(undefined)) },
    { title: 'Reading options:', rows: rows(of('reading')) },
    { title: 'Config options:', rows: rows(of('config')) },
    { rows: rows(GLOBAL.slice(0, 1)) },
  ], command.notes ?? []);
}
