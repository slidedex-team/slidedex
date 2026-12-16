CREATE TABLE `achievements` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `missions` (
	`user_id` text NOT NULL,
	`period` text NOT NULL,
	`progress` text NOT NULL,
	`done` text NOT NULL,
	PRIMARY KEY(`user_id`, `period`)
);
--> statement-breakpoint
ALTER TABLE `trainers` ADD `title` text;