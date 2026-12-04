import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

export const options = {
  scenarios: {
    seed: {
      executor: "constant-arrival-rate",
      rate: Number(__ENV.RATE || 5),
      timeUnit: "1s",
      duration: "30s",
      preAllocatedVUs: 10,
      maxVUs: 100,
    },
  },
};

export default function seedLoad() {
  const loginRes = http.post(
    `${BASE_URL}/api/login`,
    JSON.stringify({ email: "admin@viflow.com", password: "admin123" }),
    { headers: { "Content-Type": "application/json" } }
  );
  check(loginRes, { "login status is ok": (r) => r.status === 200 });

  const registerRes = http.post(
    `${BASE_URL}/api/visitor/register`,
    JSON.stringify({ email: `load-visitor-${__VU}-${__ITER}@example.com`, fullName: `Load Visitor ${__VU}` }),
    { headers: { "Content-Type": "application/json" } }
  );
  check(registerRes, { "register status is ok": (r) => r.status === 200 });

  sleep(1);
}
