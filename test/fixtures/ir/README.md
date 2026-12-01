# test/fixtures/ir

Models for test/ir.test.mjs. `every-field.F90` (with the include `every-field.inc`), `legacy.f`, `main.f90` and
`skipped.fypp` give, between them, every field of schema/ir-1.json: read with USE_MPI defined, with every branch kept,
and with the explain option, they leave no field of the schema unwritten, so that the schema holds no field the parser
never writes. The lines marked "not Fortran" are there on purpose: they give the fields that only code no compiler
takes has (`intent` on a module variable, an initial value on a dummy argument).

`modern-1.0.json`, when it is here, is the model of examples/modern at IR version 1.0, written at the release of 0.9.0
(SPEC §3.7) and never written again: later versions must still read it and build its pages, whatever the parser then
writes for the same sources.
