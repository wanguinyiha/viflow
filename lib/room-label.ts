type RoomName = { room_number: string; block: string };

/** Room numbers may already start with their block: "A-04" in block A is "04". */
export function bareRoomNumber(block: string, roomNumber: string): string {
  const prefix = `${block}-`;
  return roomNumber.startsWith(prefix) ? roomNumber.slice(prefix.length) : roomNumber;
}

/** "Block A — Room 04" */
export function roomLabel({ block, room_number }: RoomName): string {
  return `Block ${block} — Room ${bareRoomNumber(block, room_number)}`;
}

const collator = new Intl.Collator("en", { numeric: true });

/** Orders rooms the way people count: 2 before 10, whatever way they are written. */
export function compareRooms(
  a: { block: string; roomNumber: string },
  b: { block: string; roomNumber: string }
): number {
  return (
    collator.compare(a.block, b.block) ||
    collator.compare(bareRoomNumber(a.block, a.roomNumber), bareRoomNumber(b.block, b.roomNumber))
  );
}
