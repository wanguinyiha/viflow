"use client";

import { useCallback, useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import RoomImport from "@/components/RoomImport";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { bareRoomNumber, roomLabel } from "@/lib/room-label";
import { useLoadError } from "@/lib/use-load-error";
import SlideOver from "@/components/ui/SlideOver";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { showToast } from "@/components/ui/Toast";
import type { Room } from "@/lib/types";

const occupancy = (room: Room) => (room.is_occupied ? "Taken" : "Free");

export default function RoomsPage() {
  const { user: profile, loading: authLoading } = useAuth();
  const showLoadError = useLoadError();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [blockFilter, setBlockFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Room | null>(null);

  // The list stays on screen while it is refreshed after a change.
  const loadRooms = useCallback(async () => {
    try {
      setRooms((await fetchJson<{ rooms: Room[] }>("/api/admin/data?type=rooms")).rooms);
      setLoading(false);
    } catch (error) {
      showLoadError(error);
    }
  }, [showLoadError]);

  useEffect(() => {
    if (authLoading || !profile) return;
    async function loadInitialRooms() {
      await loadRooms();
    }
    loadInitialRooms();
  }, [authLoading, profile, loadRooms]);

  async function handleUnassign(residentProfileId: string) {
    try {
      const res = await fetch("/api/admin/crud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unassign_room", residentProfileId }),
      });
      const data = await res.json();
      if (data.error) { showToast(data.error, "error"); return; }
      showToast("Resident removed from room", "success");
      setSelectedRoom(null);
      loadRooms();
    } catch { showToast("Failed", "error"); }
  }

  async function handleDelete(room: Room) {
    try {
      const res = await fetch("/api/admin/crud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_room", roomId: room.id }),
      });
      const data = await res.json();
      if (data.error) { showToast(data.error, "error"); return; }
      showToast("Room deleted", "success");
      setSelectedRoom(null);
      loadRooms();
    } catch { showToast("Failed", "error"); }
  }

  const filtered = rooms.filter((r) => {
    const matchBlock = !blockFilter || r.block === blockFilter;
    const matchStatus = !statusFilter || r.is_occupied === (statusFilter === "taken");
    const matchSearch = !search || roomLabel(r).replace(" —", "").toLowerCase().includes(search.toLowerCase()) ||
      r.resident_profiles.some((p) => p.profile?.full_name.toLowerCase().includes(search.toLowerCase()));
    return matchBlock && matchStatus && matchSearch;
  });

  const blocks = [...new Set(rooms.map((r) => r.block))];
  const taken = rooms.filter((r) => r.is_occupied).length;

  if (authLoading || loading || !profile) {
    return (
      <DashboardShell role="admin" roleLabel="Administrator" personName="Loading…">
        <div className="space-y-3">{[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-14 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />)}</div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell role="admin" roleLabel="Administrator" personName={profile.full_name}>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-3xl italic text-ink">Rooms</h1>
          <p className="mt-1 text-sm text-ink/65">{rooms.length} rooms &middot; {taken} taken, {rooms.length - taken} free</p>
        </div>
        <RoomImport onImported={loadRooms} />
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <input type="text" placeholder="Search rooms or residents…" value={search} onChange={(e) => setSearch(e.target.value)}
          className="focus-ring rounded-card border border-ink/15 bg-paper px-4 py-2 text-sm text-ink placeholder:text-ink/65 w-64" />
        <select aria-label="Filter by block" value={blockFilter} onChange={(e) => setBlockFilter(e.target.value)}
          className="focus-ring rounded-card border border-ink/15 bg-paper px-4 py-2 text-sm">
          <option value="">All blocks</option>
          {blocks.map((b) => <option key={b} value={b}>Block {b}</option>)}
        </select>
        <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
          className="focus-ring rounded-card border border-ink/15 bg-paper px-4 py-2 text-sm">
          <option value="">All rooms</option>
          <option value="free">Free</option>
          <option value="taken">Taken</option>
        </select>
      </div>

      {blocks.map((block) => {
        const inBlock = filtered.filter((room) => room.block === block);
        if (inBlock.length === 0) return null;
        return (
          <section key={block} aria-labelledby={`block-${block}`} className="mt-8">
            <h2 id={`block-${block}`} className="font-display text-xl text-ink">Block {block}</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {inBlock.map((room) => (
                <button
                  key={room.id}
                  onClick={() => setSelectedRoom(room)}
                  className={`focus-ring rounded-card border p-4 text-left transition-colors hover:border-ink/25 ${
                    room.is_occupied ? "border-sage/30 bg-sage/5" : "border-ink/15 bg-paper-dim"
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-mono text-lg font-medium text-ink">Room {bareRoomNumber(room.block, room.room_number)}</span>
                    <span className={`text-xs font-medium ${room.is_occupied ? "text-sage-dim" : "text-ink/65"}`}>
                      {occupancy(room)}
                    </span>
                  </span>
                  {room.resident_profiles.length > 0 && (
                    <span className="mt-2 block text-sm text-ink/65">
                      {room.resident_profiles.map((r) => r.profile?.full_name ?? "Unknown").join(", ")}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>
        );
      })}

      {filtered.length === 0 && (
        <p className="mt-8 text-center text-ink/65">No rooms found.</p>
      )}

      {/* Detail SlideOver */}
      <SlideOver open={!!selectedRoom} onClose={() => setSelectedRoom(null)} title={selectedRoom ? roomLabel(selectedRoom) : ""}>
        {selectedRoom && (
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div><dt className="text-ink/65">Block</dt><dd className="font-medium text-ink">Block {selectedRoom.block}</dd></div>
              <div><dt className="text-ink/65">Room</dt><dd className="font-mono font-medium text-ink">{selectedRoom.room_number}</dd></div>
              <div><dt className="text-ink/65">Floor</dt><dd className="text-ink">{selectedRoom.floor}</dd></div>
              <div><dt className="text-ink/65">Status</dt><dd>
                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${selectedRoom.is_occupied ? "bg-sage/20 text-ink" : "bg-ink/10 text-ink/65"}`}>
                  {occupancy(selectedRoom)}
                </span>
              </dd></div>
            </dl>

            <div className="rounded-card border border-ink/10 p-4">
              <p className="text-xs text-ink/65">Resident</p>
              {selectedRoom.resident_profiles.length === 0 && (
                <p className="mt-1 text-sm text-ink/65">Nobody lives here yet.</p>
              )}
              <ul className="divide-y divide-ink/10">
                {selectedRoom.resident_profiles.map((resident) => (
                  <li key={resident.id} className="flex items-start justify-between gap-3 py-3">
                    <div>
                      <p className="font-medium text-ink">{resident.profile?.full_name ?? "Unknown"}</p>
                      <p className="text-sm text-ink/65">{resident.profile?.email}</p>
                      {resident.student_number && (
                        <p className="text-sm text-ink/65">Student #{resident.student_number}</p>
                      )}
                      {resident.status !== "active" && (
                        <p className="text-xs text-ink/65">Status: {resident.status.replace(/_/g, " ")}</p>
                      )}
                    </div>
                    <button onClick={() => handleUnassign(resident.id)} className="text-xs text-danger hover:underline">Remove from room</button>
                  </li>
                ))}
              </ul>
              {!selectedRoom.is_occupied && (
                <a href="/dashboard/admin/residents" className="mt-2 inline-block text-sm font-medium text-ink underline underline-offset-2 hover:text-ink/80">
                  Add a resident from the Residents page
                </a>
              )}
            </div>

            <div className="border-t border-ink/10 pt-4">
              <button onClick={() => setDeleteTarget(selectedRoom)} className="text-xs text-danger hover:underline">Delete room</button>
            </div>
          </div>
        )}
      </SlideOver>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => { if (deleteTarget) handleDelete(deleteTarget); setDeleteTarget(null); }}
        title="Delete Room"
        message={`Delete ${deleteTarget ? roomLabel(deleteTarget) : ""}? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
      />
    </DashboardShell>
  );
}
