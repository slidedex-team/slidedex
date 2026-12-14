CREATE TABLE `battles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`message_id` text,
	`party_ids` text NOT NULL,
	`state` text NOT NULL,
	`log` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `trainers`(`user_id`) ON UPDATE no action ON DELETE no action
);
