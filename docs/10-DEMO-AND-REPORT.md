# 10 — Demo, report and oral defense

## 10-minute demo (proposed)
| Time | Action / evidence |
|---|---|
| 0:00–1:00 | Problem, course registration, producer/broker/consumer and two patterns |
| 1:00–2:00 | Show live RabbitMQ management and topology |
| 2:00–3:30 | MQ 100 events, 3 workers; count unique outcomes vs attempts |
| 3:30–4:30 | Pause worker(s), backlog, resume; show actual log |
| 4:30–6:00 | Pub/Sub event/batch, 3 queues, same ID in 3 outputs |
| 6:00–7:00 | Event Explorer with actual business records and ACK |
| 7:00–8:00 | Start LMS subscriber, wait binding, new run; 4 outputs/event, publisher unchanged |
| 8:00–9:00 | Notification outage and recovery; remaining subscribers independent |
| 9:00–10:00 | Comparison, limitations and conclusions |
Rehearse using actual measured runtime; 100 events × 300ms / 3 is ~10s ideal, not promised. Reduce batch size during live demo if needed and present saved 100-event evidence. Prepare recorded backup but demonstrate live when available. Reset only offline or create new run. Check broker health, UI/API and ports before class.

## Report outline
1. Introduction: problem, topic and scope.
2. Theory: System Integration, Middleware, Event-driven Integration, Producer, Consumer, Message Channel, MQ competing consumers, Pub/Sub; differences and trade-offs.
3. Requirements and traceability.
4. Architecture: component diagram, two independent topology diagrams, sequence diagrams, data ownership and contract.
5. Implementation: RabbitMQ config, producer/consumer, ACK, database effect, dashboard metrics, LMS extension.
6. Tests and experimental results: expected/actual, environment, logs/screenshots, benchmark methodology, failure/recovery.
7. Compare models and discuss reliability, coupling, limitations, improvements.
8. Conclusion and contribution matrix; references; AI assistance disclosure; appendix installation and evidence.

## Submission checklist (official categories)
- Report PDF/DOCX with theory, architecture, data flow and actual results.
- Source repository, configs, generated fictional fixtures.
- README installation, running two labs, LMS activation and fault commands.
- Test evidence and comments, not just UI screenshots.
- Suggested extras: slides, demo script, backup video, contribution table.

## Oral defense prompts
- Exchange vs queue? Exchange routes; queue stores messages pending delivery.
- Why MQ and Pub/Sub both use queues? Pub/Sub uses independent queues per subscription; multiple consumers on one queue compete.
- Why can one event appear 3 times? Fanout creates delivery per bound queue; same logical ID, different destination.
- Does ACK guarantee exactly once? No. ACK after commit still leaves crash gap; redelivery + idempotency prevents duplicate business effect.
- Publisher confirm vs ACK? Broker acceptance of publish vs consumer indication it finished handling.
- Does adding LMS affect historical events? No default replay for newly bound queue.
- If Notification offline? Bound queue can retain messages; others independently consume.
- Does fanout select by routing key? No; routes to bound queues. Topic/direct for selective routing if extended.
- Why no shared business DB? Ownership and actual integration via message contracts.
- What if broker down? Single point of failure; explicit failed/unknown status, persistence limits and future improvements.
- How know dashboard data is real? Show logs, actual DB rows and management API snapshots; distinguish inferred state.
- Why not prove strict equal distribution? Prefetch, service time and connection scheduling matter.
- What is eventual consistency? Consumer effects occur independently after enrollment; no cross-service atomic commit.
Each member should explain one code path from producer to consumer and one test case without relying on AI.
