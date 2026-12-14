CREATE TABLE `team_battles` (
	`id` text PRIMARY KEY NOT NULL,
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`message_id` text,
	`status` text NOT NULL,
	`version_group` text NOT NULL,
	`players` text NOT NULL,
	`state` text,
	`log` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL
);
