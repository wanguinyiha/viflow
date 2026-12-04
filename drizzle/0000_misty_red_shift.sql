CREATE TYPE "public"."invitation_status" AS ENUM('pending', 'accepted', 'declined', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('super_admin', 'admin', 'resident', 'guard', 'visitor');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('pending', 'verified', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."visit_status" AS ENUM('pending', 'authorized', 'checked_in', 'checked_out', 'cancelled', 'expired', 'denied');--> statement-breakpoint
CREATE TABLE "activity_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" uuid NOT NULL,
	"reviewed_by" uuid NOT NULL,
	"action" text NOT NULL,
	"reason" text NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_reviews_action_check" CHECK (action IN ('flagged', 'resolved', 'escalated'))
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"details" jsonb,
	"ip_address" text,
	"hostel_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"policy_version" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"withdrawn_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "domain_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"actor_id" uuid,
	"hostel_id" uuid,
	"entity_type" text,
	"entity_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "favourite_visitors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resident_id" uuid NOT NULL,
	"visitor_id" uuid NOT NULL,
	"label" text,
	"visitor_name" text,
	"visitor_email" text,
	"visitor_phone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hostels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"logo_url" text,
	"cover_photo_url" text,
	"visiting_hours" text DEFAULT '8:00 AM - 9:00 PM' NOT NULL,
	"curfew_end" time,
	"status" text DEFAULT 'active' NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hostels_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_code" text NOT NULL,
	"resident_id" uuid NOT NULL,
	"visitor_id" uuid,
	"visitor_email" text NOT NULL,
	"visitor_name" text,
	"room_id" uuid NOT NULL,
	"hostel_id" uuid,
	"visit_start" timestamp with time zone NOT NULL,
	"visit_end" timestamp with time zone,
	"reason" text,
	"vehicle_registration" text,
	"status" "invitation_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_visit_code_unique" UNIQUE("visit_code")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"type" text NOT NULL,
	"read" boolean DEFAULT false NOT NULL,
	"entity_type" text,
	"entity_id" uuid,
	"link" text,
	"kind" text DEFAULT 'notification' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"role" "user_role" DEFAULT 'visitor' NOT NULL,
	"hostel_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "resident_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"student_number" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resident_profiles_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "resident_profiles_room_id_unique" UNIQUE("room_id"),
	CONSTRAINT "resident_profiles_status_check" CHECK (status IN ('pending_verification', 'active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid,
	"room_number" text NOT NULL,
	"block" text NOT NULL,
	"floor" integer NOT NULL,
	"capacity" integer DEFAULT 4 NOT NULL,
	"is_occupied" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_floor_check" CHECK (floor >= 1),
	CONSTRAINT "rooms_capacity_check" CHECK (capacity >= 1)
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visitor_id" uuid NOT NULL,
	"registration_number" text NOT NULL,
	"make" text,
	"model" text,
	"color" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicles_registration_number_unique" UNIQUE("registration_number")
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" uuid NOT NULL,
	"visitor_id" uuid NOT NULL,
	"verified_by" uuid,
	"status" "verification_status" DEFAULT 'pending' NOT NULL,
	"method" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" uuid NOT NULL,
	"action" text NOT NULL,
	"performed_by" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visitor_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"id_number" text,
	"id_document_url" text,
	"id_verified" boolean DEFAULT false NOT NULL,
	"photo_url" text,
	"photo_verified" boolean DEFAULT false NOT NULL,
	"extracted_id_number" text,
	"ai_confidence_score" numeric(5, 2),
	"ai_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invitation_id" uuid NOT NULL,
	"visit_code" text NOT NULL,
	"visitor_id" uuid NOT NULL,
	"resident_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"hostel_id" uuid,
	"status" "visit_status" DEFAULT 'pending' NOT NULL,
	"checked_in_at" timestamp with time zone,
	"checked_out_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity_reviews" ADD CONSTRAINT "activity_reviews_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_reviews" ADD CONSTRAINT "activity_reviews_reviewed_by_profiles_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_events" ADD CONSTRAINT "domain_events_actor_id_profiles_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_events" ADD CONSTRAINT "domain_events_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favourite_visitors" ADD CONSTRAINT "favourite_visitors_resident_id_profiles_id_fk" FOREIGN KEY ("resident_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favourite_visitors" ADD CONSTRAINT "favourite_visitors_visitor_id_visitor_profiles_id_fk" FOREIGN KEY ("visitor_id") REFERENCES "public"."visitor_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_resident_id_profiles_id_fk" FOREIGN KEY ("resident_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_visitor_id_visitor_profiles_id_fk" FOREIGN KEY ("visitor_id") REFERENCES "public"."visitor_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resident_profiles" ADD CONSTRAINT "resident_profiles_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resident_profiles" ADD CONSTRAINT "resident_profiles_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_visitor_id_visitor_profiles_id_fk" FOREIGN KEY ("visitor_id") REFERENCES "public"."visitor_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_visitor_id_visitor_profiles_id_fk" FOREIGN KEY ("visitor_id") REFERENCES "public"."visitor_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_verified_by_profiles_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_logs" ADD CONSTRAINT "visit_logs_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_logs" ADD CONSTRAINT "visit_logs_performed_by_profiles_id_fk" FOREIGN KEY ("performed_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitor_profiles" ADD CONSTRAINT "visitor_profiles_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_invitation_id_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_visitor_id_visitor_profiles_id_fk" FOREIGN KEY ("visitor_id") REFERENCES "public"."visitor_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_resident_id_profiles_id_fk" FOREIGN KEY ("resident_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_activity_reviews_visit_id" ON "activity_reviews" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "idx_activity_reviews_action" ON "activity_reviews" USING btree ("action");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_user_id" ON "audit_logs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_action" ON "audit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_entity_type" ON "audit_logs" USING btree ("entity_type");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_created_at" ON "audit_logs" USING btree (created_at DESC);--> statement-breakpoint
CREATE INDEX "idx_audit_logs_hostel" ON "audit_logs" USING btree ("hostel_id");--> statement-breakpoint
CREATE INDEX "idx_consents_user" ON "consents" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_consents_policy" ON "consents" USING btree ("policy_version");--> statement-breakpoint
CREATE INDEX "idx_domain_events_type_created" ON "domain_events" USING btree ("type",created_at DESC);--> statement-breakpoint
CREATE INDEX "idx_domain_events_hostel" ON "domain_events" USING btree ("hostel_id");--> statement-breakpoint
CREATE INDEX "idx_domain_events_entity" ON "domain_events" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_favourite_resident_visitor" ON "favourite_visitors" USING btree ("resident_id","visitor_id");--> statement-breakpoint
CREATE INDEX "idx_favourite_visitors_resident" ON "favourite_visitors" USING btree ("resident_id");--> statement-breakpoint
CREATE INDEX "idx_favourite_visitors_visitor" ON "favourite_visitors" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "idx_hostels_status" ON "hostels" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_idempotency_user_endpoint_key" ON "idempotency_keys" USING btree ("user_id","endpoint","key");--> statement-breakpoint
CREATE INDEX "idx_idempotency_created_at" ON "idempotency_keys" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_invitations_resident_id" ON "invitations" USING btree ("resident_id");--> statement-breakpoint
CREATE INDEX "idx_invitations_visitor_id" ON "invitations" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "idx_invitations_status" ON "invitations" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_invitations_visit_code" ON "invitations" USING btree ("visit_code");--> statement-breakpoint
CREATE INDEX "idx_invitations_hostel" ON "invitations" USING btree ("hostel_id");--> statement-breakpoint
CREATE INDEX "idx_invitations_resident_status" ON "invitations" USING btree ("resident_id","status");--> statement-breakpoint
CREATE INDEX "idx_notifications_user_id" ON "notifications" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_notifications_read" ON "notifications" USING btree ("read");--> statement-breakpoint
CREATE INDEX "idx_notifications_user_read" ON "notifications" USING btree ("user_id","read");--> statement-breakpoint
CREATE INDEX "idx_notifications_entity" ON "notifications" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_profiles_role" ON "profiles" USING btree ("role");--> statement-breakpoint
CREATE INDEX "idx_profiles_hostel" ON "profiles" USING btree ("hostel_id");--> statement-breakpoint
CREATE INDEX "idx_profiles_email_lower" ON "profiles" USING btree (lower(email));--> statement-breakpoint
CREATE INDEX "idx_resident_profiles_user_id" ON "resident_profiles" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_resident_profiles_room_id" ON "resident_profiles" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "idx_resident_profiles_status" ON "resident_profiles" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_rooms_hostel_room_block" ON "rooms" USING btree ("hostel_id","room_number","block");--> statement-breakpoint
CREATE INDEX "idx_rooms_block" ON "rooms" USING btree ("block");--> statement-breakpoint
CREATE INDEX "idx_rooms_is_occupied" ON "rooms" USING btree ("is_occupied");--> statement-breakpoint
CREATE INDEX "idx_rooms_hostel" ON "rooms" USING btree ("hostel_id");--> statement-breakpoint
CREATE INDEX "idx_vehicles_visitor_id" ON "vehicles" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "idx_vehicles_registration" ON "vehicles" USING btree ("registration_number");--> statement-breakpoint
CREATE INDEX "idx_verifications_visit_id" ON "verifications" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "idx_verifications_visitor_id" ON "verifications" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "idx_verifications_status" ON "verifications" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_visit_logs_visit_id" ON "visit_logs" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "idx_visit_logs_action" ON "visit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX "idx_visitor_profiles_user_id" ON "visitor_profiles" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_visitor_profiles_email" ON "visitor_profiles" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_visitor_profiles_id_number" ON "visitor_profiles" USING btree ("id_number");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_visits_invitation" ON "visits" USING btree ("invitation_id");--> statement-breakpoint
CREATE INDEX "idx_visits_invitation_id" ON "visits" USING btree ("invitation_id");--> statement-breakpoint
CREATE INDEX "idx_visits_visitor_id" ON "visits" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "idx_visits_resident_id" ON "visits" USING btree ("resident_id");--> statement-breakpoint
CREATE INDEX "idx_visits_status" ON "visits" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_visits_visit_code" ON "visits" USING btree ("visit_code");--> statement-breakpoint
CREATE INDEX "idx_visits_hostel" ON "visits" USING btree ("hostel_id");--> statement-breakpoint
CREATE INDEX "idx_visits_hostel_status" ON "visits" USING btree ("hostel_id","status");