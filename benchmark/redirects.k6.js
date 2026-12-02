import { check } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';

const baseUrl = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(baseUrl)) {
  throw new Error('BASE_URL must be a localhost origin.');
}

function positiveInteger(name, fallback) {
  const value = Number(__ENV[name] || fallback);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

const rate = positiveInteger('RATE', 200);
const duration = positiveInteger('TIME_SECONDS', 30);
const virtualUsers = positiveInteger('VUS', 400);
const latencyBudget = positiveInteger('P95_MS', 50);
const shortCode = __ENV.SHORT_CODE;
const expectedLocation = __ENV.EXPECTED_LOCATION;
if (Boolean(shortCode) !== Boolean(expectedLocation)) {
  throw new Error('Set both SHORT_CODE and EXPECTED_LOCATION to test a single link.');
}

const linkCount = positiveInteger('LINK_COUNT', 256);
const linkPrefix = __ENV.LINK_PREFIX || 'bench-';
const destinationPrefix = __ENV.DESTINATION_PREFIX || 'https://example.test/target/';
const userAgents = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
];

http.setResponseCallback(http.expectedStatuses(302));

export const options = {
  discardResponseBodies: true,
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    redirects: {
      executor: 'constant-arrival-rate',
      rate,
      timeUnit: '1s',
      duration: `${duration}s`,
      preAllocatedVUs: virtualUsers,
      gracefulStop: '5s',
    },
  },
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate==0'],
    http_req_duration: [`p(95)<${latencyBudget}`],
    http_reqs: [`count>=${Math.floor(rate * duration * 0.999)}`],
    dropped_iterations: ['count==0'],
  },
};

export default function () {
  const iteration = exec.scenario.iterationInTest;
  const linkIndex = iteration % linkCount;
  const code = shortCode || `${linkPrefix}${linkIndex}`;
  const location = expectedLocation || `${destinationPrefix}${linkIndex}`;
  const response = http.get(`${baseUrl}/${encodeURIComponent(code)}`, {
    redirects: 0,
    timeout: '3s',
    headers: { 'User-Agent': userAgents[iteration % userAgents.length] },
    tags: { name: 'GET /:shortCode' },
  });
  check(response, {
    'correct 302 redirect': (result) => result.status === 302 && result.headers.Location === location,
  });
}
