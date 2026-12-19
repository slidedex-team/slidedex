CREATE TABLE "player_threads" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"parent_id" text NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "player_threads_guild_id_user_id_pk" PRIMARY KEY("guild_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "guild_settings" ADD COLUMN "game_channel_id" text;--> statement-breakpoint
ALTER TABLE "guild_settings" ADD COLUMN "announce_channel_id" text;--> statement-breakpoint
ALTER TABLE "guild_settings" ADD COLUMN "spawn_interval_minutes" integer;--> statement-breakpoint
CREATE INDEX "player_threads_thread" ON "player_threads" USING btree ("thread_id");