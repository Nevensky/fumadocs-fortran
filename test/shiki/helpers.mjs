// Shared by the tests of the Shiki grammar pack.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHighlighter, createJavaScriptRegexEngine, createOnigurumaEngine, bundledLanguages } from 'shiki';
import { fortranLanguages } from '../../shiki/index.js';
import { SHIKI_ENGINES } from '../../shiki/syntax.js';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const THEMES = ['github-light', 'github-dark'];

/** A highlighter with the GitHub themes, on the JS ('js') or Oniguruma ('oniguruma') regex engine. */
export function highlighter(engine = 'js', langs = fortranLanguages) {
  return createHighlighter({
    langs,
    themes: THEMES,
    engine: engine === 'oniguruma' ? createOnigurumaEngine(import('shiki/wasm')) : createJavaScriptRegexEngine(),
  });
}

/** Shiki's own grammars (an array: fortran-fixed-form brings fortran-free-form along). */
export async function bundled(name) {
  return (await bundledLanguages[name]()).default;
}

/** Each line's tokens, with their text, scopes (the root scope left out) and colour in `theme`. */
export function scoped(hl, code, lang, theme = 'github-light') {
  const { tokens } = hl.codeToTokens(code, { lang, theme, includeExplanation: true });
  return tokens.map((line) =>
    line.flatMap((t) => t.explanation.map((e) => ({ text: e.content, scopes: e.scopes.map((s) => s.scopeName).slice(1), color: t.color }))),
  );
}

/** A scope snapshot: a line per source line, each token that is not blank with its innermost scope. */
export function snapshot(lines) {
  const text = lines.map((tokens, i) => {
    const parts = tokens.filter((t) => t.text.trim()).map((t) => `${t.text.trim()}⟨${t.scopes.at(-1) ?? ''}⟩`);
    return `${i + 1}: ${parts.join(' ')}`.trimEnd();
  });
  return `${text.join('\n')}\n`;
}

/** The tokens of the first line whose text contains `needle`. */
export function lineWith(lines, code, needle) {
  const i = code.split('\n').findIndex((l) => l.includes(needle));
  if (i < 0) throw new Error(`no line contains ${needle}`);
  return lines[i];
}

/** The innermost scope of the token holding `text` in a line's tokens, or undefined. */
export function scopeOf(tokens, text) {
  return tokens.find((t) => t.text.trim() === text)?.scopes.at(-1);
}

/**
 * The packages that FUMADOCS_CORE lists whose rehypeCode highlights with Shiki, as in fumadocs 16, or for false with
 * Highlights, as in 17. Without FUMADOCS_CORE, that is fumadocs-core, where it is installed.
 */
export async function fumadocsCores(shiki = true) {
  const found = [];
  for (const pkg of (process.env.FUMADOCS_CORE ?? 'fumadocs-core').split(/[\s,]+/).filter(Boolean)) {
    const { rehypeCodeDefaultOptions } = await import(`${pkg}/mdx-plugins/rehype-code`).catch(() => ({}));
    if (rehypeCodeDefaultOptions) {
      if (SHIKI_ENGINES.has(rehypeCodeDefaultOptions.engine) === shiki) found.push(pkg);
    } else if (process.env.FUMADOCS_CORE) throw new Error(`FUMADOCS_CORE: ${pkg} is not installed`);
    else console.log(`  (skipped: ${pkg} is not installed)`);
  }
  return found;
}

/** A page of one code block, after a rehype plugin such as `rehypeCode(options)`. */
export async function pageOf(plugin, lang, value) {
  const properties = { className: [`language-${lang}`] };
  const code = { type: 'element', tagName: 'code', properties, children: [{ type: 'text', value }] };
  const tree = { type: 'root', children: [{ type: 'element', tagName: 'pre', properties: {}, children: [code] }] };
  await plugin(tree, { data: {}, path: 'page.mdx', value: '' });
  return tree;
}

export const fixture = (name) => fs.readFileSync(path.join(HERE, 'fixtures', name), 'utf8');
