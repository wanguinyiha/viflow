import { formatDateTime, formatTime, hostelDay } from "@/lib/hostel-time";

/** Marks a courier who should have left; shows nothing while they are on time. */
export default function LateBadge({ leaveBy, now }: { leaveBy: string; now: number }) {
  if (new Date(leaveBy).getTime() > now) return null;
  const when = hostelDay(leaveBy) === hostelDay(now) ? formatTime(leaveBy) : formatDateTime(leaveBy);
  return (
    <span className="inline-block rounded-sm border border-red-300 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
      Late: had to leave by {when}
    </span>
  );
}
