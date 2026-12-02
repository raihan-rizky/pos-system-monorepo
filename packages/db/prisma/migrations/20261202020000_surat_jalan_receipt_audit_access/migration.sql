ALTER TABLE "pos_surat_jalan_receipt_revisions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "pos_surat_jalan_receipt_revisions" FROM PUBLIC;

DO $$
DECLARE
  api_role text;
BEGIN
  FOR api_role IN
    SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE "pos_surat_jalan_receipt_revisions" FROM %I', api_role);
  END LOOP;
END $$;
