// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { scheduleCleanup, scheduleLateAlerts } from "@/lib/schedule-cleanup";

const { runCleanup, alertLateVisitors, alertLateDeliveries } = vi.hoisted(() => ({
  runCleanup: vi.fn(),
  alertLateVisitors: vi.fn(),
  alertLateDeliveries: vi.fn(),
}));
vi.mock("@/lib/curfew-alerts", () => ({ alertLateVisitors, alertLateDeliveries }));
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

it("looks for late visitors and couriers every five minutes", async () => {
  scheduleLateAlerts();
  await vi.advanceTimersByTimeAsync(MINUTE);
  await vi.dynamicImportSettled();
  await vi.waitFor(() => expect(alertLateVisitors).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(alertLateDeliveries).toHaveBeenCalledTimes(1));
  await vi.advanceTimersByTimeAsync(5 * MINUTE);
  await vi.waitFor(() => expect(alertLateVisitors).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(alertLateDeliveries).toHaveBeenCalledTimes(2));
});
