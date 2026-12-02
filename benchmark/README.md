# Local redirect load test

This benchmark exercises the real Express redirect route and its PostgreSQL link lookup. The server refuses non-loopback PostgreSQL and Redis addresses, binds only to `127.0.0.1`, and the k6 script accepts only a loopback API address. Use a separate local PostgreSQL database and Redis instance. Do not point it at a deployed API or your normal application database.

The local server replaces only the geolocation SDK method in memory. It returns empty location data so the redirect and analytics code make no calls to the external geolocation service. Redirect lookup and click-event persistence still use the application code and local PostgreSQL. Redis supports the application's email worker and queue.

## Prerequisites

- Node.js 22.18 or newer
- PostgreSQL and Redis running locally on loopback addresses
- k6 installed locally

## Start a dedicated local database

Create an empty database named `linkshortener_benchmark` on `127.0.0.1:5432`, plus a separate Redis instance on `127.0.0.1:6379`. Use local-only credentials. The backend requires both services during startup.

From the backend repository root, set the same connection variables in each terminal:

```sh
export DATABASE_URL='postgresql://benchmark:local-only-password@127.0.0.1:5432/linkshortener_benchmark'
export REDIS_URL='redis://127.0.0.1:6379/0'
```

Apply the repository's migrations and build the local API:

```sh
npm ci
npx prisma migrate deploy
npm run build
```

## Start the loopback-only API

In terminal 1, keep the benchmark API on port 18080 and use matching local redirect-host settings:

```sh
export PORT=18080
export CORS_ORIGIN='http://127.0.0.1:5173'
export FRONTEND_URL='http://127.0.0.1:5173'
export BACK_END_URL='http://127.0.0.1:18080/'
export CUSTOM_DOMAIN_TARGET='127.0.0.1'
export ACCESS_TOKEN_SECRET='local-benchmark-access-secret'
export REFRESH_TOKEN_SECRET='local-benchmark-refresh-secret'
export ACCESS_TOKEN_EXPIRES_IN='15m'
export REFRESH_TOKEN_EXPIRES_IN='30d'
export BRAVO_API_KEY='local-benchmark-unused'
export RAZORPAY_KEY_ID='local-benchmark-unused'
export RAZORPAY_KEY_SECRET='local-benchmark-unused'
export NODE_ENV='production'
export BENCHMARK_RUNTIME_DIR='/tmp/lnkshrt-local-benchmark'
mkdir -p "$BENCHMARK_RUNTIME_DIR"
node benchmark/local/server.mjs
```

The benchmark server checks the database and Redis addresses, then binds exclusively to `127.0.0.1`. Leave it running while the tests execute. Stop it with Ctrl+C when finished.

## Create redirect fixtures

In terminal 2, export the database URL, then create test links owned by a temporary benchmark user:

```sh
node benchmark/local/seed-and-cleanup.mjs seed 1024
```

Copy the printed run ID, link prefix, destination prefix, and link count for the next step.

## Run a benchmark

The load generator checks that each request returns the expected `302` and `Location` header. Its thresholds require zero HTTP failures, zero wrong redirects, zero dropped iterations, the requested request count, and a p95 below 50 ms. The default workload is 200 requests per second for 30 seconds. Set `RATE`, `TIME_SECONDS`, `VUS`, and `P95_MS` for a measured step.

```sh
export BASE_URL='http://127.0.0.1:18080'
export LINK_PREFIX='bench-<run-id>-'
export LINK_COUNT=1024
export DESTINATION_PREFIX='https://example.test/redirect/<run-id>/'
export RATE=5000
export TIME_SECONDS=30
export VUS=1500
export P95_MS=50
export SUMMARY_PATH='/tmp/lnkshrt-local-benchmark/redirect-5000rps.json'
k6 run --summary-export="$SUMMARY_PATH" benchmark/redirects.k6.js
```

Start with a short 200 requests-per-second check, then try 1,000 and 5,000. Run 10,000 only after the previous step passes without errors or dropped iterations. Save each k6 summary with the date, workload, and environment details so the rate, p95, p99, failure count, and test duration stay together. A result only counts if k6 exits successfully.

The link fixture pool spreads redirect lookups and click-counter updates across 1,024 rows. The application launches analytics persistence after returning each redirect, so verify the expected writes finish after each run:

```sh
node benchmark/local/seed-and-cleanup.mjs verify <run-id> 150000
```

Replace `150000` with the `http_reqs` count shown in that k6 run. The optional `--summary-export` flag saves the full k6 summary as JSON. Verification waits up to two minutes and checks that both stored click events and per-link click counts exactly match the request count.

## Remove benchmark data

After collecting results, delete only the generated test user's links and click events:

```sh
node benchmark/local/seed-and-cleanup.mjs cleanup <run-id>
```

Use a fresh run ID for each round. Keep benchmark notes and k6 output with the test results before cleaning up.
