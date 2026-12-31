-- Payments declared and longer plans asked for in the members app.
-- Additive only: 1 new table. No existing row or column is changed.

CREATE TABLE IF NOT EXISTS "SwimMemberRequest" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "accountId" TEXT,
    "kind" TEXT NOT NULL,
    "method" TEXT,
    "amountDA" INTEGER NOT NULL,
    "targetDuration" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decisionNote" TEXT,
    "decidedByAdminId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SwimMemberRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SwimMemberRequest_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "SwimMember"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SwimMemberRequest_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MemberAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SwimMemberRequest_status_createdAt_idx" ON "SwimMemberRequest"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "SwimMemberRequest_memberId_createdAt_idx" ON "SwimMemberRequest"("memberId", "createdAt");

-- Two taps, or two phones, cannot leave two open requests of the same kind.
CREATE UNIQUE INDEX IF NOT EXISTS "SwimMemberRequest_one_pending_key" ON "SwimMemberRequest"("memberId", "kind") WHERE "status" = 'pending';
