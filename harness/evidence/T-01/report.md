# T-01 report

Baseline (try 0) was not run: the code and its tests were written in the same session, so there was no failing state recorded before the change.

## Try 1
Verified by: Claude (self)

| check | how run | result | evidence |
|---|---|---|---|
| match rule tests | `node --test jobfeed/test/match.test.ts` | pass | try-2-tests.log: # pass 14 (with store tests) |
| store tests (A-03 re-apply, A-05 prefill, A-06 prune, per-persona state) | `node --test jobfeed/test/store.test.ts` | pass | try-2-tests.log: # fail 0 |
