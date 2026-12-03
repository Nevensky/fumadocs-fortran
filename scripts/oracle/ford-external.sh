#!/bin/sh
# FORD 7.0.13 (GPL, development only) against the reference's modules.json (SPEC §2.6), on demand: run by hand, in no
# test or workflow. Node and FORD run in Docker; the host needs only Docker and a POSIX shell.
#
#   scripts/oracle/ford-external.sh            the acceptance: FORD builds a two-module project whose `external`
#                                              points at the modules.json fumadocs-fortran writes for examples/modern,
#                                              served over HTTP, and its pages link into the reference
#   scripts/oracle/ford-external.sh --fixture  writes test/fixtures/external/json-fortran.modules.json.gz again: the
#                                              modules.json FORD writes for json-fortran/src in the corpora's folder
#                                              ($FDF_CORPUS, or .corpus; scripts/fetch-corpus.sh json-fortran), with
#                                              json-fortran's docmarks and display, gzipped
#
# Exit 0 when every link checked is there (or the fixture is written), 1 when one is missing, 2 on a setup error.
set -eu

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE="${FDF_FORD_IMAGE:-fdf-ford:7.0.13}"
NODE_IMAGE="${FDF_NODE_IMAGE:-node:24-bookworm}"
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  docker build -t "$IMAGE" "$ROOT/scripts/oracle/ford"
fi
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if [ "${1:-}" = "--fixture" ]; then
  SRC="${FDF_CORPUS:-$ROOT/.corpus}/json-fortran"
  if [ ! -d "$SRC/src" ]; then
    echo "ford-external: no $SRC/src: run scripts/fetch-corpus.sh json-fortran first" >&2
    exit 2
  fi
  mkdir -p "$WORK/out"
  # json-fortran's ford.md, without what needs gfortran, graphviz or the network
  cat > "$WORK/out/project.md" <<'EOF'
---
project: JSON-Fortran
src_dir: /src/src
output_dir: /out/doc
preprocessor: cpp -traditional-cpp -E -undef -nostdinc
predocmark_alt: >
predocmark: <
docmark_alt:
docmark: !
display: public
         protected
         private
source: false
graph: false
search: false
externalize: true
extra_filetypes: .inc !
---

JSON-Fortran.
EOF
  docker run --rm --memory 2g -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$SRC":/src:ro -v "$WORK/out":/out "$IMAGE" ford /out/project.md >/dev/null
  mkdir -p "$ROOT/test/fixtures/external"
  gzip -9 -n -c "$WORK/out/doc/modules.json" > "$ROOT/test/fixtures/external/json-fortran.modules.json.gz"
  echo "wrote test/fixtures/external/json-fortran.modules.json.gz"
  exit 0
fi

# ---- the reference: examples/modern, with its modules.json in a public folder, as a site at http://127.0.0.1:8000
PORT=8000
mkdir -p "$WORK/public" "$WORK/content"
docker run --rm --memory 2g -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$ROOT":/work:ro -v "$WORK":/out -w /work "$NODE_IMAGE" \
  node --input-type=module -e "
    import { generate } from '/work/src/index.js';
    const r = await generate({ root: '/work', sources: ['examples/modern/src'], cpp: { macros: { USE_MPI: 1 } },
      out: '/out/content/api', baseUrl: '/docs/api', siteUrl: 'http://127.0.0.1:$PORT', public: '/out/public' });
    for (const d of r.diagnostics) console.error(d.file + ':' + d.line + ': ' + d.message + ' [' + d.code + ']');
  "
if [ ! -f "$WORK/public/docs/api/modules.json" ]; then
  echo "ford-external: generate wrote no public/docs/api/modules.json" >&2
  exit 2
fi

# ---- the FORD project: two modules, one using the reference's, the other the first; their docs link into it
mkdir -p "$WORK/project/src"
cat > "$WORK/project/src/consumer_a.f90" <<'EOF'
!> A module that uses the reference: [[solver_kernels]], its type [[dense_matrix]] and [[norm2_parallel]].
module consumer_a
  use solver_kernels, only: dense_matrix, norm2_parallel
  implicit none
  !> A matrix of the reference's type.
  type(dense_matrix) :: shared
end module consumer_a
EOF
cat > "$WORK/project/src/consumer_b.f90" <<'EOF'
!> The second module: [[consumer_a]], and [[solver_kernels:dense_matrix]] again.
module consumer_b
  use consumer_a
  implicit none
end module consumer_b
EOF
cat > "$WORK/project/project.md" <<EOF
---
project: Consumer
src_dir: /out/project/src
output_dir: /out/project/doc
external: modern = http://127.0.0.1:$PORT/docs/api
graph: false
search: false
---

Two modules that link into the fumadocs-fortran reference of examples/modern.
EOF
docker run --rm --memory 2g -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$WORK":/out "$IMAGE" sh -c "
  python -m http.server $PORT --bind 127.0.0.1 --directory /out/public >/dev/null 2>&1 &
  sleep 1
  ford /out/project/project.md
" > "$WORK/ford.log" 2>&1 || { cat "$WORK/ford.log" >&2; echo "ford-external: FORD failed" >&2; exit 2; }
grep -i 'could not' "$WORK/ford.log" >&2 || true

# ---- the links FORD wrote into the reference
SITE="http://127.0.0.1:$PORT/docs/api"
grep -rhoE "href=['\"]$SITE[^'\"]*['\"]" "$WORK/project/doc" | sed -E "s/^href=['\"]//; s/['\"]$//" | sort -u \
  > "$WORK/links.txt" || true
echo "links into the reference:"
sed 's/^/  /' "$WORK/links.txt"
missing=0
for want in "$SITE/solver_kernels" "$SITE/solver_kernels#dense_matrix" "$SITE/solver_kernels#norm2_parallel"; do
  if ! grep -qxF "$want" "$WORK/links.txt"; then
    echo "missing: $want" >&2
    missing=1
  fi
done
if [ "$missing" -ne 0 ]; then
  exit 1
fi
echo "ford-external: FORD links into the reference"
