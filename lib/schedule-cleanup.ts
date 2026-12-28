const FIRST_RUN_MS = 60 * 1000;
const INTERVAL_MS = 60 * 60 * 1000;

async function clean() {
  try {
    const { runCleanup } = await import("@/lib/cleanup");
    await runCleanup();
  } catch (error) {
    // The next run tries again; the site itself keeps working.
    console.error("[cleanup] failed:", error);
  }
  setTimeout(clean, INTERVAL_MS).unref();
}

/** Runs the housekeeping soon after the server starts, then every hour. */
export function scheduleCleanup() {
  setTimeout(clean, FIRST_RUN_MS).unref();
}
