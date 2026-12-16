# T-04 report

Baseline (try 0) was not run: the code and its tests were written in the same session, so there was no failing state recorded before the change.

## Try 1
Verified by: Claude (self)

| check | how run | result | evidence |
|---|---|---|---|
| page renders feed, NEW marker, saved view, personas, settings, phone | `node jobfeed/scripts/screenshot.mjs` | pass | try-1-screenshot.log: feed: 7 jobs, 2 new; exit 0; feed.png, personas.png, settings.png, feed-phone.png |
