# T14 benchmark

```json
{
  "startedAt": "2026-11-24T07:32:23.544Z",
  "finishedAt": "2026-11-24T07:35:53.829Z",
  "commit": "aa194c57d18239a64c6e8fda0bca232357feca95",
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
| 1 | 3 | 0 | 31.29 (31.13–31.40) | 3.20 (3.18–3.21) | 1.00 |
| 2 | 3 | 0 | 15.68 (15.62–15.73) | 6.38 (6.36–6.40) | 2.00 |
| 3 | 3 | 0 | 10.71 (10.70–10.77) | 9.34 (9.28–9.34) | 2.92 |

Definitions: wall = accepted start to last unique commit; throughput = unique outcomes / wall;
ratio = observed median wall with 1 worker / median wall of this group; "-" without a valid
1-worker group.

Limits: each event carries 300 ms of simulated processing, which dominates the result. One
host, one broker, shared SQLite file. This is not a capacity figure and does not transfer to
other hardware. MQ and Pub/Sub are not compared: they produce different numbers of outcomes.

Anomalies: none.
