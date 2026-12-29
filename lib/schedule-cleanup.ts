import { reportError } from "@/lib/report-error";
const MINUTE_MS = 60 * 1000;

/** Runs a job a minute after the server starts, then again and again. */
function repeat(name: string, everyMs: number, job: () => Promise<unknown>) {
  async function run() {
    try {
      await job();
    } catch (error) {
      // The next run tries again; the site itself keeps working.
      reportError(`${name} job`, error);
    }
    setTimeout(run, everyMs).unref();
  }
  setTimeout(run, MINUTE_MS).unref();
}

export function scheduleCleanup() {
  repeat("cleanup", 60 * MINUTE_MS, async () => (await import("@/lib/cleanup")).runCleanup());
}

export function scheduleLateAlerts() {
  repeat("late visitors", 5 * MINUTE_MS, async () =>
    (await import("@/lib/curfew-alerts")).alertLateVisitors()
  );
  repeat("late deliveries", 5 * MINUTE_MS, async () =>
    (await import("@/lib/curfew-alerts")).alertLateDeliveries()
  );
}
