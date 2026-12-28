type RoomName = { room_number: string; block: string };

/** "Block A — Room 04". Room numbers may already start with their block. */
export function roomLabel({ block, room_number }: RoomName): string {
  const prefix = `${block}-`;
  const number = room_number.startsWith(prefix) ? room_number.slice(prefix.length) : room_number;
  return `Block ${block} — Room ${number}`;
}
