# test/fixtures/remark

A site for remarkFortran (test/remark.test.mjs). `site/` is the root `{!file!}` reads from; `outside.md` lies
outside it. `site/content/api/` is a generated folder written by hand: its manifest, `.fumadocs-fortran.json`, holds
an inventory in the format of SPEC §2.6 (its `|media|` alias `./media`, relative to the manifest's folder), and its
pages are laid out as `generate` writes them, with a split unit (`big`, an index page and two parts, one of whose
sections links and shows files of the media folder by relative paths) and a page of external procedures (`gtsv`).
`site/content/snippets/` holds the files the test pages include.
