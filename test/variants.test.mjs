// Variant groups (src/emit/variants.js), the pure functions only: which interface bodies of a generic group together
// (the same procedure kind, argument names in order, intents, flags, attributes and conditions, result and doc), and
// the merged rows of a group's table (the distinct types and shapes, in first-seen order).
import { groupBodies, mergeArgs, shapeOf } from '../src/emit/variants.js';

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
}
