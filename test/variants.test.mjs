// Variants (src/emit/variants.js): which interface bodies of a generic group together (the same procedure kind,
// argument names in order, intents, flags, attributes and conditions, result and doc), and the merged rows of a group's
// table (the distinct types and shapes, in first-seen order); the precision families of routines (familyOf, from the
// HPC registry for BLAS and LAPACK, else a one-letter prefix), their order (orderVariants) and their family lines.
import { load } from '../registry/read.mjs';
import { familyLine, familyOf, groupBodies, mergeArgs, orderVariants, precisionOf, shapeOf } from '../src/emit/variants.js';

const type = (text) => ({ text, base: text.replace(/\(.*$/, ''), kind: /\((\w+)\)/.exec(text)?.[1] ?? null, len: null });
const arg = (name, text, more = {}) => ({ name, type: type(text), intent: 'in', ...more });
const body = (name, args, more = {}) => ({ id: `module:m/interface:g/procedure:${name}`, kind: 'procedure',
  proc: 'function', scope: 'interface', name, args, result: { name: 'r', type: type('real(dp)') }, ...more });
const names = (groups) => groups.map((g) => g.bodies.map((b) => b.name));

export default function ({ ok, eq }) {
  const noDoc = () => '';

  // ---- grouping: by names, intents and flags; types and shapes may differ
  {
    const bodies = [
      body('mean_1_sp', [arg('x', 'real(sp)', { dims: [':'] }), arg('dim', 'integer')]),
      body('mean_1_dp', [arg('x', 'real(dp)', { dims: [':'] }), arg('dim', 'integer')]),
      body('mean_2_sp', [arg('x', 'real(sp)', { dims: [':', ':'] }), arg('dim', 'integer')]),
      body('mean_all_sp', [arg('x', 'real(sp)', { dims: [':'] })]),
      body('mean_2_cdp', [arg('x', 'complex(dp)', { dims: [':', ':'] }), arg('dim', 'integer')]),
      body('mean_all_dp', [arg('x', 'real(dp)', { dims: [':'] })]),
    ];
    const groups = groupBodies(bodies, noDoc);
    eq(names(groups), [['mean_1_sp', 'mean_1_dp', 'mean_2_sp', 'mean_2_cdp'], ['mean_all_sp', 'mean_all_dp']],
      'bodies with the same arguments group, whatever their types and shapes, in first-seen order');
    ok(groups.every((g) => typeof g.key === 'string' && g.key.length > 0) && groups[0].key !== groups[1].key,
      'each group has a key of its own');
    eq(names(groupBodies([], noDoc)), [], 'no bodies, no groups');
    eq(names(groupBodies([bodies[0]], noDoc)), [['mean_1_sp']], 'one body is a group of one');
  }
  {
    const base = () => [arg('x', 'real(sp)', { dims: [':'] }), arg('mask', 'logical', { optional: true })];
    const apart = (label, changed) => {
      const groups = groupBodies([body('a', base()), body('b', changed)], noDoc);
      eq(names(groups), [['a'], ['b']], label);
    };
    apart('another argument name stays apart', [arg('y', 'real(sp)', { dims: [':'] }), arg('mask', 'logical', { optional: true })]);
    apart('the names in another order stay apart', [arg('mask', 'logical', { optional: true }), arg('x', 'real(sp)', { dims: [':'] })]);
    apart('another intent stays apart', [arg('x', 'real(sp)', { dims: [':'], intent: 'inout' }), arg('mask', 'logical', { optional: true })]);
    apart('an argument that is not optional stays apart', [arg('x', 'real(sp)', { dims: [':'] }), arg('mask', 'logical')]);
    apart('a value argument stays apart', [arg('x', 'real(sp)', { dims: [':'], value: true }), arg('mask', 'logical', { optional: true })]);
    apart('another attribute stays apart', [arg('x', 'real(sp)', { dims: [':'], attrs: ['allocatable'] }), arg('mask', 'logical', { optional: true })]);
    eq(names(groupBodies([body('p', [arg('x', 'real(sp)', { attrs: ['pointer', 'contiguous'] })]),
      body('q', [arg('x', 'real(dp)', { attrs: ['Contiguous', 'pointer'] })])], noDoc)), [['p', 'q']],
    'the same attributes in another order or case group');
    apart('another condition stays apart', [arg('x', 'real(sp)', { dims: [':'], cond: ['defined(QP)'] }), arg('mask', 'logical', { optional: true })]);
    apart('one argument more stays apart', [...base(), arg('dim', 'integer')]);
    eq(names(groupBodies([body('a', base()), body('b', [arg('X', 'real(dp)', { dims: [':', ':'] }), arg('MASK', 'logical', { optional: true })])], noDoc)),
      [['a', 'b']], 'names are compared without regard to case');
    eq(names(groupBodies([body('a', base()), body('b', base(), { proc: 'subroutine', result: undefined })], noDoc)),
      [['a'], ['b']], 'a subroutine and a function stay apart');
    eq(names(groupBodies([body('a', base()), body('b', base(), { result: { name: 'res', type: type('real(sp)') } })], noDoc)),
      [['a'], ['b']], 'another result name stays apart');
    eq(names(groupBodies([body('a', base()), body('b', base(), { result: { name: 'r', type: type('real(sp)'), attrs: ['allocatable'] } })], noDoc)),
      [['a'], ['b']], 'a result with another attribute stays apart');
    eq(names(groupBodies([body('a', base()), body('b', base(), { result: { name: 'R', type: type('complex(sp)') } })], noDoc)),
      [['a', 'b']], 'a result of another type groups');
    const own = (name, more = {}) => body(name, base(), { result: { name, type: type('real(sp)') }, ...more });
    eq(names(groupBodies([own('f_sp'), own('F_DP')], noDoc)), [['f_sp', 'F_DP']],
      'results named after their functions (no RESULT clause) group, though the names differ');
    eq(names(groupBodies([own('f_sp'), body('f_dp', base())], noDoc)), [['f_sp'], ['f_dp']],
      'a result named after its function and one named apart stay apart');
  }

  // ---- docs: different docs stay apart; an empty doc counts as a doc
  {
    const args = () => [arg('x', 'real(sp)')];
    const docs = { a: 'Single precision.', b: 'Double precision.', c: 'Single precision.', d: '', e: '' };
    const groups = groupBodies(['a', 'b', 'c', 'd', 'e'].map((n) => body(n, args())), (b) => docs[b.name]);
    eq(names(groups), [['a', 'c'], ['b'], ['d', 'e']], 'the same doc groups, a different one stays apart, no doc groups with no doc');
    const asked = [];
    groupBodies([body('p', args()), body('q', args())], (b) => {
      asked.push(b.name);
      return '';
    });
    eq(asked, ['p', 'q'], 'docText is asked once for each body');
  }

  // ---- mergeArgs: the distinct types and shapes in first-seen order, the rest from the first body
  {
    const bodies = [
      body('v1', [arg('x', 'real(sp)', { dims: [':'] }), arg('dim', 'integer', { optional: true })]),
      body('v2', [arg('x', 'real(dp)', { dims: [':'] }), arg('dim', 'integer', { optional: true })]),
      body('v3', [arg('x', 'real(sp)', { dims: [':', ':'] }), arg('dim', 'integer', { optional: true })]),
      body('v4', [arg('x', 'complex(sp)', { dims: [':'] }), arg('dim', 'integer', { optional: true })]),
      body('v5', [arg('x', 'real(dp)', { dims: [':', ':'], codims: ['*'] }), arg('dim', 'integer', { optional: true })]),
    ];
    const rows = mergeArgs(bodies, (b) => b.args);
    eq(rows.map((r) => r.name), ['x', 'dim'], 'a row per argument of the first body, in order');
    eq(rows[0].types, ['real(sp)', 'real(dp)', 'complex(sp)'], 'distinct types, in first-seen order');
    eq(rows[0].shapes, ['(:)', '(:,:)', '(:,:)[*]'], 'distinct shapes, in first-seen order, codimensions included');
    eq([rows[1].types, rows[1].shapes], [['integer'], ['']], 'one type, and the empty shape of a scalar');
    eq([rows[1].intent, rows[1].optional, rows[1].value, rows[1].attrs, rows[1].cond], ['in', true, false, [], undefined],
      'intent and flags from the first body');
    ok(rows[0].first === bodies[0].args[0] && rows[0].vars.every((v, k) => v === bodies[k].args[0]),
      'the first body\'s variable, and every body\'s in the bodies\' order');
    const res = mergeArgs(bodies, (b) => [b.result]);
    eq([res.length, res[0].name, res[0].types], [1, 'r', ['real(dp)']], 'a result merged as an argument is');
    const spaced = mergeArgs([body('w1', [arg('c', 'character(len=*,kind=ucs4)')]), body('w2', [arg('c', 'character(len=*)')])],
      (b) => b.args);
    eq(spaced[0].types, ['character(len=*, kind=ucs4)', 'character(len=*)'], 'types written as a row writes them');
    const implicit = mergeArgs([body('i1', [{ name: 'n', type: { ...type('integer'), implicit: true } }]),
      body('i2', [{ name: 'n', type: null }])], (b) => b.args);
    eq(implicit[0].types, ['integer (implicit)'], 'an implicit type says so, and no type adds none');
    eq(mergeArgs([], (b) => b.args), [], 'no bodies, no rows');
    eq(mergeArgs([body('z', [])], (b) => b.args), [], 'no arguments, no rows');
  }

  // ---- shapeOf
  eq([shapeOf({ name: 'a' }), shapeOf({ name: 'a', dims: [':', ':'] }), shapeOf({ name: 'a', dims: ['n'], codims: ['*'] })],
    ['', '(:,:)', '(n)[*]'], 'a shape as a row writes it');

  // ---- familyOf: the registry's families of BLAS and LAPACK, those of one name joined
  {
    const letters = (f) => f?.members.map((m) => `${m.name}:${m.precision}`);
    const gesv = familyOf('dgesv');
    eq([gesv?.id, letters(gesv)], ['?gesv', ['sgesv:s', 'dgesv:d', 'cgesv:c', 'zgesv:z', 'dsgesv:ds', 'zcgesv:zc']],
      'gesv: s, d, c and z, with gesv_mixed\'s ds and zc, whose name is gesv too');
    eq(familyOf('ZCGESV'), gesv, 'a mixed-precision member, in capitals, has the same family');
    const reg = load('lapack');
    eq([reg.entries.dsgesv.g, reg.groups.gesv_mixed.n, reg.entries.dgesv.g], ['gesv_mixed', 'gesv', 'gesv'],
      'as the registry files them: two families, one name');
    eq([familyOf('dsyev')?.id, letters(familyOf('cheev'))], ['?{he,sy}ev', ['ssyev:s', 'dsyev:d', 'cheev:c', 'zheev:z']],
      'syev and heev are one family, by its name in braces');
    eq([familyOf('idamax')?.id, letters(familyOf('icamax'))], ['i?amax', ['isamax:s', 'idamax:d', 'icamax:c', 'izamax:z']],
      'the letters after the i of i?amax');
    eq(letters(familyOf('dgemm')), ['sgemm:s', 'dgemm:d', 'cgemm:c', 'zgemm:z'], 'BLAS\'s families too');
    eq(letters(familyOf('scasum')), ['sasum:s', 'dasum:d', 'scasum:sc', 'dzasum:dz'],
      'BLAS\'s mixed letters (sc, dz) after the four, by their first letter');
    eq(letters(familyOf('zdscal')), ['sscal:s', 'dscal:d', 'cscal:c', 'zscal:z', 'csscal:cs', 'zdscal:zd'], 'and cs, zd');
    eq([familyOf('cdotc')?.members.filter((m) => m.precision === 'c').map((m) => m.name)], [['cdotc', 'cdotu']],
      'two members may share their letters (cdotc and cdotu)');
    eq([familyOf('xerbla'), familyOf('ilaenv'), familyOf('mpi_send'), familyOf(''), familyOf('x')],
      [null, null, null, null, null], 'no family: a routine alone in its family, a name the registry lacks, no name');
    const copy = familyOf('dgesv');
    copy.members.pop();
    eq(familyOf('dgesv').members.length, 6, 'each answer is a copy');
    // in every family of the registry, each member's letters are one to three of s, d, c and z
    const odd = [];
    for (const name of Object.keys(reg.entries)) {
      const f = familyOf(name);
      const own = f?.members.find((m) => m.name === name);
      if (f && !/^[sdcz]{1,3}$/.test(own?.precision ?? '')) odd.push(name);
    }
    eq(odd, [], 'every member of a family of the registry has its precision letters');
  }

  // ---- familyOf without the registry: names that share all but a one-letter prefix
  {
    const names = ['STRIDS', 'dtrids', 'ctrids2', 'foo', 'bar'];
    eq(familyOf('DTRIDS', names), { id: '?trids', members: [{ name: 'strids', precision: 's' },
      { name: 'dtrids', precision: 'd' }] }, 'strids and dtrids: ?trids, in lower case, in variant order');
    eq([familyOf('foo', names), familyOf('dtrids'), familyOf('dtrids', ['dtrids'])], [null, null, null],
      'a name alone has no family');
    eq(familyOf('xfoo', ['afoo', 'xfoo'])?.members.map((m) => m.precision), ['a', 'x'], 'any one-letter prefix');
    eq(familyOf('dgesv', ['dgesv', 'xgesv'])?.id, '?gesv', 'the registry\'s family first');
    eq(familyOf('xgesv', ['dgesv', 'xgesv']), null, 'a registry routine is no member of a family by prefix');
    eq([precisionOf('ZGESV'), precisionOf('dtrids', names), precisionOf('foo', names)], ['z', 'd', ''],
      'precisionOf: the letters, or none');
  }

  // ---- orderVariants: s, d, c, z, ds, zc, then other letters, then the names without a family, as given
  eq(orderVariants(['zcgesv', 'CGESV', 'dsgesv', 'zgesv', 'sgesv', 'dgesv']),
    ['sgesv', 'dgesv', 'CGESV', 'zgesv', 'dsgesv', 'zcgesv'], 'gesv in variant order, the names as given');
  eq(orderVariants(['dzasum', 'scasum', 'dasum', 'sasum']), ['sasum', 'dasum', 'scasum', 'dzasum'],
    'other letters after s, d, c and z, by their first letter: sc before dz');
  eq(orderVariants(['beta', 'dtrids', 'alpha', 'strids']), ['strids', 'dtrids', 'beta', 'alpha'],
    'a family by prefix first; names without one keep their order, last');
  eq(orderVariants(['b', 'a']), ['b', 'a'], 'no family: the order given');
  const given = ['zgesv', 'sgesv'];
  eq([orderVariants(given), given], [['sgesv', 'zgesv'], ['zgesv', 'sgesv']], 'a new array; the one given is unchanged');
  eq(orderVariants([]), [], 'no names');

  // ---- familyLine: the single letters, then the longer ones, each once, the called routine's in brackets
  eq([familyLine(familyOf('dgesv'), 'dgesv'), familyLine(familyOf('dgesv'), 'ZCGESV'), familyLine(familyOf('dgesv'))],
    ['?gesv: s [d] c z; ds zc', '?gesv: s d c z; ds [zc]', '?gesv: s d c z; ds zc'], 'the gesv family\'s line');
  eq([familyLine(familyOf('zheevd'), 'zheevd'), familyLine(familyOf('cdotu'), 'cdotu'),
    familyLine(familyOf('strids', ['strids', 'dtrids']), 'strids'), familyLine(null, 'x')],
  ['?{he,sy}evd: s d c [z]', '?dot: s d [c] z; ds sds', '?trids: [s] d', ''],
  'braces, letters that two members share, a family by prefix, and none');
}
