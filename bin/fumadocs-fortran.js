#!/usr/bin/env node
// The fumadocs-fortran command line: dump prints the model of Fortran sources, generate writes their API reference.
// The commands are the modules of src/cli/, which main() dispatches to.

import { main } from '../src/cli/index.js';

// exitCode rather than exit(): a large write to a pipe must finish first
process.exitCode = await main(process.argv.slice(2));
