-- Phase 6: communities, group video rooms, events and invites.
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'event_cancelled';
--> statement-breakpoint
CREATE TYPE "public"."room_join_policy" AS ENUM('open', 'approval', 'invite_only');
--> statement-breakpoint
CREATE TYPE "public"."room_join_request_status" AS ENUM('pending', 'approved', 'rejected', 'cancelled');
--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "category" text;
ALTER TABLE "rooms" ADD COLUMN "language" text;
ALTER TABLE "rooms" ADD COLUMN "interests" text[] DEFAULT '{}'::text[] NOT NULL;
ALTER TABLE "rooms" ADD COLUMN "join_policy" "room_join_policy" DEFAULT 'open' NOT NULL;
ALTER TABLE "rooms" ADD COLUMN "is_locked" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_language_format" CHECK ("language" IS NULL OR "language" ~ '^[a-z]{2}$');
--> statement-breakpoint
CREATE INDEX "rooms_discovery_idx" ON "rooms" USING btree ("visibility","status","category");
--> statement-breakpoint
CREATE TABLE "room_join_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "room_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "message" text,
  "status" "room_join_request_status" DEFAULT 'pending' NOT NULL,
  "responded_by_id" uuid,
  "responded_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "room_join_requests_message_length" CHECK ("message" IS NULL OR char_length("message") <= 300)
);
--> statement-breakpoint
ALTER TABLE "room_join_requests" ADD CONSTRAINT "room_join_requests_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "room_join_requests" ADD CONSTRAINT "room_join_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "room_join_requests" ADD CONSTRAINT "room_join_requests_responded_by_id_users_id_fk" FOREIGN KEY ("responded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "room_join_requests_pending_unique" ON "room_join_requests" USING btree ("room_id","user_id") WHERE "status" = 'pending';
CREATE INDEX "room_join_requests_room_status_idx" ON "room_join_requests" USING btree ("room_id","status");
CREATE INDEX "room_join_requests_user_status_idx" ON "room_join_requests" USING btree ("user_id","status");
--> statement-breakpoint
ALTER TABLE "room_invitations" ADD COLUMN "max_uses" integer;
ALTER TABLE "room_invitations" ADD COLUMN "use_count" integer DEFAULT 0 NOT NULL;
ALTER TABLE "room_invitations" ADD COLUMN "revoked_at" timestamp with time zone;
ALTER TABLE "room_invitations" ADD COLUMN "revoked_by_id" uuid;
--> statement-breakpoint
ALTER TABLE "room_invitations" ADD CONSTRAINT "room_invitations_revoked_by_id_users_id_fk" FOREIGN KEY ("revoked_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "room_invitations" ADD CONSTRAINT "room_invitations_uses_check" CHECK ("use_count" >= 0 AND ("max_uses" IS NULL OR ("max_uses" BETWEEN 1 AND 1000 AND "use_count" <= "max_uses")));
--> statement-breakpoint
CREATE UNIQUE INDEX "room_invitations_pending_user_unique" ON "room_invitations" USING btree ("room_id","invitee_id") WHERE "status" = 'pending' AND "invitee_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "room_id" uuid;
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversations" DROP CONSTRAINT "conversations_direct_key_matches_kind";
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_kind_target" CHECK (("kind" = 'direct' AND "direct_key" IS NOT NULL AND "room_id" IS NULL) OR ("kind" = 'group' AND "direct_key" IS NULL));
--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_room_unique" ON "conversations" USING btree ("room_id");
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "reminder_sent_at" timestamp with time zone;
ALTER TABLE "events" ADD COLUMN "cancelled_at" timestamp with time zone;
ALTER TABLE "events" ADD COLUMN "cancelled_by_id" uuid;
--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
CREATE INDEX "events_reminder_idx" ON "events" USING btree ("starts_at") WHERE "reminder_sent_at" IS NULL;
