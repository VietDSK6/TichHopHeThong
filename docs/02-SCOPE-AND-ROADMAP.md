# 02 — Scope, releases and roadmap

Target: Enhanced Demo (P0 + P1). Proposed 21-day schedule; actual deadline and team size unconfirmed. Core functionality takes priority over polish.

| Phase | Days | Deliverable | Exit gate |
|---|---|---|---|
| 0 Design | 1–2 | approved architecture, contracts, fixture, ADRs | requirements traceable |
| 1 Foundation | 2–4 | workspace, Docker RabbitMQ, SQLite migrations, shared messaging/logging | broker smoke test, health |
| 2 MQ Core | 4–7 | Academic, shared queue, 3 workers, business effects, log | T01–T05 on real broker |
| 3 Pub/Sub Core | 7–10 | 3 independent subscriber apps, LMS extension | T06–T09, no publisher change |
| 4 Dashboard | 9–14 | lab controls, topology, SSE, event inspector, real metrics | UI uses backend only; offline/stale UX |
| 5 Reliability + Comparison | 13–17 | idempotency, faults, benchmark, CSV evidence | T10–T14, no duplicate effects |
| 6 Final delivery | 18–21 | regression, fresh clone, report, slides, demo rehearsal | T15 + all AS requirements checked |

## Trạng thái (2026-11-24)
Phase 0–5 hoàn thành; Phase 6: T15 đạt trên một máy, còn báo cáo, slide, tập demo và thử máy thứ hai. Phần độ tin cậy (T10–T13) được làm trước dashboard. Minh chứng: `docs/evidence/README.md`.

Dự kiến sau M7 (đã được nhóm chọn, chưa lập plan chi tiết): cổng nghiệp vụ gọn, chọn vai để vào, vhost riêng kết hợp fanout và nhiều Finance worker. Hai lab giữ nguyên.

## MVP fallback
If deadline is tight: working RabbitMQ, two lab pages or CLI + thin dashboard, logs with IDs, 3 subscriber apps + LMS, outage test and report. No animated topology, no custom fault controls required. Docker CLI pause/stop/restart acceptable. Never remove mandatory topic requirements.

## Suggested 4-person split
| Owner | Tasks | Review partner |
|---|---|---|
| A Tech lead/frontend | Architecture/contract, dashboard/API integration, demo | B |
| B MQ/backend | Academic, publisher, worker, finance DB | C |
| C Pub/Sub | Subscribers, exchange/bindings, LMS, idempotency | B |
| D QA/infra | Compose, logs/metrics, integration tests, benchmark, evidence | A |
All members write assigned report sections, cross-review at least one PR and rehearse full data flow. No member owns only slides.

## Dependency order
Contract → broker topology → producer/consumers → business persistence → logs/metrics → API/SSE → UI. Dashboard can develop against explicitly labeled fixture data during development only; final integration uses actual API. Do not silently fall back to fake data.

## Optional backlog
DLQ/retry, topic exchange comparison, outbox, broker restart durability test, advanced tracing. Do not block core release on these.
