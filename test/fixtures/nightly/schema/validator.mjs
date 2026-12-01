// A stand-in for test/lib/schema.mjs, for test/nightly.test.mjs: validate(schema, value) gives the errors, a list of
// strings, of the `required` keys the value lacks; a schema with another keyword than type and required throws.
export function validate(schema, value) {
  const other = Object.keys(schema).filter((k) => k !== 'type' && k !== 'required');
  if (other.length) throw new Error(`unsupported keyword ${other[0]}`);
  return (schema.required ?? []).filter((k) => !(value && Object.hasOwn(value, k))).map((k) => `/: ${k} is required`);
}
