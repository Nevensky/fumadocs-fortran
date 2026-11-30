# Configuration fixtures

The manifests and the FORD project file that `test/config.test.mjs` and `test/toml.test.mjs` read, each unchanged from
its project at a pinned commit, with that project's licence beside it.

| Folder | Files | Project | Commit | Licence |
| --- | --- | --- | --- | --- |
| `stdlib/` | `fpm.toml`, `VERSION` | [fortran-lang/stdlib](https://github.com/fortran-lang/stdlib), branch `stdlib-fpm` (2026-11-18), as `scripts/fetch-corpus.sh` pins it | `580064e56353f502f2106e6fe1f040d9f47b0638` | MIT (`stdlib/LICENSE`) |
| `fpm/` | `fpm.toml` | [fortran-lang/fpm](https://github.com/fortran-lang/fpm), tag `v0.14.0` | `2067ebc702bab579c50a2bc84b109aa56621c827` | MIT (`fpm/LICENSE`) |
| `json-fortran/` | `fpm.toml`, `ford.md` | [jacobwilliams/json-fortran](https://github.com/jacobwilliams/json-fortran), tag `9.3.1`, as `scripts/fetch-corpus.sh` pins it | `b7dc6b3227e16f69ec1061c7aa9eae4f1d2de943` | BSD-3-Clause (`json-fortran/LICENSE`) |
| `toml-f/` | `fpm.toml` | [toml-f/toml-f](https://github.com/toml-f/toml-f), tag `v0.5.2` | `28f4601fe0992ed17a6b97e230a61289f56bcd8e` | Apache-2.0 or MIT, used under MIT (`toml-f/LICENSE-MIT`) |

`ford-all.md` is written for these tests: a FORD project file that uses every setting the FORD import maps (SPEC §2.3),
some it ignores, and one that is not FORD's.
