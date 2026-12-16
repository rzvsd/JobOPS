# T-05 report

Baseline (try 0) was not run: the code and its tests were written in the same session, so there was no failing state recorded before the change.

## Try 1
Verified by: Claude (self)

| check | how run | result | evidence |
|---|---|---|---|
| update.sh syntax | `bash -n deploy/hetzner/update.sh` | pass | try-1-checks.log: bash -n ok |
| compose file valid | `docker compose -f deploy/jobfeed/compose.yml config --quiet` | pass | try-1-checks.log: compose config ok |
| page loads on the server | `owner opens http://100.89.63.96:3011 after merge` | unproven | waiting for the owner |
