-- Each room is let to one student. Which of several has to move is not for a
-- migration to decide, so it stops and changes nothing.
DO $$
DECLARE shared text;
BEGIN
  SELECT string_agg(DISTINCT 'block ' || r.block || ' room ' || r.room_number, ', ') INTO shared
  FROM rooms r WHERE (SELECT count(*) FROM resident_profiles p WHERE p.room_id = r.id) > 1;
  IF shared IS NOT NULL THEN
    RAISE EXCEPTION 'More than one resident lives in: %. Move the others to free rooms first, then migrate again.', shared;
  END IF;
END $$;--> statement-breakpoint
UPDATE "notifications" SET "link" = '/dashboard/admin' WHERE "link" = '/dashboard/admin/roll-call';--> statement-breakpoint
ALTER TABLE "rooms" DROP CONSTRAINT "rooms_capacity_check";--> statement-breakpoint
DROP INDEX "idx_resident_profiles_room_id";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_resident_profiles_room" ON "resident_profiles" USING btree ("room_id");--> statement-breakpoint
ALTER TABLE "hostels" DROP COLUMN "visiting_hours";--> statement-breakpoint
ALTER TABLE "hostels" DROP COLUMN "curfew_end";--> statement-breakpoint
ALTER TABLE "rooms" DROP COLUMN "capacity";--> statement-breakpoint
ALTER TABLE "visits" DROP COLUMN "late_alert_at";