// The command line: main() finds the command, reads its options and runs it. Each command is a module of this folder,
// { name, summary, usage, options, run(flags, io) → Promise<exit code> }, with `paths` when its operands are the paths
// to read and `notes` for the foot of its help; a command not built yet exits 2 saying so.
//
// Exit codes: 0 for --help and --version, and as each command says; 2 for no command (the help is printed), an unknown
// command or option, a bad value, and a setup error (SETUP_ERRORS) in any command.

import fs from 'node:fs';
import dump from './dump.js';
import generate from './generate.js';
import check from './check.js';
import doctor from './doctor.js';
import init from './init.js';
import trimExport from './trim-export.js';
import { GLOBAL, UsageError, and, findOption, firstOperand, parseArgs } from './args.js';
import { commandHelp, mainHelp } from './help.js';
import { isSetupError } from './config.js';
import { processIO, say, shown } from './report.js';

/** The commands, in the help's order. */
export const COMMANDS = Object.freeze([dump, generate, check, doctor, init, trimExport]);

const VERSION = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

/** Every option of every command, and --help and --version: how a command line reads before its command is known. */
const everyOption = () => [...COMMANDS.flatMap((c) => c.options), ...GLOBAL];

/** The commands, other than `except`, that take an option written as `arg`, and that option's flag. */
function owners(arg, except) {
  const names = [];
  let flag = null;
  for (const c of COMMANDS) {
    if (c.name === except) continue;
    const o = findOption(arg, c.options);
    if (o?.spec) {
      names.push(c.name);
      flag ??= o.flag;
    }
  }
  return { names, flag };
}

/** An error's message for standard error: an output path relative to the working folder. */
const messageOf = (e, cwd) => (e.code === 'output-unwritable' && e.path ? `cannot write ${shown(e.path, cwd)}: ${e.reason}`
  : e.message);

/**
 * Runs a command line (without `node` and the script) and returns its exit code. The command is the first argument
 * that is no option and no option's value, wherever it stands; the options are read by the command's own specs, so an
 * option of another command is an error.
 * @param {string[]} argv
 * @param {{ cwd: string, stdout: { write(s: string): unknown }, stderr: { write(s: string): unknown } }} [io]
 * @returns {Promise<number>}
 */
export async function main(argv, io = processIO()) {
  const at = firstOperand(argv, everyOption());
  const name = at < 0 ? null : argv[at];
  const command = COMMANDS.find((c) => c.name === name) ?? null;
  const rest = at < 0 ? argv : [...argv.slice(0, at), ...argv.slice(at + 1)];
  let flags;
  try {
    flags = command ? parseArgs(rest, [...command.options, ...GLOBAL],
      { command: command.name, owners: (arg) => owners(arg, command.name) }) : parseArgs(rest, everyOption());
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    say(io, e.message);
    return 2;
  }
  if (flags.version) {
    io.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (flags.help) {
    io.stdout.write(command ? commandHelp(command) : mainHelp(COMMANDS));
    return 0;
  }
  if (name === null) {
    io.stdout.write(mainHelp(COMMANDS));
    return 2;
  }
  if (!command) {
    say(io, `unknown command ${name}; the commands are ${and(COMMANDS.map((c) => c.name))}`);
    return 2;
  }
  delete flags.help;
  delete flags.version;
  try {
    return await command.run(flags, io);
  } catch (e) {
    if (!(e instanceof UsageError) && !isSetupError(e)) throw e;
    say(io, messageOf(e, io.cwd));
    return 2;
  }
}
