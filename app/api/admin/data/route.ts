import { NextResponse } from "next/server";
import { and, asc, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import type { AnyPgTable } from "drizzle-orm/pg-core";
import { requireUser } from "@/lib/api-auth";
import { json } from "@/lib/api-response";
import { db } from "@/lib/db";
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

export const dynamic = "force-dynamic";

async function countRows(table: AnyPgTable, where?: SQL): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(table)
    .where(where);
  return row?.value ?? 0;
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
    switch (type) {
      case "stats": {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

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
          countRows(profiles, eq(profiles.role, "visitor")),
          countRows(residentProfiles, eq(residentProfiles.status, "active")),
          countRows(profiles, eq(profiles.role, "guard")),
          countRows(visits, eq(visits.status, "checked_in")),
          countRows(visits, gte(visits.checkedInAt, today)),
          countRows(rooms),
          countRows(rooms, eq(rooms.isOccupied, true)),
          countRows(invitations, eq(invitations.status, "pending")),
          countRows(verifications, eq(verifications.status, "pending")),
          countRows(activityReviews, eq(activityReviews.action, "flagged")),
        ]);

        // Manual camelCase keys — pages read `stats.totalVisitors`, so this
        // case must bypass the snake_case row conversion used everywhere else.
        return NextResponse.json({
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
        });
      }

      case "profiles":
      case "users": {
        const where = roleFilter
          ? eq(profiles.role, roleFilter as "admin" | "resident" | "guard" | "visitor" | "super_admin")
          : undefined;
        const rows = await db.query.profiles.findMany({
          columns: { passwordHash: false },
          where,
          orderBy: desc(profiles.createdAt),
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
        const where = conditions.length ? and(...conditions) : undefined;

        const rows = await db.query.residentProfiles.findMany({
          with: {
            profile: { columns: { id: true, fullName: true, email: true, phone: true } },
            room: { columns: { id: true, roomNumber: true, block: true, floor: true } },
          },
          where,
          orderBy: desc(residentProfiles.createdAt),
          limit,
          offset,
        });
        // Matches original: count filtered by status only (not user_id)
        const statusWhere = statusFilter
          ? eq(
              residentProfiles.status,
              statusFilter as "pending_verification" | "active" | "inactive"
            )
          : undefined;
        const total = await countRows(residentProfiles, statusWhere);
        return json(
          type === "residents"
            ? { residents: rows, total }
            : { resident_profiles: rows, total }
        );
      }

      case "visitor_profiles": {
        const where = userId ? eq(visitorProfiles.userId, userId) : undefined;
        const rows = await db.query.visitorProfiles.findMany({
          where,
          orderBy: desc(visitorProfiles.createdAt),
          limit,
          offset,
        });
        const total = await countRows(visitorProfiles);
        return json({ visitor_profiles: rows, visitors: rows, total });
      }

      case "guards": {
        const where = eq(profiles.role, "guard");
        const rows = await db.query.profiles.findMany({
          columns: { passwordHash: false },
          where,
          orderBy: desc(profiles.createdAt),
          limit,
          offset,
        });
        const total = await countRows(profiles, where);
        return json({ guards: rows, total });
      }

      case "rooms": {
        const rows = await db.query.rooms.findMany({
          with: {
            residentProfile: {
              columns: { id: true, userId: true, studentNumber: true, status: true },
              with: { profile: { columns: { id: true, fullName: true, email: true } } },
            },
          },
          orderBy: [asc(rooms.block), asc(rooms.roomNumber)],
        });
        const total = await countRows(rooms);
        return json({ rooms: rows, total });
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
        const where = conditions.length ? and(...conditions) : undefined;

        const rows = await db.query.invitations.findMany({
          with: {
            resident: { columns: { id: true, fullName: true, email: true } },
            room: { columns: { roomNumber: true, block: true } },
          },
          where,
          orderBy: desc(invitations.createdAt),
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
        const where = conditions.length ? and(...conditions) : undefined;

        const rows = await db.query.visits.findMany({
          with: {
            invitation: { columns: { visitorName: true, reason: true, visitCode: true } },
            room: { columns: { roomNumber: true, block: true } },
            visitor: { columns: { fullName: true, email: true } },
            resident: { columns: { fullName: true } },
          },
          where,
          orderBy: desc(visits.createdAt),
          limit,
          offset,
        });
        const total = await countRows(visits, where);
        return json({ visits: rows, total });
      }

      case "audit": {
        const rows = await db.query.auditLogs.findMany({
          with: { user: { columns: { id: true, fullName: true, email: true } } },
          orderBy: desc(auditLogs.createdAt),
          limit,
          offset,
        });
        const total = await countRows(auditLogs);
        return json({ logs: rows, total });
      }

      case "activity": {
        const rows = await db.query.visitLogs.findMany({
          with: { visit: { columns: { visitCode: true, status: true, visitorId: true } } },
          orderBy: desc(visitLogs.createdAt),
          limit,
          offset,
        });
        const total = await countRows(visitLogs);
        return json({ logs: rows, total });
      }

      case "activity_reviews": {
        const rows = await db.query.activityReviews.findMany({
          with: {
            visit: { columns: { visitCode: true, status: true } },
            reviewer: { columns: { fullName: true } },
          },
          orderBy: desc(activityReviews.createdAt),
          limit,
          offset,
        });
        const total = await countRows(activityReviews);
        return json({ reviews: rows, total });
      }

      case "verifications": {
        const where = statusFilter
          ? eq(
              verifications.status,
              statusFilter as "pending" | "verified" | "rejected"
            )
          : undefined;
        const rows = await db.query.verifications.findMany({
          with: {
            visit: { columns: { visitCode: true, status: true } },
            visitor: { columns: { fullName: true, email: true, photoUrl: true } },
            verifier: { columns: { fullName: true } },
          },
          where,
          orderBy: desc(verifications.createdAt),
          limit,
          offset,
        });
        const total = await countRows(verifications, where);
        return json({ verifications: rows, total });
      }

      case "vehicles": {
        const rows = await db.query.vehicles.findMany({
          with: { visitor: { columns: { fullName: true, email: true, phone: true } } },
          orderBy: desc(vehicles.createdAt),
          limit,
          offset,
        });
        const total = await countRows(vehicles);
        return json({ vehicles: rows, total });
      }

      case "notifications": {
        const where = userId ? eq(notifications.userId, userId) : undefined;
        const rows = await db.query.notifications.findMany({
          where,
          orderBy: desc(notifications.createdAt),
          limit,
          offset,
        });
        return json({ notifications: rows });
      }

      case "recent_activity": {
        const rows = await db.query.auditLogs.findMany({
          with: { user: { columns: { fullName: true, email: true } } },
          orderBy: desc(auditLogs.createdAt),
          limit: 10,
        });
        return json({ activities: rows });
      }

      case "recent_visits": {
        const rows = await db.query.visits.findMany({
          with: {
            invitation: { columns: { visitorName: true, reason: true } },
            room: { columns: { roomNumber: true, block: true } },
          },
          orderBy: desc(visits.createdAt),
          limit: 5,
        });
        return json({ visits: rows });
      }

      default:
        return json({ error: "Unknown type" }, { status: 400 });
    }
  } catch (error) {
    console.error("Admin data API error:", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
}
