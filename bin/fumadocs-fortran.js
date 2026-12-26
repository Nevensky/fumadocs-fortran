#!/usr/bin/env node
// The fumadocs-fortran command line: dump prints the model of Fortran sources, generate writes their API reference.
// The commands are the modules of src/cli/, which main() dispatches to.

import { main } from '../src/cli/index.js';

// a reader that has seen enough, as grep -q, closes the pipe: the run goes on to its end, for the files that it writes
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (e) => {
    if (e.code !== 'EPIPE') throw e;
  });
}

// exitCode rather than exit(): a large write to a pipe must finish first
process.exitCode = await main(process.argv.slice(2));
