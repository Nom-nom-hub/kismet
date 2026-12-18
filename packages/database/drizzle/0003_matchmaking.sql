ALTER TYPE "public"."region_preference" ADD VALUE 'same_timezone';--> statement-breakpoint
CREATE TABLE "matchmaking_queue" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"joined_seq" bigserial NOT NULL,
	"disconnected_at" timestamp with time zone,
	"widened_at" timestamp with time zone,
	"no_match_notified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "matchmaking_skips" (
	"user_id" uuid NOT NULL,
	"day" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "matchmaking_skips_user_id_day_pk" PRIMARY KEY("user_id","day"),
	CONSTRAINT "matchmaking_skips_day_format" CHECK ("matchmaking_skips"."day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "matchmaking_skips_count_non_negative" CHECK ("matchmaking_skips"."count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "call_id" uuid;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "filters" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "matchmaking_queue" ADD CONSTRAINT "matchmaking_queue_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matchmaking_skips" ADD CONSTRAINT "matchmaking_skips_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "matchmaking_queue_joined_idx" ON "matchmaking_queue" USING btree ("joined_at","joined_seq");--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "matches_call_idx" ON "matches" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "matches_pair_started_idx" ON "matches" USING btree (least("user_a_id", "user_b_id"),greatest("user_a_id", "user_b_id"),"started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matches_one_active_user_a_idx" ON "matches" USING btree ("user_a_id") WHERE "matches"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "matches_one_active_user_b_idx" ON "matches" USING btree ("user_b_id") WHERE "matches"."status" = 'active';--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_outcome_allowed" CHECK ("matches"."ended_reason" is null or "matches"."ended_reason" in ('completed', 'skipped', 'expired', 'peer_left'));