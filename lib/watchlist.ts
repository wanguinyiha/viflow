import { eq, inArray, or, sql } from "drizzle-orm";
import { listAdminIds } from "@/lib/admin-users";
import { db } from "@/lib/db";
import {
  auditLogs,
  invitations,
  vehicles,
  visits,
  visitorProfiles,
  watchlistEntries,
} from "@/lib/db/schema";
import { createNotifications } from "@/lib/notifications";
import { hostelScope } from "@/lib/tenancy";
import { VisitRuleError, type Tx } from "@/lib/visit-rules";
import { emailKey, findMatch, watchlistMatcher, type WatchlistMatch } from "@/lib/watchlist-match";

const present = (values: (string | null | undefined)[]) =>
  values.filter((value): value is string => !!value);

function loadList(client: Tx | typeof db, hostelId: string | null) {
  return client
    .select({
      fullName: watchlistEntries.fullName,
      idNumber: watchlistEntries.idNumber,
      email: watchlistEntries.email,
      phone: watchlistEntries.phone,
      plate: watchlistEntries.plate,
    })
    .from(watchlistEntries)
    .where(hostelScope(hostelId, watchlistEntries.hostelId));
}

/**
 * Compares the visitors of these invitations with the hostel's own watchlist.
 * Returns only the invitations that match. The caller must already have
 * checked that the invitations belong to this hostel.
 */
export async function matchInvitations(
  client: Tx | typeof db,
  hostelId: string | null,
  invitationIds: string[]
): Promise<Map<string, WatchlistMatch>> {
  const matches = new Map<string, WatchlistMatch>();
  if (invitationIds.length === 0) return matches;

  const list = await loadList(client, hostelId);
  if (list.length === 0) return matches;

  const invited = await client
    .select({
      id: invitations.id,
      name: invitations.visitorName,
      email: invitations.visitorEmail,
      plate: invitations.vehicleRegistration,
      invitedVisitorId: invitations.visitorId,
      visitingVisitorId: visits.visitorId,
    })
    .from(invitations)
    .leftJoin(visits, eq(visits.invitationId, invitations.id))
    .where(inArray(invitations.id, invitationIds));

  const ids = present(invited.flatMap((i) => [i.invitedVisitorId, i.visitingVisitorId]));
  const emails = present(invited.map((i) => emailKey(i.email)));
  const registered = await client
    .select({
      id: visitorProfiles.id,
      name: visitorProfiles.fullName,
      email: visitorProfiles.email,
      phone: visitorProfiles.phone,
      idNumber: visitorProfiles.idNumber,
      scannedIdNumber: visitorProfiles.extractedIdNumber,
    })
    .from(visitorProfiles)
    .where(
      or(inArray(visitorProfiles.id, ids), inArray(sql`lower(${visitorProfiles.email})`, emails))
    );
  const cars = await client
    .select({ visitorId: vehicles.visitorId, plate: vehicles.registrationNumber })
    .from(vehicles)
    .where(inArray(vehicles.visitorId, registered.map((person) => person.id)));

  const byId = new Map(registered.map((person) => [person.id, person]));
  const byEmail = Map.groupBy(registered, (person) => emailKey(person.email));
  const carsOf = Map.groupBy(cars, (car) => car.visitorId);

  const findListed = watchlistMatcher(list);
  for (const invitation of invited) {
    const people = new Set([
      ...present([invitation.invitedVisitorId, invitation.visitingVisitorId]).flatMap(
        (id) => byId.get(id) ?? []
      ),
      ...(byEmail.get(emailKey(invitation.email)) ?? []),
    ]);
    const known = [...people];
    const match = findListed({
      names: present([invitation.name, ...known.map((p) => p.name)]),
      idNumbers: present(known.map((p) => p.idNumber)),
      scannedIdNumbers: present(known.map((p) => p.scannedIdNumber)),
      emails: present([invitation.email, ...known.map((p) => p.email)]),
      phones: present(known.map((p) => p.phone)),
      plates: present([
        invitation.plate,
        ...known.flatMap((p) => (carsOf.get(p.id) ?? []).map((car) => car.plate)),
      ]),
    });
    if (match) matches.set(invitation.id, match);
  }
  return matches;
}

export async function matchInvitation(
  client: Tx | typeof db,
  hostelId: string | null,
  invitationId: string
): Promise<WatchlistMatch | null> {
  return (await matchInvitations(client, hostelId, [invitationId])).get(invitationId) ?? null;
}

/** The same for a courier, of whom we only know what they told the guard. */
export async function matchCourier(
  hostelId: string | null,
  courier: { courierName: string; phone: string | null; plate: string | null }
): Promise<WatchlistMatch | null> {
  return findMatch(await loadList(db, hostelId), {
    names: [courier.courierName],
    idNumbers: [],
    scannedIdNumbers: [],
    emails: [],
    phones: present([courier.phone]),
    plates: present([courier.plate]),
  });
}

interface GateVisitor {
  hostelId: string | null;
  invitationId: string;
  visitCode: string;
  guardId: string;
}

/**
 * Stops a check-in of someone on the watchlist. When only a name, phone or car
 * matches, the guard may go on after confirming it is a different person.
 */
export async function assertNotListed(tx: Tx, visitor: GateVisitor, confirmedDifferent: boolean) {
  const match = await matchInvitation(tx, visitor.hostelId, visitor.invitationId);
  if (!match) return;
  if (match.level === "blocked") {
    throw new VisitRuleError("This person is on the watchlist and may not come in.", 403);
  }
  if (!confirmedDifferent) {
    throw new VisitRuleError(
      "This person may be on the watchlist. Search the code again and compare their ID."
    );
  }
  await recordDifferentPerson(tx, visitor, match);
}

export function recordDifferentPerson(
  client: Tx | typeof db,
  { hostelId, invitationId, visitCode, guardId }: GateVisitor,
  match: WatchlistMatch
) {
  return client.insert(auditLogs).values({
    userId: guardId,
    action: "watchlist_different_person",
    entityType: "invitation",
    entityId: invitationId,
    details: { visit_code: visitCode, matched_by: match.by },
    hostelId,
  });
}

/** Tells the admins what happened with someone who matches their watchlist. */
export async function alertAdmins(
  hostelId: string | null,
  match: WatchlistMatch,
  visitCode: string,
  event: "denied" | "entered_offline"
) {
  const who = match.level === "blocked" ? "Someone on the watchlist" : "Someone who may be on the watchlist";
  const what =
    event === "denied"
      ? "was turned away at the gate"
      : "was checked in while the gate had no connection";
  await createNotifications(
    (await listAdminIds(hostelId)).map((userId) => ({
      userId,
      title: event === "denied" ? "Watchlist: entry denied" : "Watchlist: check who came in",
      message: `${who} ${what} (${match.name}, code ${visitCode}). Matches by ${match.by.join(", ")}.`,
      type: "watchlist_match",
      kind: "alert" as const,
      link: "/dashboard/admin/visits",
    }))
  );
}
