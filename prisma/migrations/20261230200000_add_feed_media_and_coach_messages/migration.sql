-- AQA feed (media, likes, comments), coach messages, YELL and coach photo.
-- Additive only: 5 new tables, new nullable columns. No existing row or column is changed.

ALTER TABLE "Coach" ADD COLUMN IF NOT EXISTS "photoPublicId" TEXT;
ALTER TABLE "Coach" ADD COLUMN IF NOT EXISTS "photoVersion" INTEGER;
ALTER TABLE "ChatThread" ADD COLUMN IF NOT EXISTS "key" TEXT;
ALTER TABLE "ChatThread" ADD COLUMN IF NOT EXISTS "coach2Id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "ChatThread_key_key" ON "ChatThread"("key");
CREATE INDEX IF NOT EXISTS "ChatThread_coach2Id_idx" ON "ChatThread"("coach2Id");

CREATE TABLE IF NOT EXISTS "SwimPostMedia" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SwimPostMedia_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SwimPostMedia_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SwimNewsPost"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SwimPostLike" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "accountId" TEXT,
    "coachId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SwimPostLike_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SwimPostLike_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SwimNewsPost"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SwimPostComment" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "accountId" TEXT,
    "memberId" TEXT,
    "coachId" TEXT,
    "body" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "hiddenAt" TIMESTAMP(3),
    "hiddenByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SwimPostComment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SwimPostComment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SwimNewsPost"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SwimCommentReport" (
    "id" TEXT NOT NULL,
    "commentId" TEXT NOT NULL,
    "reporterAccountId" TEXT,
    "reporterCoachId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolvedByAdminId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SwimCommentReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SwimCommentReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "SwimPostComment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "CoachYell" (
    "id" TEXT NOT NULL,
    "coachId" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "hiddenAt" TIMESTAMP(3),
    "hiddenByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoachYell_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SwimPostMedia_publicId_key" ON "SwimPostMedia"("publicId");
CREATE INDEX IF NOT EXISTS "SwimPostMedia_postId_position_idx" ON "SwimPostMedia"("postId", "position");
CREATE UNIQUE INDEX IF NOT EXISTS "SwimPostLike_postId_accountId_key" ON "SwimPostLike"("postId", "accountId");
CREATE UNIQUE INDEX IF NOT EXISTS "SwimPostLike_postId_coachId_key" ON "SwimPostLike"("postId", "coachId");
CREATE INDEX IF NOT EXISTS "SwimPostComment_postId_createdAt_idx" ON "SwimPostComment"("postId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "SwimCommentReport_commentId_reporterAccountId_key" ON "SwimCommentReport"("commentId", "reporterAccountId");
CREATE UNIQUE INDEX IF NOT EXISTS "SwimCommentReport_commentId_reporterCoachId_key" ON "SwimCommentReport"("commentId", "reporterCoachId");
CREATE INDEX IF NOT EXISTS "SwimCommentReport_status_createdAt_idx" ON "SwimCommentReport"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "CoachYell_createdAt_idx" ON "CoachYell"("createdAt");
CREATE INDEX IF NOT EXISTS "CoachYell_coachId_createdAt_idx" ON "CoachYell"("coachId", "createdAt");
