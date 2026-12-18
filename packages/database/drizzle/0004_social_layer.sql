ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'matchmaking_reconnect';--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "show_recently_met" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "notify_reconnects" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ALTER COLUMN "dm_policy" SET DEFAULT 'friends';--> statement-breakpoint
UPDATE "user_preferences" SET "dm_policy" = 'friends' WHERE "dm_policy" = 'everyone';--> statement-breakpoint
CREATE TABLE "recently_met" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"other_user_id" uuid NOT NULL,
	"match_id" uuid,
	"call_id" uuid,
	"met_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recently_met_no_self" CHECK ("recently_met"."user_id" <> "recently_met"."other_user_id")
);
--> statement-breakpoint
ALTER TABLE "recently_met" ADD CONSTRAINT "recently_met_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recently_met" ADD CONSTRAINT "recently_met_other_user_id_users_id_fk" FOREIGN KEY ("other_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recently_met" ADD CONSTRAINT "recently_met_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recently_met" ADD CONSTRAINT "recently_met_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recently_met_user_match_unique" ON "recently_met" USING btree ("user_id","match_id");--> statement-breakpoint
CREATE INDEX "recently_met_user_met_idx" ON "recently_met" USING btree ("user_id","met_at");--> statement-breakpoint
CREATE INDEX "friendships_pair_idx" ON "friendships" USING btree (least("requester_id", "addressee_id"),greatest("requester_id", "addressee_id"));--> statement-breakpoint
CREATE INDEX "message_reactions_message_idx" ON "message_reactions" USING btree ("message_id");