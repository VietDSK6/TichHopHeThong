# ADR 0001 — Foundation decisions

Date: 2026-11-24. Status: accepted (implementation plan approved).

| # | Decision | Reason | Differs from docs? |
|---|---|---|---|
| 1 | Academic is its own process | "Publisher unchanged" is then provable on one container and one bundle | docs/06 allows either |
| 2 | esbuild bundles each service into one file, one image per service | `sha256sum /app/main.cjs` identifies the publisher code; no native modules at runtime | New detail |
| 3 | Finance worker and Finance subscriber share one package, selected by `MODE` | Same business rule; still separate containers, vhosts, queues and databases | docs/06 lists two folders and allows reuse |
| 4 | demo-api serves the built dashboard | No nginx and no CORS | docs/06 allows a static port |
| 5 | Classic durable queues | Single node; easiest to explain. Quorum redelivery limits would complicate the fault demos | New detail |
| 6 | Plain `amqplib.connect` plus our reconnect supervisor | An ACK must use the channel that delivered the message; this keeps the rule visible | New detail |
| 7 | (Superseded by ADR 0003) Tailwind and fixed SVG, no shadcn/React Flow | Fewer dependencies, fixed topology | docs/06 and docs/08 mark them optional |
| 8 | Run delay travels in AMQP header `x-demo-delay-ms` | docs/05 has no field for it. The header keeps the payload clean and works for any subscriber. Consumers clamp it to 0–1000 | Fills a gap in docs/05 and docs/07 |
| 9 | Packages: `event-contracts`, `rabbitmq-client`, `service-kit` | `service-kit` covers the proposed `shared-logger`; fixtures belong to Academic | Simplifies docs/06 workspace |
| 10 | `node:sqlite` instead of a third-party driver | No native build on any teammate's machine | docs/06 leaves the driver open |
| 11 | Topology created by `topology-init`, not `load_definitions` | Keeps credentials out of git and the default user intact | New detail |
| 12 | Queue depth is read with `disable_stats=true&enable_queue_totals=true`, consumers from `/api/consumers` | Measured 2026-11-24: the default queue view lagged ~5 s even with `collect_statistics_interval = 1000`, while totals matched an AMQP passive declare in 15/15 samples | Makes the ~1 s polling in docs/07 truthful. The RabbitMQ management UI itself still shows the sampled view |
| 13 | TypeScript 6.0.3 | typescript-eslint 8.74.0 supports `<6.1.0` | Version pin |
| 14 | Start-time destination snapshot is authoritative; create returns a preview | docs/04 says start, docs/07 says create | Resolves a conflict |

Consequences: every SQLite file must live on a named Docker volume, not a macOS bind mount,
because WAL depends on shared memory and file locks between containers. The integration test
"lets three containers share one WAL database" checks this on each machine.
