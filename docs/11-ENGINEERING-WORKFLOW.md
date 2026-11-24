# 11 — Engineering workflow and definition of done

## Initialization checklist
- Inspect repo and local Docker/Node/pnpm availability. Preserve existing files and git changes.
- Choose compatible pinned dependencies, lockfile, strict TS base config, lint/format conventions. Create `.env.example`, ignore `.env`, local DBs, build artifacts.
- Create Compose topology and healthchecks first. Verify broker via management UI and actual publish/consume smoke test. Seed fake data. Add root scripts and clear README.
- Build one thin vertical slice MQ before branching into Pub/Sub. Reuse event schema and consumer runtime; keep business logic owned by apps.
- Track implementation decisions in `docs/decisions/` only where meaningful; update spec for deviations.

## Code quality
- Type-safe runtime boundaries, no blanket `any`, no swallowed errors, structured logs with correlation IDs.
- SQL parameterization, migrations/idempotent init, transaction integrity, uniqueness, proper resource cleanup.
- AMQP reconnect with bounded backoff; graceful process shutdown; handle channel close and consumer cancellation. Don't ACK through replacement channel.
- HTTP timeouts and validation; allowlisted local control; no real network side effects except local integration.
- Deterministic tests, avoid reliance on arbitrary timing. Use bounded retries/polling. Preserve log evidence on failures.
- UI error/loading/empty/stale states; avoid fake metrics. No unbounded memory/log lists for 1000-event experiment.

## Expected commands (implement or document equivalents)
```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
docker compose up --build -d
pnpm test:integration
docker compose --profile lms up -d lms
docker compose logs finance-worker-1
```
First initialization uses `pnpm install` to generate lockfile; subsequent reproducible installs frozen. Exact commands may adapt to implementation. Document container stop/start, seed, health check and offline reset. `docker compose down -v` destroys data: only explicit reset instructions, never run by default.

## Definition of done — per phase
- Requirement IDs addressed and actual acceptance test results recorded.
- Code builds, lint/typecheck and relevant tests pass or remaining blockers explicitly stated.
- No unrelated changes, broken config, secret or real data.
- Docs and run instructions reflect implementation; another group member can reproduce.
- Core paths do not contain TODO stubs or fabricated results.

## Definition of done — release
- AS-01..10 traceable to working demonstration, test evidence or deliverable review.
- Both independent labs and LMS activation verified against actual broker.
- At least one outage/recovery test; enhanced target includes duplicate/redelivery evidence.
- Dashboard reads real logs and broker metrics, acknowledges stale/incomplete telemetry.
- Fresh clone on another environment passes documented setup, or limitation explicitly documented and resolved before submission.
- Report distinguishes observed results from theory; team understands architecture, code and failure semantics.

## Claude workflow
Use Plan Mode for initialization, approve scope, execute one milestone, inspect git diff, verify, then proceed. Avoid multi-phase autonomous changes without reviewing core behavior. Ask Claude to explain code before merging, especially ACK timing, confirms, bindings and idempotency. Never use AI-generated test results as actual evidence. No commits/pushes unless requested.
