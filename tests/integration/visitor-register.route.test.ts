import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/visitor/register/route";
import { createFakeSupabase } from "../helpers/fake-supabase";

const { dbMock } = vi.hoisted(() => ({ dbMock: vi.fn() }));

vi.mock("@/lib/supabaseServer", () => ({ getSupabaseAdmin: dbMock }));

function post(body: unknown) {
  return new Request("http://localhost/api/visitor/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function db(scripts: Parameters<typeof createFakeSupabase>[0] = {}) {
  const fake = createFakeSupabase(scripts);
  dbMock.mockReturnValue(fake);
  return fake;
}

beforeEach(() => {
  dbMock.mockReset();
});

describe("POST /api/visitor/register", () => {
  it("rejects a request missing email or fullName with 400", async () => {
    db();
    const res = await POST(post({ email: "", fullName: "" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Email and full name are required",
    });
  });

  it("creates a new visitor and returns success", async () => {
    const fake = db({
      visitor_profiles: [{ data: null }, { data: { id: "vp1" } }],
      profiles: [{ data: null }],
    });
    const res = await POST(
      post({ email: "jane@example.com", fullName: "Jane Doe" })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      visitorProfileId: "vp1",
      invitationId: undefined,
    });
    expect(fake.auth.admin.createUser).toHaveBeenCalledTimes(1);
    expect(fake.callsFor("profiles", "upsert")).toHaveLength(1);
  });

  it("reuses an existing visitor profile instead of creating a new one", async () => {
    const fake = db({
      visitor_profiles: [
        { data: { id: "vp-existing", user_id: "u9" } },
        { data: { id: "vp-existing" } },
      ],
    });
    const res = await POST(
      post({ email: "jane@example.com", fullName: "Jane Doe" })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.visitorProfileId).toBe("vp-existing");
    expect(fake.auth.admin.createUser).not.toHaveBeenCalled();
    expect(fake.callsFor("visitor_profiles", "update")).toHaveLength(1);
  });

  it("does not add a vehicle when the plate is N/A", async () => {
    const fake = db({
      visitor_profiles: [{ data: null }, { data: { id: "vp1" } }],
      profiles: [{ data: null }],
    });
    const res = await POST(
      post({
        email: "jane@example.com",
        fullName: "Jane Doe",
        vehiclePlate: "N/A",
      })
    );
    expect(res.status).toBe(200);
    expect(fake.callsFor("vehicles")).toHaveLength(0);
  });

  it("accepts the invitation and creates an authorized visit when invitationId is given", async () => {
    const fake = db({
      visitor_profiles: [{ data: null }, { data: { id: "vp1" } }],
      profiles: [{ data: null }],
      invitations: [
        {
          data: {
            visit_code: "VF-ABCDE",
            resident_id: "r1",
            room: { id: "room1" },
          },
        },
      ],
    });
    const res = await POST(
      post({
        email: "jane@example.com",
        fullName: "Jane Doe",
        invitationId: "inv1",
      })
    );
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);

    const visitInsert = fake.callsFor("visits", "insert")[0];
    expect(visitInsert).toBeDefined();
    expect(visitInsert.args[0]).toMatchObject({
      invitation_id: "inv1",
      visit_code: "VF-ABCDE",
      visitor_id: "vp1",
      resident_id: "r1",
      room_id: "room1",
      status: "authorized",
    });

    const invitationUpdate = fake.callsFor("invitations", "update")[0];
    expect(invitationUpdate.args[0]).toMatchObject({ status: "accepted" });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.callsFor("notifications", "insert").length).toBeGreaterThan(0);
  });
});
