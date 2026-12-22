ALTER TABLE "club_invites" ADD COLUMN "role" varchar(8) DEFAULT 'student' NOT NULL;--> statement-breakpoint
ALTER TABLE "club_memberships" ADD COLUMN "is_lead" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "account_type" varchar(16) DEFAULT 'student' NOT NULL;--> statement-breakpoint
ALTER TABLE "club_invites" ADD CONSTRAINT "club_invite_role" CHECK ("club_invites"."role" in ('student','mentor'));--> statement-breakpoint
ALTER TABLE "club_memberships" ADD CONSTRAINT "club_membership_lead_is_student" CHECK (not "club_memberships"."is_lead" or "club_memberships"."role" = 'student');--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_account_type" CHECK ("users"."account_type" in ('student','faculty'));--> statement-breakpoint
-- Existing staff become faculty accounts; everyone else stays a student account.
UPDATE "users" SET "account_type" = 'faculty' WHERE "id" IN (SELECT "user_id" FROM "club_memberships" WHERE "role" IN ('owner','mentor'));
