/**
 * Check-ins and check-outs a guard makes without a connection. They wait in
 * this browser and are sent in order once the server answers again.
 */
export type GateActionKind = "check_in" | "check_out";

export interface GateAction {
  id: string;
  /** Only the guard who did it sends it, so the records name the right person. */
  guardId: string;
  action: GateActionKind;
  visitId: string;
  /** No names: this stays on a device that several guards may share. */
  code: string;
  at: number;
  /** The guard compared the ID: this is not the person on the watchlist. */
  confirmedDifferent?: boolean;
}

const STORAGE_KEY = "viflow_gate_queue";
const CHANGED = "viflow-gate-queue";
/** Someone is standing at the gate; do not make them wait longer than this. */
const TIMEOUT_MS = 5000;

/** The queue as stored text; unchanged text means nothing changed. */
export function readQueueText(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

export function parseQueue(text: string): GateAction[] {
  try {
    const items: unknown = JSON.parse(text);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

const readQueue = () => parseQueue(readQueueText());

function writeQueue(queue: GateAction[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  window.dispatchEvent(new Event(CHANGED));
}

/** Calls back when the queue changes, in this tab or another one. */
export function onQueueChange(callback: () => void) {
  window.addEventListener(CHANGED, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener("storage", callback);
  };
}

/** What waiting actions already changed, by visit; the saved list cannot know. */
export function waitingStatuses(): Map<string, "checked_in" | "checked_out"> {
  return new Map(
    readQueue().map((item) => [
      item.visitId,
      item.action === "check_in" ? "checked_in" : "checked_out",
    ])
  );
}

function post(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

export type GateOutcome =
  | { kind: "saved" }
  | { kind: "waiting" }
  | { kind: "refused"; message: string };

/** Saves an action on the server, or on this device when the server is away. */
export async function recordGateAction(
  action: Omit<GateAction, "id" | "at">
): Promise<GateOutcome> {
  const at = Date.now();
  const waiting = waitingStatuses().get(action.visitId);
  // Pressed again before the first one was sent.
  if (waiting === (action.action === "check_in" ? "checked_in" : "checked_out")) {
    return { kind: "waiting" };
  }
  // An earlier action of this visit must arrive first.
  if (!waiting) {
    try {
      const res = await post("/api/guard/crud", {
        action: `${action.action}_visit`,
        visitId: action.visitId,
        confirmedDifferent: action.confirmedDifferent,
      });
      if (res.ok) return { kind: "saved" };
      if (res.status < 500) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        return { kind: "refused", message: body?.error ?? "The action was not saved." };
      }
    } catch {
      // No connection, or no answer in time. Should the server have saved it
      // after all, it recognises the second report as the same event.
    }
  }

  try {
    writeQueue([...readQueue(), { ...action, id: crypto.randomUUID(), at }]);
    return { kind: "waiting" };
  } catch {
    return { kind: "refused", message: "No connection, and this browser cannot save it. Write it down." };
  }
}

export interface SendReport {
  sent: number;
  refused: { code: string; action: GateActionKind; reason: string }[];
  /** Set when sending stopped because the guard has to log in again. */
  loggedOut: boolean;
}

let sending: Promise<SendReport> | null = null;

/** Sends this guard's waiting actions, oldest first; stops when offline. */
export function sendWaiting(guardId: string): Promise<SendReport> {
  sending ??= send(guardId).finally(() => {
    sending = null;
  });
  return sending;
}

async function send(guardId: string): Promise<SendReport> {
  const report: SendReport = { sent: 0, refused: [], loggedOut: false };
  for (const item of readQueue()) {
    if (item.guardId !== guardId) continue;
    try {
      const res = await post("/api/guard/offline-actions", {
        action: item.action,
        visitId: item.visitId,
        confirmedDifferent: item.confirmedDifferent,
        ageMs: Math.max(0, Date.now() - item.at),
      });
      if (res.status === 401 || res.status === 403) {
        report.loggedOut = true;
        break;
      }
      // A 400 will never succeed; anything else unexpected is worth a retry.
      if (!res.ok && res.status !== 400) break;
      const body = (await res.json()) as { result?: string; reason?: string; error?: string };
      if (body.result === "saved") {
        report.sent++;
      } else {
        const reason = body.reason ?? body.error ?? "It was refused";
        report.refused.push({ code: item.code, action: item.action, reason });
      }
      // Read again: the guard may have added something in the meantime.
      writeQueue(readQueue().filter((other) => other.id !== item.id));
    } catch {
      break;
    }
  }
  return report;
}
