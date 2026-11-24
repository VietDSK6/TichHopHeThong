# 09 — Test plan and acceptance

Tests use real RabbitMQ for integration. Unit mocks only for isolated validation/helpers. All test numbers below are proposed, not measured. Store actual command/output, date, commit, environment and pass/fail; never fabricate evidence.

| Test | Setup / action | Acceptance |
|---|---|---|
| T01 | valid single enrollment, MQ | unique ID, confirm, valid event payload, DB fee, ACK issued |
| T02 | 100 events, 3 workers, prefetch=1, delay=300ms | 100 confirmed IDs, 100 distinct finance results, one successful business effect/event; >=2 workers participate in healthy run, not necessarily evenly |
| T03 | pause one worker, publish 30 | remaining workers consume, no duplicate effects, paused worker drains in-flight then stops |
| T04 | pause all workers, publish 10 | confirmed=10, ready backlog observed, outcomes=0 before resume |
| T05 | resume workers | queue drains, all 10 outcomes present |
| T06 | Pub/Sub one event, 3 subscribers | same event ID in each of 3 outputs |
| T07 | Pub/Sub 100 events | 100 unique events per subscriber, 300 unique outcomes, correct business records |
| T08 | start LMS profile, wait binding, new run 100 | 400 outcomes for new events; old expectations unchanged; publisher diff/hash unchanged |
| T09 | pause Notification, publish 10, resume | other apps complete; Notification backlog=10 before resume (after confirms); after resume 30 outcomes |
| T10 | invalid schema via test-only publisher | reject without requeue, error log; no domain effect; no hot loop |
| T11 | explicit duplicate publish same ID | 2+ attempts possible, one domain effect per destination, duplicate logged |
| T12 | test-only failure gate after commit before ACK, kill worker | unacked redelivery to running worker, existing effect found, no duplicate record |
| T13 | broker unavailable at publish | failed/unknown state honestly recorded, no false success; recover and explicit retry same ID |
| T14 | benchmark 1/2/3 workers, same workload, 3 repetitions | actual timings and distribution recorded, no predetermined speedup |
| T15 | fresh clone + Compose + seed + tests | README commands work; no manual hidden steps; both labs functional |
| T16 (optional) | durable queue with persistent confirmed backlog, restart broker with volume | queued messages recover under tested configuration; document limits |
| P01–P08 | Portal (ADR 0005): `tests/integration/portal.test.ts` | one record per application; duplicates and credit limit refused; delivery after broker or Academic failure; LMS outage; 60 concurrent enrollments; isolation from the labs |
| S01–S08 | SSO (ADR 0006): `tests/integration/sso.test.ts` | no token, wrong portal/role, other student's data, forged and expired tokens, own attribute change, sign-out, SSO outage, one sign-in for every portal |

## Test harness guidance
Use isolated test vhosts or separate Compose project with dedicated volumes; do not purge user/demo queues. Setup wait for readiness via bounded polling, not arbitrary sleep as sole assertion. Seed deterministic domain data but generate unique run/event IDs. Wait for expected condition with timeout and on failure capture queue stats, logs, DB outputs. Clean up test resources only. For healthy MQ T02 inspect attempt/event mapping as well as unique DB records. Pub/Sub tests inspect bindings and each DB. T08 record publisher source hash before/after; LMS activation must be a separate subscriber deployment, not a branch in publisher.

## Unit tests
Zod schema valid/invalid, fee integer arithmetic, expected outcome calculation, run transitions, idempotency transaction, log aggregation, input limits and API errors. Test React loading/stale states and selection (if test setup available). Do not use unit mocks as evidence for AS-02/03/08.

## Benchmark protocol
100 events with fixed 300ms artificial processing delay, same machine/broker/prefetch/seed shape; warm up, run 3 reps each for worker counts 1/2/3. Activate/deactivate worker outside runs. Capture time from first confirmed publish to final unique commit and total wall time from start request to last commit; throughput = unique successful outcomes / total wall seconds. Per-event latency = commit time minus occurrence timestamp (label producer-to-business latency); report p50/p95 using same clock and formula. If incomplete run exclude from speed comparison but record failures. Distinguish workloads MQ vs Pub/Sub: number of business outcomes differs, not apples-to-apples throughput. Note simulated delay and hardware limitations. Do not claim production capacity.

## Evidence structure
`evidence/<run-id>/summary.json`, `events.csv`, `broker-before.png`, `broker-after.png`, `dashboard.png`, `notes.md` (actual vs expected, anomalies, commit SHA, config). Record fail cases too. Maintain traceability AS requirements to tests and evidence. A passing run requires assertions, not just screenshots.
