BEGIN;

CREATE TABLE "pos_financial_ai_analysis_revisions" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "analysisId" TEXT NOT NULL REFERENCES "pos_financial_ai_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "generatedAt" TIMESTAMP(3) NOT NULL,
  "result" JSONB NOT NULL
);

CREATE UNIQUE INDEX "financial_ai_revision_time_key"
  ON "pos_financial_ai_analysis_revisions"("analysisId", "generatedAt");

ALTER TABLE "pos_financial_ai_analysis_revisions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "pos_financial_ai_analysis_revisions" FROM PUBLIC;

DO $$
DECLARE
  api_role TEXT;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
    EXECUTE format('REVOKE ALL ON TABLE "pos_financial_ai_analysis_revisions" FROM %I', api_role);
  END LOOP;
END
$$;

INSERT INTO "pos_financial_ai_analysis_revisions" ("id", "analysisId", "generatedAt", "result")
SELECT "id", "id", "generatedAt", "result"
  FROM "pos_financial_ai_analyses"
 WHERE "kind" = 'monthly' AND "generatedAt" IS NOT NULL AND "result" IS NOT NULL;

COMMIT;
