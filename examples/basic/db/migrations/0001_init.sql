-- Demo schema in drizzle-kit style.
CREATE TABLE IF NOT EXISTS "users" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "email" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "teams" ("id" serial PRIMARY KEY, "name" varchar(120) NOT NULL);
--> statement-breakpoint
CREATE TABLE "team_members" (
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL,
  "role" text DEFAULT 'member',
  PRIMARY KEY ("team_id", "user_id")
);
--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "tm_user_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
