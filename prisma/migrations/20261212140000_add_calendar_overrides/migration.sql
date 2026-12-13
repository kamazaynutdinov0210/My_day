-- CreateTable
CREATE TABLE "calendar_event_overrides" (
    "id" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "occurrenceStartAt" TIMESTAMP(3) NOT NULL,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT,
    "description" TEXT,
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "location" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calendar_event_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "calendar_event_overrides_seriesId_idx" ON "calendar_event_overrides"("seriesId");

-- CreateIndex
CREATE INDEX "calendar_event_overrides_userId_idx" ON "calendar_event_overrides"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_event_overrides_seriesId_occurrenceStartAt_key" ON "calendar_event_overrides"("seriesId", "occurrenceStartAt");

-- AddForeignKey
ALTER TABLE "calendar_event_overrides" ADD CONSTRAINT "calendar_event_overrides_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "calendar_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_event_overrides" ADD CONSTRAINT "calendar_event_overrides_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
