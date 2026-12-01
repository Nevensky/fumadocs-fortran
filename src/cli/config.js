// The command line's configuration: resolveOptions reads the configuration with the command line's layer, which a
// command's options give, and SETUP_ERRORS lists the codes of the errors and diagnostics that stop every command with
// exit 2.

import { loadConfig, CONFIG_ERRORS } from '../config/index.js';
import { setPath } from '../config/defaults.js';

/**
 * The setup errors, by code: a named config or FORD project file that is missing and the other errors of the
 * configuration (CONFIG_ERRORS), a preprocessor command that cannot be started (`preprocessor-missing`), and an output
 * folder or file that cannot be written (`output-unwritable`). An error or a diagnostic with one of these codes stops
 * any command with exit 2, before it writes anything.
 */
export const SETUP_ERRORS = new Set([...CONFIG_ERRORS, 'preprocessor-missing', 'output-unwritable']);

/** Whether an error or a diagnostic is a setup error (its code is one of SETUP_ERRORS). */
export const isSetupError = (x) => x !== null && typeof x === 'object' && SETUP_ERRORS.has(x.code);

/**
 * Reads the configuration for a command: the command line's layer is the value of each of the command's options that
 * has a configuration key, and its operands as `sources.dirs` when the command reads paths (`command.paths`); `--config`
 * and `--ford` name the files loadConfig reads. Every path given is against `cwd`. Throws a ConfigError (a setup error).
 * @param {{ options: import('./args.js').OptionSpec[], paths?: boolean }} command
 * @param {Record<string, unknown> & { _?: string[] }} flags as parseArgs reads them
 * @param {{ cwd?: string }} [where]
 * @returns {Promise<import('../../types/config.js').ResolvedConfig>}
 */
export async function resolveOptions(command, flags, { cwd = process.cwd() } = {}) {
  const cli = {};
  let config;
  let ford;
  for (const spec of command.options) {
    if (!spec.key || flags[spec.key] === undefined) continue;
    if (spec.key === 'config') config = flags.config;
    else if (spec.key === 'ford') ford = flags.ford;
    else setPath(cli, spec.key, flags[spec.key]);
  }
  if (command.paths && flags._?.length) setPath(cli, 'sources.dirs', [...flags._]);
  return loadConfig({ cwd, config, ford, cli });
}
