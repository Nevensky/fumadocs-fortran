// Merging the configuration's layers: objects merge key by key, and an array or any other value replaces the one
// below it, except at the keys a layer adds to (the command line's repeatable lists), where its list joins the list
// below.

/** A plain object: not an array, not null, not a class instance such as a Date. */
export const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

/**
 * `top` over `base`, neither changed. `adding` lists the dotted keys whose arrays in `top` join those of `base`.
 * An undefined value in `top` leaves the one below it.
 * @param {object} base
 * @param {object} top
 * @param {{ adding?: Iterable<string> }} [options]
 */
export function deepMerge(base, top, { adding = [] } = {}) {
  const add = new Set(adding);
  const walk = (b, t, prefix) => {
    if (t === undefined) return clone(b);
    if (!isPlain(t) || !isPlain(b)) {
      if (Array.isArray(t) && Array.isArray(b) && add.has(prefix)) return [...clone(b), ...clone(t)];
      return clone(t);
    }
    const out = clone(b);
    for (const [k, v] of Object.entries(t)) {
      if (v === undefined) continue;
      const key = prefix ? `${prefix}.${k}` : k;
      setOwn(out, k, Object.hasOwn(out, k) ? walk(out[k], v, key) : clone(v));
    }
    return out;
  };
  return walk(base, top, '');
}

/** Layers merged, the last highest; `adding` as for deepMerge, for every layer. */
export function mergeLayers(layers, options) {
  return layers.reduce((acc, layer) => (layer ? deepMerge(acc, layer, options) : acc), {});
}

/** A copy of plain objects and arrays; other values as they are (functions, dates). */
export function clone(v) {
  if (Array.isArray(v)) return v.map(clone);
  if (isPlain(v)) {
    const out = {};
    for (const [k, x] of Object.entries(v)) setOwn(out, k, clone(x));
    return out;
  }
  return v;
}

/** `obj[key] = value` as an own property, even for the key `__proto__`, which would set the prototype. */
export function setOwn(obj, key, value) {
  if (key !== '__proto__') obj[key] = value;
  else Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}
