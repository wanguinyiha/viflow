// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { POST } from "@/app/api/auth/register/route";
import { db } from "@/lib/db";
import { consents, profiles } from "@/lib/db/schema";
import { POLICY_VERSION } from "@/lib/policy";
import { resetDb } from "../helpers/db";

function post(body: unknown, ip?: string) {
  return new Request("http://localhost/api/auth/register", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(ip ? { "x-forwarded-for": ip } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  await resetDb();
});

describe("POST /api/auth/register — DPA consent", () => {
  it("rejects registration without policy consent", async () => {
    const res = await POST(
      post({
        fullName: "No Consent",
        email: "no-consent@test.local",
        password: "secret12",
        role: "visitor",
        consent: false,
      })
    );
    expect(res.status).toBe(400);

    const rows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, "no-consent@test.local"));
    expect(rows).toHaveLength(0);
  });

  it("records consent with policy version and caller IP", async () => {
    const res = await POST(
      post(
        {
          fullName: "Consenting User",
          email: "consent@test.local",
          password: "secret12",
          role: "visitor",
          consent: true,
        },
        "203.0.113.9"
      )
    );
    expect(res.status).toBe(201);

    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, "consent@test.local"));
    expect(profile).toBeTruthy();

    const rows = await db
      .select()
      .from(consents)
      .where(eq(consents.userId, profile.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].policyVersion).toBe(POLICY_VERSION);
    expect(rows[0].ipAddress).toBe("203.0.113.9");
    expect(rows[0].withdrawnAt).toBeNull();
  });
});
