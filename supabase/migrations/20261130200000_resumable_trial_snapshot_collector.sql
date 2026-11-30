-- Resumable, uncapped ClinicalTrials.gov snapshot collection.
--
-- The previous collector fetched every registry query in one edge-function
-- request. Uncapped, that is ~300 pages and cannot finish inside a worker's
-- wall-clock limit; when a worker died the run stayed "running" forever
-- (2026-W48). The shared cgt_fanout_queue cannot fix this: it is not scheduled
-- in this project, marks rows "sent" before the function finishes, has no
-- place to keep a page cursor, and is paced at 1 call/minute for Anthropic.
--
-- Design:
--   cgt_market_snapshot_cursors  one row per (week, registry query) holding the
--                                ClinicalTrials.gov page token and progress.
--   start_trial_snapshot()       creates the run and its cursors (idempotent).
--   claim_snapshot_cursor()      leases one pending cursor to a worker.
--   tick_trial_snapshot()        every-minute cron: expires dead leases, fails
--                                stalled runs, finalizes finished runs, and
--                                wakes workers for remaining cursors.
--   finalize_trial_snapshot()    marks a run complete only when every query
--                                reached its last page; otherwise partial.

ALTER TABLE public.cgt_market_snapshot_runs
  ADD COLUMN IF NOT EXISTS last_progress_at timestamptz;

CREATE TABLE IF NOT EXISTS public.cgt_market_snapshot_cursors (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_week        text NOT NULL REFERENCES public.cgt_market_snapshot_runs(snapshot_week) ON DELETE CASCADE,
  query                text NOT NULL,
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  page_token           text,
  pages_done           int  NOT NULL DEFAULT 0,
  studies_seen         int  NOT NULL DEFAULT 0,
  registry_total       int,
  consecutive_failures int  NOT NULL DEFAULT 0,
  last_error           text,
  lease_until          timestamptz,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  completed_at         timestamptz,
  UNIQUE (snapshot_week, query)
);

CREATE INDEX IF NOT EXISTS cgt_market_snapshot_cursors_open_idx
  ON public.cgt_market_snapshot_cursors (snapshot_week, status)
  WHERE status IN ('pending', 'running');

ALTER TABLE public.cgt_market_snapshot_cursors ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public read snapshot cursors" ON public.cgt_market_snapshot_cursors;
CREATE POLICY "public read snapshot cursors"
  ON public.cgt_market_snapshot_cursors FOR SELECT TO anon, authenticated USING (true);

-- ---------------------------------------------------------------------------
-- Start (or resume) a week. Returns the run status after the call.
--   * New week: creates the run and one cursor per query.
--   * Week already running: no-op, so a duplicate trigger cannot reset progress.
--   * Week finished: no-op unless p_restart, which clears that week's rows and
--     collects it again from page 1.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.start_trial_snapshot(p_week text, p_queries text[], p_restart boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
BEGIN
  IF p_week !~ '^\d{4}-W\d{2}$' THEN RAISE EXCEPTION 'Invalid snapshot week: %', p_week; END IF;
  IF coalesce(array_length(p_queries, 1), 0) = 0 THEN RAISE EXCEPTION 'No registry queries supplied'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cgt-trial-snapshot:' || p_week));

  SELECT status INTO v_status FROM cgt_market_snapshot_runs WHERE snapshot_week = p_week;
  IF v_status = 'running' AND EXISTS (SELECT 1 FROM cgt_market_snapshot_cursors WHERE snapshot_week = p_week) THEN
    RETURN 'running';
  END IF;
  IF v_status IN ('succeeded', 'partial') AND NOT p_restart THEN
    RETURN v_status;
  END IF;

  DELETE FROM cgt_trial_market_snapshots WHERE snapshot_week = p_week;
  DELETE FROM cgt_market_snapshot_cursors WHERE snapshot_week = p_week;

  INSERT INTO cgt_market_snapshot_runs (snapshot_week, status, source_queries, studies_discovered, studies_stored,
                                        coverage_status, error, started_at, completed_at, last_progress_at)
  VALUES (p_week, 'running', to_jsonb(p_queries), 0, 0, 'unknown', '', now(), NULL, now())
  ON CONFLICT (snapshot_week) DO UPDATE SET
    status = 'running', source_queries = EXCLUDED.source_queries, studies_discovered = 0, studies_stored = 0,
    coverage_status = 'unknown', error = '', started_at = now(), completed_at = NULL, last_progress_at = now();

  INSERT INTO cgt_market_snapshot_cursors (snapshot_week, query)
  SELECT p_week, q FROM unnest(p_queries) AS q
  ON CONFLICT (snapshot_week, query) DO NOTHING;

  RETURN 'running';
END
$$;

-- ---------------------------------------------------------------------------
-- Lease one pending cursor to a worker. SKIP LOCKED keeps parallel workers on
-- different queries. Returns no row when there is nothing to do.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_snapshot_cursor(p_lease_seconds int DEFAULT 120)
RETURNS SETOF public.cgt_market_snapshot_cursors
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE cgt_market_snapshot_cursors c
  SET status = 'running', lease_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
  WHERE c.id = (
    SELECT c2.id
    FROM cgt_market_snapshot_cursors c2
    JOIN cgt_market_snapshot_runs r ON r.snapshot_week = c2.snapshot_week AND r.status = 'running'
    WHERE c2.status = 'pending'
    ORDER BY c2.snapshot_week, c2.updated_at
    LIMIT 1
    FOR UPDATE OF c2 SKIP LOCKED
  )
  RETURNING c.*;
END
$$;

-- ---------------------------------------------------------------------------
-- Close a run once no cursor is pending or running. Coverage is "complete" only
-- when every query reached its last page.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_trial_snapshot(p_week text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_open    int;
  v_failed  int;
  v_stored  int;
  v_errors  text;
  v_queries jsonb;
BEGIN
  SELECT count(*) FILTER (WHERE status IN ('pending', 'running')),
         count(*) FILTER (WHERE status = 'failed'),
         string_agg(CASE WHEN status = 'failed' THEN query || ': ' || coalesce(last_error, 'failed') END, '; ' ORDER BY query),
         jsonb_agg(jsonb_build_object('query', query, 'status', status, 'registry_total', registry_total,
                                      'pages_done', pages_done, 'studies_seen', studies_seen) ORDER BY query)
    INTO v_open, v_failed, v_errors, v_queries
  FROM cgt_market_snapshot_cursors WHERE snapshot_week = p_week;

  IF v_open > 0 OR v_queries IS NULL THEN RETURN 'running'; END IF;

  SELECT count(*) INTO v_stored FROM cgt_trial_market_snapshots WHERE snapshot_week = p_week;

  UPDATE cgt_market_snapshot_runs SET
    status          = CASE WHEN v_failed > 0 THEN 'partial' ELSE 'succeeded' END,
    coverage_status = CASE WHEN v_failed > 0 THEN 'partial' ELSE 'complete' END,
    studies_discovered = v_stored,
    studies_stored  = v_stored,
    source_queries  = v_queries,
    error           = coalesce(v_errors, ''),
    completed_at    = now()
  WHERE snapshot_week = p_week AND status = 'running';

  RETURN CASE WHEN v_failed > 0 THEN 'partial' ELSE 'succeeded' END;
END
$$;

-- ---------------------------------------------------------------------------
-- Every-minute tick.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tick_trial_snapshot(p_workers int DEFAULT 2)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base_url text := 'https://xftbvoxvrosqitzwimbk.functions.supabase.co';
  v_anon_key text;
  v_week     text;
  v_pending  int;
  v_woken    int := 0;
BEGIN
  -- 1. A worker that held a lease past its deadline died (timeout or crash).
  --    Count it as a failure; give up on that query after 3 in a row.
  UPDATE cgt_market_snapshot_cursors SET
    consecutive_failures = consecutive_failures + 1,
    last_error  = 'Worker stopped before saving progress (timeout or crash)',
    status      = CASE WHEN consecutive_failures + 1 >= 3 THEN 'failed' ELSE 'pending' END,
    lease_until = NULL,
    updated_at  = now()
  WHERE status = 'running' AND lease_until < now();

  -- 2. A run with no progress for 3 hours is failed, not left "running".
  UPDATE cgt_market_snapshot_cursors c SET status = 'failed', last_error = coalesce(c.last_error, 'Run stalled'), updated_at = now()
  FROM cgt_market_snapshot_runs r
  WHERE r.snapshot_week = c.snapshot_week AND r.status = 'running'
    AND coalesce(r.last_progress_at, r.started_at) < now() - interval '3 hours'
    AND c.status IN ('pending', 'running');

  UPDATE cgt_market_snapshot_runs SET
    status = 'failed', coverage_status = 'partial', completed_at = now(),
    error = 'No collection progress for 3 hours; run abandoned. ' || coalesce(nullif(error, ''), '')
  WHERE status = 'running'
    AND coalesce(last_progress_at, started_at) < now() - interval '3 hours';

  -- 3. Close finished runs.
  FOR v_week IN SELECT snapshot_week FROM cgt_market_snapshot_runs WHERE status = 'running' LOOP
    PERFORM finalize_trial_snapshot(v_week);
  END LOOP;

  -- 4. Wake workers for remaining queries.
  SELECT count(*) INTO v_pending
  FROM cgt_market_snapshot_cursors c JOIN cgt_market_snapshot_runs r USING (snapshot_week)
  WHERE c.status = 'pending' AND r.status = 'running';
  IF v_pending = 0 THEN RETURN 0; END IF;

  SELECT value INTO v_anon_key FROM app_config WHERE key = 'supabase_anon_key';
  IF v_anon_key IS NULL THEN RAISE NOTICE 'supabase_anon_key not configured'; RETURN 0; END IF;

  FOR i IN 1..least(p_workers, v_pending) LOOP
    PERFORM net.http_post(
      url     := v_base_url || '/capture-trial-market-snapshot',
      headers := jsonb_build_object('Content-Type', 'application/json',
                                    'Authorization', 'Bearer ' || v_anon_key, 'apikey', v_anon_key),
      body    := jsonb_build_object('mode', 'step'),
      timeout_milliseconds := 120000
    );
    v_woken := v_woken + 1;
  END LOOP;
  RETURN v_woken;
END
$$;

REVOKE ALL ON FUNCTION public.start_trial_snapshot(text, text[], boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_snapshot_cursor(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finalize_trial_snapshot(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tick_trial_snapshot(int) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE v_id bigint;
BEGIN
  FOR v_id IN SELECT jobid FROM cron.job WHERE jobname = 'cgt-trial-snapshot-tick' LOOP
    PERFORM cron.unschedule(v_id);
  END LOOP;
END
$$;

SELECT cron.schedule('cgt-trial-snapshot-tick', '* * * * *', $$ SELECT public.tick_trial_snapshot(2); $$);
