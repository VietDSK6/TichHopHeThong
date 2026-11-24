# T14 benchmark

```json
{
  "startedAt": "2026-11-24T11:42:12.576Z",
  "finishedAt": "2026-11-24T11:45:38.395Z",
  "commit": "521a36e5401aa73982036ed5d64c3db9ff45ac5d",
  "workingTreeClean": true,
  "host": "darwin arm64, Apple M1 Pro, 10 logical CPUs, 32 GiB",
  "docker": "29.8.2, 10 CPUs",
  "broker": "rabbitmq:4.3.8-management",
  "workload": {
    "lab": "mq",
    "count": 100,
    "delayMs": 300,
    "prefetch": [
      1
    ],
    "repetitions": 3,
    "order": "interleaved"
  }
}
```

| Workers | Runs used | Excluded | Wall s: median (min–max) | Outcomes/s: median (min–max) | Wall ratio to 1 worker |
|---:|---:|---:|---:|---:|---:|
| 1 | 3 | 0 | 31.45 (31.42–31.57) | 3.18 (3.17–3.18) | 1.00 |
| 2 | 3 | 0 | 15.75 (15.73–15.75) | 6.35 (6.35–6.36) | 2.00 |
| 3 | 3 | 0 | 10.72 (10.69–10.75) | 9.33 (9.30–9.35) | 2.93 |

Definitions: wall = accepted start to last unique commit; throughput = unique outcomes / wall;
ratio = observed median wall with 1 worker / median wall of this group; "-" without a valid
1-worker group.

Limits: each event carries 300 ms of simulated processing, which dominates the result. One
host, one broker, shared SQLite file. This is not a capacity figure and does not transfer to
other hardware. MQ and Pub/Sub are not compared: they produce different numbers of outcomes.

Anomalies: none.
