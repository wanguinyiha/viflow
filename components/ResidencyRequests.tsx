"use client";

import { useCallback, useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import { showToast } from "@/components/ui/Toast";
import { fetchJson } from "@/lib/fetch-json";
import type { Room } from "@/lib/types";

interface ResidencyRequest {
  id: string;
  full_name: string;
  email: string;
  room_note: string;
  student_number: string | null;
  created_at: string;
}

type Decision = { request: ResidencyRequest; kind: "approve" | "reject" };

function roomLabel(room: Room) {
  return `Block ${room.block} — Room ${room.room_number.replace(/^[AB]-/, "")}`;
}

/** Self-registered residents waiting for this admin; hidden when there are none. */
export default function ResidencyRequests({ onApproved }: { onApproved: () => void }) {
  const [requests, setRequests] = useState<ResidencyRequest[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [roomId, setRoomId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [waiting, all] = await Promise.all([
          fetchJson<{ requests: ResidencyRequest[] }>("/api/admin/residency-requests"),
          fetchJson<{ rooms: Room[] }>("/api/admin/data?type=rooms"),
        ]);
        if (cancelled) return;
        setRequests(waiting.requests);
        setRooms(all.rooms);
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function open(request: ResidencyRequest, kind: Decision["kind"]) {
    setRoomId("");
    setNote("");
    setDecision({ request, kind });
  }

  async function save() {
    if (!decision) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/residency-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: decision.request.id,
          decision: decision.kind,
          ...(decision.kind === "approve" ? { roomId } : { note }),
        }),
      });
      if (res.ok) {
        showToast(decision.kind === "approve" ? "Resident approved" : "Request rejected", "success");
        setDecision(null);
        if (decision.kind === "approve") onApproved();
      } else {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        showToast(body?.error ?? "The decision could not be saved.", "error");
      }
      reload();
    } catch {
      showToast("No connection. The decision was not saved.", "error");
    }
    setSaving(false);
  }

  if (failed) {
    return (
      <p role="alert" className="mt-6 text-sm text-red-700">
        Could not load the residents waiting for approval.{" "}
        <button type="button" onClick={reload} className="underline">Try again</button>
      </p>
    );
  }
  if (requests.length === 0) return null;

  return (
    <section className="mt-6 rounded-card border border-azure/30 bg-azure/5 p-4">
      <h2 className="font-display text-lg text-ink">Waiting for approval ({requests.length})</h2>
      <ul className="mt-3 divide-y divide-ink/10">
        {requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="text-sm font-medium text-ink">{r.full_name}</p>
              <p className="text-xs text-ink/60">{r.email}</p>
              <p className="mt-1 text-xs text-ink/60">
                Says they live in: <span className="font-medium text-ink">{r.room_note}</span>
                {r.student_number && <> · Student {r.student_number}</>}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => open(r, "reject")} className="focus-ring rounded-card border border-ink/15 px-3 py-1.5 text-xs font-medium text-ink hover:bg-ink/5">
                Reject
              </button>
              <button type="button" onClick={() => open(r, "approve")} className="focus-ring rounded-card bg-navy px-3 py-1.5 text-xs font-medium text-on-navy hover:bg-navy-light">
                Approve
              </button>
            </div>
          </li>
        ))}
      </ul>

      <Modal
        open={!!decision}
        onClose={() => setDecision(null)}
        title={decision?.kind === "approve" ? "Approve resident" : "Reject request"}
      >
        {decision && (
          <div className="space-y-4">
            {decision.kind === "approve" ? (
              <div>
                <label htmlFor="approve-room" className="mb-1 block text-sm font-medium text-ink">
                  Room for {decision.request.full_name}
                </label>
                <p className="mb-2 text-xs text-ink/60">They wrote: {decision.request.room_note}</p>
                <select id="approve-room" value={roomId} onChange={(e) => setRoomId(e.target.value)} className="focus-ring w-full rounded-card border border-ink/15 bg-paper px-3 py-2 text-sm">
                  <option value="">Select a room…</option>
                  {rooms.map((room) => (
                    <option key={room.id} value={room.id} disabled={room.is_occupied}>
                      {roomLabel(room)}{room.is_occupied ? " (Occupied)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="reject-note" className="mb-1 block text-sm font-medium text-ink">
                  Reason (optional, shown to {decision.request.full_name})
                </label>
                <input id="reject-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="focus-ring w-full rounded-card border border-ink/15 bg-paper px-3 py-2 text-sm" />
              </div>
            )}
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setDecision(null)} className="focus-ring rounded-card border border-ink/15 px-4 py-2 text-sm font-medium text-ink hover:bg-ink/5">
                Cancel
              </button>
              <button type="button" onClick={save} disabled={saving || (decision.kind === "approve" && !roomId)} className="focus-ring rounded-card bg-navy px-4 py-2 text-sm font-medium text-on-navy hover:bg-navy-light disabled:opacity-50">
                {saving ? "Saving…" : decision.kind === "approve" ? "Approve and assign room" : "Reject request"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
