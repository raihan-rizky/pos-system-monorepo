BEGIN;

CREATE TABLE "pos_financial_ai_analyses" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dateFrom" VARCHAR(10) NOT NULL,
    "dateTo" VARCHAR(10) NOT NULL,
    "result" JSONB,
    "model" TEXT,
    "generatedAt" TIMESTAMP(3),
    "claimToken" TEXT,
    "claimUntil" TIMESTAMP(3),
    CONSTRAINT "pos_financial_ai_analyses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "financial_ai_analysis_range_check" CHECK ("dateFrom" <= "dateTo"),
    CONSTRAINT "financial_ai_analysis_kind_check" CHECK ("kind" IN ('chart', 'weekly')),
    CONSTRAINT "financial_ai_analysis_claim_check" CHECK (("claimToken" IS NULL) = ("claimUntil" IS NULL)),
    CONSTRAINT "financial_ai_analysis_result_check" CHECK (
        ("result" IS NULL) = ("generatedAt" IS NULL) AND ("result" IS NULL) = ("model" IS NULL)
    ),
    CONSTRAINT "pos_financial_ai_analyses_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "pos_stores"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "financial_ai_analysis_scope_key" ON "pos_financial_ai_analyses"("storeId", "kind", "dateFrom", "dateTo");
CREATE INDEX "financial_ai_analysis_recent_idx" ON "pos_financial_ai_analyses"("storeId", "kind", "dateTo");

CREATE TABLE "pos_financial_ai_analysis_reads" (
    "analysisId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pos_financial_ai_analysis_reads_pkey" PRIMARY KEY ("analysisId", "userId"),
    CONSTRAINT "pos_financial_ai_analysis_reads_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "pos_financial_ai_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "pos_financial_ai_analysis_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "pos_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "pos_financial_ai_analysis_reads_userId_idx" ON "pos_financial_ai_analysis_reads"("userId");

ALTER TABLE "pos_financial_ai_analyses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pos_financial_ai_analysis_reads" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "pos_financial_ai_analyses", "pos_financial_ai_analysis_reads" FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE "pos_financial_ai_analyses", "pos_financial_ai_analysis_reads" FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE "pos_financial_ai_analyses", "pos_financial_ai_analysis_reads" FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        REVOKE ALL ON TABLE "pos_financial_ai_analyses", "pos_financial_ai_analysis_reads" FROM service_role;
    END IF;
END
$$;

COMMIT;
