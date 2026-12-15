CREATE TABLE `pokedex` (
	`user_id` text NOT NULL,
	`species` integer NOT NULL,
	`caught` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`user_id`, `species`),
	FOREIGN KEY (`user_id`) REFERENCES `trainers`(`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT OR IGNORE INTO `pokedex` (`user_id`, `species`, `caught`) SELECT DISTINCT `owner_id`, `species`, 1 FROM `pokemon`;
