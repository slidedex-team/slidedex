CREATE TABLE `bag_items` (
	`user_id` text NOT NULL,
	`item` text NOT NULL,
	`quantity` integer NOT NULL,
	PRIMARY KEY(`user_id`, `item`),
	FOREIGN KEY (`user_id`) REFERENCES `trainers`(`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `pokemon` ADD `hp` integer;--> statement-breakpoint
ALTER TABLE `pokemon` ADD `status` text;--> statement-breakpoint
ALTER TABLE `pokemon` ADD `party_slot` integer;