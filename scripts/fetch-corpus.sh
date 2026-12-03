#!/bin/sh
# Fetches the public test corpora at pinned commits into .corpus/ (git-ignored), for the parser gate, the nightly
# whole-repository runs and the showcases (docs/scripts/gen-showcase.mjs). Only the folders the tests read are checked
# out (a sparse, blob-filtered, shallow fetch), with the top-level files. The sources are data: nothing in them is built
# or run, except fypp, the preprocessor that stdlib-fypp and stdlib-ford need (python3 .corpus/fypp/bin/fypp, a
# single-file script; BSD-2-Clause). Some corpora are GPL (Quantum ESPRESSO, Wannier90); they are never committed here,
# and only counts are recorded. miniWeather (BSD-2-Clause) is the showcase's OpenMP/OpenACC/MPI code. fpm (MIT) is the
# Fortran package manager's own source at a release, for the nightly runs (scripts/nightly/run.mjs).
#
#   scripts/fetch-corpus.sh            every corpus
#   scripts/fetch-corpus.sh lapack qe  some of them
#
# A name that is no pin's stops it before anything is fetched, with exit 2.
#
# stdlib is stdlib's fpm deployment (the stdlib-fpm branch: fypp already run); stdlib-fypp is its master branch at the
# commit that deployment was made from, with its fypp sources. The fypp flags of the deployment at that commit are
# written to .corpus/stdlib-fypp/fypp-flags.txt; in that folder, the root, the fypp command runs from there:
#
#   fumadocs-fortran dump --summary --fypp "python3 ../fypp/bin/fypp $(cat fypp-flags.txt)" -I include src
#
# stdlib-ford is stdlib's master branch at its last commit with a FORD project file (API-doc-FORD-file.md, which the
# next commit, fe9e216, removed, starting stdlib's move to Sphinx), with the pages of its page_dir (doc) and the example
# programs they include, for the weekly scale build's stdlib leg (gen-showcase.mjs --weekly stdlib). json-fortran comes
# with its FORD project file (ford.md, a top-level file) and its media_dir (media), for the live site's showcase.
#
# A corpus is up to date when it was fetched at its pin's commit and has each of its pin's folders; otherwise it is
# fetched again, so that a folder added to a pin arrives. A pin's folder that its repository lacks at that commit fails.
#
# Needs git 2.27 or later. Runs on the host or in scripts/dev.sh.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${FDF_CORPUS:-$ROOT/.corpus}"

# name | repository | ref (for the record) | commit | folders
PINS='
lapack|https://github.com/Reference-LAPACK/lapack|v3.12.1|6ec7f2bc4ecf4c4a93496aa2fa519575bc0e39ca|SRC BLAS/SRC INSTALL
json-fortran|https://github.com/jacobwilliams/json-fortran|9.3.1|b7dc6b3227e16f69ec1061c7aa9eae4f1d2de943|src media
qe|https://github.com/QEF/q-e|qe-7.6|9f93ddec427d2b9a45bb72d828c6d324f62fcabd|PW/src include
stdlib|https://github.com/fortran-lang/stdlib|stdlib-fpm (2026-11-18)|580064e56353f502f2106e6fe1f040d9f47b0638|src include
stdlib-fypp|https://github.com/fortran-lang/stdlib|master (2026-11-18), deployed as stdlib-fpm 580064e|69e265f846fb79d90daa37cc3429bf541e32f32e|src include doc
stdlib-ford|https://github.com/fortran-lang/stdlib|master (2026-11-05), its last FORD project file|d54896fa5e685d34f9ecd5e828c99236b1ab0cdf|src include doc example
fypp|https://github.com/aradi/fypp|3.2|b8dd58b946a0165a95f5630bfa8b45b1509d0dac|bin
scalapack|https://github.com/Reference-ScaLAPACK/scalapack|v2.2.3|3e0da655fb07de5f1d76d6afb43f16ae17ca98c4|SRC PBLAS/SRC TOOLS
wannier90|https://github.com/wannier-developers/wannier90|v4.0.3|971c8b64bfe703c747a52655e1d59936597fe8ea|src
miniweather|https://github.com/mrnorman/miniWeather|main (2025-08-11)|b001069e1f7654914744641013e2bd408a9206fb|fortran
fpm|https://github.com/fortran-lang/fpm|v0.14.0|2067ebc702bab579c50a2bc84b109aa56621c827|src
'

# The fypp flags of stdlib's fpm deployment at stdlib-fypp's commit: config/fypp_deployment.py --deploy_stdlib_fpm, as
# .github/workflows/fpm-deployment.yml runs it there (maxrank 4; the version 0.8.1 from VERSION; no WITH_QP, WITH_XDP
# or WITH_ILP64; the include folder `include`). Its line numbering is off; fumadocs-fortran adds --line-numbering.
STDLIB_FYPP_FLAGS='-DMAXRANK=4 -DPROJECT_VERSION_MAJOR=0 -DPROJECT_VERSION_MINOR=8 -DPROJECT_VERSION_PATCH=1 -I include'

# what a corpus needs besides its files
extras() {
  case "$1" in
    stdlib-fypp) printf '%s\n' "$STDLIB_FYPP_FLAGS" > "$2/fypp-flags.txt" ;;
  esac
}

# the folders of a pin (the arguments after the first) that the corpus folder (the first) does not have, a line each
missing_dirs() {
  _in="$1"
  shift
  for _d in "$@"; do
    [ -d "$_in/$_d" ] || echo "$_d"
  done
}

# the names asked for, each a pin's, before anything is fetched
for want in "$@"; do
  if ! echo "$PINS" | cut -d'|' -f1 | grep -qxF -- "$want"; then
    echo "fetch-corpus: no pin named $want" >&2
    exit 2
  fi
done

mkdir -p "$DEST"
echo "$PINS" | while IFS='|' read -r name url ref commit dirs; do
  [ -z "$name" ] && continue
  if [ $# -gt 0 ]; then
    case " $* " in *" $name "*) ;; *) continue ;; esac
  fi
  dir="$DEST/$name"
  # shellcheck disable=SC2086
  if [ -f "$dir/.fetched" ] && [ "$(cat "$dir/.fetched")" = "$commit" ] && [ -z "$(missing_dirs "$dir" $dirs)" ]; then
    extras "$name" "$dir"
    echo "$name: up to date ($ref)"
    continue
  fi
  echo "$name: fetching $ref ($commit) — $dirs"
  rm -rf "$dir"
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" remote add origin "$url"
  # shellcheck disable=SC2086
  git -C "$dir" sparse-checkout set --cone $dirs
  git -C "$dir" fetch -q --depth 1 --filter=blob:none origin "$commit"
  git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
  got="$(git -C "$dir" rev-parse HEAD)"
  if [ "$got" != "$commit" ]; then
    echo "$name: expected commit $commit, got $got" >&2
    exit 1
  fi
  # shellcheck disable=SC2086
  missing="$(missing_dirs "$dir" $dirs)"
  if [ -n "$missing" ]; then
    # shellcheck disable=SC2086
    echo "$name: $url has no $(echo $missing) at $commit" >&2
    exit 1
  fi
  rm -rf "$dir/.git"
  echo "$commit" > "$dir/.fetched"
  extras "$name" "$dir"
done
