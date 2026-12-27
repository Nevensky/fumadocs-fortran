# fumadocs-fortran

Fortran API reference for [Fumadocs](https://www.fumadocs.dev/), the documentation framework by
[Fuma Nama](https://github.com/fuma-nama) that it extends. It reads your Fortran with its own parser, and its doc
comments in FORD, Doxygen or LAPACK style. Its pages, which your Fumadocs site builds with its own, show what
high-performance computing (HPC) code uses: OpenMP, OpenACC, MPI and calls into BLAS, LAPACK and ScaLAPACK.

fumadocs-fortran 0.10.0 installs from npm, for Fumadocs 16 and 17; its pages, options and components can still change
before 1.0.0, while the model that dump writes stays at IR 1.x.

## Try it

In your Fumadocs site's folder, such as `docs/` beside `src/`:

```bash
npm install fumadocs-fortran
```

```bash
npx fumadocs-fortran init --root ..
```

`init` writes `fumadocs-fortran.config.mjs` in your project's top folder, and prints the next commands and the edits
your site needs. Add a script that generates the reference, and run it:

```bash
npm pkg set scripts.reference="cd .. && fumadocs-fortran generate"
```

```bash
npm run reference
```

It writes the reference into `content/docs/api`. The site builds once it has the edits `init` prints, as
[Get started](https://nevensky.github.io/fumadocs-fortran/docs/get-started/#source) makes them.

## Documentation

The documentation is at [nevensky.github.io/fumadocs-fortran](https://nevensky.github.io/fumadocs-fortran/):

- [Get started](https://nevensky.github.io/fumadocs-fortran/docs/get-started/), with your Fumadocs site or a new one;
- [Showcase](https://nevensky.github.io/fumadocs-fortran/docs/showcase/), references of an example and of real
  libraries;
- [Changelog](https://nevensky.github.io/fumadocs-fortran/docs/changelog/), what each release changed;
- [For AI agents](https://nevensky.github.io/fumadocs-fortran/docs/agents/), the commands, invariants and exit codes.

## Licence

MIT ([LICENSE](https://github.com/Nevensky/fumadocs-fortran/blob/main/LICENSE)), by
[Neven Golenić](https://github.com/Nevensky), who maintains it. The HPC registry and the code-block grammars hold
others' material, under the licences in
[registry/NOTICE](https://github.com/Nevensky/fumadocs-fortran/blob/main/registry/NOTICE) and
[shiki/NOTICE](https://github.com/Nevensky/fumadocs-fortran/blob/main/shiki/NOTICE).

## Cite, report, contribute

- Cite it with [CITATION.cff](https://github.com/Nevensky/fumadocs-fortran/blob/main/CITATION.cff), or GitHub's
  "Cite this repository".
- Report a problem in the [issues](https://github.com/Nevensky/fumadocs-fortran/issues), or one in the documentation
  with its [form](https://github.com/Nevensky/fumadocs-fortran/issues/new?template=documentation.yml).
- [docs/CONTRIBUTING.md](https://github.com/Nevensky/fumadocs-fortran/blob/main/docs/CONTRIBUTING.md) says how to
  work on the package and its documentation.
