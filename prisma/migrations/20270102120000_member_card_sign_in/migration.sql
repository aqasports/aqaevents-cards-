-- Members app: sign-in with the PVC card, then with a password the client chooses.
-- No existing row is changed. An account opened by a card has no phone number.

ALTER TABLE "MemberAccount" ALTER COLUMN "phone" DROP NOT NULL;
ALTER TABLE "MemberAccount" ADD COLUMN IF NOT EXISTS "passwordHash" TEXT;
ALTER TABLE "MemberAccount" ADD COLUMN IF NOT EXISTS "deviceKeyHash" TEXT;
