# 04 — Business rules and messaging semantics

## Domain rules
- BR-01: Academic owns student, course and enrollment data. Only successful, validated enrollments generate events. Enrollment means registered for course, not necessarily paid.
- BR-02: Fake student IDs `DEMO-STU-0001...`; fake course IDs `DEMO-C01...`; positive credits 1–6. Semester fixed per fixture. Seed at least 1000 valid student/course combinations for bulk demo. No real personal data.
- BR-03: unique enrollment `(run_id, student_id, course_id, semester)` in a lab. A repeated identical API request uses a client request ID or reports a conflict; do not create silently duplicated enrollments. Batch events each have distinct enrollment IDs.
- BR-04: Finance calculates fee = credits × configured integer VND price per credit (e.g. 500,000 VND, entirely fictional). Create `UNPAID` fee record; no real payment. Price fixed for each run/test configuration; not actual PTIT fee.
- BR-05: Notification persists one in-app mock notification per enrollment. No email/SMS sent. Analytics adds one to course registration count (or computes from deduplicated facts). LMS persists a mock course membership.
- BR-06: Distinct lab/run data; the MQ and Pub/Sub finance services do not accidentally share the same effect records. Run ID must be present in all messages and logs.

## Messaging rules
- One logical event ID, one payload, multiple delivery attempts or copies. All copies retain identical ID and run ID.
- MQ: 3 independent workers consume one queue. Each healthy delivery is assigned to one worker; not all. No strict even split/fairness guarantee; prefetch and timing affect distribution.
- Pub/Sub: fanout routes to all currently bound queues, not directly to each consumer. Two consumers on a single subscriber queue compete; they do not each receive copies. Each subscriber queue has its own ACK lifecycle.
- A subscriber offline but queue already declared/bound can accumulate messages. A newly bound queue receives future events only. Add LMS using its own config/binding with no publisher code/config changes.
- Use manual ACK only after successful domain commit or verified duplicate. At-least-once-like behavior under configured broker persistence and recovery, not exactly-once. Publisher confirm != consumer ACK.
- Idempotency: unique `(run_id,event_id)` in each service + domain unique constraint; transaction contains effect and processed-event record. Analytics increment must be in same transaction or derive from unique fact rows. Duplicate after commit logs `DUPLICATE_SKIPPED`, ACKs, no new effect.
- Reject invalid payload without requeue (P0); log reason. Transient failure: pause/cancel consumer or bounded retry; never create a hot infinite requeue loop. Optional DLQ handles terminal messages; if not implemented, state that rejected messages are discarded.
- Broker outage: fail/unknown publication explicitly; do not say all publishes succeeded. A confirm timeout can be ambiguous. Re-publish same ID only as an explicit retry with idempotent consumers. Full transactional outbox is out of scope; keep persisted publication intent/state for diagnosis and document the crash gap.
- Do not guarantee global processing order. Durable queues and persistent messages improve recovery, not a blanket guarantee against all loss. Single broker is a single point of failure.

## Portal rules (ADR 0005)
- BR-07: một sinh viên đăng ký một môn tối đa một lần mỗi học kỳ; tối đa 24 tín chỉ (giả lập). Yêu cầu lặp cùng `clientRequestId` trả về cùng đăng ký.
- BR-08: đăng ký được lưu ngay cả khi broker hỏng; Academic tự gửi lại **cùng event ID** tới khi được confirm. Quy tắc gửi lại thủ công ở trên chỉ áp dụng cho hai lab.
- BR-09: chọn vai trong cổng không phải kiểm soát truy cập.

## Metrics rules
`published_confirmed` counts unique confirmed event IDs; `successful_outcomes` counts unique `(event_id,destination)` commits (destination=finance for MQ, subscriber name for Pub/Sub). `delivery_attempts` includes redeliveries; `duplicate_skipped` is not another successful business outcome. `expected_outcomes = N × number of destinations snapshotted at run start`, 1 for MQ. Compare only confirmed and complete runs for benchmark. Do not add ready/unacked snapshot counts to historical counters as if disjoint.
