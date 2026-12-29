// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { scheduleCleanup, scheduleDeliveryAlerts } from "@/lib/schedule-cleanup";

const { runCleanup, alertLateDeliveries } = vi.hoisted(() => ({
  runCleanup: vi.fn(),
  alertLateDeliveries: vi.fn(),
}));
vi.mock("@/lib/delivery-alerts", () => ({ alertLateDeliveries }));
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

it("looks for late couriers every five minutes", async () => {
  scheduleDeliveryAlerts();
  await vi.advanceTimersByTimeAsync(MINUTE);
  await vi.dynamicImportSettled();
  await vi.waitFor(() => expect(alertLateDeliveries).toHaveBeenCalledTimes(1));
  await vi.advanceTimersByTimeAsync(5 * MINUTE);
  await vi.waitFor(() => expect(alertLateDeliveries).toHaveBeenCalledTimes(2));
});
