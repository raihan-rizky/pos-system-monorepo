BEGIN;

ALTER TABLE "pos_transaction_activities"
  ADD COLUMN "receiptChangeId" TEXT,
  ADD COLUMN "receiptChangeSections" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "receiptTotalBefore" DECIMAL(12,2),
  ADD COLUMN "receiptTotalAfter" DECIMAL(12,2);

ALTER TABLE "pos_transaction_activities"
  DROP CONSTRAINT "pos_transaction_activities_source_check",
  ADD CONSTRAINT "pos_transaction_activities_source_check"
    CHECK ("source" IN ('transaction', 'payment', 'document', 'dispatch', 'stock', 'production', 'receipt_change'));

CREATE INDEX "pos_transaction_activities_source_idx"
  ON "pos_transaction_activities" ("storeId", "source", "occurredAt" DESC, "id" DESC);
CREATE INDEX "pos_transaction_activities_receipt_sections_idx"
  ON "pos_transaction_activities" USING GIN ("receiptChangeSections");

COMMIT;
