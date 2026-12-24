ALTER TABLE "training_goals" ADD COLUMN "target_set_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Existing goals: the last save is the best record of when the target was set.
UPDATE "training_goals" SET "target_set_at" = "updated_at";
