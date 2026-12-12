-- Safety alert review (acknowledge/assign), the unknown-visitor log, one
-- employee ID per project, and indexes for the hot project-scoped lists.
-- NOTE: the unique index fails if a project already has two workers with the
-- same employeeId; resolve those duplicates before deploying.
-- AlterTable
ALTER TABLE "safety_alerts" ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT;

-- CreateTable
CREATE TABLE "unknown_visitors" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "cameraId" TEXT,
    "imageUrl" TEXT NOT NULL,
    "closestSimilarity" DECIMAL(5,4),
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "unknown_visitors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "unknown_visitors_projectId_seenAt_idx" ON "unknown_visitors"("projectId", "seenAt");

-- CreateIndex
CREATE INDEX "attendance_records_projectId_date_idx" ON "attendance_records"("projectId", "date");

-- CreateIndex
CREATE INDEX "chat_messages_projectId_createdAt_idx" ON "chat_messages"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "safety_alerts_projectId_createdAt_idx" ON "safety_alerts"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "safety_alerts_workerId_idx" ON "safety_alerts"("workerId");

-- CreateIndex
CREATE INDEX "site_updates_projectId_createdAt_idx" ON "site_updates"("projectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "workers_projectId_employeeId_key" ON "workers"("projectId", "employeeId");

-- AddForeignKey
ALTER TABLE "safety_alerts" ADD CONSTRAINT "safety_alerts_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unknown_visitors" ADD CONSTRAINT "unknown_visitors_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unknown_visitors" ADD CONSTRAINT "unknown_visitors_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "cameras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

