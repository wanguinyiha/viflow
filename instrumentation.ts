/** Next.js calls this once when a server starts. */
export async function register() {
  // Next.js drops this block from its Edge build only when written this way.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { scheduleCleanup, scheduleLateAlerts } = await import("@/lib/schedule-cleanup");
    scheduleCleanup();
    scheduleLateAlerts();
  }
}
