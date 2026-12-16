# T-02 report

Baseline (try 0) was not run: the code and its tests were written in the same session, so there was no failing state recorded before the change.

## Try 1
Verified by: Claude (self)

| check | how run | result | evidence |
|---|---|---|---|
| source parsers (9 sources) | `node --test jobfeed/test/sources.test.ts` | pass | try-1-tests.log: # pass 35 (whole suite) |
| collect run: 14-day filter, dedupe, Adzuna on with key, intervals, enrich | `node --test jobfeed/test/collect.test.ts` | pass | try-1-tests.log: # fail 0 |
| live sources | `not run: this cloud sandbox cannot reach the source hosts` | unproven | first live run on the server; see Settings > Collect runs |
