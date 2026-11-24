# ADR 0004 — Benchmark and comparison rules

Date: 2026-11-24. Status: accepted (M6).

1. **Protocol** (docs/09): MQ lab, 100 events, 300 ms simulated delay, 1/2/3 workers, one
   discarded warm-up, 3 repetitions, interleaved (1,2,3,1,2,3,...) so that drift of the machine
   affects every group alike. Workers change only between runs, and the broker's consumer list
   and an empty queue are checked first.
2. **Exclusion.** A run counts only if it completed with every outcome, started on an empty
   queue and was processed by the active workers alone. Excluded runs stay in the evidence with
   their reason. The exit code is 1 when any run is excluded.
3. **No ratio without its baseline.** The wall ratio is measured 1-worker median / group median,
   and is empty when there is no valid 1-worker run.
4. **Wall time** starts when the API accepts the start (after preflight), not at the click.
5. **Comparison page.** Setting differences are always listed. Speed differences and charts are
   shown only for two complete runs of the same lab with complete telemetry. MQ and Pub/Sub
   speeds are never compared: they produce different numbers of outcomes per event.

Evidence directories are git-ignored; results belong in the report with their environment block.
