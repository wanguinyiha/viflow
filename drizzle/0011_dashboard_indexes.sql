CREATE INDEX "idx_visit_logs_created" ON "visit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_visits_hostel_created" ON "visits" USING btree ("hostel_id","created_at");