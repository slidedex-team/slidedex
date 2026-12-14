CREATE TABLE `guild_settings` (
	`guild_id` text PRIMARY KEY NOT NULL,
	`region` text DEFAULT 'kanto' NOT NULL,
	`spawn_channel_ids` text DEFAULT '[]' NOT NULL,
	`spawns_enabled` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pokemon` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`index` integer NOT NULL,
	`species` integer NOT NULL,
	`form` text NOT NULL,
	`personality` integer NOT NULL,
	`ot_id` integer NOT NULL,
	`shiny` integer NOT NULL,
	`level` integer NOT NULL,
	`experience` integer NOT NULL,
	`ivs` text NOT NULL,
	`evs` text NOT NULL,
	`nature` text NOT NULL,
	`ability_slot` integer NOT NULL,
	`gender` text NOT NULL,
	`moves` text NOT NULL,
	`held_item` text,
	`friendship` integer NOT NULL,
	`ball` text NOT NULL,
	`met_level` integer NOT NULL,
	`met_location` text NOT NULL,
	`version_group` text NOT NULL,
	`nickname` text,
	`guild_id` text,
	`caught_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `trainers`(`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pokemon_owner_index` ON `pokemon` (`owner_id`,`index`);--> statement-breakpoint
CREATE INDEX `pokemon_owner_species` ON `pokemon` (`owner_id`,`species`);--> statement-breakpoint
CREATE TABLE `trainers` (
	`user_id` text PRIMARY KEY NOT NULL,
	`trainer_id` integer NOT NULL,
	`secret_id` integer NOT NULL,
	`money` integer DEFAULT 3000 NOT NULL,
	`selected_pokemon_id` integer,
	`next_index` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
