# 05 — Data and event contract

## Event v1
JSON UTF-8, content type `application/json`, AMQP `messageId = eventId`, `type = eventType`, persistent delivery. UTC ISO 8601 timestamps. Validate at producer and consumer with shared Zod schema.

```json
{
  "eventId": "550e8400-e29b-41d4-a716-446655440000",
  "eventType": "student.enrolled",
  "eventVersion": 1,
  "runId": "a8ef24a0-9bf8-4d43-8e2e-8f5e468c93b1",
  "lab": "mq",
  "source": "academic-service",
  "occurredAt": "2026-11-24T02:15:00.000Z",
  "payload": {
    "enrollmentId": "e9d84563-9152-4a47-9d73-058d30663c74",
    "studentId": "DEMO-STU-0001",
    "courseId": "DEMO-C01",
    "semester": "2026-2027-1",
    "credits": 3
  }
}
```
`lab` enum mq/pubsub/campus (campus: portal, with `runId` = `CAMPUS_PERIOD_ID`), source literal, eventType literal, version literal 1, UUIDs as above, bounded nonempty IDs, credits integer 1..6, timestamp valid with timezone. Unknown event version/type is rejected; additive optional fields may be tolerated deliberately. Run ID in headers optional for operational correlation; body authoritative; never accept inconsistent lab. Do not put fee or notification business decisions in publisher payload.

## DB ownership and minimal schema
All service DBs are separate SQLite files. Finance workers in MQ share one finance-mq DB volume (single host), not one DB each. Separate finance-pubsub DB. Enable WAL, busy timeout, short write transactions. No cross-service SQL access for business logic. All tables have timestamps where relevant; store money as integer VND.

| Owner | Table | Essential fields/constraints |
|---|---|---|
| Academic | students | student_id PK, display_name |
| Academic | courses | course_id PK, title, credits |
| Academic | enrollments | enrollment_id PK, run_id, student_id, course_id, semester, unique enrollment key |
| Academic | publications | event_id PK, enrollment_id, run_id, event_json, state (pending/confirmed/unknown/failed), attempts, timestamps, error |
| Finance (per lab) | tuition_fees | fee_id PK, run_id, event_id, enrollment_id, student_id, amount_vnd, status; unique run/event and run/enrollment |
| Notification | notifications | id PK, run_id, event_id, student_id, title, body; unique run/event |
| Analytics | enrollment_facts | run_id, event_id, course_id, semester; unique run/event; aggregate by course |
| LMS | course_members | run_id, event_id, enrollment_id, student_id, course_id; unique run/event and run/enrollment |
| Each consumer | processed_events | run_id, event_id, effect_id, worker_id, attempt_id, committed_at; PK run/event |
| Monitoring | runs | run_id PK, lab, config_json, expected_destinations_json, state, created_at, started_at, finished_at |
| Academic | publish_jobs | run_id PK, lab, requested, delay_ms, state (running/done/cancelled) |
| Academic | campus_enrollments, campus_publications | portal only; unique student/course/semester, unique client_request_id; publication state, attempts, next_attempt_at |
| Monitoring | observed_publications, observed_outcomes | copies pulled over HTTP from Academic and the consumers; outcomes PK run/event/destination |
| Monitoring | log_drops | service, dropped, received_at: log records a sender had to discard |
| Monitoring | event_logs | log_id PK, seq monotonic, run_id, event_id nullable, service, worker_id nullable, attempt_id nullable, stage, at, details_json |

As implemented: `publications` also has `change_seq` (cursor for incremental pulls); `runs` has a unique `client_request_id`. The processing delay travels in AMQP header `x-demo-delay-ms`, clamped to 0–1000 by consumers, and is not part of the payload. `runId` and `eventId` in a log are null when the message carried no valid ID.

## Log contract
```json
{
  "logId": "9df40a30-8a56-4f74-a34c-d4ac9288d957",
  "runId": "a8ef24a0-9bf8-4d43-8e2e-8f5e468c93b1",
  "eventId": "550e8400-e29b-41d4-a716-446655440000",
  "service": "finance-mq",
  "workerId": "finance-worker-02",
  "attemptId": "f4bc972e-10a0-4d20-9c65-7cf0dbaf375d",
  "stage": "EFFECT_COMMITTED",
  "at": "2026-11-24T02:15:00.324Z",
  "details": { "amountVnd": 1500000, "redelivered": false }
}
```
Stages: `ENROLLMENT_CREATED`, `PUBLISH_CONFIRMED`, `PUBLISH_FAILED`, `PUBLISH_UNKNOWN`, `RECEIVED`, `EFFECT_COMMITTED`, `DUPLICATE_SKIPPED`, `ACK_SENT`, `NACK_SENT`, `REJECTED`, `PROCESSING_FAILED`, `SERVICE_READY`, `CONSUMER_PAUSED`, `CONSUMER_RESUMED`. Invalid message may lack eventId; quarantine/log raw preview size-limited, no fabricated ID. `ACK_SENT` means app issued ACK call, not a broker-side receipt acknowledgement.

## Reconciliation
Monitoring is not authoritative business storage. Log submission may fail; business effects should still commit/ACK. Retain structured local logs and expose read-only per-run outcome endpoint/CLI for reconciliation. If missing logs or service unreachable, show incomplete/unknown, do not invent success. For redelivery after commit before logging, duplicate path supplies verified existing outcome; deduplicate outcome count by destination/event. Run summary is reconstructible from confirmed publications and consumer outcome records.
