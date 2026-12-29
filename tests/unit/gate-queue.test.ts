// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseQueue,
  readQueueText,
  recordGateAction,
  sendWaiting,
  waitingStatuses,
} from "@/lib/gate-queue";

const fetchMock = vi.fn();
const store = new Map<string, string>();
const answer = (status: number, body: unknown = {}) => Response.json(body, { status });
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
const bodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));

const act = (action: "check_in" | "check_out", visitId = "v1", guardId = "g1") =>
  recordGateAction({ action, visitId, guardId, code: `VF-${visitId}` });
const waiting = () => parseQueue(readQueueText()).map((i) => `${i.visitId}:${i.action}`);

beforeEach(() => {
  store.clear();
  fetchMock.mockReset().mockImplementation(offline);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});
afterEach(() => vi.useRealTimers());

describe("recording an action", () => {
  it("keeps nothing on the device when the server saved it", async () => {
    fetchMock.mockResolvedValue(answer(200));
    expect(await act("check_in")).toEqual({ kind: "saved" });
    expect(bodies()).toEqual([{ action: "check_in_visit", visitId: "v1" }]);
    expect(waiting()).toEqual([]);
  });

  it("passes on a refusal, which waiting would not change", async () => {
    fetchMock.mockResolvedValue(answer(409, { error: "This visit has expired" }));
    expect(await act("check_in")).toEqual({ kind: "refused", message: "This visit has expired" });
    expect(waiting()).toEqual([]);
  });

  it.each([
    ["there is no connection", offline],
    ["the server is broken", async () => answer(500)],
  ])("waits on the device when %s", async (_, reply) => {
    fetchMock.mockImplementation(reply);
    expect(await act("check_in")).toEqual({ kind: "waiting" });
    expect(waitingStatuses()).toEqual(new Map([["v1", "checked_in"]]));
  });

  it("keeps the order: a check-out never overtakes its waiting check-in", async () => {
    await act("check_in");
    fetchMock.mockClear();
    expect(await act("check_out")).toEqual({ kind: "waiting" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(waiting()).toEqual(["v1:check_in", "v1:check_out"]);
  });

  it("ignores a second press", async () => {
    await act("check_in");
    await act("check_in");
    expect(waiting()).toEqual(["v1:check_in"]);
  });

  it("says so when the browser cannot save anything", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect((await act("check_in")).kind).toBe("refused");
  });
});

describe("sending what waited", () => {
  it("sends in order with the age of each action, and only this guard's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await act("check_in");
    await act("check_in", "other", "g2");
    vi.setSystemTime(Date.now() + 60_000);
    await act("check_out");
    vi.setSystemTime(Date.now() + 5_000);

    fetchMock.mockReset().mockImplementation(async () => answer(200, { result: "saved" }));
    expect(await sendWaiting("g1")).toEqual({ sent: 2, refused: [], loggedOut: false });
    expect(bodies()).toEqual([
      { action: "check_in", visitId: "v1", ageMs: 65_000 },
      { action: "check_out", visitId: "v1", ageMs: 5_000 },
    ]);
    expect(waiting()).toEqual(["other:check_in"]);
  });

  it("removes and reports what the server refused, then goes on", async () => {
    await act("check_in", "v1");
    await act("check_in", "v2");
    fetchMock
      .mockReset()
      .mockResolvedValueOnce(answer(200, { result: "refused", reason: "Cancelled" }))
      .mockResolvedValueOnce(answer(200, { result: "saved" }));
    const report = await sendWaiting("g1");
    expect(report).toMatchObject({ sent: 1, refused: [{ code: "VF-v1", reason: "Cancelled" }] });
    expect(waiting()).toEqual([]);
  });

  it.each([
    ["the connection is gone again", offline, false],
    ["the server fails", async () => answer(503), false],
    ["the session has ended", async () => answer(401), true],
  ])("loses nothing when %s", async (_, reply, loggedOut) => {
    await act("check_in", "v1");
    await act("check_in", "v2");
    fetchMock.mockReset().mockImplementation(reply);
    expect(await sendWaiting("g1")).toEqual({ sent: 0, refused: [], loggedOut });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(waiting()).toEqual(["v1:check_in", "v2:check_in"]);
  });

  it("sends once when asked twice at the same time", async () => {
    await act("check_in");
    fetchMock.mockReset().mockImplementation(async () => answer(200, { result: "saved" }));
    await Promise.all([sendWaiting("g1"), sendWaiting("g1")]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

it("survives damaged storage", () => {
  expect([parseQueue("{"), parseQueue('{"a":1}')]).toEqual([[], []]);
});
