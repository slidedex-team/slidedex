CREATE TABLE "season_awards" (
	"guild_id" text NOT NULL,
	"season" text NOT NULL,
	"awarded_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "season_awards_guild_id_season_pk" PRIMARY KEY("guild_id","season")
);
--> statement-breakpoint
CREATE TABLE "season_points" (
	"user_id" text NOT NULL,
	"season" text NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"place" integer,
	CONSTRAINT "season_points_user_id_season_pk" PRIMARY KEY("user_id","season")
);
--> statement-breakpoint
CREATE INDEX "season_points_season" ON "season_points" USING btree ("season");