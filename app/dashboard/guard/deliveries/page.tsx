"use client";

import { useCallback, useEffect, useState } from "react";
import DashboardShell from "@/components/DashboardShell";
import LateBadge from "@/components/LateBadge";
import WatchlistWarning from "@/components/WatchlistWarning";
import EmptyState from "@/components/ui/EmptyState";
import FormField, { Input, Select } from "@/components/ui/FormField";
import PageHeader from "@/components/ui/PageHeader";
import { showToast } from "@/components/ui/Toast";
import { useAuth } from "@/lib/context/AuthContext";
import { DEFAULT_DELIVERY_MINUTES, DELIVERY_MINUTES } from "@/lib/delivery-times";
import { fetchJson } from "@/lib/fetch-json";
import { formatTime } from "@/lib/hostel-time";
import { roomLabel } from "@/lib/room-label";
import { useLoadError } from "@/lib/use-load-error";
import type { WatchlistMatch } from "@/lib/watchlist-match";

interface Resident {
  id: string;
  name: string;
  block: string;
  room_number: string;
}
interface Delivery {
  id: string;
  name: string;
  company: string | null;
  host_name: string;
  block: string;
  room_number: string;
  since: string;
  leave_by: string;
}

const API = "/api/guard/deliveries";
const REFRESH_MS = 60_000;
const EMPTY = { courierName: "", company: "", phone: "", plate: "" };

const fetchInside = async () => (await fetchJson<{ deliveries: Delivery[] }>(API)).deliveries;

type Outcome = { error: string | null; watchlist?: WatchlistMatch };
async function post(body: unknown): Promise<Outcome> {
  try {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { error: null };
    const answer = (await res.json().catch(() => null)) as Outcome | null;
    return { error: answer?.error ?? "This could not be saved. Try again.", watchlist: answer?.watchlist };
  } catch {
    return { error: "No connection. This was not saved." };
  }
}

/** Finds the resident by name or room; nothing is listed before the guard types. */
function ResidentPicker({ onPick }: { onPick: (resident: Resident) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; residents: Resident[] | null } | null>(null);
  const wanted = query.trim();

  useEffect(() => {
    if (wanted.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      fetchJson<{ residents: Resident[] }>(`${API}?resident=${encodeURIComponent(wanted)}`).then(
        ({ residents }) => current && setFound({ query: wanted, residents }),
        () => current && setFound({ query: wanted, residents: null })
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [wanted]);

  const result = found?.query === wanted ? found : null;
  return (
    <FormField label="Who is it for?" htmlFor="delivery-resident" required>
      <Input
        id="delivery-resident"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Resident's name or room"
        autoComplete="off"
      />
      {result?.residents === null && (
        <p role="alert" className="mt-2 text-sm text-red-700">The search failed. Check the connection.</p>
      )}
      {result?.residents?.length === 0 && (
        <p className="mt-2 text-sm text-ink/65">No resident found.</p>
      )}
      {!!result?.residents?.length && (
        <ul aria-label="Residents found" className="mt-2 divide-y divide-ink/10 rounded-card border border-ink/15 bg-paper">
          {result.residents.map((resident) => (
            <li key={resident.id}>
              <button
                type="button"
                onClick={() => onPick(resident)}
                className="focus-ring w-full px-3.5 py-2.5 text-left text-sm hover:bg-ink/5"
              >
                <span className="font-medium text-ink">{resident.name}</span>{" "}
                <span className="text-ink/65">{roomLabel(resident)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </FormField>
  );
}

export default function DeliveriesPage() {
  const { user: profile } = useAuth();
  const showLoadError = useLoadError();
  const [inside, setInside] = useState<Delivery[] | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const [id, setId] = useState(() => crypto.randomUUID());
  const [resident, setResident] = useState<Resident | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [minutes, setMinutes] = useState<number>(DEFAULT_DELIVERY_MINUTES);
  const [match, setMatch] = useState<WatchlistMatch | null>(null);
  const [different, setDifferent] = useState(false);
  const [saving, setSaving] = useState(false);

  const show = useCallback((deliveries: Delivery[]) => {
    setInside(deliveries);
    setNow(Date.now());
  }, []);
  useEffect(() => {
    fetchInside().then(show, showLoadError);
    // A failed refresh keeps the list; the next one tries again.
    const timer = setInterval(() => {
      setNow(Date.now());
      fetchInside().then(show, () => {});
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [show, showLoadError]);

  function reset() {
    setId(crypto.randomUUID());
    setResident(null);
    setForm(EMPTY);
    setMinutes(DEFAULT_DELIVERY_MINUTES);
    setMatch(null);
    setDifferent(false);
  }

  async function letIn(e: React.FormEvent) {
    e.preventDefault();
    if (!resident) return;
    setSaving(true);
    const { error, watchlist } = await post({
      action: "let_in",
      id,
      residentId: resident.id,
      ...form,
      minutes,
      confirmedDifferent: different,
    });
    setSaving(false);
    if (watchlist) setMatch(watchlist);
    if (error) {
      showToast(error, "error");
      return;
    }
    showToast(`${form.courierName.trim()} was let in for ${minutes} minutes.`);
    reset();
    await fetchInside().then(show, () => {});
  }

  async function markLeft(delivery: Delivery) {
    const { error } = await post({ action: "left", id: delivery.id });
    showToast(error ?? `${delivery.name} has left.`, error ? "error" : undefined);
    await fetchInside().then(show, () => {});
  }

  const input = (name: keyof typeof EMPTY, max: number, type = "text") => (
    <Input
      id={`delivery-${name}`}
      type={type}
      value={form[name]}
      maxLength={max}
      required={name === "courierName"}
      autoComplete="off"
      onChange={(e) => {
        setForm({ ...form, [name]: e.target.value });
        // Another person may stand here now: check again.
        setMatch(null);
        setDifferent(false);
      }}
    />
  );

  return (
    <DashboardShell role="guard" roleLabel="Guard" personName={profile?.full_name ?? "Guard"}>
      <PageHeader title="Deliveries" description="Let a courier in for a few minutes, without an invitation." />

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        <form onSubmit={letIn} className="space-y-4 rounded-card border border-ink/15 bg-paper-dim p-5">
          {resident ? (
            <div className="flex items-start justify-between gap-4 rounded-card border border-ink/15 bg-paper px-3.5 py-2.5 text-sm">
              <p>
                For <strong className="text-ink">{resident.name}</strong>
                <span className="block text-ink/65">{roomLabel(resident)}</span>
              </p>
              <button type="button" onClick={() => setResident(null)} className="focus-ring rounded-sm text-azure-dark hover:underline">
                Change
              </button>
            </div>
          ) : (
            <ResidentPicker onPick={setResident} />
          )}
          <FormField label="Courier's name" htmlFor="delivery-courierName" required>
            {input("courierName", 120)}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Company" htmlFor="delivery-company">
              {input("company", 80)}
            </FormField>
            <FormField label="Phone number" htmlFor="delivery-phone">
              {input("phone", 40, "tel")}
            </FormField>
            <FormField label="Number plate" htmlFor="delivery-plate">
              {input("plate", 20)}
            </FormField>
            <FormField label="Time allowed" htmlFor="delivery-minutes">
              <Select id="delivery-minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {DELIVERY_MINUTES.map((n) => (
                  <option key={n} value={n}>{n} minutes</option>
                ))}
              </Select>
            </FormField>
          </div>
          {match && (
            <WatchlistWarning match={match} inside={false} confirmed={different} onConfirm={setDifferent} />
          )}
          <button
            type="submit"
            disabled={saving || !resident || (!!match && !different)}
            className="focus-ring w-full rounded-card bg-sage px-4 py-2.5 text-sm font-medium text-on-navy hover:opacity-90 disabled:opacity-60"
          >
            {saving ? "Saving…" : "Let in"}
          </button>
        </form>

        <section aria-label="Couriers inside">
          <h2 className="font-display text-xl text-ink">Inside now</h2>
          <div className="mt-3">
            {inside === null ? (
              <div className="h-32 animate-pulse rounded-card border border-ink/10 bg-paper-dim" />
            ) : inside.length === 0 ? (
              <EmptyState title="No couriers inside" description="Couriers you let in appear here until they leave." />
            ) : (
              <ul className="space-y-3">
                {inside.map((d) => (
                  <li key={d.id} className="flex items-start justify-between gap-4 rounded-card border border-ink/15 bg-paper-dim p-4">
                    <div className="text-sm text-ink/70">
                      <p className="text-base font-medium text-ink">
                        {d.name}
                        {d.company && <span className="font-normal text-ink/65"> · {d.company}</span>}
                      </p>
                      <p>For {d.host_name}, {roomLabel(d)}</p>
                      <p className="mb-1">In since {formatTime(d.since)}, until {formatTime(d.leave_by)}</p>
                      <LateBadge leaveBy={d.leave_by} now={now} />
                    </div>
                    <button
                      onClick={() => markLeft(d)}
                      aria-label={`${d.name} has left`}
                      className="focus-ring shrink-0 rounded-card bg-azure px-4 py-2.5 text-sm font-medium text-on-navy hover:bg-azure-strong"
                    >
                      Left
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
