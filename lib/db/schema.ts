import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { DEFAULT_ID_PHOTO_DAYS } from "../policy.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Enums
// ─────────────────────────────────────────────────────────────────────────────

export const userRole = pgEnum("user_role", [
  "super_admin",
  "admin",
  "resident",
  "guard",
  "visitor",
]);

export const invitationStatus = pgEnum("invitation_status", [
  "pending",
  "accepted",
  "declined",
  "expired",
  "cancelled",
]);

export const visitStatus = pgEnum("visit_status", [
  "pending",
  "authorized",
  "checked_in",
  "checked_out",
  "cancelled",
  "expired",
  "denied",
]);

export const verificationStatus = pgEnum("verification_status", [
  "pending",
  "verified",
  "rejected",
]);

const timestamptz = (name: string) =>
  timestamp(name, { withTimezone: true }).notNull().defaultNow();

const updatedAt = (name = "updated_at") =>
  timestamp(name, { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ─────────────────────────────────────────────────────────────────────────────
// Tenancy (Stage 2 builds the multi-hostel UI; columns exist from day one so
// tenant isolation is never a retrofit)
// ─────────────────────────────────────────────────────────────────────────────

export const hostels = pgTable(
  "hostels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    logoUrl: text("logo_url"),
    coverPhotoUrl: text("cover_photo_url"),
    visitingHours: text("visiting_hours").notNull().default("8:00 AM - 9:00 PM"),
    // When visitors must have left (lib/curfew.ts); empty = the end of each visit
    curfewEnd: time("curfew_end"),
    // Days an ID photo is kept after the visitor's last visit (lib/cleanup.ts)
    idPhotoDays: integer("id_photo_days").notNull().default(DEFAULT_ID_PHOTO_DAYS),
    status: text("status", { enum: ["pending", "active", "suspended"] })
      .notNull()
      .default("active"),
    settings: jsonb("settings")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamptz("created_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_hostels_status").on(t.status),
    check("hostels_id_photo_days_check", sql`id_photo_days between 1 and 365`),
  ]
);

// ─────────────────────────────────────────────────────────────────────────────
// Identity
// ─────────────────────────────────────────────────────────────────────────────

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull().unique(),
    // bcrypt hash — never serialized into any API response (zero-leakage DTOs)
    passwordHash: text("password_hash"),
    // Sessions started before this moment are rejected (lib/session.ts)
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
    // Empty = the owner has not confirmed the address (lib/email-confirmation.ts)
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    phone: text("phone"),
    // Set = the account is switched off: no login, no session (lib/session.ts)
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    role: userRole("role").notNull().default("visitor"),
    hostelId: uuid("hostel_id").references(() => hostels.id, {
      onDelete: "set null",
    }),
    createdAt: timestamptz("created_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_profiles_role").on(t.role),
    index("idx_profiles_hostel").on(t.hostelId),
    index("idx_profiles_email_lower").on(sql`lower(email)`),
  ]
);

export const residentProfiles = pgTable(
  "resident_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => profiles.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    studentNumber: text("student_number"),
    status: text("status", {
      enum: ["pending_verification", "active", "inactive"],
    })
      .notNull()
      .default("active"),
    createdAt: timestamptz("created_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_resident_profiles_user_id").on(t.userId),
    index("idx_resident_profiles_room_id").on(t.roomId),
    index("idx_resident_profiles_status").on(t.status),
    check(
      "resident_profiles_status_check",
      sql`status IN ('pending_verification', 'active', 'inactive')`
    ),
  ]
);

/**
 * A self-registered resident asking to join a hostel. Kept apart from
 * resident_profiles because that table reserves the room, and an unapproved
 * stranger must not be able to block one.
 */
export const residencyRequests = pgTable(
  "residency_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    // What the applicant typed; the admin picks the real room on approval
    roomNote: text("room_note").notNull(),
    studentNumber: text("student_number"),
    status: text("status", { enum: ["pending", "approved", "rejected"] })
      .notNull()
      .default("pending"),
    decisionNote: text("decision_note"),
    decidedBy: uuid("decided_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    uniqueIndex("uq_residency_requests_pending")
      .on(t.userId)
      .where(sql`status = 'pending'`),
    index("idx_residency_requests_hostel_status").on(t.hostelId, t.status),
    index("idx_residency_requests_user").on(t.userId),
    check(
      "residency_requests_status_check",
      sql`status IN ('pending', 'approved', 'rejected')`
    ),
  ]
);

export const visitorProfiles = pgTable(
  "visitor_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    idNumber: text("id_number"),
    idDocumentUrl: text("id_document_url"),
    idDocumentUploadedAt: timestamp("id_document_uploaded_at", { withTimezone: true }),
    idVerified: boolean("id_verified").notNull().default(false),
    photoUrl: text("photo_url"),
    photoUploadedAt: timestamp("photo_uploaded_at", { withTimezone: true }),
    photoVerified: boolean("photo_verified").notNull().default(false),
    // AI metadata — populated by OCR/vision later, null until then (Stage 6)
    extractedIdNumber: text("extracted_id_number"),
    aiConfidenceScore: numeric("ai_confidence_score", {
      precision: 5,
      scale: 2,
    }),
    aiFlags: jsonb("ai_flags")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamptz("created_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_visitor_profiles_user_id").on(t.userId),
    index("idx_visitor_profiles_email").on(t.email),
    index("idx_visitor_profiles_id_number").on(t.idNumber),
  ]
);

// ─────────────────────────────────────────────────────────────────────────────
// Rooms & residency
// ─────────────────────────────────────────────────────────────────────────────

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostelId: uuid("hostel_id").references(() => hostels.id, {
      onDelete: "cascade",
    }),
    roomNumber: text("room_number").notNull(),
    block: text("block").notNull(),
    floor: integer("floor").notNull(),
    // How many residents may live here; enforced in lib/residency.ts
    capacity: integer("capacity").notNull().default(4),
    // Someone lives here (not "full"); kept in step by lib/residency.ts
    isOccupied: boolean("is_occupied").notNull().default(false),
    createdAt: timestamptz("created_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_rooms_hostel_room_block").on(
      t.hostelId,
      t.roomNumber,
      t.block
    ),
    index("idx_rooms_block").on(t.block),
    index("idx_rooms_is_occupied").on(t.isOccupied),
    index("idx_rooms_hostel").on(t.hostelId),
    check("rooms_floor_check", sql`floor >= 1`),
    check("rooms_capacity_check", sql`capacity >= 1`),
  ]
);

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => visitorProfiles.id, { onDelete: "cascade" }),
    registrationNumber: text("registration_number").notNull().unique(),
    make: text("make"),
    model: text("model"),
    color: text("color"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamptz("created_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_vehicles_visitor_id").on(t.visitorId),
    index("idx_vehicles_registration").on(t.registrationNumber),
  ]
);

export const favouriteVisitors = pgTable(
  "favourite_visitors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => visitorProfiles.id, { onDelete: "cascade" }),
    label: text("label"),
    // Cached copy so residents keep working even if the visitor edits their profile
    visitorName: text("visitor_name"),
    visitorEmail: text("visitor_email"),
    visitorPhone: text("visitor_phone"),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    uniqueIndex("uq_favourite_resident_visitor").on(t.residentId, t.visitorId),
    index("idx_favourite_visitors_resident").on(t.residentId),
    index("idx_favourite_visitors_visitor").on(t.visitorId),
  ]
);

// ─────────────────────────────────────────────────────────────────────────────
// Invitations & visits (the core state machine lives in lib/domain, Stage 1)
// ─────────────────────────────────────────────────────────────────────────────

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitCode: text("visit_code").notNull().unique(),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    visitorId: uuid("visitor_id").references(() => visitorProfiles.id, {
      onDelete: "set null",
    }),
    visitorEmail: text("visitor_email").notNull(),
    visitorName: text("visitor_name"),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    hostelId: uuid("hostel_id").references(() => hostels.id, {
      onDelete: "set null",
    }),
    visitStart: timestamp("visit_start", { withTimezone: true }).notNull(),
    visitEnd: timestamp("visit_end", { withTimezone: true }),
    reason: text("reason"),
    vehicleRegistration: text("vehicle_registration"),
    status: invitationStatus("status").notNull().default("pending"),
    createdAt: timestamptz("created_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_invitations_resident_id").on(t.residentId),
    index("idx_invitations_visitor_id").on(t.visitorId),
    index("idx_invitations_status").on(t.status),
    index("idx_invitations_visit_code").on(t.visitCode),
    index("idx_invitations_hostel").on(t.hostelId),
    index("idx_invitations_resident_status").on(t.residentId, t.status),
  ]
);

export const visits = pgTable(
  "visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invitationId: uuid("invitation_id")
      .notNull()
      .references(() => invitations.id, { onDelete: "cascade" }),
    visitCode: text("visit_code").notNull(),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => visitorProfiles.id, { onDelete: "cascade" }),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    hostelId: uuid("hostel_id").references(() => hostels.id, {
      onDelete: "set null",
    }),
    status: visitStatus("status").notNull().default("pending"),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
    checkedOutAt: timestamp("checked_out_at", { withTimezone: true }),
    // When people were told that this visitor stayed too long
    lateAlertAt: timestamp("late_alert_at", { withTimezone: true }),
    createdAt: timestamptz("created_at"),
    updatedAt: updatedAt(),
  },
  (t) => [
    // One visit record per invitation — kills duplicate rows from double-taps
    uniqueIndex("uq_visits_invitation").on(t.invitationId),
    index("idx_visits_invitation_id").on(t.invitationId),
    index("idx_visits_visitor_id").on(t.visitorId),
    index("idx_visits_resident_id").on(t.residentId),
    index("idx_visits_status").on(t.status),
    index("idx_visits_visit_code").on(t.visitCode),
    index("idx_visits_hostel").on(t.hostelId),
    index("idx_visits_hostel_status").on(t.hostelId, t.status),
    index("idx_visits_hostel_created").on(t.hostelId, t.createdAt),
  ]
);

export const visitLogs = pgTable(
  "visit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => visits.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    performedBy: uuid("performed_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    index("idx_visit_logs_visit_id").on(t.visitId),
    index("idx_visit_logs_action").on(t.action),
    index("idx_visit_logs_created").on(t.createdAt),
  ]
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => visits.id, { onDelete: "cascade" }),
    visitorId: uuid("visitor_id")
      .notNull()
      .references(() => visitorProfiles.id, { onDelete: "cascade" }),
    verifiedBy: uuid("verified_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    status: verificationStatus("status").notNull().default("pending"),
    method: text("method"),
    notes: text("notes"),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    index("idx_verifications_visit_id").on(t.visitId),
    index("idx_verifications_visitor_id").on(t.visitorId),
    index("idx_verifications_status").on(t.status),
  ]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    details: jsonb("details").$type<Record<string, unknown>>(),
    ipAddress: text("ip_address"),
    hostelId: uuid("hostel_id").references(() => hostels.id, {
      onDelete: "set null",
    }),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    index("idx_audit_logs_user_id").on(t.userId),
    index("idx_audit_logs_action").on(t.action),
    index("idx_audit_logs_entity_type").on(t.entityType),
    index("idx_audit_logs_created_at").on(sql`created_at DESC`),
    index("idx_audit_logs_hostel").on(t.hostelId),
  ]
);

/** Couriers a guard let in for a short time; deleted later by lib/cleanup.ts. */
export const deliveries = pgTable(
  "deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "restrict" }),
    courierName: text("courier_name").notNull(),
    company: text("company"),
    phone: text("phone"),
    plate: text("plate"),
    enteredAt: timestamptz("entered_at"),
    leaveBy: timestamp("leave_by", { withTimezone: true }).notNull(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    lateAlertAt: timestamp("late_alert_at", { withTimezone: true }),
    recordedBy: uuid("recorded_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("idx_deliveries_hostel_entered").on(t.hostelId, t.enteredAt),
    index("idx_deliveries_inside").on(t.hostelId).where(sql`left_at is null`),
  ]
);

/** People a hostel does not admit; compared at the gate by lib/watchlist.ts. */
export const watchlistEntries = pgTable(
  "watchlist_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hostelId: uuid("hostel_id")
      .notNull()
      .references(() => hostels.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    idNumber: text("id_number"),
    email: text("email"),
    phone: text("phone"),
    plate: text("plate"),
    // Only for admins; guards never see it
    reason: text("reason").notNull(),
    addedBy: uuid("added_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    createdAt: timestamptz("created_at"),
  },
  (t) => [index("idx_watchlist_entries_hostel").on(t.hostelId)]
);

export const activityReviews = pgTable(
  "activity_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => visits.id, { onDelete: "cascade" }),
    reviewedBy: uuid("reviewed_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    action: text("action", {
      enum: ["flagged", "resolved", "escalated"],
    }).notNull(),
    reason: text("reason").notNull(),
    notes: text("notes"),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    index("idx_activity_reviews_visit_id").on(t.visitId),
    index("idx_activity_reviews_action").on(t.action),
    check(
      "activity_reviews_action_check",
      sql`action IN ('flagged', 'resolved', 'escalated')`
    ),
  ]
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    message: text("message").notNull(),
    type: text("type").notNull(),
    read: boolean("read").notNull().default(false),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    link: text("link"),
    kind: text("kind").notNull().default("notification"),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    index("idx_notifications_user_id").on(t.userId),
    index("idx_notifications_read").on(t.read),
    index("idx_notifications_user_read").on(t.userId, t.read),
    index("idx_notifications_entity").on(t.entityType, t.entityId),
  ]
);

// ─────────────────────────────────────────────────────────────────────────────
// Platform plumbing: idempotency, domain events (AI hooks), consent (DPA)
// ─────────────────────────────────────────────────────────────────────────────

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    response: jsonb("response").$type<Record<string, unknown>>(),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    // Replay of the same key on the same endpoint returns the stored response
    uniqueIndex("uq_idempotency_user_endpoint_key").on(
      t.userId,
      t.endpoint,
      t.key
    ),
    index("idx_idempotency_created_at").on(t.createdAt),
  ]
);

export const domainEvents = pgTable(
  "domain_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    actorId: uuid("actor_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    hostelId: uuid("hostel_id").references(() => hostels.id, {
      onDelete: "set null",
    }),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    index("idx_domain_events_type_created").on(t.type, sql`created_at DESC`),
    index("idx_domain_events_hostel").on(t.hostelId),
    index("idx_domain_events_entity").on(t.entityType, t.entityId),
  ]
);

export const consents = pgTable(
  "consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    policyVersion: text("policy_version").notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ipAddress: text("ip_address"),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_consents_user").on(t.userId),
    index("idx_consents_policy").on(t.policyVersion),
  ]
);

// Single-use, expiring reset links (only the SHA-256 of the token is stored)
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamptz("created_at"),
  },
  (t) => [
    index("idx_password_reset_user").on(t.userId),
    index("idx_password_reset_expires").on(t.expiresAt),
  ]
);

/** Attempts per hashed key until resetAt (lib/rate-limit.ts). */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("idx_rate_limits_reset_at").on(t.resetAt)]
);

/** The newest confirmation code of an account; at most one works at a time. */
export const emailCodes = pgTable("email_codes", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => profiles.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  attempts: integer("attempts").notNull().default(0),
});

// ─────────────────────────────────────────────────────────────────────────────
// Relations (used by Drizzle's relational query API for joined reads)
// ─────────────────────────────────────────────────────────────────────────────

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  residentProfile: one(residentProfiles, {
    fields: [profiles.id],
    references: [residentProfiles.userId],
  }),
  visitorProfile: one(visitorProfiles, {
    fields: [profiles.id],
    references: [visitorProfiles.userId],
  }),
  favouriteVisitors: many(favouriteVisitors),
}));

export const residentProfilesRelations = relations(
  residentProfiles,
  ({ one }) => ({
    profile: one(profiles, {
      fields: [residentProfiles.userId],
      references: [profiles.id],
    }),
    room: one(rooms, {
      fields: [residentProfiles.roomId],
      references: [rooms.id],
    }),
  })
);

export const visitorProfilesRelations = relations(
  visitorProfiles,
  ({ one, many }) => ({
    profile: one(profiles, {
      fields: [visitorProfiles.userId],
      references: [profiles.id],
    }),
    vehicles: many(vehicles),
  })
);

export const roomsRelations = relations(rooms, ({ one, many }) => ({
  hostel: one(hostels, {
    fields: [rooms.hostelId],
    references: [hostels.id],
  }),
  residentProfiles: many(residentProfiles),
}));

export const vehiclesRelations = relations(vehicles, ({ one }) => ({
  visitor: one(visitorProfiles, {
    fields: [vehicles.visitorId],
    references: [visitorProfiles.id],
  }),
}));

export const favouriteVisitorsRelations = relations(
  favouriteVisitors,
  ({ one }) => ({
    resident: one(profiles, {
      fields: [favouriteVisitors.residentId],
      references: [profiles.id],
    }),
    visitor: one(visitorProfiles, {
      fields: [favouriteVisitors.visitorId],
      references: [visitorProfiles.id],
    }),
  })
);

export const invitationsRelations = relations(invitations, ({ one }) => ({
  resident: one(profiles, {
    fields: [invitations.residentId],
    references: [profiles.id],
  }),
  visitor: one(visitorProfiles, {
    fields: [invitations.visitorId],
    references: [visitorProfiles.id],
  }),
  room: one(rooms, {
    fields: [invitations.roomId],
    references: [rooms.id],
  }),
  hostel: one(hostels, {
    fields: [invitations.hostelId],
    references: [hostels.id],
  }),
}));

export const visitsRelations = relations(visits, ({ one, many }) => ({
  invitation: one(invitations, {
    fields: [visits.invitationId],
    references: [invitations.id],
  }),
  visitor: one(visitorProfiles, {
    fields: [visits.visitorId],
    references: [visitorProfiles.id],
  }),
  resident: one(profiles, {
    fields: [visits.residentId],
    references: [profiles.id],
  }),
  room: one(rooms, {
    fields: [visits.roomId],
    references: [rooms.id],
  }),
  logs: many(visitLogs),
}));

export const visitLogsRelations = relations(visitLogs, ({ one }) => ({
  visit: one(visits, {
    fields: [visitLogs.visitId],
    references: [visits.id],
  }),
  performer: one(profiles, {
    fields: [visitLogs.performedBy],
    references: [profiles.id],
  }),
}));

export const verificationsRelations = relations(verifications, ({ one }) => ({
  visit: one(visits, {
    fields: [verifications.visitId],
    references: [visits.id],
  }),
  visitor: one(visitorProfiles, {
    fields: [verifications.visitorId],
    references: [visitorProfiles.id],
  }),
  verifier: one(profiles, {
    fields: [verifications.verifiedBy],
    references: [profiles.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  user: one(profiles, {
    fields: [auditLogs.userId],
    references: [profiles.id],
  }),
}));

export const activityReviewsRelations = relations(
  activityReviews,
  ({ one }) => ({
    visit: one(visits, {
      fields: [activityReviews.visitId],
      references: [visits.id],
    }),
    reviewer: one(profiles, {
      fields: [activityReviews.reviewedBy],
      references: [profiles.id],
    }),
  })
);

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(profiles, {
    fields: [notifications.userId],
    references: [profiles.id],
  }),
}));

// ─────────────────────────────────────────────────────────────────────────────
// Inferred types
// ─────────────────────────────────────────────────────────────────────────────

export type Hostel = typeof hostels.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type ResidentProfile = typeof residentProfiles.$inferSelect;
export type VisitorProfile = typeof visitorProfiles.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type Vehicle = typeof vehicles.$inferSelect;
export type FavouriteVisitor = typeof favouriteVisitors.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type Visit = typeof visits.$inferSelect;
export type VisitLog = typeof visitLogs.$inferSelect;
export type Verification = typeof verifications.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type ActivityReview = typeof activityReviews.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type DomainEvent = typeof domainEvents.$inferSelect;
export type Consent = typeof consents.$inferSelect;
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
