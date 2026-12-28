import { z } from "zod";
import { bareRoomNumber } from "@/lib/room-label";

/** Reads the room list an admin exports from a spreadsheet. */

export const MAX_IMPORT_ROOMS = 1000;
export const ROOM_CSV_EXAMPLE = "block,room_number,floor,capacity\nA,01,1,4\nA,02,1,2\n";

export interface ImportedRoom {
  line: number;
  block: string;
  roomNumber: string;
  floor: number;
  capacity: number;
}
export interface ImportError {
  line: number;
  message: string;
}

const DEFAULT_CAPACITY = "4";

const wholeNumber = (name: string, min: number, max: number) =>
  z
    .string()
    .regex(/^-?\d+$/, `${name} must be a whole number`)
    .transform(Number)
    .refine((n) => n >= min && n <= max, `${name} must be from ${min} to ${max}`);
const text = (name: string, max: number) =>
  z
    .string()
    .min(1, `${name} is missing`)
    .max(max, `${name} is too long`)
    .regex(/^[\p{L}\p{N} ./-]*$/u, `${name} may only contain letters, numbers, spaces and . / -`);

const rowSchema = z.object({
  block: text("Block", 20).transform((block) => block.toUpperCase()),
  roomNumber: text("Room number", 20),
  floor: wholeNumber("Floor", 1, 100),
  capacity: wholeNumber("Capacity", 1, 50),
});

const COLUMNS: Record<string, keyof typeof rowSchema.shape> = {
  block: "block",
  room: "roomNumber",
  roomnumber: "roomNumber",
  floor: "floor",
  capacity: "capacity",
};

/**
 * The same door however it is written: "A-04", "04", and the "4" Excel turns
 * "04" into are one room, so an import cannot add it twice.
 */
export function roomKey(room: { block: string; roomNumber: string }): string {
  const block = room.block.toUpperCase();
  const number = bareRoomNumber(block, room.roomNumber.toUpperCase());
  return `${block}|${number.replace(/^0+(?=\d)/, "")}`;
}

/** Splits CSV into rows, keeping the line each row starts on. */
function readCsv(csv: string, separator: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let startLine = 1;

  const endRow = () => {
    cells.push(cell.trim());
    if (cells.some(Boolean)) rows.push({ line: startLine, cells });
    cells = [];
    cell = "";
  };

  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (char === "\n") line++;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (csv[i + 1] === '"') cell += csv[++i];
      else quoted = false;
    } else if (char === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
    } else if (char === separator) {
      cells.push(cell.trim());
      cell = "";
    } else if (char === "\n") {
      endRow();
      startLine = line;
    } else {
      cell += char;
    }
  }
  endRow();
  return rows;
}

export function parseRoomsCsv(input: string): { rooms: ImportedRoom[]; errors: ImportError[] } {
  const csv = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  // Excel uses ; or a tab in some regions. The header has no other punctuation.
  const separator = /[,;\t]/.exec(csv)?.[0] ?? ",";
  const [header, ...rows] = readCsv(csv, separator);
  if (!header) return { rooms: [], errors: [{ line: 1, message: "The file is empty" }] };

  const columns = header.cells.map((name) => COLUMNS[name.toLowerCase().replace(/[^a-z]/g, "")]);
  const missing = (["block", "roomNumber", "floor"] as const).filter((c) => !columns.includes(c));
  if (missing.length > 0) {
    const names = missing.map((c) => (c === "roomNumber" ? "room_number" : c)).join(", ");
    const message = `The first line must name the columns. Missing: ${names}`;
    return { rooms: [], errors: [{ line: header.line, message }] };
  }
  if (rows.length === 0) {
    return { rooms: [], errors: [{ line: header.line, message: "The file has no rooms" }] };
  }
  if (rows.length > MAX_IMPORT_ROOMS) {
    const message = `A file can hold up to ${MAX_IMPORT_ROOMS} rooms. This one has ${rows.length}.`;
    return { rooms: [], errors: [{ line: header.line, message }] };
  }

  const rooms: ImportedRoom[] = [];
  const errors: ImportError[] = [];
  const seen = new Map<string, number>();
  for (const { line, cells } of rows) {
    const cellOf = (column: keyof typeof rowSchema.shape) => cells[columns.indexOf(column)] ?? "";
    const parsed = rowSchema.safeParse({
      block: cellOf("block"),
      roomNumber: cellOf("roomNumber"),
      floor: cellOf("floor"),
      capacity: cellOf("capacity") || DEFAULT_CAPACITY,
    });
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).join(". ");
      errors.push({ line, message });
      continue;
    }
    const firstLine = seen.get(roomKey(parsed.data));
    if (firstLine) {
      errors.push({ line, message: `This room is already on line ${firstLine}` });
      continue;
    }
    seen.set(roomKey(parsed.data), line);
    rooms.push({ line, ...parsed.data });
  }
  return { rooms, errors };
}
