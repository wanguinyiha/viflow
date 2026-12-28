import { roomLabel } from "@/lib/room-label";
import type { Room } from "@/lib/types";

/** Room picker that shows how many places are taken and disables full rooms. */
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
            .map((room) => {
              const taken = room.resident_profiles.length;
              const full = taken >= room.capacity;
              return (
                <option key={room.id} value={room.id} disabled={full}>
                  {roomLabel(room)} ({full ? "full" : `${taken} of ${room.capacity} taken`})
                </option>
              );
            })}
        </optgroup>
      ))}
    </select>
  );
}
