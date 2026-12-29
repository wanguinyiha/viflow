import type { Instrumentation } from "next";

/** Next.js calls this once when a server starts. */
export async function register() {
  // Next.js drops this block from its Edge build only when written this way.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NODE_ENV === "production") {
      (await import("@/lib/check-config")).checkConfig();
      await (await import("@/lib/storage")).checkUploadFolder();
    }
    const { scheduleCleanup, scheduleDeliveryAlerts } = await import("@/lib/schedule-cleanup");
    scheduleCleanup();
    scheduleDeliveryAlerts();
  }
}

/** Errors that no page or route caught. Next.js already writes them to the log. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { alertOperator } = await import("@/lib/report-error");
    // The route, not the address: an address can hold the id of an invitation.
    await alertOperator(`${request.method} ${context.routePath}`, error);
  }
};
