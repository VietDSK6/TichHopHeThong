# T14 benchmark

```json
{
  "startedAt": "2026-11-24T08:42:10.252Z",
  "finishedAt": "2026-11-24T08:45:35.848Z",
  "commit": "e33ba282bf728c76c55541ab3875a7382628e283",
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
| 1 | 3 | 0 | 30.83 (30.79–30.90) | 3.24 (3.24–3.25) | 1.00 |
| 2 | 3 | 0 | 15.49 (15.47–15.51) | 6.46 (6.45–6.46) | 1.99 |
| 3 | 3 | 0 | 10.49 (10.48–10.54) | 9.53 (9.49–9.54) | 2.94 |

Definitions: wall = accepted start to last unique commit; throughput = unique outcomes / wall;
ratio = observed median wall with 1 worker / median wall of this group; "-" without a valid
1-worker group.

Limits: each event carries 300 ms of simulated processing, which dominates the result. One
host, one broker, shared SQLite file. This is not a capacity figure and does not transfer to
other hardware. MQ and Pub/Sub are not compared: they produce different numbers of outcomes.

Anomalies: none.
