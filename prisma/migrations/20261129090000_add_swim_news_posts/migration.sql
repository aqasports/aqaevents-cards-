-- Members app news: additive migration (1 new table, no foreign key)

-- CreateTable
CREATE TABLE "SwimNewsPost" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "titleAr" TEXT,
    "bodyAr" TEXT,
    "imageUrl" TEXT,
    "audience" TEXT NOT NULL DEFAULT 'all',
    "audienceValue" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "authorAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SwimNewsPost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SwimNewsPost_status_publishedAt_idx" ON "SwimNewsPost"("status", "publishedAt");
