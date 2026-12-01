// A stand-in preprocessor for test/preprocess.test.mjs, so that the tests need neither fypp nor cpp. Run as
// `node fake.mjs [options] FILE` (FILE relative to the working folder), it writes FILE to standard output as fypp or
// cpp would, with their line markers:
// - --mode fypp (the default): `#:for NAME in [A, B, …]` … `#:endfor` writes its lines once for each value,
//   `${NAME}$` replaced by it; `#:include "NAME"` writes that file, found in the including file's folder or an -I
//   folder, between the markers that enter and leave it (`# 1 "include/x.fypp" 1`, `# 9 "src/y.fypp" 2`); other `#:`
//   lines write nothing. Line markers, `# LINE "FILE"`, only with --line-numbering or -n, and, as fypp writes them,
//   wherever the output's lines and the file's are out of step.
// - --mode cpp: `#ifdef NAME`, `#ifndef NAME`, `#else` and `#endif`, by the -DNAME flags, with a line marker first and
//   after each directive, as `cpp -E` writes them. Macros are not expanded.
// A line FAIL writes `FILE:LINE: error: …` and a second line to standard error, and exits with status 3; a line QUIET
// exits with status 4 and writes nothing; a line KILL stops it with SIGKILL.
// --log FILE appends a line of JSON for each run: its working folder and its arguments.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
let mode = 'fypp';
let log = null;
let numbering = false;
let file = null;
const defined = new Set();
const includeDirs = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--mode') mode = args[++i];
  else if (a === '--log') log = args[++i];
  else if (a === '--line-numbering' || a === '-n') numbering = true;
  else if (a === '-I') includeDirs.push(args[++i]);
  else if (a.startsWith('-I')) includeDirs.push(a.slice(2));
  else if (a.startsWith('-D')) defined.add(a.slice(2).split('=')[0]);
  else if (!a.startsWith('-')) file = a;
}
if (log) fs.appendFileSync(log, `${JSON.stringify({ cwd: process.cwd(), args })}\n`);

const linesOf = (name) => {
  const lines = fs.readFileSync(name, 'utf8').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
};
const main = linesOf(file);
const fail = main.findIndex((s) => s.trim() === 'FAIL');
if (main.some((s) => s.trim() === 'KILL')) process.kill(process.pid, 'SIGKILL');
const quiet = main.some((s) => s.trim() === 'QUIET');
const out = [];
const marker = (line, name, flag) => out.push(`# ${line} "${name}"${flag ? ` ${flag}` : ''}`);

if (fail >= 0) {
  // the exit status set, not exit(): standard error is written in full first
  process.stderr.write(`${file}:${fail + 1}: error: the fake preprocessor stops here\nand more on a second line\n`);
  process.exitCode = 3;
} else if (quiet) {
  process.exitCode = 4;
} else if (mode === 'cpp') {
  // the branches taken, innermost last
  const stack = [];
  const on = () => stack.every((b) => b);
  marker(1, file);
  main.forEach((s, i) => {
    const d = /^\s*#\s*(ifdef|ifndef|else|endif)\b\s*(\w*)/.exec(s);
    if (!d) {
      out.push(on() ? s : '');
      return;
    }
    if (d[1] === 'ifdef') stack.push(defined.has(d[2]));
    else if (d[1] === 'ifndef') stack.push(!defined.has(d[2]));
    else if (d[1] === 'else') stack.push(!stack.pop());
    else stack.pop();
    marker(i + 2, file);
  });
} else {
  // the next line of a file the output is in step with
  let expected = null;
  const emit = (line, name, s) => {
    if (numbering && !(expected && expected.name === name && expected.line === line)) marker(line, name);
    out.push(s);
    expected = { name, line: line + 1 };
  };
  const subst = (s, vars) => s.replace(/\$\{(\w+)\}\$/g, (all, v) => vars[v] ?? all);
  const render = (name, lines, vars) => {
    for (let i = 0; i < lines.length; i++) {
      const s = lines[i];
      const loop = /^\s*#:for\s+(\w+)\s+in\s+\[(.*)\]\s*$/.exec(s);
      if (loop) {
        const end = lines.findIndex((x, j) => j > i && /^\s*#:endfor\b/.test(x));
        const values = loop[2].split(',').map((v) => v.trim().replace(/^['"]|['"]$/g, ''));
        for (const v of values) {
          for (let j = i + 1; j < end; j++) emit(j + 1, name, subst(lines[j], { ...vars, [loop[1]]: v }));
        }
        i = end;
        continue;
      }
      const inc = /^\s*#:include\s+"([^"]+)"/.exec(s);
      if (inc) {
        const found = [path.dirname(name), ...includeDirs].map((d) => path.join(d, inc[1]))
          .find((p) => fs.existsSync(p));
        if (numbering) marker(1, found, 1);
        expected = { name: found, line: 1 };
        render(found, linesOf(found), vars);
        if (numbering) marker(i + 2, name, 2);
        expected = { name, line: i + 2 };
        continue;
      }
      if (/^\s*#:/.test(s)) continue;
      emit(i + 1, name, subst(s, vars));
    }
  };
  render(file, main, {});
}
if (fail < 0 && !quiet) process.stdout.write(`${out.join('\n')}\n`);
