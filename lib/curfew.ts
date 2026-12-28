import { hostelDay, parseHostelTime } from "@/lib/hostel-time";
import { visitWindow } from "@/lib/visit-window";

/** When visitors must be out. Pure date rules, shared by lists and alerts. */

const DAY_MS = 24 * 60 * 60 * 1000;

/** "21:00", as typed in the settings; the database adds seconds. */
export const CURFEW_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The moment this visitor should have left. An afternoon or evening curfew is
 * that of the day they came in, so someone let in after it is late at once. A
 * curfew before noon ("00:30") is the next one after they came in. A hostel
 * without a curfew goes by the end of the visit.
 */
export function leaveBy(visit: {
  checkedInAt: Date;
  visitStart: Date;
  visitEnd: Date | null;
  curfew: string | null;
}): Date {
  if (!visit.curfew) return visitWindow(visit.visitStart, visit.visitEnd).closesAt;
  const time = visit.curfew.slice(0, 5);
  const sameDay = parseHostelTime(`${hostelDay(visit.checkedInAt)}T${time}`);
  const isMorning = time < "12:00";
  return isMorning && sameDay <= visit.checkedInAt
    ? new Date(sameDay.getTime() + DAY_MS)
    : sameDay;
}
