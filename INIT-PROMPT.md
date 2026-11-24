# Initial Claude Code prompt (Plan Mode)

You are the lead full-stack and integration engineer for CampusFlow, a PTIT System Integration course project (Topic 07: Message Queue and Publish/Subscribe).

Read `CLAUDE.md`, root README (or project brief), and all files in `docs/` before making decisions. Inspect the repository, including git status, existing source code, package manager, lockfiles, scripts, and instructions. If empty, propose a new minimal pnpm TypeScript monorepo. If it already contains an implementation, preserve it and adapt the plan rather than replacing it.

Produce a concrete implementation plan, not implementation yet. Include:
1. Requirements traceability to topic 07 and what will be explicitly out of scope.
2. Proposed workspace structure, runtime processes, Docker Compose topology, DB ownership and dependencies.
3. Actual RabbitMQ topology for both labs, publisher confirms, ACK/requeue/idempotency semantics, run isolation, and how LMS is added without publisher changes.
4. API + SSE contracts, log persistence and how dashboard derives trustworthy metrics; avoid fake per-message broker tracing.
5. Milestones with file-level implementation tasks, dependencies, acceptance criteria and test commands. Core RabbitMQ integration first, UI second. Prefer a thin implementation, no overengineering.
6. Risks and unresolved assumptions, especially SQLite concurrency, consumer lifecycle, duplicate deliveries, queue binding before publication, and reproducible test fixtures.
7. A concrete plan to verify the mandatory 100-message MQ run, 3-subscriber Pub/Sub run, LMS extension and consumer outage/recovery using actual RabbitMQ.

Do not install dependencies, write source files, change configs or execute destructive commands during this planning step. You may inspect files and local environment. If tooling or Docker is missing, explain the gap instead of claiming the integration works. Wait for plan approval before coding.

# Follow-up prompt after plan approval
Implement Phase 1 and Phase 2 only, following the approved plan and `CLAUDE.md`. Start with real RabbitMQ and a CLI or API smoke test; do not spend time polishing UI yet. Run and report verification commands and actual output. Stop after the phase acceptance criteria, list remaining tasks and update documentation. Do not begin advanced scope. If Docker is unavailable, complete code and unit tests, explicitly mark integration tests unverified and provide commands to run locally.
