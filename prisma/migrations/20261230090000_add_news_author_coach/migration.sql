-- Posts written by coaches in the coach app: additive, existing posts keep NULL.
ALTER TABLE "SwimNewsPost" ADD COLUMN IF NOT EXISTS "authorCoachId" TEXT;
