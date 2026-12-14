CREATE TABLE `campaigns` (
	`user_id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`channel_id` text,
	`message_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `trainers`(`user_id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
DELETE FROM `battles`;
--> statement-breakpoint
DELETE FROM `team_battles`;
--> statement-breakpoint
DELETE FROM `bag_items`;
--> statement-breakpoint
DELETE FROM `pokemon`;
--> statement-breakpoint
DELETE FROM `trainers`;
--> statement-breakpoint
DELETE FROM `guild_settings`;
