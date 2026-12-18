CREATE TABLE `mystery_gift_claims` (
	`gift_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`received_at` integer NOT NULL,
	`delivered_at` integer,
	PRIMARY KEY(`gift_id`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `mystery_gifts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`title` text NOT NULL,
	`subtitle` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`background` integer DEFAULT 0 NOT NULL,
	`reward` text,
	`valid_days` integer,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`published_at` integer
);
