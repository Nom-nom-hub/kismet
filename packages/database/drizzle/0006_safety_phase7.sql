-- Phase 7: trust and safety (appeals and age-assurance checks).
CREATE TYPE "public"."appeal_status" AS ENUM('submitted', 'under_review', 'upheld', 'overturned', 'withdrawn');
--> statement-breakpoint
CREATE TYPE "public"."age_assurance_check_status" AS ENUM('pending', 'verified', 'failed');
--> statement-breakpoint
CREATE TABLE "appeals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "restriction_id" uuid,
  "case_id" uuid,
  "status" "appeal_status" DEFAULT 'submitted' NOT NULL,
  "reason" text NOT NULL,
  "decision_reason" text,
  "decided_by_id" uuid,
  "decided_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "appeals_reason_length" CHECK (char_length("reason") BETWEEN 10 AND 2000),
  CONSTRAINT "appeals_decision_reason_length" CHECK ("decision_reason" IS NULL OR char_length("decision_reason") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_restriction_id_account_restrictions_id_fk" FOREIGN KEY ("restriction_id") REFERENCES "public"."account_restrictions"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_case_id_moderation_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."moderation_cases"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
CREATE INDEX "appeals_user_idx" ON "appeals" USING btree ("user_id","created_at");
CREATE INDEX "appeals_queue_idx" ON "appeals" USING btree ("status","created_at");
--> statement-breakpoint
CREATE TABLE "age_assurance_checks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "status" "age_assurance_check_status" NOT NULL,
  "assurance_level" text,
  "reference" text,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "age_assurance_checks_provider_length" CHECK (char_length("provider") BETWEEN 1 AND 64)
);
--> statement-breakpoint
ALTER TABLE "age_assurance_checks" ADD CONSTRAINT "age_assurance_checks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "age_assurance_checks_user_idx" ON "age_assurance_checks" USING btree ("user_id","created_at");
