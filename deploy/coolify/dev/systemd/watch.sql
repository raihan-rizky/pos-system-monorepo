\set ON_ERROR_STOP on

BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '500ms';

\if :{?watch_as_of}
\else
SELECT clock_timestamp() AS watch_as_of \gset
\endif

WITH requested AS (
  SELECT :'first_cutoff'::date AS first_cutoff,
         :'watch_as_of'::timestamptz AS as_of
), expected AS (
  SELECT first_cutoff,
         date_trunc('month', (as_of - interval '5 minutes') AT TIME ZONE 'Asia/Jakarta') AS local_cutoff
  FROM requested
), job AS (
  SELECT jobid
  FROM cron.job
  WHERE jobname = 'inventory-month-close'
    AND username = current_user
    AND database = current_database()
    AND schedule = '59 16 * * *'
    AND active
    AND nodename = current_setting('cron.host', true)
    AND nodeport = current_setting('port')::integer
    AND current_setting('cron.timezone', true) IN ('GMT', 'UTC', 'Etc/UTC')
    AND current_setting('cron.use_background_workers', true) = 'off'
    AND current_setting('cron.log_run', true) = 'on'
), cutoff AS (
  SELECT first_cutoff, local_cutoff, local_cutoff AT TIME ZONE 'Asia/Jakarta' AS instant
  FROM expected
)
SELECT CASE
         WHEN NOT isfinite(first_cutoff) OR extract(day FROM first_cutoff) <> 1 THEN 'invalid_start'
         WHEN NOT EXISTS (SELECT 1 FROM job) THEN 'invalid_job'
         WHEN local_cutoff::date < first_cutoff THEN 'pending'
         WHEN run.jobid IS NULL THEN 'missing_run'
         WHEN run.status IS DISTINCT FROM 'succeeded'
           OR run.end_time IS NULL OR run.end_time < instant THEN 'failed_run'
         WHEN NOT EXISTS (
           SELECT 1 FROM public.pos_inventory_valuation_v2_closures AS proof
           WHERE proof."cutoff" = instant
             AND proof."closedAt" BETWEEN instant AND instant + interval '5 seconds'
         ) THEN 'missing_marker'
         ELSE 'ok'
       END AS status,
       to_char(greatest(local_cutoff::date, first_cutoff), 'YYYY-MM-DD') AS cutoff_wib
FROM cutoff
LEFT JOIN LATERAL (
  SELECT run.jobid, run.status, run.end_time
  FROM cron.job_run_details AS run
  JOIN job ON job.jobid = run.jobid
  WHERE run.start_time >= instant - interval '1 minute' AND run.start_time < instant
  ORDER BY run.start_time DESC, run.runid DESC
  LIMIT 1
) AS run ON true;
COMMIT;
