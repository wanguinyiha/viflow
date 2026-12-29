// A busy gate, see README.md here. Run prepare.mts before every run.
import http from "k6/http";
import { check, fail } from "k6";
import exec from "k6/execution";

const BASE_URL = __ENV.BASE_URL || "http://localhost:3100";
const RATE = Number(__ENV.RATE || 5);
const SECONDS = Number(__ENV.SECONDS || 40);
const GUARDS = 10;
const EXPECTED_TODAY = 6000;

const every = (name, rate, run, timeUnit = "1s") => ({
  executor: "constant-arrival-rate",
  exec: run,
  rate,
  timeUnit,
  duration: `${SECONDS}s`,
  preAllocatedVUs: Math.max(10, rate * 2),
  maxVUs: Math.max(50, rate * 10),
  tags: { part: name },
});

export const options = {
  scenarios: {
    visitors: every("visitors", RATE, "visitor"),
    dashboards: every("dashboards", 2, "dashboard"),
    // Ten guards' pages ask for it every five minutes and after sending
    // offline actions, so this is on the high side.
    offline: every("offline", 1, "offlineList", "5s"),
  },
  thresholds: {
    checks: ["rate>0.99"],
    dropped_iterations: ["count<1"],
    "http_req_duration{name:lookup}": ["p(95)<300"],
    "http_req_duration{name:check in}": ["p(95)<500"],
    "http_req_duration{name:check out}": ["p(95)<500"],
    "http_req_duration{name:dashboard}": ["p(95)<500"],
    "http_req_duration{name:offline list}": ["p(95)<1500"],
  },
  summaryTrendStats: ["count", "med", "p(95)", "p(99)", "max"],
};

/** Every guard logs in once, as they would at the start of a shift. */
export function setup() {
  if (RATE * SECONDS > EXPECTED_TODAY) fail(`At most ${EXPECTED_TODAY} visitors per run`);
  const sessions = [];
  for (let n = 1; n <= GUARDS; n++) {
    const jar = new http.CookieJar();
    const { csrfToken } = http.get(`${BASE_URL}/api/auth/csrf`, { jar }).json();
    http.post(
      `${BASE_URL}/api/auth/callback/credentials`,
      { csrfToken, email: `guard${n}@load.test`, password: "load-test" },
      { jar, redirects: 0 }
    );
    const cookies = jar.cookiesForURL(BASE_URL);
    const name = Object.keys(cookies).find((c) => c.endsWith("session-token"));
    if (!name) fail(`guard${n} could not log in; was prepare.mts run on the server's database?`);
    sessions.push(`${name}=${cookies[name][0]}`);
  }
  return sessions;
}

const request = (sessions, name) => ({
  headers: { "Content-Type": "application/json", Cookie: sessions[exec.vu.idInTest % GUARDS] },
  tags: { name },
});
const ok = (res, name) => check(res, { [`${name} works`]: (r) => r.status === 200 });

/** Looked up by code, let in, and checked out again. */
export function visitor(sessions) {
  const code = `T-${exec.scenario.iterationInTest}`;
  const found = http.get(`${BASE_URL}/api/guard/data?type=search&code=${code}`, request(sessions, "lookup"));
  const visit = found.status === 200 ? found.json("data") : null;
  if (!check(visit, { "lookup finds the visitor": (v) => v && v.visit_code === code })) return;

  for (const [name, action] of [["check in", "check_in_visit"], ["check out", "check_out_visit"]]) {
    const body = JSON.stringify({ action, visitId: visit.id });
    if (!ok(http.post(`${BASE_URL}/api/guard/crud`, body, request(sessions, name)), name)) return;
  }
}

export function dashboard(sessions) {
  const type = exec.scenario.iterationInTest % 2 ? "stats" : "active";
  ok(http.get(`${BASE_URL}/api/guard/data?type=${type}`, request(sessions, "dashboard")), "dashboard");
}

export function offlineList(sessions) {
  ok(http.get(`${BASE_URL}/api/guard/data?type=access_snapshot`, request(sessions, "offline list")), "offline list");
}
