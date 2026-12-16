CREATE TABLE `chat_awards` (
	`guild_id` text NOT NULL,
	`week` text NOT NULL,
	`awarded_at` integer NOT NULL,
	PRIMARY KEY(`guild_id`, `week`)
);
--> statement-breakpoint
CREATE TABLE `chat_players` (
	`user_id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`day_messages` integer DEFAULT 0 NOT NULL,
	`friendship_day` integer DEFAULT 0 NOT NULL,
	`streak` integer DEFAULT 0 NOT NULL,
	`streak_day` text,
	`best_streak` integer DEFAULT 0 NOT NULL,
	`egg_steps` integer DEFAULT 0 NOT NULL,
	`messages` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `chat_weeks` (
	`guild_id` text NOT NULL,
	`week` text NOT NULL,
	`user_id` text NOT NULL,
	`points` integer DEFAULT 0 NOT NULL,
	`channel_id` text NOT NULL,
	PRIMARY KEY(`guild_id`, `week`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `chat_weeks_week` ON `chat_weeks` (`week`);