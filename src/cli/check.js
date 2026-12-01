// check: not built yet. SPEC §2.5 replaces this file: drift of the generated pages against buildOutputs, and --render.

import { notBuilt } from './report.js';

export default {
  name: 'check',
  summary: 'check that the generated pages match what the sources give, and that each renders (not built yet)',
  usage: 'check',
  options: [],
  run: notBuilt('check'),
};
