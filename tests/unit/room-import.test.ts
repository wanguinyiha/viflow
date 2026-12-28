import { describe, expect, it } from "vitest";
import { MAX_IMPORT_ROOMS, parseRoomsCsv, ROOM_CSV_EXAMPLE, roomKey } from "@/lib/room-import";
import { compareRooms } from "@/lib/room-label";

const HEADER = "block,room_number,floor,capacity\n";
const errorsOf = (csv: string) => parseRoomsCsv(csv).errors;

describe("reading a room list", () => {
  it("reads the example the page offers", () => {
    expect(parseRoomsCsv(ROOM_CSV_EXAMPLE)).toEqual({
      rooms: [
        { line: 2, block: "A", roomNumber: "01", floor: 1, capacity: 4 },
        { line: 3, block: "A", roomNumber: "02", floor: 1, capacity: 2 },
      ],
      errors: [],
    });
  });

  it.each([
    ["semicolons, a byte order mark and Windows lines", "\uFEFFBlock;Room Number;Floor\r\nb;7;2\r\n"],
    ["tabs and another column order", "floor\troom\tblock\n2\t7\tb"],
    ["quotes, blank lines and unknown columns", '"Block","Notes","Room","Floor"\n\n"b","sea, ""view""\nwindow","7","2"\n,,,\n'],
  ])("understands %s", (_, csv) => {
    const { rooms, errors } = parseRoomsCsv(csv);
    expect(errors).toEqual([]);
    expect(rooms).toMatchObject([{ block: "B", roomNumber: "7", floor: 2, capacity: 4 }]);
  });

  it("names the line and the problem", () => {
    const { rooms, errors } = parseRoomsCsv(
      `${HEADER}A,01,1,4\n,02,1,4\nA,03,first,4\nA,04,0,0\nA,05,1.5,99\nA,<b>,1,1\n`
    );
    expect(rooms).toHaveLength(1);
    expect(errors).toEqual([
      { line: 3, message: "Block is missing" },
      { line: 4, message: "Floor must be a whole number" },
      { line: 5, message: "Floor must be from 1 to 100. Capacity must be from 1 to 50" },
      { line: 6, message: "Floor must be a whole number. Capacity must be from 1 to 50" },
      { line: 7, message: "Room number may only contain letters, numbers, spaces and . / -" },
    ]);
  });

  it("counts lines correctly after a cell that spans two", () => {
    expect(errorsOf('block,room,floor,notes\nA,1,1,"two\nlines"\nA,2,x,\n')[0].line).toBe(4);
  });

  it("finds the same room written differently", () => {
    expect(errorsOf(`${HEADER}A,04,1,4\na,A-04,1,4\nA,4,1,4\nB,04,1,4\n`)).toEqual([
      { line: 3, message: "This room is already on line 2" },
      { line: 4, message: "This room is already on line 2" },
    ]);
    expect(roomKey({ block: "A", roomNumber: "A-10" })).not.toBe(roomKey({ block: "A", roomNumber: "1" }));
  });

  it.each([
    ["", "The file is empty"],
    [HEADER, "The file has no rooms"],
    ["A,01,1,4\n", "The first line must name the columns. Missing: block, room_number, floor"],
    [HEADER + "A,1,1,1\n".repeat(MAX_IMPORT_ROOMS + 1), "A file can hold up to 1000 rooms. This one has 1001."],
  ])("refuses a file it cannot use (%#)", (csv, message) => {
    expect(errorsOf(csv)).toEqual([{ line: 1, message }]);
  });
});

it("sorts rooms the way people count", () => {
  const rooms = ["10", "A-02", "1"].map((roomNumber) => ({ block: "A", roomNumber }));
  expect(rooms.sort(compareRooms).map((r) => r.roomNumber)).toEqual(["1", "A-02", "10"]);
});
