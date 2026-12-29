"use client";

import { useState } from "react";
import Modal from "@/components/ui/Modal";
import { showToast } from "@/components/ui/Toast";
import { ROOM_CSV_EXAMPLE, type ImportError } from "@/lib/room-import";
import { roomLabel } from "@/lib/room-label";

interface Preview {
  added: { line: number; block: string; room_number: string; floor: number; capacity: number }[];
  skipped: number;
  errors: ImportError[];
}

const count = (n: number) => `${n} ${n === 1 ? "room" : "rooms"}`;

/** Adds many rooms from a CSV file, after showing what the file would do. */
export default function RoomImport({ onImported }: { onImported: () => void }) {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(text: string, save: boolean): Promise<Preview | null> {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/rooms/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: text, save }),
      });
      const body = (await res.json()) as Preview & { error?: string };
      if (res.ok) return body;
      showToast(body.error ?? "The file could not be read.", "error");
    } catch {
      showToast("The server could not be reached. Please try again.", "error");
    } finally {
      setBusy(false);
    }
    return null;
  }

  async function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setPreview(null);
    if (!file) return;
    const text = await file.text();
    setCsv(text);
    setPreview(await send(text, false));
  }

  async function save() {
    const saved = await send(csv, true);
    if (!saved) return;
    showToast(`${count(saved.added.length)} added`, "success");
    close();
    onImported();
  }

  function close() {
    setOpen(false);
    setPreview(null);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="focus-ring rounded-card bg-azure px-4 py-2 text-sm font-medium text-on-navy hover:bg-azure-strong"
      >
        Import rooms
      </button>

      <Modal open={open} onClose={close} title="Import rooms" wide>
        {open && (
          <div className="space-y-4 text-sm text-ink">
            <p className="text-ink/70">
              Choose a CSV file with the columns block, room_number, floor and capacity. The ground
              floor is 1. Leave the capacity empty for 4 places.{" "}
              <a
                href={`data:text/csv;charset=utf-8,${encodeURIComponent(ROOM_CSV_EXAMPLE)}`}
                download="rooms-example.csv"
                className="font-medium text-ink underline underline-offset-2"
              >
                Download an example
              </a>
            </p>
            <div>
              <label htmlFor="rooms-file" className="mb-1 block font-medium">
                CSV file
              </label>
              <input
                id="rooms-file"
                type="file"
                accept=".csv,text/csv"
                onChange={choose}
                disabled={busy}
                className="focus-ring w-full rounded-card border border-ink/15 bg-paper px-3 py-2"
              />
            </div>

            {preview && (
              <div role="status" className="space-y-3">
                {preview.errors.length > 0 ? (
                  <>
                    <p className="font-medium text-red-700">
                      Nothing can be added until these lines are fixed:
                    </p>
                    <ul className="max-h-56 space-y-1 overflow-y-auto text-red-700">
                      {preview.errors.map((error) => (
                        <li key={error.line}>
                          Line {error.line}: {error.message}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <p className="font-medium">
                      {count(preview.added.length)} will be added
                      {preview.skipped > 0 &&
                        `. ${count(preview.skipped)} ${preview.skipped === 1 ? "is" : "are"} already here and will not change`}
                      .
                    </p>
                    <ul className="max-h-56 divide-y divide-ink/10 overflow-y-auto">
                      {preview.added.map((room) => (
                        <li key={room.line} className="flex justify-between gap-3 py-1.5">
                          <span>{roomLabel(room)}</span>
                          <span className="text-ink/65">
                            Floor {room.floor}, {room.capacity}{" "}
                            {room.capacity === 1 ? "place" : "places"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={close}
                className="focus-ring rounded-card border border-ink/15 px-4 py-2 font-medium hover:bg-ink/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={busy || !preview || preview.errors.length > 0 || preview.added.length === 0}
                className="focus-ring rounded-card bg-azure px-4 py-2 font-medium text-on-navy hover:bg-azure-strong disabled:opacity-50"
              >
                {busy ? "Working…" : "Add rooms"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
