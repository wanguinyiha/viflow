// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { scheduleCleanup } from "@/lib/schedule-cleanup";

const { runCleanup } = vi.hoisted(() => ({ runCleanup: vi.fn() }));
vi.mock("@/lib/cleanup", () => ({ runCleanup }));

const MINUTE = 60 * 1000;
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("cleans a minute after the start and then hourly, also after a failure", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  runCleanup.mockRejectedValueOnce(new Error("database is away"));

  scheduleCleanup();
  await vi.advanceTimersByTimeAsync(MINUTE - 1);
  expect(runCleanup).toHaveBeenCalledTimes(0);
  await vi.advanceTimersByTimeAsync(1);
  await vi.dynamicImportSettled();
  expect(runCleanup).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));

  await vi.advanceTimersByTimeAsync(60 * MINUTE);
  await vi.waitFor(() => expect(runCleanup).toHaveBeenCalledTimes(2));
});
