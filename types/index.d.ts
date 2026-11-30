// Type declarations for fumadocs-fortran (hand-written; the package is plain JavaScript), by topic: reading the
// sources (extract.d.ts), the pages (pages.d.ts), the model (model.d.ts) and the configuration (config.d.ts).

export * from './extract.js';
export * from './pages.js';
export * from './model.js';
export * from './config.js';

/** KaTeX macros for the commands Fortran docs write that KaTeX lacks, and TeX that KaTeX renders. */
export { katexMacros, normaliseTex } from './math.js';
