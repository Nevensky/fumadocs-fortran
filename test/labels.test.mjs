// The labelled doc blocks of the nightly runs (scripts/nightly/labels.mjs, SPEC §3.2): checkLabels on a fixture model
// (test/fixtures/labels: src/demo.f90, its model ir.json made with explain, and labels.json) with a label attached as
// labelled, a miss and a null label; a block held by two names, a banner inside a block with and without explain, a
// label's file matched from another root, a file not read or skipped, other corpora's labels; the fixture model against
// a fresh parse of src/demo.f90, so that the labels' ID conventions are the parser's; and labels.json itself: 40
// labels, eight from each pinned corpus, each well formed.
import fs from 'node:fs';
import path from 'node:path';
import { extractFiles } from '../src/index.js';
import { checkLabels, LABELS } from '../scripts/nightly/labels.mjs';

const CORPORA = ['json-fortran', 'lapack', 'stdlib', 'qe', 'wannier90'];
const KINDS = /^(module|submodule|program|blockdata|procedure|interface|type|component|binding|variable|enum):/;

export default async function ({ ok, eq, here }) {
  const dir = path.join(here, 'fixtures', 'labels');
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const ir = read('ir.json');
  const fixture = read('labels.json').labels;
  const label = (line, expect, more = {}) => ({ corpus: 'demo', file: 'src/demo.f90', line, expect, why: '', ...more });
  const thrown = (f) => {
    try {
      f();
      return null;
    } catch (e) {
      return e.message;
    }
  };

  // ---- a label attached as labelled, a miss and a null label
  {
    const r = checkLabels('demo', ir, fixture);
    eq([r.total, r.correct], [3, 2], "labels: of the fixture's three, the argument's and the null label are correct");
    eq(r.misses, [
      { file: 'src/demo.f90', line: 8, expect: 'module:demo/procedure:solve#x', got: 'module:demo/procedure:solve' },
    ], 'labels: the miss names the entity whose doc holds the block');
    eq(checkLabels('demo', ir, [fixture[0]]), { total: 1, correct: 1, misses: [] },
      "labels: an argument's doc is its procedure's ID, # and its name");
    eq(checkLabels('demo', ir, [fixture[2]]), { total: 1, correct: 1, misses: [] },
      "labels: a null label on a comment that documents nothing (a local variable's) is correct");
    eq(checkLabels('demo', ir, [label(11, null)]).misses,
      [{ file: 'src/demo.f90', line: 11, expect: null, got: 'module:demo/procedure:solve#n' }],
      'labels: a null label on a block that documents something is a miss');
    eq(checkLabels('demo', ir, [label(15, null), label(9, null)]).correct, 2,
      'labels: a null label on a comment in the executable part, or on no comment, is correct');
    eq(checkLabels('demo', ir, [label(9, 'module:demo/procedure:solve')]).misses[0]?.got, null,
      'labels: a label on a line no doc comment covers gets nothing');
  }

  // ---- blocks: one held by two names, a banner inside a block
  {
    eq(checkLabels('demo', ir, [label(6, 'module:demo/variable:b'), label(6, 'module:demo/variable:a')]).correct, 2,
      'labels: a block on a declaration of two names is in the doc of each');
    eq(checkLabels('demo', ir, [label(6, 'module:demo')]).misses, [
      { file: 'src/demo.f90', line: 6, expect: 'module:demo', got: 'module:demo/variable:a', also: ['module:demo/variable:b'] },
    ], 'labels: a miss lists every ID whose doc holds the block');
    eq(checkLabels('demo', ir, [label(2, 'module:demo'), label(4, 'module:demo'), label(3, null)]).correct, 3,
      'labels: a block spans the banner inside it, and with explain the banner line is its own comment');
    eq(checkLabels('demo', { ...ir, unattached: undefined }, [label(3, null)]).misses[0]?.got, 'module:demo',
      'labels: without explain, the banner line counts as part of the block around it');
  }

  // ---- files: another root, not read, skipped; corpora
  {
    const shifted = JSON.parse(JSON.stringify(ir).replaceAll('"src/demo.f90"', '"demo.f90"'));
    eq(checkLabels('demo', shifted, fixture).correct, 2, "labels: a model read from inside the corpus's src folder");
    const deeper = JSON.parse(JSON.stringify(ir).replaceAll('"src/demo.f90"', '"corpus/demo/src/demo.f90"'));
    eq(checkLabels('demo', deeper, fixture).correct, 2, 'labels: a model read from above the corpus folder');
    eq(checkLabels('demo', ir, [label(1, null, { file: 'src/other.f90' })]).misses,
      [{ file: 'src/other.f90', line: 1, expect: null, got: null, note: 'not read' }],
      'labels: a label in a file the model did not read is a miss, a null one too');
    eq(checkLabels('demo', ir, [label(1, null, { file: 'src/gen.fypp' })]).misses[0]?.note, 'skipped (fypp)',
      'labels: a label in a file the model skipped is a miss');
    eq(checkLabels('other', ir, fixture), { total: 0, correct: 0, misses: [] }, 'labels: a corpus without labels');
    eq(checkLabels('demo', ir, [...fixture, { ...fixture[0], corpus: 'other' }]).total, 3,
      "labels: only the corpus's labels count");
    eq(checkLabels('json-fortran', { entities: {} }).total, 8, "labels: labels.json's labels when none are given");
    ok(/not an object/.test(thrown(() => checkLabels('demo', null, fixture)) ?? ''), 'labels: a model that is not an object');
  }

  // ---- the fixture model is the parser's: the same results from a fresh parse of src/demo.f90
  {
    const fresh = extractFiles([path.join(dir, 'src', 'demo.f90')], { root: dir, explain: true });
    const all = [...fixture, label(2, 'module:demo'), label(3, null), label(6, 'module:demo/variable:a'),
      label(6, 'module:demo/variable:b'), label(8, 'module:demo/procedure:solve'), label(15, null), label(6, 'module:demo')];
    eq(checkLabels('demo', fresh, all), checkLabels('demo', ir, all), 'labels: ir.json gives what a fresh parse gives');
    eq(checkLabels('demo', fresh, all).correct, 8, "labels: a fresh parse attaches the fixture's blocks as labelled");
  }

  // ---- labels.json: 40 labels, eight from each pinned corpus, each well formed
  {
    eq(LABELS.length, 40, 'labels.json: 40 labels');
    eq(CORPORA.map((c) => LABELS.filter((l) => l.corpus === c).length), [8, 8, 8, 8, 8],
      'labels.json: eight from each of json-fortran, lapack, stdlib, qe and wannier90');
    const bad = LABELS.filter((l) => JSON.stringify(Object.keys(l)) !== '["corpus","file","line","expect","why"]'
      || !l.file || l.file.startsWith('/') || l.file.includes('\\') || !Number.isInteger(l.line) || l.line < 1
      || !(l.expect === null || (KINDS.test(l.expect) && l.expect === l.expect.toLowerCase()))
      || typeof l.why !== 'string' || l.why.length < 20);
    eq(bad, [], 'labels.json: each label is { corpus, file, line, expect, why }, its ID in lower case');
    const where = LABELS.map((l) => `${l.corpus} ${l.file}:${l.line}`);
    eq(where.filter((w, i) => where.indexOf(w) !== i), [], 'labels.json: no doc block labelled twice');
    eq(CORPORA.filter((c) => !LABELS.some((l) => l.corpus === c && l.expect === null)), [],
      'labels.json: each corpus has a block that documents nothing');
    ok(Object.isFrozen(LABELS) && Object.isFrozen(LABELS[0]), 'labels.json: LABELS is read only');
  }
}
