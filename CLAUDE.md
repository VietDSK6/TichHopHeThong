# CampusFlow — Repository Instructions

## Mission
Implement a real, reproducible RabbitMQ integration lab for PTIT's System Integration course, topic 07. Optimize for correctness, explainability, test evidence and a polished but lightweight dashboard. Do not build a full student management product. Exception approved by the team on 2026-11-24: the small portal described in `docs/decisions/0005-portal.md`, which must not change the two labs. Second approved exception: shared sign-on for the portals, `docs/decisions/0006-sso.md`, which must not change Academic, the consumers or the messaging packages.

## Read before writing code
Read `docs/00-ASSIGNMENT.md`, `01-PRD.md`, `02-SCOPE-AND-ROADMAP.md`, then all relevant docs in order. Assignment requirements are authoritative; design decisions may be changed only with explicit rationale and updated docs. In an existing repo, inspect git status, architecture, lockfiles, scripts and instructions; do not overwrite unrelated code/config or reset user changes.

## Non-negotiable behavior
- Use real RabbitMQ for both independent labs. No mock broker or fake integration metrics in the final demo.
- MQ: one queue, multiple independent Finance worker processes; Pub/Sub: fanout exchange, independent queues for Finance, Notification and Analytics; add LMS without changing publisher code/config or routing logic.
- Every logical event has a unique UUID; all copies retain the same ID. Log run ID, event ID, consumer/worker ID, timestamps, attempts/outcomes. Count unique successful outcomes separately from delivery attempts.
- Durable queues, persistent messages, manual ACK after business transaction commit; use publisher confirms. Do not claim exactly-once or strict fairness. Implement idempotent business effects for enhanced release.
- Keep lab data isolated by mode/run; do not mix MQ and Pub/Sub counts. Subscriber queues must be bound before publishing to receive future events. Late subscriber is not replay.
- No real student data, passwords in git, actual payments or real outbound emails. Local-only demo control endpoints. Never mount Docker socket in a web-facing container.
- Dashboard reflects real application logs and broker metrics; distinguish broker observation, consumer events, and inferred state. Do not fabricate exchange per-message tracing.
- Prioritize tests and working core over UI; avoid Kafka, Kubernetes, Redis, cloud, authentication and unrelated features.

## Engineering conventions
Use strict TypeScript, runtime Zod validation, pnpm workspace (unless existing repo uses a different manager), one shared event contract, simple service boundaries. Use environment variables and `.env.example`, versioned migrations or deterministic init, health checks and graceful shutdown. SQLite files are owned by their service; Finance workers in the same lab share Finance storage with WAL/busy timeout and unique constraints. Never use another service's business DB as integration channel.

## Work protocol
Plan first, then implement one milestone at a time. Before changes, state target files and acceptance criteria. After changes, run applicable lint/typecheck/test/build and real integration tests when Docker is available; report exact commands, actual results, failures and anything unverified. Never mark tests passed without executing them. Keep docs/README and test evidence updated. No destructive commands, commits or pushes unless requested. Preserve lockfile and use compatible pinned dependencies. Use the existing repo architecture if present, explain any necessary deviations. Avoid placeholders in P0 paths.

## Definition of done
See `docs/11-ENGINEERING-WORKFLOW.md`. Do not start optional advanced scope before core acceptance passes. Each core flow must be understandable by a student during oral defense.
