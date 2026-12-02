ALTER TABLE "pos_surat_jalan_items"
  DROP CONSTRAINT "pos_surat_jalan_items_transactionItemId_fkey",
  ALTER COLUMN "transactionItemId" DROP NOT NULL,
  ADD CONSTRAINT "pos_surat_jalan_items_transactionItemId_fkey"
    FOREIGN KEY ("transactionItemId") REFERENCES "pos_transaction_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "pos_surat_jalan_receipt_revisions" (
  "id" TEXT NOT NULL,
  "suratJalanId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorName" TEXT,
  "before" JSONB NOT NULL,
  "after" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pos_surat_jalan_receipt_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pos_surat_jalan_receipt_revisions_suratJalanId_fkey"
    FOREIGN KEY ("suratJalanId") REFERENCES "pos_surat_jalan"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "pos_surat_jalan_receipt_revisions_suratJalanId_createdAt_idx"
  ON "pos_surat_jalan_receipt_revisions"("suratJalanId", "createdAt");
