"use client";

import { useCallback, useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import RoomImport from "@/components/RoomImport";
import { useAuth } from "@/lib/context/AuthContext";
import { fetchJson } from "@/lib/fetch-json";
import { roomLabel } from "@/lib/room-label";
import { useLoadError } from "@/lib/use-load-error";
import SlideOver from "@/components/ui/SlideOver";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { showToast } from "@/components/ui/Toast";
import type { Room } from "@/lib/types";

function hasSpace(room: Room) {
  return room.resident_profiles.length < room.capacity;
}

function occupancy(room: Room) {
  if (!hasSpace(room)) return "Full";
  return `${room.resident_profiles.length} of ${room.capacity}`;
}

function CapacityForm({ room, onSaved }: { room: Room; onSaved: () => void }) {
  const [capacity, setCapacity] = useState(String(room.capacity));
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/crud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_room_capacity", roomId: room.id, capacity: Number(capacity) }),
      });
      if (res.ok) {
        showToast("Room updated", "success");
        onSaved();
        return;
      }
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      showToast(data?.error ?? "The room could not be updated.", "error");
    } catch {
      showToast("No connection. The room was not updated.", "error");
    }
    setSaving(false);
  }

  return (
    <form onSubmit={save} className="flex items-end gap-3">
      <div>
        <label htmlFor="room-capacity" className="mb-1 block text-sm font-medium text-ink">Places in this room</label>
        <input id="room-capacity" type="number" min={1} max={50} required value={capacity} onChange={(e) => setCapacity(e.target.value)}
          className="focus-ring w-24 rounded-card border border-ink/15 bg-paper px-3 py-2 text-sm" />
      </div>
      <button type="submit" disabled={saving || Number(capacity) === room.capacity}
        className="focus-ring rounded-card bg-azure px-4 py-2 text-sm font-medium text-on-navy hover:bg-azure-strong disabled:opacity-50">
        {saving ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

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
    const matchStatus = !statusFilter || (statusFilter === "space" ? hasSpace(r) : statusFilter === "full" ? !hasSpace(r) : r.resident_profiles.length === 0);
    const matchSearch = !search || roomLabel(r).replace(" —", "").toLowerCase().includes(search.toLowerCase()) ||
      r.resident_profiles.some((p) => p.profile?.full_name.toLowerCase().includes(search.toLowerCase()));
    return matchBlock && matchStatus && matchSearch;
  });

  const blocks = [...new Set(rooms.map((r) => r.block))];
  const living = rooms.reduce((sum, r) => sum + r.resident_profiles.length, 0);
  const places = rooms.reduce((sum, r) => sum + r.capacity, 0);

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
          <p className="mt-1 text-sm text-ink/65">{rooms.length} rooms &middot; {living} of {places} places taken</p>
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
          <option value="space">Has space</option>
          <option value="full">Full</option>
          <option value="empty">Empty</option>
        </select>
      </div>

      {/* Room Grid */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {filtered.map((room) => (
          <button
            key={room.id}
            onClick={() => setSelectedRoom(room)}
            className={`focus-ring rounded-card border p-4 text-left transition-colors hover:border-ink/25 ${
              room.is_occupied ? "border-sage/30 bg-sage/5" : "border-ink/15 bg-paper-dim"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-lg font-medium text-ink">{roomLabel(room)}</span>
              <span className={`text-xs font-medium ${room.is_occupied ? "text-sage-dim" : "text-ink/65"}`}>
                {occupancy(room)}
              </span>
            </div>
            {room.resident_profiles.length > 0 ? (
              <p className="mt-2 text-sm text-ink/65">
                {room.resident_profiles.map((r) => r.profile?.full_name ?? "Unknown").join(", ")}
              </p>
            ) : (
              <p className="mt-2 text-sm text-ink/65 italic">No residents</p>
            )}
          </button>
        ))}
      </div>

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

            <CapacityForm key={selectedRoom.id} room={selectedRoom} onSaved={() => { setSelectedRoom(null); loadRooms(); }} />

            <div className="rounded-card border border-ink/10 p-4">
              <p className="text-xs text-ink/65">Residents</p>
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
              {hasSpace(selectedRoom) && (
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
