// The package's declarations as a strict site uses them: test/fixtures/types/mdx.ts under the installed TypeScript's
// tsc, whose command line is the same from 5 to 7. The options are read against the installed fumadocs-mdx's own types
// (the docs site's node_modules, as in the canary), else against fumadocs-mdx-config.d.ts beside mdx.ts.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

export default async function ({ ok, here, out }) {
  const require = createRequire(import.meta.url);
  const installed = (name) => {
    try {
      return require.resolve(name);
    } catch {
      return null;
    }
  };
  const manifest = installed('typescript/package.json');
  if (!manifest) {
    console.log('type checks skipped: typescript is not installed');
    return;
  }
  const { version, bin } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const fixtures = path.join(here, 'fixtures/types');
  const real = installed('fumadocs-mdx/package.json') !== null;
  const project = path.join(out, 'types', 'tsconfig.json');
  fs.mkdirSync(path.dirname(project), { recursive: true });
  fs.writeFileSync(project, JSON.stringify({
    compilerOptions: {
      strict: true,
      noEmit: true,
      skipLibCheck: real,
      target: 'es2022',
      lib: ['es2022', 'dom'],
      module: 'esnext',
      moduleResolution: 'bundler',
      types: [],
      ...(real ? {} : { paths: { 'fumadocs-mdx/config': [path.join(fixtures, 'fumadocs-mdx-config.d.ts')] } }),
    },
    files: [path.join(fixtures, 'mdx.ts')],
  }));
  const run = spawnSync(process.execPath, [path.join(path.dirname(manifest), bin.tsc), '-p', project, '--pretty', 'false'],
    { cwd: here, encoding: 'utf8' });
  ok(run.status === 0, `a strict site's options type-check with TypeScript ${version}, against ${real
    ? "fumadocs-mdx's own types" : 'their stand-in'}: ${run.stdout}${run.stderr}`);
}
