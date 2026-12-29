/**
 * Tells the operator that something broke. Everything goes to the server log;
 * with ERROR_WEBHOOK_URL set (a Slack or Discord webhook) a short message goes
 * there too. It says where and what kind, never the error text: a database
 * error can quote a visitor's name or ID number.
 */
const QUIET_MS = 10 * 60 * 1000;
const sent = new Map<string, { at: number; more: number }>();

function kindOf(error: unknown): string {
  // Drizzle wraps the database error, which has the useful code.
  const cause = error instanceof Error && error.cause ? error.cause : error;
  const { name, code } = Object(cause) as { name?: unknown; code?: unknown };
  return [name, code].filter((part) => typeof part === "string").join(" ") || "Error";
}

/** Sends one message per place and kind in ten minutes, with a count of the rest. */
export async function alertOperator(where: string, error: unknown, now = Date.now()): Promise<void> {
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  const what = `${where}: ${kindOf(error)}`;
  const last = sent.get(what);
  if (last && now - last.at < QUIET_MS) {
    last.more++;
    return;
  }
  sent.set(what, { at: now, more: 0 });
  const text = `ViFlow error in ${what}${last?.more ? ` (and ${last.more} more since the last message)` : ""}`;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Slack reads "text", Discord reads "content".
      body: JSON.stringify({ text, content: text }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // The log below has it; a broken webhook must not break anything else.
    console.error("The error webhook could not be reached.");
  }
}

/** For errors a route catches itself. Never waits and never throws. */
export function reportError(where: string, error: unknown): void {
  console.error(`${where}:`, error);
  void alertOperator(where, error);
}
