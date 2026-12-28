CREATE TABLE "deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hostel_id" uuid NOT NULL,
	"resident_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"courier_name" text NOT NULL,
	"company" text,
	"phone" text,
	"plate" text,
	"entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"leave_by" timestamp with time zone NOT NULL,
	"left_at" timestamp with time zone,
	"late_alert_at" timestamp with time zone,
	"recorded_by" uuid
);
--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_resident_id_profiles_id_fk" FOREIGN KEY ("resident_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_recorded_by_profiles_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_deliveries_hostel_entered" ON "deliveries" USING btree ("hostel_id","entered_at");--> statement-breakpoint
CREATE INDEX "idx_deliveries_inside" ON "deliveries" USING btree ("hostel_id") WHERE left_at is null;