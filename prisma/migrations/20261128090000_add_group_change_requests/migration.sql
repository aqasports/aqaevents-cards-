-- Members app group change requests: additive migration (1 new table)

-- CreateTable
CREATE TABLE "SwimGroupChangeRequest" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "accountId" TEXT,
    "kind" TEXT NOT NULL,
    "fromGroupId" TEXT,
    "toGroupId" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decisionNote" TEXT,
    "decidedByAdminId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SwimGroupChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SwimGroupChangeRequest_status_createdAt_idx" ON "SwimGroupChangeRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SwimGroupChangeRequest_memberId_createdAt_idx" ON "SwimGroupChangeRequest"("memberId", "createdAt");

-- AddForeignKey
ALTER TABLE "SwimGroupChangeRequest" ADD CONSTRAINT "SwimGroupChangeRequest_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "SwimMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwimGroupChangeRequest" ADD CONSTRAINT "SwimGroupChangeRequest_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MemberAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwimGroupChangeRequest" ADD CONSTRAINT "SwimGroupChangeRequest_toGroupId_fkey" FOREIGN KEY ("toGroupId") REFERENCES "SwimGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
