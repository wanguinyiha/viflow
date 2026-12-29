"use client";

import { useCallback, useEffect, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import { fetchJson } from "@/lib/fetch-json";
import { formatTime } from "@/lib/hostel-time";
import { roomLabel } from "@/lib/room-label";
import { useRefresh } from "@/lib/use-refresh";

interface PersonInside {
  id: string;
  name: string;
  host_name: string;
  block: string;
  room_number: string;
  since: string;
}

const SHOWN = 8;

/** Which visitors and couriers are inside right now, newest first. */
export default function InsideBoard() {
  const [board, setBoard] = useState<{ people: PersonInside[]; at: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(() => {
    fetchJson<{ people: PersonInside[] }>("/api/admin/inside").then(
      ({ people }) => {
        setBoard({ people, at: Date.now() });
        setFailed(false);
      },
      () => setFailed(true)
    );
  }, []);
  useEffect(load, [load]);
  useRefresh(load, 30_000);

  return (
    <section aria-labelledby="inside-now" className="mt-6 rounded-card border border-ink/15 bg-paper-dim p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="inside-now" className="font-display text-xl text-ink">
          Inside now{board && <span className="text-ink/65"> · {board.people.length}</span>}
        </h2>
        <p role="status" className={`text-sm ${failed ? "text-danger" : "text-ink/65"}`}>
          {failed
            ? board
              ? `Could not be updated. This was right at ${formatTime(board.at)}.`
              : "Could not be loaded. Trying again soon."
            : board && `Updated at ${formatTime(board.at)}, every 30 seconds`}
        </p>
      </div>

      {!board ? (
        !failed && <div className="mt-4 h-24 animate-pulse rounded-card bg-ink/5" />
      ) : board.people.length === 0 ? (
        <div className="mt-4">
          <EmptyState compact title="Nobody inside" description="Visitors and couriers appear here when they check in." />
        </div>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(showAll ? board.people : board.people.slice(0, SHOWN)).map((person) => (
            <li key={person.id} className="rounded-card border border-ink/10 bg-paper p-3">
              <p className="font-medium text-ink">{person.name}</p>
              <p className="text-sm text-ink/70">
                {roomLabel(person)} · {person.host_name}
              </p>
              <p className="text-sm text-ink/65">Since {formatTime(person.since)}</p>
            </li>
          ))}
        </ul>
      )}
      {board && board.people.length > SHOWN && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          className="focus-ring mt-4 rounded-sm text-sm text-azure-dark hover:underline"
        >
          {showAll ? "Show fewer" : `Show all ${board.people.length}`}
        </button>
      )}
    </section>
  );
}
