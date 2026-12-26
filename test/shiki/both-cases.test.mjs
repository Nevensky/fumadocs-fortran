// Code in upper case keeps its colours late in a long build. Shiki's JavaScript engine writes a pattern's (?i) as
// (?i:…), which V8 compiles wrongly on Node 23 to 25 once a process has compiled many regular expressions, so the
// grammars have both cases instead. Checked in a process of its own (this file, run as a script) that compiles
// expressions until V8 gets one wrong, then highlights: its colours are those of a process that has done nothing else.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inBothCases } from '../../scripts/build-grammars.mjs';
import { fortranLanguages } from '../../shiki/index.js';
import { fixture, highlighter } from './helpers.mjs';

const FILE = fileURLToPath(import.meta.url);

/** The colours of code in upper case, in both forms, and of names that an end writes in other case. */
async function colours() {
  const hl = await highlighter();
  const upper = (name) => fixture(name).toUpperCase();
  const code = [['fortran', upper('heat.F90')], ['fortran', upper('directives.f90')], ['fortran-fixed', upper('fixed.f')],
    ['fortran', 'Type Point\nEnd Type POINT\nInterface Operator (.Dot.)\nEnd Interface OPERATOR (.DOT.)\nLoop: Do\nEnd Do LOOP\n']];
  const html = code.map(([lang, text]) => hl.codeToHtml(text, { lang, theme: 'github-light', tokenizeTimeLimit: 0 }));
  hl.dispose();
  return html;
}

/** Compiles expressions until V8 gets one wrong; whether it did, which Node 22 and 26 do not. */
function exhaust() {
  const words = Array.from({ length: 60 }, (_, i) => `(?=[^x]*\\bword${i})`).join('|');
  const kept = [];
  for (let i = 0; i < 4000; i++) {
    let re;
    try {
      re = new RegExp(`(?i:x|abc)|${words}|${i}`, 'v');
    } catch {
      return false; // Node 22 has no (?i:…)
    }
    kept.push(re);
    if (!['  abc', '  abc', ' ABC'].every((s) => re.test(s))) return true;
  }
  return false;
}

export default async function ({ ok, eq }) {
  const patterns = [];
  const walk = (node) => Object.entries(node ?? {}).forEach(([key, value]) => {
    if (typeof value === 'object') walk(value);
    else if (['begin', 'end', 'match', 'while'].includes(key)) patterns.push(value);
  });
  walk(fortranLanguages);
  eq(patterns.filter((p) => /\(\?[\w-]*i/.test(p.replace(/\(\?i:\\\d\)/g, ''))), [], 'the patterns have no (?i), but for a name from a begin');
  eq(['(?i)\\bend\\s*do\\b', '(?i)[a-z_]\\w*[^!\\ncD-G]', '(?i)(?<=x)(?:\\1|y)', '(?i)a(?i)(?i:b)', 'end'].map(inBothCases),
    ['\\b[Ee][Nn][Dd]\\s*[Dd][Oo]\\b', '[A-Za-z_]\\w*[^!\\nCcD-Gd-g]', '(?<=[Xx])(?:(?i:\\1)|[Yy])', '[Aa](?:[Bb])', 'end'], 'both cases');

  const run = spawnSync(process.execPath, [FILE], { encoding: 'utf8', maxBuffer: 2 ** 26 });
  ok(run.status === 0, `the process of its own ends well: ${run.stderr}`);
  if (run.status) return;
  const { wrong, html } = JSON.parse(run.stdout);
  console.log(`  (${process.version}: V8 ${wrong ? 'gets' : 'does not get'} (?i:…) wrong)`);
  eq(html, await colours(), 'late in a long build, code has the same colours');
}

if (process.argv[1] === FILE) console.log(JSON.stringify({ wrong: exhaust(), html: await colours() }));
