ALTER TABLE "hostels" ADD COLUMN "id_photo_days" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "visitor_profiles" ADD COLUMN "id_document_uploaded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hostels" ADD CONSTRAINT "hostels_id_photo_days_check" CHECK (id_photo_days between 1 and 365);