-- Journal des notifications envoyées (historique consultable dans l'UI).
CREATE TABLE "NotificationLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignId" TEXT,
    "campaignName" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "severity" "AlertSeverity" NOT NULL,
    "metric" TEXT NOT NULL,
    "targetLabel" TEXT,
    "subject" TEXT NOT NULL,
    "recipients" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "errorMessage" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "NotificationLog_organizationId_sentAt_idx" ON "NotificationLog"("organizationId", "sentAt");
CREATE INDEX "NotificationLog_campaignId_idx" ON "NotificationLog"("campaignId");

ALTER TABLE "NotificationLog" ADD CONSTRAINT "NotificationLog_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
