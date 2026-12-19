CREATE TABLE "usage_counts" (
	"day" text NOT NULL,
	"key" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_counts_day_key_pk" PRIMARY KEY("day","key")
);
--> statement-breakpoint
CREATE TABLE "usage_users" (
	"day" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "usage_users_day_user_id_pk" PRIMARY KEY("day","user_id")
);
