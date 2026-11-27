-- Members app sign-in: additive migration (4 new tables, no change to existing tables)

-- CreateTable
CREATE TABLE "MemberAccount" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'fr',
    "loginEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberAccountLink" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "relation" TEXT NOT NULL DEFAULT 'self',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberAccountLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberAuthSession" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "platform" TEXT,
    "deviceLabel" TEXT,
    "appVersion" TEXT,
    "pushToken" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberAuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberInvite" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "relation" TEXT NOT NULL DEFAULT 'self',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedByAccountId" TEXT,
    "createdByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MemberAccount_phone_key" ON "MemberAccount"("phone");

-- CreateIndex
CREATE INDEX "MemberAccountLink_memberId_idx" ON "MemberAccountLink"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberAccountLink_accountId_memberId_key" ON "MemberAccountLink"("accountId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberAuthSession_refreshTokenHash_key" ON "MemberAuthSession"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "MemberAuthSession_accountId_idx" ON "MemberAuthSession"("accountId");

-- CreateIndex
CREATE INDEX "MemberAuthSession_expiresAt_idx" ON "MemberAuthSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "MemberInvite_codeHash_key" ON "MemberInvite"("codeHash");

-- CreateIndex
CREATE INDEX "MemberInvite_memberId_idx" ON "MemberInvite"("memberId");

-- AddForeignKey
ALTER TABLE "MemberAccountLink" ADD CONSTRAINT "MemberAccountLink_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MemberAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberAccountLink" ADD CONSTRAINT "MemberAccountLink_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "SwimMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberAuthSession" ADD CONSTRAINT "MemberAuthSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MemberAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberInvite" ADD CONSTRAINT "MemberInvite_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "SwimMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
