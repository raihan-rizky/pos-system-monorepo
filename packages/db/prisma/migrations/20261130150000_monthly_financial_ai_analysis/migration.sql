BEGIN;

ALTER TABLE "pos_financial_ai_analyses"
  DROP CONSTRAINT "financial_ai_analysis_kind_check",
  ADD CONSTRAINT "financial_ai_analysis_kind_check"
    CHECK ("kind" IN ('chart', 'weekly', 'monthly'));

COMMIT;
