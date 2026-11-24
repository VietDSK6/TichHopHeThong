# 07 — API and observability

Base `/api/v1`; JSON, local only; validate inputs with Zod. API is control/observability, not a substitute for AMQP. Consistent error `{error:{code,message,details?}}`. HTTP 400 invalid, 404 missing, 409 conflict/busy, 503 dependency unavailable, 202 accepted async job. No 200 with hidden failures.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /health | API readiness, dependency statuses |
| GET | /students?limit=50&offset=0 | fixture list |
| GET | /courses | fixture list |
| POST | /runs | create run with lab, count, delayMs, optional single enrollment |
| POST | /runs/:id/start | start asynchronously; idempotent transition, 202 |
| POST | /runs/:id/cancel | stop new publishes; delivered or queued work may continue |
| POST | /runs/:id/retry-publications | explicit same-ID retry of failed/unknown publishes; 202, or 409 when nothing is retryable or the lab is busy |
| GET | /runs?lab=mq | run list |
| GET | /runs/:id | configuration, actual counts, status |
| GET | /runs/:id/events?cursor=&limit=50 | paginated event summaries; with `offset`, numbered pages with `search`, `state`, `outcome` filters and `total` |
| GET | /runs/:id/events/:eventId | payload, attempts, outcomes, logs |
| GET | /runs/:id/logs?afterSeq=0&limit=100 | ordered log pagination |
| GET | /runs/:id/stream | SSE events |
| GET | /runs/:id/export?format=json | evidence export (CSV optional format) |
| GET | /labs/:lab/topology | configured/bound topology, live metrics |
| GET | /labs/:lab/services | service status and worker IDs |
| POST | /labs/:lab/services/:serviceId/control | pause/resume (P1, allowlisted) |
| POST | /internal/logs | internal structured log ingestion |

## Authentication (ADR 0006)
`Authorization: Bearer <token>` trên mọi endpoint trừ `/api/v1/health` và `/app-config.json`. 401 chưa đăng nhập hoặc token sai/hết hạn, 403 sai cổng (`WRONG_PORTAL`), thiếu vai (`MISSING_ROLE`) hay dữ liệu người khác (`NOT_YOUR_DATA`), 503 khi chưa có khóa xác minh (`SSO_UNAVAILABLE`).

| API | Client (`azp`) | Vai |
|---|---|---|
| `:3000/api/v1` | lab-console, campusflow-cli | lab-admin |
| `:3001/api/portal/v1` | student-portal | student, và `student_id` = `:id` |
| `:3002/api/portal/v1` | finance-portal | finance |
| `:3003/api/portal/v1` | training-portal | training |

SSE nhận token qua `fetch` và đóng khi token hết hạn.

## Portal API (ADR 0005)
Base `/api/portal/v1` trên cổng của từng portal; mỗi portal chỉ có endpoint của mình. Mỗi phần của `overview` và `stats` có dạng `{available:true,data}` hoặc `{available:false,reason}`.

| Method | Endpoint | Source |
|---|---|---|
| GET | /status (mọi portal) | Academic: có gửi được sự kiện không |
| GET | /courses (sinh viên) | Academic (giá tín chỉ từ Finance, `null` nếu chưa rõ) |
| GET | /students (tài chính) | Academic |
| GET | /students/:id/overview | Academic, Finance, Notification, LMS |
| POST | /students/:id/enrollments | Academic; `{courseId, clientRequestId}`; 409 ALREADY_ENROLLED, CREDIT_LIMIT |
| POST | /students/:id/notifications/:nid/read | Notification |
| GET | /finance/fees | Finance, thêm tên môn từ Academic |
| GET | /training/stats, /training/enrollments?queuedOnly= | Analytics, Academic |

`/labs/campus/{topology,services}` và `control` cũng dùng được; `/runs` thì không.

## Create run
```json
{ "lab": "mq", "count": 100, "delayMs": 300 }
```
Optional `selection: {studentId, courseId}` (requires count=1) and `clientRequestId` (UUID): repeating it returns the same run with 200 instead of 201. Destinations at create are a preview; the snapshot taken at start from live bindings is authoritative (ADR 0001).

Allowed count 1–1000, delay 0–1000, server-enforced concurrency limit one active run/lab; single enrollment uses studentId/courseId with count=1. Server snapshots destinations and fee config. Return `{runId,state:"created",expectedDestinations:["finance"],expectedOutcomes:100}`. If topology unavailable, reject start with reason; offline consumer with valid queue/binding is allowed for fault tests. Control state changes other than pause/resume, including LMS binding, between runs only. Do not expose arbitrary service URL/command inputs. Repeat start of same run returns existing state rather than republishing.

## Summary model
```json
{
  "runId":"a8ef24a0-9bf8-4d43-8e2e-8f5e468c93b1",
  "lab":"mq", "state":"waiting", "requestedEvents":100,
  "confirmedEvents":100,"failedPublishes":0,"unknownPublishes":0,
  "expectedOutcomes":100,"successfulOutcomes":80,
  "deliveryAttempts":83,"duplicatesSkipped":0,"rejectedAttempts":0,
  "workerOutcomes":{"finance-worker-01":30,"finance-worker-02":27,"finance-worker-03":23},
  "queueMetrics":[{"queue":"finance.tasks","ready":17,"unacked":3,"consumers":3}],
  "metricsObservedAt":"2026-11-24T02:15:10.000Z","metricsStale":false
}
```
Example only; implementation must return actual values. As implemented, attempts/duplicates/rejects/ACKs sit under `observedFromLogs`; the summary also has `expectedByDestination`, `successfulByDestination`, `pendingPublishes`, `telemetryIncomplete`, `timings` and `config` (including `residualAtStart`). Historical logs separate from instantaneous metrics. If broker unavailable, values null/stale, not fabricated zero. Queue counts refer to lab, not guaranteed per-run; UI labels explicitly. No fake per-message exchange routing timestamps. Use management HTTP API to poll queue/binding metrics ~1s during active view; cache and backoff. Actual business outcomes reconciled from local records as described in data contract.

## SSE
Server sends `id: <seq>`, `event: log|summary|metrics|service_status`, `data: <json>`. Log seq persists monotonic. On reconnect use Last-Event-ID for log replay, refresh full run summary/metrics; do not assume lossless stream for transient metric snapshots. `event: ping` every ~1s (liveness, independent of whether a snapshot changed), cleanup disconnect listeners. Client deduplicates seq/log ID. Use REST snapshot initial and after connection gaps; stale indicator if updates absent. No need for WebSocket unless justified.

Implementation: each connection reads the log table from its own cursor (`Last-Event-ID`, or `?afterSeq=`), so replay and live have no gap; `summary`, `metrics` and `service_status` are sent only when changed and carry no ID. Senders report log records they had to drop; the summary shows `droppedLogRecords` and sets `telemetryIncomplete`.

## Evidence export
Include run ID, lab, timestamp UTC, commit SHA if available, worker count, subscriber queue set, prefetch, processing delay, confirmed IDs, expected/actual unique outcomes, attempt/duplicate counts, timings, error reasons, logs and business outcome IDs. CSV separate summary or logs; no sensitive data. Benchmark definitions in test plan. Preserve actual run artifacts under `evidence/` or external output path; do not commit massive logs.
