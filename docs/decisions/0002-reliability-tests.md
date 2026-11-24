# ADR 0002 — Reliability tests and fault gates

Date: 2026-11-24. Status: accepted (M4).

1. **Fault gates are opt-in.** `ENABLE_TEST_GATES` defaults to false and only
   `compose.test.yaml` sets it. It enables the `x-test-gate: hold-before-ack` header (T12) and
   `PUBLISH_PACE_MS` (T13). The demo stack never loads that file.
2. **T13 has four parts.** (a) broker down at start: 503. (b) Academic asked directly while the
   broker is down: every publication `failed`. (c) broker stopped mid-batch. (d) broker frozen
   with `docker compose pause`: confirms time out, so results are `unknown` although the
   messages do arrive later. Only (d) shows why `unknown` is a separate state.
3. **Retry reuses the stored event.** Failed/unknown publications return to `pending` with the
   same event ID. An event that had arrived becomes a duplicate delivery and is skipped.
   A cancelled job cannot be retried.
4. **A late confirm does not change `unknown`.** Once recorded, only an explicit retry settles
   it. Simpler to explain, and safe because effects are idempotent.
5. **Mutation check (2026-11-24).** ACK before commit, duplicate check disabled, and a confirm
   timeout counted as success were introduced temporarily, all in one run; T12, T11 and T13d
   failed. The code was restored afterwards.

Limits: the crash gap between sending and recording a result remains (no outbox). T16 (backlog
surviving a broker restart) is optional and is not claimed by these tests.
