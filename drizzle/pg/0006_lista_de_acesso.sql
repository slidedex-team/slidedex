CREATE TABLE "access_list" (
	"user_id" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"number" integer,
	"name" text DEFAULT '' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"requested_at" timestamp (3) with time zone,
	"decided_at" timestamp (3) with time zone,
	"decided_by" text
);
--> statement-breakpoint
INSERT INTO "access_list" ("user_id", "status", "decided_at", "decided_by") VALUES
	('764259870563631114', 'allowed', now(), 'lista inicial'),
	('616386370063302686', 'allowed', now(), 'lista inicial'),
	('474315852284428308', 'allowed', now(), 'lista inicial'),
	('532970259422904340', 'allowed', now(), 'lista inicial'),
	('824381950382178354', 'allowed', now(), 'lista inicial'),
	('507544240054599695', 'allowed', now(), 'lista inicial'),
	('938529449119469588', 'allowed', now(), 'lista inicial')
ON CONFLICT ("user_id") DO NOTHING;
