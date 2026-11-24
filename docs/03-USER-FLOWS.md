# 03 — User flows and lifecycle

## Flow A: MQ experiment
1. Open MQ Lab, check broker and 3 Finance workers online.
2. Create new run with 100 events and fixed processing delay (default 300ms for demonstration); seed fixture enrollments unique per run.
3. Start run. API accepts request, Academic persists enrollments and publishes with confirms. UI shows publish progress from real records.
4. Observe `finance.tasks` ready/unacked metrics and individual workers processing.
5. Select any event: payload, publishing status, worker receive, commit, ACK attempt/result.
6. When all expected outcomes exist, mark run completed; export summary and worker distribution. Total 100 unique results; distribution may differ.

## Flow B: Pub/Sub experiment
1. Open Pub/Sub Lab; verify Finance/Notification/Analytics queues bound and consumers ready.
2. New run, publish event or batch; publisher sends once to exchange for each event.
3. Observe 3 outcomes per event; open same event ID in all 3 subscriber timelines.
4. Start LMS subscriber from CLI/profile (or approved local control API); wait for queue binding and ready state.
5. Start NEW run, publish new events, show 4 outputs per event. Old run expectations remain unchanged; LMS does not replay historical messages automatically.

## Flow C: fault experiment
1. Pause Notification before a new Pub/Sub run; retain durable queue and binding.
2. Publish 10 messages. Finance/Analytics complete; Notification queue has backlog. Run status waiting, not complete.
3. Resume Notification, observe drain and outcomes. Export evidence before/after. Alternative MQ flow: pause one/all workers then resume.
4. Enhanced redelivery test: stop worker after commit before ACK using test-only gate; re-delivery finds existing effect and ACKs without creating duplicate.

## Flow D: compare
Select completed runs; show configuration, unique logical event count, expected destinations, actual successful outcomes, duplicates/attempts, duration and throughput definitions. Display warning when configs differ. Raw logs downloadable. Never infer speedup from theoretical worker counts alone.

## Run lifecycle
`created → publishing → waiting → completed` or `partial_failed` / `failed` / `cancelled`.
- `waiting`: published events still need required successful outcomes; offline consumer is not immediate failure.
- `completed`: all events confirmed (or confirmed via an explicit documented recovery) and expected unique outcomes recorded, no unresolved errors; ACK is shown separately because broker ACK cannot be transactionally proven with SQLite.
- `partial_failed`: some events/outcomes terminally failed or publish state unknown; show reasons and unresolved IDs.
- Cancel stops new publishes; queued work may continue. Do not claim it removes already delivered messages.
- No global destructive reset during active run. Clear filters or create new run instead. CLI reset is offline-only and requires explicit confirmation/flag.

## Event lifecycle (observed)
Created → publish confirmed / publish failed or unknown → received (per attempt) → effect committed / duplicate skipped / rejected / processing failed → ACK sent or NACK sent. Avoid invented intermediate broker-routing events. For each subscriber/worker, preserve attempts separately. No global ordering guarantee across queues or workers.
