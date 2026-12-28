import type { WatchlistMatch } from "@/lib/watchlist-match";

/** Tells a guard that this visitor is, or resembles, someone on the watchlist. */
export default function WatchlistWarning({
  match,
  inside,
  confirmed,
  onConfirm,
}: {
  match: WatchlistMatch;
  /** Already checked in: there is nothing left to refuse. */
  inside: boolean;
  confirmed: boolean;
  onConfirm: (confirmed: boolean) => void;
}) {
  const listed = (
    <p className="mt-1">
      Listed as <strong>{match.name}</strong>. Matches by {match.by.join(", ")}.
      {match.id_ending && ` The listed ID number ends in ${match.id_ending}.`}
    </p>
  );

  if (match.level === "blocked") {
    return (
      <div role="alert" className="mb-5 rounded-card border-2 border-red-600 bg-red-50 px-4 py-3 text-sm text-red-900">
        <p className="text-lg font-semibold">On the watchlist</p>
        {listed}
        <p className="mt-2 font-medium">
          {inside
            ? "This person is already inside. Call the hostel management now."
            : "Do not let this person in."}
        </p>
      </div>
    );
  }

  return (
    <div role="alert" className="mb-5 rounded-card border-2 border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="text-lg font-semibold">May be on the watchlist</p>
      {listed}
      {inside ? (
        <p className="mt-2 font-medium">Tell the hostel management if this is the same person.</p>
      ) : (
        <>
          <p className="mt-2">Compare their ID card. If you are not sure, call the hostel management.</p>
          <label className="mt-3 flex cursor-pointer items-center gap-3 font-medium">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => onConfirm(e.target.checked)}
              className="h-4 w-4"
            />
            I checked their ID: this is a different person
          </label>
        </>
      )}
    </div>
  );
}
