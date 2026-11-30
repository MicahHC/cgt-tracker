-- PFM-aligned classification columns and database-side weekly comparison.
--
-- Classification is computed by classifyStudy() in the collector
-- (supabase/functions/capture-trial-market-snapshot/classify.ts) from the PFM
-- brief's nine modality records and therapeutic areas. Every row stores the
-- rule that matched (classification_basis) for audit.
--
-- Week-over-week movement used to be computed in the browser from at most
-- 2,500 rows, so it could never run on a complete (~20k row) snapshot. It is
-- now a single query over the two latest complete runs.

ALTER TABLE public.cgt_trial_market_snapshots
  ADD COLUMN IF NOT EXISTS modality_detail         text,
  ADD COLUMN IF NOT EXISTS modalities              text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS therapeutic_area_group  text,
  ADD COLUMN IF NOT EXISTS therapeutic_area_groups text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS oncology_type           text,
  ADD COLUMN IF NOT EXISTS rare_disease            boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sponsor_class           text,
  ADD COLUMN IF NOT EXISTS intervention_types      text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS pfm_flags               text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS classification_basis    text;

CREATE INDEX IF NOT EXISTS cgt_trial_market_snapshots_week_modality_idx
  ON public.cgt_trial_market_snapshots (snapshot_week, modality);
CREATE INDEX IF NOT EXISTS cgt_trial_market_snapshots_week_ta_idx
  ON public.cgt_trial_market_snapshots (snapshot_week, therapeutic_area_group);

-- Latest two complete snapshots: counts of studies new to / gone from the
-- current week, plus the newest p_limit new studies. Returns prior_week = null
-- until two complete snapshots exist.
CREATE OR REPLACE FUNCTION public.trial_snapshot_movement(p_limit int DEFAULT 25)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH complete AS (
    SELECT snapshot_week, row_number() OVER (ORDER BY snapshot_week DESC) AS rn
    FROM cgt_market_snapshot_runs
    WHERE status = 'succeeded' AND coverage_status = 'complete'
  ),
  cur AS (SELECT snapshot_week FROM complete WHERE rn = 1),
  pri AS (SELECT snapshot_week FROM complete WHERE rn = 2),
  added AS (
    SELECT s.* FROM cgt_trial_market_snapshots s, cur, pri
    WHERE s.snapshot_week = cur.snapshot_week
      AND NOT EXISTS (SELECT 1 FROM cgt_trial_market_snapshots p WHERE p.snapshot_week = pri.snapshot_week AND p.nct_id = s.nct_id)
  ),
  removed AS (
    SELECT p.nct_id FROM cgt_trial_market_snapshots p, cur, pri
    WHERE p.snapshot_week = pri.snapshot_week
      AND NOT EXISTS (SELECT 1 FROM cgt_trial_market_snapshots s WHERE s.snapshot_week = cur.snapshot_week AND s.nct_id = p.nct_id)
  )
  SELECT jsonb_build_object(
    'current_week', (SELECT snapshot_week FROM cur),
    'prior_week',   (SELECT snapshot_week FROM pri),
    'new_count',     CASE WHEN EXISTS (SELECT 1 FROM pri) THEN (SELECT count(*) FROM added) END,
    'removed_count', CASE WHEN EXISTS (SELECT 1 FROM pri) THEN (SELECT count(*) FROM removed) END,
    'new_studies', coalesce((
      SELECT jsonb_agg(to_jsonb(a) - 'conditions' - 'interventions' ORDER BY a.last_update_date DESC NULLS LAST)
      FROM (SELECT * FROM added ORDER BY last_update_date DESC NULLS LAST LIMIT p_limit) a
    ), '[]'::jsonb)
  );
$$;

GRANT EXECUTE ON FUNCTION public.trial_snapshot_movement(int) TO anon, authenticated;
