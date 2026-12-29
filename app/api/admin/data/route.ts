import { NextResponse } from "next/server";
import { and, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";
import { requireUser } from "@/lib/api-auth";
import { json, snakeize } from "@/lib/api-response";
import { db } from "@/lib/db";
import { HOSTEL_TIME_ZONE, hostelDay, parseHostelTime, startOfHostelDay } from "@/lib/hostel-time";
import { compareRooms } from "@/lib/room-label";
import { hostelScope } from "@/lib/tenancy";
import { residentScope, userScope, visitorScope, visitScope } from "@/lib/tenant-scopes";
import {
  activityReviews,
  auditLogs,
  invitations,
  notifications,
  profiles,
  residentProfiles,
  rooms,
  vehicles,
  verifications,
  visitLogs,
  visits,
  visitorProfiles,
} from "@/lib/db/schema";
import { reportError } from "@/lib/report-error";

export const dynamic = "force-dynamic";

async function countRows(table: AnyPgTable, where?: SQL): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(table)
    .where(where);
  return row?.value ?? 0;
}

/** The database may run in any time zone; charts count Kenyan days and hours. */
const inHostelTime = (col: SQL | AnyPgColumn) =>
  // raw: GROUP BY only matches SELECT when the zone is not a parameter
  sql`(${col} at time zone ${sql.raw(`'${HOSTEL_TIME_ZONE}'`)})`;

type ScopeAuth = { hostelId: string | null };

function buildScopes(auth: ScopeAuth) {
  const scopeProfiles = hostelScope(auth.hostelId, profiles.hostelId);
  const scopeRooms = hostelScope(auth.hostelId, rooms.hostelId);
  const scopeVisits = hostelScope(auth.hostelId, visits.hostelId);
  const scopeInvitations = hostelScope(auth.hostelId, invitations.hostelId);
  const scopeAudit = hostelScope(auth.hostelId, auditLogs.hostelId);
  // These tables carry no hostel_id — resolve it through a related row.
  const scopeResidents = residentScope(auth.hostelId);
  const scopeVisitors = visitorScope(auth.hostelId);
  const scopeVisitLogs = visitScope(auth.hostelId, visitLogs.visitId);
  const scopeReviews = visitScope(auth.hostelId, activityReviews.visitId);
  const scopeVerifications = visitScope(auth.hostelId, verifications.visitId);
  const scopeVehicles = visitorScope(auth.hostelId, vehicles.visitorId);
  const scopeNotifications = userScope(auth.hostelId, notifications.userId);
  return {
    scopeProfiles,
    scopeRooms,
    scopeVisits,
    scopeInvitations,
    scopeAudit,
    scopeResidents,
    scopeVisitors,
    scopeVisitLogs,
    scopeReviews,
    scopeVerifications,
    scopeVehicles,
    scopeNotifications,
  };
}

async function fetchStats(auth: ScopeAuth) {
  const {
    scopeProfiles,
    scopeRooms,
    scopeVisits,
    scopeInvitations,
    scopeResidents,
    scopeVisitors,
    scopeReviews,
    scopeVerifications,
  } = buildScopes(auth);
  const today = startOfHostelDay();

  const [
    totalVisitors,
    totalResidents,
    totalGuards,
    activeVisits,
    todaysVisits,
    totalRooms,
    roomsOccupied,
    pendingInvitations,
    pendingVerifications,
    flaggedActivity,
  ] = await Promise.all([
    countRows(visitorProfiles, scopeVisitors),
    countRows(
      residentProfiles,
      and(eq(residentProfiles.status, "active"), scopeResidents)
    ),
    countRows(
      profiles,
      and(eq(profiles.role, "guard"), isNull(profiles.deactivatedAt), scopeProfiles)
    ),
    countRows(visits, and(eq(visits.status, "checked_in"), scopeVisits)),
    countRows(visits, and(gte(visits.checkedInAt, today), scopeVisits)),
    countRows(rooms, scopeRooms),
    countRows(rooms, and(eq(rooms.isOccupied, true), scopeRooms)),
    countRows(
      invitations,
      and(eq(invitations.status, "pending"), scopeInvitations)
    ),
    countRows(verifications, and(eq(verifications.status, "pending"), scopeVerifications)),
    countRows(activityReviews, and(eq(activityReviews.action, "flagged"), scopeReviews)),
  ]);

  // Manual camelCase keys — pages read `stats.totalVisitors`.
  return {
    totalVisitors,
    totalResidents,
    totalGuards,
    activeVisits,
    todaysVisits,
    pendingVerifications,
    flaggedActivity,
    roomsOccupied,
    totalRooms,
    pendingInvitations,
  };
}

async function fetchAnalytics(auth: ScopeAuth, days: number) {
  const { scopeRooms, scopeVisits, scopeInvitations } = buildScopes(auth);
  const start = startOfHostelDay(1 - days);

  const dayKey = (col: SQL | AnyPgColumn) =>
    sql<string>`to_char(${inHostelTime(col)}, 'YYYY-MM-DD')`;

  const [
    visitDayRows,
    inviteDayRows,
    checkinDayRows,
    hourlyRows,
    visitStatusRows,
    inviteStatusRows,
    totalRooms,
    roomsOccupied,
  ] = await Promise.all([
    db
      .select({ day: dayKey(visits.createdAt), count: sql<number>`count(*)::int` })
      .from(visits)
      .where(and(gte(visits.createdAt, start), scopeVisits))
      .groupBy(dayKey(visits.createdAt)),
    db
      .select({ day: dayKey(invitations.createdAt), count: sql<number>`count(*)::int` })
      .from(invitations)
      .where(and(gte(invitations.createdAt, start), scopeInvitations))
      .groupBy(dayKey(invitations.createdAt)),
    db
      .select({ day: dayKey(visits.checkedInAt), count: sql<number>`count(*)::int` })
      .from(visits)
      .where(and(gte(visits.checkedInAt, start), scopeVisits))
      .groupBy(dayKey(visits.checkedInAt)),
    db
      .select({
        hour: sql<number>`extract(hour from ${inHostelTime(visits.checkedInAt)})::int`,
        count: sql<number>`count(*)::int`,
      })
      .from(visits)
      .where(and(gte(visits.checkedInAt, start), scopeVisits))
      .groupBy(sql`extract(hour from ${inHostelTime(visits.checkedInAt)})`),
    db
      .select({ status: visits.status, count: sql<number>`count(*)::int` })
      .from(visits)
      .where(and(gte(visits.createdAt, start), scopeVisits))
      .groupBy(visits.status),
    db
      .select({ status: invitations.status, count: sql<number>`count(*)::int` })
      .from(invitations)
      .where(and(gte(invitations.createdAt, start), scopeInvitations))
      .groupBy(invitations.status),
    countRows(rooms, scopeRooms),
    countRows(rooms, and(eq(rooms.isOccupied, true), scopeRooms)),
  ]);

  // Dense-fill every day in the range so charts have no gaps.
  const visitMap = new Map(visitDayRows.map((r) => [r.day, r.count]));
  const inviteMap = new Map(inviteDayRows.map((r) => [r.day, r.count]));
  const checkinMap = new Map(checkinDayRows.map((r) => [r.day, r.count]));
  const series: { date: string; visits: number; invitations: number; checkIns: number }[] = [];
  for (let i = 0; i < days; i++) {
    const key = hostelDay(startOfHostelDay(i, start));
    series.push({
      date: key,
      visits: visitMap.get(key) ?? 0,
      invitations: inviteMap.get(key) ?? 0,
      checkIns: checkinMap.get(key) ?? 0,
    });
  }

  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: hourlyRows.find((r) => r.hour === hour)?.count ?? 0,
  }));

  // Manual camelCase keys — the reports page reads `totals.checkIns`, etc.
  return {
    days,
    series,
    hourly,
    visitBreakdown: visitStatusRows.map((r) => ({ status: r.status, count: r.count })),
    invitationBreakdown: inviteStatusRows.map((r) => ({ status: r.status, count: r.count })),
    totals: {
      visits: series.reduce((s, d) => s + d.visits, 0),
      invitations: series.reduce((s, d) => s + d.invitations, 0),
      checkIns: series.reduce((s, d) => s + d.checkIns, 0),
    },
    occupancy: { occupied: roomsOccupied, total: totalRooms },
  };
}

async function fetchRecentActivity(auth: ScopeAuth) {
  const { scopeAudit } = buildScopes(auth);
  return db.query.auditLogs.findMany({
    with: { user: { columns: { fullName: true, email: true } } },
    where: scopeAudit,
    orderBy: desc(auditLogs.createdAt),
    limit: 10,
  });
}

async function fetchRecentVisits(auth: ScopeAuth) {
  const { scopeVisits } = buildScopes(auth);
  return db.query.visits.findMany({
    with: {
      invitation: { columns: { visitorName: true, reason: true } },
      room: { columns: { roomNumber: true, block: true } },
    },
    where: scopeVisits,
    orderBy: desc(visits.createdAt),
    limit: 5,
  });
}

export async function GET(request: Request) {
  const auth = await requireUser(["admin"]);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") ?? "stats";
  const limitParam = parseInt(searchParams.get("limit") ?? "50", 10);
  const limit = Math.min(
    Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 50,
    200
  );
  const offsetParam = parseInt(searchParams.get("offset") ?? "0", 10);
  const offset = Number.isFinite(offsetParam) && offsetParam > 0 ? offsetParam : 0;
  const roleFilter = searchParams.get("role");
  const statusFilter = searchParams.get("status");
  const userId = searchParams.get("user_id");

  try {
    const {
      scopeProfiles,
      scopeRooms,
      scopeVisits,
      scopeInvitations,
      scopeAudit,
      scopeResidents,
      scopeVisitors,
      scopeVisitLogs,
      scopeReviews,
      scopeVerifications,
      scopeVehicles,
      scopeNotifications,
    } = buildScopes(auth);

    switch (type) {
      case "overview": {
        // One request for the whole admin dashboard: stats + 7-day analytics
        // + recent activity + recent visits, all resolved in parallel
        // (single auth check instead of four).
        const daysParam = parseInt(searchParams.get("days") ?? "7", 10);
        const days = Math.min(Math.max(Number.isFinite(daysParam) ? daysParam : 7, 7), 90);
        const [stats, analytics, activities, recentVisits] = await Promise.all([
          fetchStats(auth),
          fetchAnalytics(auth, days),
          fetchRecentActivity(auth),
          fetchRecentVisits(auth),
        ]);
        // As in "stats" and "analytics", the numbers keep their own names.
        return NextResponse.json({
          stats,
          analytics,
          activities: snakeize(activities),
          visits: snakeize(recentVisits),
        });
      }

      case "stats": {
        return NextResponse.json(await fetchStats(auth));
      }

      case "analytics": {
        const daysParam = parseInt(searchParams.get("days") ?? "30", 10);
        const days = Math.min(Math.max(Number.isFinite(daysParam) ? daysParam : 30, 7), 90);
        return NextResponse.json(await fetchAnalytics(auth, days));
      }

      case "profiles":
      case "users": {
        const conditions: SQL[] = [];
        if (roleFilter) {
          conditions.push(
            eq(
              profiles.role,
              roleFilter as "admin" | "resident" | "guard" | "visitor" | "super_admin"
            )
          );
        }
        conditions.push(scopeProfiles);
        const where = and(...conditions);
        const rows = await db.query.profiles.findMany({
          columns: { passwordHash: false },
          where,
          orderBy: [desc(profiles.createdAt), desc(profiles.id)],
          limit,
          offset,
        });
        const total = await countRows(profiles, where);
        return json(type === "users" ? { users: rows, total } : { profiles: rows, total });
      }

      case "resident_profiles":
      case "residents": {
        const conditions: SQL[] = [];
        if (statusFilter) {
          conditions.push(
            eq(
              residentProfiles.status,
              statusFilter as "pending_verification" | "active" | "inactive"
            )
          );
        }
        if (userId) conditions.push(eq(residentProfiles.userId, userId));
        conditions.push(scopeResidents);
        const where = and(...conditions);

        const rows = await db.query.residentProfiles.findMany({
          with: {
            profile: { columns: { id: true, fullName: true, email: true, phone: true } },
            room: { columns: { id: true, roomNumber: true, block: true, floor: true } },
          },
          where,
          orderBy: [desc(residentProfiles.createdAt), desc(residentProfiles.id)],
          limit,
          offset,
        });
        // Matches original: count filtered by status only (not user_id)
        const statusWhere = and(
          statusFilter
            ? eq(
                residentProfiles.status,
                statusFilter as "pending_verification" | "active" | "inactive"
              )
            : undefined,
          scopeResidents
        );
        const total = await countRows(residentProfiles, statusWhere);
        return json(
          type === "residents"
            ? { residents: rows, total }
            : { resident_profiles: rows, total }
        );
      }

      case "visitors":
      case "visitor_profiles": {
        const where = and(
          userId ? eq(visitorProfiles.userId, userId) : undefined,
          scopeVisitors
        );
        const rows = await db.query.visitorProfiles.findMany({
          where,
          orderBy: [desc(visitorProfiles.createdAt), desc(visitorProfiles.id)],
          limit,
          offset,
        });
        const total = await countRows(visitorProfiles, where);
        return json({ visitor_profiles: rows, visitors: rows, total });
      }

      case "guards": {
        const where = and(
          eq(profiles.role, "guard"),
          isNull(profiles.deactivatedAt),
          scopeProfiles
        );
        const rows = await db.query.profiles.findMany({
          columns: { passwordHash: false },
          where,
          orderBy: [desc(profiles.createdAt), desc(profiles.id)],
          limit,
          offset,
        });
        const total = await countRows(profiles, where);
        return json({ guards: rows, total });
      }

      case "rooms": {
        const rows = await db.query.rooms.findMany({
          with: {
            residentProfiles: {
              columns: { id: true, userId: true, studentNumber: true, status: true },
              with: { profile: { columns: { id: true, fullName: true, email: true } } },
            },
          },
          where: scopeRooms,
        });
        return json({ rooms: rows.sort(compareRooms), total: rows.length });
      }

      case "invitations": {
        const conditions: SQL[] = [];
        if (statusFilter) {
          conditions.push(
            eq(
              invitations.status,
              statusFilter as "pending" | "accepted" | "declined" | "expired" | "cancelled"
            )
          );
        }
        if (userId) conditions.push(eq(invitations.residentId, userId));
        conditions.push(scopeInvitations);
        const where = and(...conditions);

        const rows = await db.query.invitations.findMany({
          with: {
            resident: { columns: { id: true, fullName: true, email: true } },
            room: { columns: { roomNumber: true, block: true } },
          },
          where,
          orderBy: [desc(invitations.createdAt), desc(invitations.id)],
          limit,
          offset,
        });
        const total = await countRows(invitations, where);
        return json({ invitations: rows, total });
      }

      case "visits": {
        const conditions: SQL[] = [];
        if (statusFilter) {
          conditions.push(
            eq(
              visits.status,
              statusFilter as
                | "pending"
                | "authorized"
                | "checked_in"
                | "checked_out"
                | "cancelled"
                | "expired"
                | "denied"
            )
          );
        }
        if (userId) conditions.push(eq(visits.residentId, userId));
        conditions.push(scopeVisits);
        const where = and(...conditions);

        const rows = await db.query.visits.findMany({
          with: {
            invitation: { columns: { visitorName: true, reason: true, visitCode: true } },
            room: { columns: { roomNumber: true, block: true } },
            visitor: { columns: { fullName: true, email: true } },
            resident: { columns: { fullName: true } },
          },
          where,
          orderBy: [desc(visits.createdAt), desc(visits.id)],
          limit,
          offset,
        });
        const total = await countRows(visits, where);
        return json({ visits: rows, total });
      }

      case "audit": {
        const words = (searchParams.get("q") ?? "").trim().slice(0, 100);
        const action = searchParams.get("action");
        const from = searchParams.get("from");
        const to = searchParams.get("to");
        const start = from ? parseHostelTime(from) : null;
        const lastDay = to ? parseHostelTime(to) : null;
        if ([start, lastDay].some((at) => at && Number.isNaN(at.getTime()))) {
          return json({ error: "Invalid date" }, { status: 400 });
        }
        const end = lastDay && startOfHostelDay(1, lastDay);
        const pattern = `%${words.replace(/[\\%_]/g, "\\$&")}%`;
        const where = and(
          scopeAudit,
          action ? eq(auditLogs.action, action) : undefined,
          start ? gte(auditLogs.createdAt, start) : undefined,
          end ? lt(auditLogs.createdAt, end) : undefined,
          words
            ? or(
                // "roll call" finds roll_call_downloaded.
                sql`replace(${auditLogs.action}, '_', ' ') ilike ${pattern}`,
                sql`replace(${auditLogs.entityType}, '_', ' ') ilike ${pattern}`,
                sql`${auditLogs.entityId}::text ilike ${pattern}`,
                ilike(auditLogs.ipAddress, pattern),
                inArray(
                  auditLogs.userId,
                  db
                    .select({ id: profiles.id })
                    .from(profiles)
                    .where(or(ilike(profiles.fullName, pattern), ilike(profiles.email, pattern)))
                )
              )
            : undefined
        );
        const [rows, total, actions] = await Promise.all([
          db.query.auditLogs.findMany({
            with: { user: { columns: { id: true, fullName: true, email: true } } },
            where,
            orderBy: [desc(auditLogs.createdAt), desc(auditLogs.id)],
            limit,
            offset,
          }),
          countRows(auditLogs, where),
          db
            .selectDistinct({ action: auditLogs.action })
            .from(auditLogs)
            .where(scopeAudit)
            .orderBy(auditLogs.action),
        ]);
        return json({ logs: rows, total, actions: actions.map((row) => row.action) });
      }

      case "activity": {
        const rows = await db.query.visitLogs.findMany({
          with: { visit: { columns: { visitCode: true, status: true, visitorId: true } } },
          where: scopeVisitLogs,
          orderBy: [desc(visitLogs.createdAt), desc(visitLogs.id)],
          limit,
          offset,
        });
        const total = await countRows(visitLogs, scopeVisitLogs);
        return json({ logs: rows, total });
      }

      case "activity_reviews": {
        const rows = await db.query.activityReviews.findMany({
          with: {
            visit: { columns: { visitCode: true, status: true } },
            reviewer: { columns: { fullName: true } },
          },
          where: scopeReviews,
          orderBy: [desc(activityReviews.createdAt), desc(activityReviews.id)],
          limit,
          offset,
        });
        const total = await countRows(activityReviews, scopeReviews);
        return json({ reviews: rows, total });
      }

      case "verifications": {
        const where = and(
          statusFilter
            ? eq(
                verifications.status,
                statusFilter as "pending" | "verified" | "rejected"
              )
            : undefined,
          scopeVerifications
        );
        const rows = await db.query.verifications.findMany({
          with: {
            visit: { columns: { visitCode: true, status: true } },
            visitor: { columns: { fullName: true, email: true, photoUrl: true } },
            verifier: { columns: { fullName: true } },
          },
          where,
          orderBy: [desc(verifications.createdAt), desc(verifications.id)],
          limit,
          offset,
        });
        const total = await countRows(verifications, where);
        return json({ verifications: rows, total });
      }

      case "vehicles": {
        const rows = await db.query.vehicles.findMany({
          with: { visitor: { columns: { fullName: true, email: true, phone: true } } },
          where: scopeVehicles,
          orderBy: [desc(vehicles.createdAt), desc(vehicles.id)],
          limit,
          offset,
        });
        const total = await countRows(vehicles, scopeVehicles);
        return json({ vehicles: rows, total });
      }

      case "notifications": {
        const where = and(
          userId ? eq(notifications.userId, userId) : undefined,
          scopeNotifications
        );
        const rows = await db.query.notifications.findMany({
          where,
          orderBy: [desc(notifications.createdAt), desc(notifications.id)],
          limit,
          offset,
        });
        return json({ notifications: rows });
      }

      case "recent_activity": {
        return json({ activities: await fetchRecentActivity(auth) });
      }

      case "recent_visits": {
        return json({ visits: await fetchRecentVisits(auth) });
      }

      default:
        return json({ error: "Unknown type" }, { status: 400 });
    }
  } catch (error) {
    reportError("Admin data API error", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
}
