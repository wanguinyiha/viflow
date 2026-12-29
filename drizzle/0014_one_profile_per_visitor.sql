-- Older demo data put several visitors under one account. Each of them gets an
-- account of their own, without a password, before the rule below applies.
INSERT INTO "profiles" ("full_name", "email", "phone", "role", "hostel_id", "email_verified_at")
SELECT DISTINCT ON (lower(v."email")) v."full_name", v."email", v."phone", 'visitor', o."hostel_id", now()
FROM "visitor_profiles" v JOIN "profiles" o ON o."id" = v."user_id"
WHERE lower(v."email") <> lower(o."email")
  AND (SELECT count(*) FROM "visitor_profiles" s WHERE s."user_id" = v."user_id") > 1
  AND NOT EXISTS (SELECT 1 FROM "profiles" p WHERE lower(p."email") = lower(v."email"));--> statement-breakpoint
UPDATE "visitor_profiles" v SET "user_id" = p."id"
FROM "profiles" p
WHERE lower(p."email") = lower(v."email") AND p."id" <> v."user_id" AND p."role" = 'visitor'
  AND (SELECT count(*) FROM "visitor_profiles" s WHERE s."user_id" = v."user_id") > 1
  AND NOT EXISTS (SELECT 1 FROM "visitor_profiles" t WHERE t."user_id" = p."id");--> statement-breakpoint
DROP INDEX "idx_visitor_profiles_user_id";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_visitor_profiles_user" ON "visitor_profiles" USING btree ("user_id");
