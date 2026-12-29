import { roomLabel } from "@/lib/room-label";
import type { Room } from "@/lib/types";

/** Room picker in which rooms where someone lives cannot be chosen. */
export default function RoomSelect({
  id,
  rooms,
  value,
  onChange,
  required,
}: {
  id: string;
  rooms: Room[];
  value: string;
  onChange: (roomId: string) => void;
  required?: boolean;
}) {
  const blocks = [...new Set(rooms.map((room) => room.block))].sort();
  return (
    <select
      id={id}
      value={value}
      required={required}
      onChange={(e) => onChange(e.target.value)}
      className="focus-ring w-full rounded-card border border-ink/15 bg-paper px-3 py-2 text-sm"
    >
      <option value="">Select a room…</option>
      {blocks.map((block) => (
        <optgroup key={block} label={`Block ${block}`}>
          {rooms
            .filter((room) => room.block === block)
            .map((room) => (
              <option key={room.id} value={room.id} disabled={room.is_occupied}>
                {roomLabel(room)} ({room.is_occupied ? "taken" : "free"})
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}
