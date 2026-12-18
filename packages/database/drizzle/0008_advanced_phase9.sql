CREATE TYPE "public"."circle_invitation_status" AS ENUM('pending', 'accepted', 'declined', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."circle_join_policy" AS ENUM('open', 'request', 'invite');--> statement-breakpoint
CREATE TYPE "public"."circle_join_request_status" AS ENUM('pending', 'approved', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."circle_member_role" AS ENUM('owner', 'moderator', 'member');--> statement-breakpoint
CREATE TYPE "public"."circle_status" AS ENUM('active', 'closed');--> statement-breakpoint
CREATE TYPE "public"."community_activity_kind" AS ENUM('themed_room', 'group_activity', 'language_exchange', 'event');--> statement-breakpoint
CREATE TYPE "public"."prompt_depth" AS ENUM('light', 'medium', 'deep');--> statement-breakpoint
CREATE TYPE "public"."reputation_event_kind" AS ENUM('conversation_completed', 'positive_feedback', 'good_standing', 'helpful_report');--> statement-breakpoint
CREATE TABLE "circles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"join_policy" "circle_join_policy" DEFAULT 'request' NOT NULL,
	"max_members" smallint DEFAULT 12 NOT NULL,
	"discoverable" boolean DEFAULT true NOT NULL,
	"status" "circle_status" DEFAULT 'active' NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "circles_name_length" CHECK (char_length("circles"."name") between 2 and 60),
	CONSTRAINT "circles_description_length" CHECK (char_length("circles"."description") <= 500),
	CONSTRAINT "circles_max_members_range" CHECK ("circles"."max_members" between 3 and 25)
);--> statement-breakpoint
CREATE TABLE "circle_members" (
	"circle_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "circle_member_role" DEFAULT 'member' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "circle_members_circle_id_user_id_pk" PRIMARY KEY("circle_id","user_id")
);--> statement-breakpoint
CREATE TABLE "circle_join_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"circle_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"message" text,
	"status" "circle_join_request_status" DEFAULT 'pending' NOT NULL,
	"responded_by_id" uuid,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "circle_join_requests_message_length" CHECK ("circle_join_requests"."message" is null or char_length("circle_join_requests"."message") <= 300)
);--> statement-breakpoint
CREATE TABLE "circle_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"circle_id" uuid NOT NULL,
	"inviter_id" uuid,
	"invitee_id" uuid NOT NULL,
	"status" "circle_invitation_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE "circle_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"circle_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "circle_posts_body_length" CHECK (char_length("circle_posts"."body") between 1 and 2000)
);--> statement-breakpoint
CREATE TABLE "circle_post_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "circle_post_replies_body_length" CHECK (char_length("circle_post_replies"."body") between 1 and 1000)
);--> statement-breakpoint
CREATE TABLE "reputation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "reputation_event_kind" NOT NULL,
	"points" smallint NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reputation_events_points_positive" CHECK ("reputation_events"."points" between 1 and 10),
	CONSTRAINT "reputation_events_source_length" CHECK (char_length("reputation_events"."source_type") between 1 and 40 and char_length("reputation_events"."source_id") between 1 and 120)
);--> statement-breakpoint
CREATE TABLE "conversation_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" uuid NOT NULL,
	"rater_id" uuid NOT NULL,
	"ratee_id" uuid NOT NULL,
	"helpful" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_feedback_no_self" CHECK ("conversation_feedback"."rater_id" <> "conversation_feedback"."ratee_id")
);--> statement-breakpoint
CREATE TABLE "member_badges" (
	"user_id" uuid NOT NULL,
	"badge_key" text NOT NULL,
	"earned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_badges_user_id_badge_key_pk" PRIMARY KEY("user_id","badge_key"),
	CONSTRAINT "member_badges_key_format" CHECK ("member_badges"."badge_key" ~ '^[a-z][a-z0-9_]{1,39}$')
);--> statement-breakpoint
CREATE TABLE "prompt_decks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prompt_decks_slug_format" CHECK ("prompt_decks"."slug" ~ '^[a-z][a-z0-9-]{1,39}$')
);--> statement-breakpoint
CREATE TABLE "prompts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deck_id" uuid NOT NULL,
	"text" text NOT NULL,
	"depth" "prompt_depth" DEFAULT 'medium' NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prompts_text_length" CHECK (char_length("prompts"."text") between 10 and 400)
);--> statement-breakpoint
CREATE TABLE "conversation_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"depth" "prompt_depth" DEFAULT 'medium' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_preferences_topics_max" CHECK (cardinality("conversation_preferences"."topics") <= 8)
);--> statement-breakpoint
CREATE TABLE "community_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" "community_activity_kind" DEFAULT 'group_activity' NOT NULL,
	"interest_slug" text,
	"language_code" text,
	"cta_path" text DEFAULT '/' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_activities_slug_format" CHECK ("community_activities"."slug" ~ '^[a-z][a-z0-9-]{1,59}$'),
	CONSTRAINT "community_activities_title_length" CHECK (char_length("community_activities"."title") between 2 and 100)
);--> statement-breakpoint
CREATE TABLE "activity_favorites" (
	"user_id" uuid NOT NULL,
	"activity_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_favorites_user_id_activity_id_pk" PRIMARY KEY("user_id","activity_id")
);--> statement-breakpoint
CREATE TABLE "language_exchange_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"native_language" text NOT NULL,
	"learning_language" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "language_exchange_native_format" CHECK ("language_exchange_preferences"."native_language" ~ '^[a-z]{2,3}(-[a-z0-9]{2,8})*$'),
	CONSTRAINT "language_exchange_learning_format" CHECK ("language_exchange_preferences"."learning_language" is null or "language_exchange_preferences"."learning_language" ~ '^[a-z]{2,3}(-[a-z0-9]{2,8})*$'),
	CONSTRAINT "language_exchange_not_same" CHECK ("language_exchange_preferences"."learning_language" is null or "language_exchange_preferences"."learning_language" <> "language_exchange_preferences"."native_language")
);--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "circle_id" uuid;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "circle_id" uuid;--> statement-breakpoint
ALTER TABLE "matchmaking_preferences" ADD COLUMN "advanced_matching_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "circles" ADD CONSTRAINT "circles_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_members" ADD CONSTRAINT "circle_members_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_members" ADD CONSTRAINT "circle_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_join_requests" ADD CONSTRAINT "circle_join_requests_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_join_requests" ADD CONSTRAINT "circle_join_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_join_requests" ADD CONSTRAINT "circle_join_requests_responded_by_id_users_id_fk" FOREIGN KEY ("responded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_invitations" ADD CONSTRAINT "circle_invitations_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_invitations" ADD CONSTRAINT "circle_invitations_inviter_id_users_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_invitations" ADD CONSTRAINT "circle_invitations_invitee_id_users_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_posts" ADD CONSTRAINT "circle_posts_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_posts" ADD CONSTRAINT "circle_posts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_post_replies" ADD CONSTRAINT "circle_post_replies_post_id_circle_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."circle_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "circle_post_replies" ADD CONSTRAINT "circle_post_replies_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reputation_events" ADD CONSTRAINT "reputation_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_feedback" ADD CONSTRAINT "conversation_feedback_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_feedback" ADD CONSTRAINT "conversation_feedback_rater_id_users_id_fk" FOREIGN KEY ("rater_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_feedback" ADD CONSTRAINT "conversation_feedback_ratee_id_users_id_fk" FOREIGN KEY ("ratee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_badges" ADD CONSTRAINT "member_badges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompts" ADD CONSTRAINT "prompts_deck_id_prompt_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."prompt_decks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_preferences" ADD CONSTRAINT "conversation_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_favorites" ADD CONSTRAINT "activity_favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_favorites" ADD CONSTRAINT "activity_favorites_activity_id_community_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."community_activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "language_exchange_preferences" ADD CONSTRAINT "language_exchange_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "circles_owner_idx" ON "circles" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "circles_discovery_idx" ON "circles" USING btree ("discoverable","status","created_at");--> statement-breakpoint
CREATE INDEX "circle_members_user_idx" ON "circle_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "circle_join_requests_pending_unique" ON "circle_join_requests" USING btree ("circle_id","user_id") WHERE "circle_join_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "circle_join_requests_circle_status_idx" ON "circle_join_requests" USING btree ("circle_id","status");--> statement-breakpoint
CREATE INDEX "circle_join_requests_user_status_idx" ON "circle_join_requests" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "circle_invitations_pending_unique" ON "circle_invitations" USING btree ("circle_id","invitee_id") WHERE "circle_invitations"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "circle_invitations_invitee_status_idx" ON "circle_invitations" USING btree ("invitee_id","status");--> statement-breakpoint
CREATE INDEX "circle_invitations_circle_idx" ON "circle_invitations" USING btree ("circle_id");--> statement-breakpoint
CREATE INDEX "circle_posts_circle_created_idx" ON "circle_posts" USING btree ("circle_id","created_at");--> statement-breakpoint
CREATE INDEX "circle_posts_author_idx" ON "circle_posts" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "circle_post_replies_post_created_idx" ON "circle_post_replies" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "circle_post_replies_author_idx" ON "circle_post_replies" USING btree ("author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reputation_events_source_unique" ON "reputation_events" USING btree ("user_id","kind","source_type","source_id");--> statement-breakpoint
CREATE INDEX "reputation_events_user_created_idx" ON "reputation_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_feedback_match_rater_unique" ON "conversation_feedback" USING btree ("match_id","rater_id");--> statement-breakpoint
CREATE INDEX "conversation_feedback_ratee_idx" ON "conversation_feedback" USING btree ("ratee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prompt_decks_slug_unique" ON "prompt_decks" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "prompts_deck_position_unique" ON "prompts" USING btree ("deck_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "community_activities_slug_unique" ON "community_activities" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "community_activities_kind_idx" ON "community_activities" USING btree ("kind","is_active");--> statement-breakpoint
CREATE INDEX "activity_favorites_activity_idx" ON "activity_favorites" USING btree ("activity_id");--> statement-breakpoint
CREATE INDEX "rooms_circle_idx" ON "rooms" USING btree ("circle_id");--> statement-breakpoint
CREATE INDEX "events_circle_idx" ON "events" USING btree ("circle_id");--> statement-breakpoint
INSERT INTO "prompt_decks" ("id", "slug", "title", "description") VALUES
  ('c1000000-0000-4000-8000-000000000001', 'call-icebreakers', 'Call icebreakers', 'Easy openers and deeper questions for a 1:1 call.'),
  ('c1000000-0000-4000-8000-000000000002', 'room-icebreakers', 'Room icebreakers', 'Prompts to loosen up a group room.'),
  ('c1000000-0000-4000-8000-000000000003', 'daily-discovery', 'Daily discovery', 'One rotating question each day for everyone.');--> statement-breakpoint
INSERT INTO "prompts" ("id", "deck_id", "text", "depth", "position") VALUES
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'What is something small that made your week better?', 'light', 1),
  ('c2000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001', 'What is a place you would happily go back to tomorrow?', 'light', 2),
  ('c2000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001', 'What is a hobby you got into recently, and what pulled you in?', 'medium', 3),
  ('c2000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-000000000001', 'What is a film, book or show you still think about?', 'medium', 4),
  ('c2000000-0000-4000-8000-000000000005', 'c1000000-0000-4000-8000-000000000001', 'What is something you changed your mind about in the last year?', 'deep', 5),
  ('c2000000-0000-4000-8000-000000000006', 'c1000000-0000-4000-8000-000000000001', 'What is a conversation you wish more people would have?', 'deep', 6),
  ('c2000000-0000-4000-8000-000000000007', 'c1000000-0000-4000-8000-000000000002', 'Share one thing you are looking forward to this week.', 'light', 1),
  ('c2000000-0000-4000-8000-000000000008', 'c1000000-0000-4000-8000-000000000002', 'What is a song you would play to introduce yourself?', 'light', 2),
  ('c2000000-0000-4000-8000-000000000009', 'c1000000-0000-4000-8000-000000000002', 'What is a topic you know a surprising amount about?', 'medium', 3),
  ('c2000000-0000-4000-8000-000000000010', 'c1000000-0000-4000-8000-000000000002', 'What is the best meal you have had with other people?', 'medium', 4),
  ('c2000000-0000-4000-8000-000000000011', 'c1000000-0000-4000-8000-000000000002', 'What is a lesson you learned from a friendship?', 'deep', 5),
  ('c2000000-0000-4000-8000-000000000012', 'c1000000-0000-4000-8000-000000000002', 'What is something you would like to learn from someone here?', 'deep', 6),
  ('c2000000-0000-4000-8000-000000000013', 'c1000000-0000-4000-8000-000000000003', 'What is one small thing you are grateful for today?', 'light', 1),
  ('c2000000-0000-4000-8000-000000000014', 'c1000000-0000-4000-8000-000000000003', 'If you had a free afternoon, what would you do?', 'light', 2),
  ('c2000000-0000-4000-8000-000000000015', 'c1000000-0000-4000-8000-000000000003', 'What is a skill you would like to practise this month?', 'medium', 3),
  ('c2000000-0000-4000-8000-000000000016', 'c1000000-0000-4000-8000-000000000003', 'What is a place you have never been but often think about?', 'medium', 4),
  ('c2000000-0000-4000-8000-000000000017', 'c1000000-0000-4000-8000-000000000003', 'What is a value that guides your decisions?', 'deep', 5),
  ('c2000000-0000-4000-8000-000000000018', 'c1000000-0000-4000-8000-000000000003', 'What is a question you have been sitting with lately?', 'deep', 6),
  ('c2000000-0000-4000-8000-000000000019', 'c1000000-0000-4000-8000-000000000003', 'What is the last thing that made you laugh?', 'light', 7),
  ('c2000000-0000-4000-8000-000000000020', 'c1000000-0000-4000-8000-000000000003', 'Who is someone who made your week better, and why?', 'medium', 8);--> statement-breakpoint
INSERT INTO "community_activities" ("id", "slug", "title", "description", "kind", "interest_slug", "language_code", "cta_path") VALUES
  ('c3000000-0000-4000-8000-000000000001', 'language-exchange-cafe', 'Language exchange cafe', 'Practise a language you are learning with a patient partner. Set your language exchange preference to take part.', 'language_exchange', 'languages', 'en', '/activities#language-exchange'),
  ('c3000000-0000-4000-8000-000000000002', 'slow-sunday-book-club', 'Slow Sunday book club', 'Read one chapter and talk about it with other members in a small room.', 'group_activity', 'books', NULL, '/rooms'),
  ('c3000000-0000-4000-8000-000000000003', 'quiet-coworking-room', 'Quiet co-working room', 'Bring a task and sit alongside other members for a focused hour.', 'themed_room', 'technology', NULL, '/rooms'),
  ('c3000000-0000-4000-8000-000000000004', 'photo-walk', 'Photo walk', 'Take a short walk near you and share one frame with the group.', 'group_activity', 'photography', NULL, '/events'),
  ('c3000000-0000-4000-8000-000000000005', 'cooking-together', 'Cook something simple together', 'Pick a recipe, cook side by side on a call and compare notes.', 'group_activity', 'cooking', NULL, '/rooms'),
  ('c3000000-0000-4000-8000-000000000006', 'film-club-night', 'Film club night', 'Watch a short film or scene and discuss it in a public room.', 'event', 'film', NULL, '/events');--> statement-breakpoint
