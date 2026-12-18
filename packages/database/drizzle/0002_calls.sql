CREATE TYPE "public"."call_status" AS ENUM('ringing', 'accepted', 'ended');--> statement-breakpoint
CREATE TABLE "calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"caller_id" uuid NOT NULL,
	"callee_id" uuid NOT NULL,
	"status" "call_status" DEFAULT 'ringing' NOT NULL,
	"ended_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	CONSTRAINT "calls_distinct_users" CHECK ("calls"."caller_id" <> "calls"."callee_id"),
	CONSTRAINT "calls_ended_after_created" CHECK ("calls"."ended_at" is null or "calls"."ended_at" >= "calls"."created_at"),
	CONSTRAINT "calls_accepted_after_created" CHECK ("calls"."accepted_at" is null or "calls"."accepted_at" >= "calls"."created_at")
);
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_caller_id_users_id_fk" FOREIGN KEY ("caller_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_callee_id_users_id_fk" FOREIGN KEY ("callee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calls_caller_created_idx" ON "calls" USING btree ("caller_id","created_at");--> statement-breakpoint
CREATE INDEX "calls_callee_created_idx" ON "calls" USING btree ("callee_id","created_at");--> statement-breakpoint
CREATE INDEX "calls_status_idx" ON "calls" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "calls_one_active_caller_idx" ON "calls" USING btree ("caller_id") WHERE "calls"."status" in ('ringing', 'accepted');--> statement-breakpoint
CREATE UNIQUE INDEX "calls_one_active_callee_idx" ON "calls" USING btree ("callee_id") WHERE "calls"."status" in ('ringing', 'accepted');