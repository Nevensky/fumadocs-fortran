# test/fixtures/remark

A site for remarkFortran (test/remark.test.mjs). `site/` is the root `{!file!}` reads from; `outside.md` lies
outside it. `site/content/api/` is a generated folder written by hand: its manifest, `.fumadocs-fortran.json`, holds
an inventory in the format of SPEC §2.6, and its pages are laid out as `generate` writes them, with a split unit (`big`,
an index page and a part) and a page of external procedures (`gtsv`). `site/content/snippets/` holds the files the
test pages include.
