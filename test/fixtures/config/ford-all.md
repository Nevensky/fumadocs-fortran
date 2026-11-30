---
project: Synthetic
summary: Every setting the FORD import maps.
    A second line of the summary.
project_github: https://github.com/example/synthetic
src_dir: ./src
         ./lib
exclude: legacy.f90
         src/old/*.f90
exclude_dir: ./src/tests
extensions: f90
            F90
fixed_extensions: f
fixed_length_limit: false
preprocessor: fypp -DMAXRANK=4 -I include
fpp_extensions: fypp
preprocess: true
macro: USE_MPI
       WIDTH=8
include: ./include
docmark: <
predocmark: >
docmark_alt:
predocmark_alt: |
display: Public
         private
source: true
graph: true
graph_maxdepth: 3
graph_maxnodes: 50
page_dir: ./doc/pages
media_dir: ./doc/media
md_base_dir: ./doc
alias: home = https://example.org
       docs = https://example.org/docs
extra_mods: netcdf: https://docs.unidata.ucar.edu/netcdf-fortran
external: other = https://example.org/other
          local = ../other-docs
author: Someone
sort: alpha
proc_internals: true
not_a_setting: 1
---

The overview's text, with a [TOC] that stays in its sentence.

[TOC]

Its {!README.md!} include.
