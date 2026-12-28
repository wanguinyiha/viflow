"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { showToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/context/AuthContext";
import {
  onQueueChange,
  parseQueue,
  readQueueText,
  sendWaiting,
  type SendReport,
} from "@/lib/gate-queue";

const RETRY_MS = 30 * 1000;

/**
 * On every guard page: sends what was saved on this device as soon as it can,
 * and says so while something is waiting or was refused.
 */
export default function WaitingActions() {
  const { user } = useAuth();
  const guardId = user?.id;
  const text = useSyncExternalStore(onQueueChange, readQueueText, () => "[]");
  const count = parseQueue(text).filter((item) => item.guardId === guardId).length;
  const [refused, setRefused] = useState<SendReport["refused"]>([]);
  const [loggedOut, setLoggedOut] = useState(false);
  const [sending, setSending] = useState(false);

  const send = useCallback(async () => {
    if (!guardId) return;
    const report = await sendWaiting(guardId);
    setLoggedOut(report.loggedOut);
    if (report.refused.length > 0) setRefused((before) => [...before, ...report.refused]);
    if (report.sent > 0) {
      showToast(report.sent === 1 ? "1 saved action was sent." : `${report.sent} saved actions were sent.`, "success");
    }
  }, [guardId]);

  const waiting = count > 0;
  useEffect(() => {
    if (!waiting) return;
    async function sendQuietly() {
      await send();
    }
    sendQuietly();
    const timer = setInterval(sendQuietly, RETRY_MS);
    window.addEventListener("online", sendQuietly);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", sendQuietly);
    };
  }, [waiting, send]);

  async function sendNow() {
    setSending(true);
    await send();
    setSending(false);
  }

  if (!waiting && refused.length === 0) return null;
  return (
    <section
      aria-label="Actions saved on this device"
      className="fixed inset-x-4 top-4 z-40 mx-auto max-w-md rounded-card border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 shadow-lg"
    >
      {waiting && (
        <div className="flex items-center justify-between gap-3">
          <p>
            {count === 1 ? "1 action is" : `${count} actions are`} saved on this device.{" "}
            {loggedOut
              ? "Log in again to send them."
              : "They are sent when the connection is back."}
          </p>
          <button
            type="button"
            onClick={sendNow}
            disabled={sending}
            className="focus-ring shrink-0 rounded-card border border-amber-400 px-3 py-1.5 font-medium hover:bg-amber-100 disabled:opacity-60"
          >
            {sending ? "Sending…" : "Send now"}
          </button>
        </div>
      )}
      {refused.length > 0 && (
        <div role="alert" className={waiting ? "mt-3 border-t border-amber-300 pt-3" : ""}>
          <p className="font-medium">Not saved. The administrators have been told:</p>
          <ul className="mt-1 space-y-1">
            {refused.map((item, i) => (
              <li key={i}>
                {item.action === "check_in" ? "Check-in" : "Check-out"} {item.code}: {item.reason}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setRefused([])}
            className="focus-ring mt-2 font-medium underline underline-offset-2"
          >
            Close
          </button>
        </div>
      )}
    </section>
  );
}
