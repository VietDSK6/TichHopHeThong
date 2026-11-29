# 06 — Technical architecture

## Stack / constraints
> SSO (ADR 0006): Keycloak (8088) cho bốn origin: lab 3000 (demo-api), sinh viên 3001, tài chính 3002, đào tạo 3003 (portal-api). Không liên quan tới AMQP.
>
> As implemented: UmiJS Max + antd 5 for the dashboard (ADR 0003), `node:sqlite` and esbuild bundles (ADR 0001), Academic as its own process, demo-api serving the dashboard, packages `event-contracts`, `rabbitmq-client`, `service-kit`. The sections below describe the design; where they differ from an ADR, the ADR is authoritative.

UmiJS Max + antd 5 + ApexCharts, Express 5, amqplib, `node:sqlite` on named volumes, Zod 4, SSE, Keycloak, Vitest, Docker Compose, pnpm workspaces; Node 24, TypeScript 6. Pin versions after verifying compatibility and commit lockfile. Use current repo conventions if present. No unnecessary microservice framework. Local only.

## Topology
```mermaid
flowchart LR
  UI[Dashboard] --> API[Control / Monitoring API]
  API --> AC[Academic]
  AC --> MQ[MQ direct exchange]
  MQ --> Q[finance.tasks]
  Q --> W1[Finance W1]
  Q --> W2[Finance W2]
  Q --> W3[Finance W3]
  W1 --> DB[(Finance MQ DB)]
  W2 --> DB
  W3 --> DB
  AC --> EX[Pub/Sub fanout exchange]
  EX --> FQ[finance.events]
  EX --> NQ[notification.events]
  EX --> AQ[analytics.events]
  EX --> LQ[lms.events optional]
  FQ --> F[Finance subscriber]
  NQ --> N[Notification]
  AQ --> A[Analytics]
  LQ --> L[LMS]
  AC -. logs .-> API
  W1 -. logs .-> API
  W2 -. logs .-> API
  W3 -. logs .-> API
  F -. logs .-> API
  N -. logs .-> API
  A -. logs .-> API
  L -. logs .-> API
```
API is control/observability plane, not the business message router. Academic may be a module within API for minimal implementation, but remains a distinct logical producer with owned DB. Consumers must be separate running processes. Monitoring never determines RabbitMQ routing. Each subscriber commits into its own DB.

## Sequences
### Normal flow of one event (MQ lab)
```mermaid
sequenceDiagram
  autonumber
  participant A as Academic
  participant B as RabbitMQ
  participant W as Finance Worker
  participant D as DB Finance
  Note over A: lưu đăng ký + sự kiện<br/>(một transaction)
  A->>B: publish
  B-->>A: publisher confirm
  B->>W: deliver (prefetch 1)
  Note over W: kiểm tra<br/>hợp đồng
  W->>D: ghi học phí +<br/>processed_events
  D-->>W: COMMIT
  W->>B: basic.ack (ACK_SENT)
  Note over B: xóa message khỏi queue
```
### Worker killed after commit, before ACK (T12)
```mermaid
sequenceDiagram
  autonumber
  participant B as RabbitMQ
  participant W2 as Worker 2
  participant D as DB Finance
  participant W1 as Worker 1
  B->>W2: deliver (event E)
  W2->>D: COMMIT học phí của E
  Note over W2: bị kill trước khi ACK
  Note over B: kết nối mất, đưa E về queue
  B->>W1: deliver lại E (redelivered)
  W1->>D: đã xử lý E chưa?
  D-->>W1: rồi
  Note over W1: DUPLICATE_SKIPPED
  W1->>B: basic.ack
  Note over D: vẫn chỉ một học phí
```
### Adding LMS without changing the publisher (T08)
```mermaid
sequenceDiagram
  autonumber
  participant A as Academic (không đổi)
  participant X as academic.events
  participant Q as 3 queue hiện có
  participant L as LMS (mới)
  A->>X: lượt 1: 100 sự kiện
  X->>Q: 100 bản sao mỗi queue
  Note over Q: 300 kết quả
  L->>X: tự khai báo lms.events và bind
  A->>X: lượt 2: 100 sự kiện mới
  X->>Q: 100 bản sao mỗi queue
  X->>L: 100 bản sao vào lms.events
  Note over Q,L: 400 kết quả, lượt 1 vẫn 300
```
### Portal enrollment while the broker is down (P04)
```mermaid
sequenceDiagram
  autonumber
  actor S as Sinh viên
  participant A as Academic
  participant B as RabbitMQ
  participant C as 4 ứng dụng
  Note over B: broker đang dừng
  S->>A: đăng ký môn
  Note over A: lưu đăng ký + ý định phát
  A-->>S: đã đăng ký, "Chờ gửi"
  A--xB: gửi không được
  Note over B: broker hoạt động lại
  A->>B: relay gửi lại, cùng event ID
  B-->>A: confirm
  B->>C: bản sao tới 4 queue
  Note over C: processOnce, ACK
  A-->>S: lần đọc sau: "Xong"
```
### One sign-in for two portals (S08)
```mermaid
sequenceDiagram
  autonumber
  actor U as Người dùng
  participant F as Cổng Tài chính
  participant K as Keycloak
  participant T as Cổng Đào tạo
  participant P as API của cổng
  U->>F: mở cổng
  F->>K: đăng nhập<br/>(code + PKCE)
  U->>K: tài khoản, mật khẩu
  K-->>F: code
  F->>K: đổi code lấy token<br/>(code_verifier)
  K-->>F: access token (2 phút)
  F->>P: gọi API kèm token
  Note over P: kiểm chữ ký, hạn,<br/>cổng và vai
  P-->>F: dữ liệu
  U->>T: chuyển cổng
  T->>K: đăng nhập
  K-->>T: code ngay,<br/>không hỏi mật khẩu
```

## RabbitMQ definitions
| Lab | vhost | exchange | type | binding | queue |
|---|---|---|---|---|---|
| MQ | /mq-lab | finance.direct | direct | student.enrolled | finance.tasks |
| Pub/Sub | /pubsub-lab | academic.events | fanout | ignored | finance.events |
| Pub/Sub | /pubsub-lab | academic.events | fanout | ignored | notification.events |
| Pub/Sub | /pubsub-lab | academic.events | fanout | ignored | analytics.events |
| Pub/Sub optional | /pubsub-lab | academic.events | fanout | ignored | lms.events |
| Portal | /campus | campus.events | fanout | ignored | finance.events (3 workers), notification.events, analytics.events, lms.events |
Declare durable exchanges and queues, non-exclusive, non-auto-delete. Persistent messages, confirm channel, `mandatory` return handling (unroutable != successful routing); consumer channel with `prefetch(1)`, `noAck:false`. Exchange and base topology initialized before publish, not tied to a subscriber's liveness. Publisher knows only exchange and routing key, not subscriber list. LMS process declares its own queue/binding; wait for binding readiness before next experiment. Do not predeclare LMS base queue if demonstrating new subscription.

## Consumer algorithm
1. Connect with reconnect/backoff; assert own topology, then consume; publish readiness only after successful consume. Keep connection/channel lifecycle separate from HTTP controls.
2. Receive and parse/validate; generate attempt ID, log RECEIVED with redelivered flag.
3. Apply bounded simulated delay outside transaction. In SQLite transaction check processed event; if new, insert effect + processed event. Handle uniqueness races safely.
4. Commit then record observed outcome (best-effort log). ACK on original open channel. On already committed duplicate, record verified duplicate and ACK.
5. Invalid payload reject no requeue. On transient DB/connection failure, stop/pause consumer or use a bounded retry policy; do not ACK failure. Log failure and make unresolved state visible. No infinite NACK requeue loops. Graceful shutdown cancels new deliveries and drains in-flight work up to timeout; close channel on timeout so unacked can redeliver.

## Publish algorithm
Persist enrollment and publication intent atomically in Academic DB; publish event to selected lab exchange. Handle return and confirms, update publication status. If channel unavailable before publish, mark failed; if send outcome ambiguous, mark unknown. Do not retry with new event ID; explicit retry same ID after review. Confirm does not prove that all expected subscriber queues existed, so verify topology before runs. Full durable outbox recovery omitted by scope.

## Run isolation / control
Use separate vhosts, fixed queues, run IDs and per-run business uniqueness. Allow only one active experiment per lab for unambiguous queue metrics. Run completion based on IDs/outcomes, not empty queue alone. No queue purge during active run. Topology changes only between runs. Snapshot bound destinations for expectations separately from publisher. Pausing consumer does not delete queue/binding; use `basic.cancel` (drain in-flight) and resume `consume`, or Compose stop/start as fallback. For UI lifecycle control, API sends allowlisted local HTTP commands to each service over internal network, not arbitrary shell or Docker socket. Test hard kill only via CLI. API polls health with timeout, offline/stale state explicit.

## Workspace proposal
```text
apps/dashboard/
services/academic/
services/finance-worker/       # one image, 3 instances for MQ
services/finance-subscriber/   # may reuse finance domain handler
services/notification/
services/analytics/
services/lms/
services/demo-api/             # monitoring, run control, SSE
packages/event-contracts/
packages/rabbitmq-client/
packages/shared-logger/
packages/test-fixtures/
infrastructure/rabbitmq/
tests/integration/
experiments/
docs/
compose.yaml
.env.example
pnpm-workspace.yaml
```
If repo empty, use root workspace scripts `dev`, `lint`, `typecheck`, `test`, `build`, `test:integration`, `seed` and documented demo CLI. Optional consolidate shared subscriber runtime, keeping each app separately runnable with own DB/queue. Avoid excessive abstraction layers.

## Compose
RabbitMQ management image (pinned), demo API/Academic, worker-1..3, finance-pubsub, notification, analytics, dashboard; `lms` optional profile. Named RabbitMQ volume, independent service data volumes, shared finance-mq volume only for workers. Bind host ports to loopback: dashboard 5173 (or built static port), API 3000, management 15672, AMQP 5672 if local CLI needs it. No default guest credentials exposed; `.env.example` local-only credentials and ignore real `.env`. Healthchecks, retry connections and readiness before publish. `docker compose up --build -d`; `docker compose --profile lms up -d lms` (verify names in implementation). Document shutdown and explicit destructive reset separately.

## Failure limits
Single host/broker, local SQLite shared writers, no distributed transaction across DB and broker, no exactly-once delivery, no cross-service atomicity. Monitoring outage can create missing telemetry; reconcile from service records. Keep reliable core simple and state limitations in report.
