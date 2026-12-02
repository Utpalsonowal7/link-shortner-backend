# Local baseline

Recorded on 2026-12-02 against the existing redirect and analytics implementation from `main`, using the local benchmark harness in this branch. The API, k6, PostgreSQL, and Redis all ran in one isolated Linux sandbox. It exposed 9 logical CPUs and an AMD EPYC 9V74 processor. PostgreSQL 16.16 and Redis 7.0.15 ran locally. Node.js was v24.22.3 and k6 was v1.6.1.

The local server used `NODE_ENV=production`, PostgreSQL's default durability settings, a 5-connection Prisma pool, and the existing request logger. The only substituted dependency was IP geolocation, which returned empty location fields to keep the test offline. The test database was disposable and contained only these fixtures.

| Target rate | Duration | Links | HTTP requests | Correct redirects | HTTP failures | Dropped iterations | p95 | Outcome |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 200 requests/s | 10 seconds | 256 | 2,001 | 2,001 | 0 | 0 | 6.91 ms | Passed a 1-second p95 limit |
| 200 requests/s | 10 seconds | 1,024 | 2,001 | 2,001 | 0 | 0 | 42.29 ms | Passed a 50 ms p95 limit |
| 1,000 requests/s | 10 seconds | 1,024 | 8,817 | 8,506 | 311 (3.52%) | 1,185 | 1.97 s | Failed a 1-second p95 limit and the no-errors/no-drops checks |

For the 1,000 requests/s run, k6 reported 780.27 HTTP requests/s over the full run, including its graceful-stop period. Click events and per-link click increments persisted for all 8,817 observed requests, including requests whose responses timed out at the k6 client.

The 200 requests/s smoke runs passed their respective thresholds, with p95 ranging from 6.91 ms to 42.29 ms across the two link-pool sizes. The 1,000 requests/s run failed. The 5,000 and 10,000 requests/s targets have not been achieved on this local setup, so neither should be added as a performance claim. These figures describe this co-located local environment and are not a production-capacity estimate.
